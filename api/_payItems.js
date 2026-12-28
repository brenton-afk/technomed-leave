// ─── Xero pay items → timesheet categories ────────────────────────────────────
// Earnings rates come from Xero so the IDs are always the org's real ones, but
// which categories a staff member sees, how each is coloured, and whether it is
// measured in hours or callouts is decided here.
import { getXeroToken, findEmployee, assignedEarningsRateIds } from './_xeroClient.js'
import { readXero } from './_xeroResponse.js'
import { payItemsFor, isReviewed } from '../src/payOptions.js'
import { paidOnCall, paysCallIns } from '../src/clinicalPlan/onCall.js'
import { callOutFrom } from '../src/callOuts.js'

const XERO_API_BASE = 'https://api.xero.com/payroll.xro/1.0'

// Matched against the Xero earnings rate name, most specific first — the two
// Toni rates must be tested before the generic "Ordinary Hours".
//
// These say how a rate is *shown*: its label, whether it is measured in hours
// or callouts, what colour it takes. They no longer say who gets it. Who gets
// what is a business question and it is answered in one reviewable table, in
// src/payOptions.js, rather than as onlyFor/notFor flags buried in a list of
// regular expressions where nobody could check the policy.
// The names in TechnoMed's Xero (Claude in Chrome's audit, 15 Nov 2026). Tried
// before the patterns below, so a near-duplicate never wins over the real one.
export const EXACT_RATE_NAMES = {
  ordinary: 'Ordinary Hours',
  ordinary_toni_admin: 'Ordinary Hours - Toni Admin',
  ordinary_toni_scientific: 'Ordinary Hours - Toni Scientific',
  overtime_1_5: 'Overtime 1.5',
  overtime_double: 'Overtime Double Time',
  toil_accrued: 'TOIL Accrued',
  toil_toni_admin: 'TOIL Admin Accrued',
  toil_toni_scientific: 'TOIL Science Accrued',
  call_in: 'Call in',
  call_out: 'Call-out ($450)',
  on_call: 'On Call Hourly Rate'
}
const plainRate = n => String(n || '').toLowerCase().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim()

export const CATEGORY_RULES = [
  { key: 'ordinary_toni_admin', pattern: /ordinary.*toni.*admin/i, label: 'Ordinary — Admin', kind: 'ordinary', unit: 'hours', colour: 'navy' },
  { key: 'ordinary_toni_scientific', pattern: /ordinary.*toni.*scientific/i, label: 'Ordinary — Scientific', kind: 'ordinary', unit: 'hours', colour: 'blue' },
  { key: 'overtime_double', pattern: /double\s*time|overtime.*(2x|double)/i, label: 'Overtime — Double', kind: 'overtime', unit: 'hours', colour: 'amber' },
  { key: 'overtime_1_5', pattern: /overtime/i, label: 'Overtime 1.5×', kind: 'overtime', unit: 'hours', colour: 'amber' },
  // Toni earns TOIL in both roles, and Xero banks each in its own balance
  // (admin 12h, science 13.5h on 1 Nov 2026). One TOIL box would put every
  // hour into whichever rate it happened to match. Tested before the generic
  // rule, as the ordinary split is.
  { key: 'toil_toni_admin', pattern: /toil.*admin|admin.*toil/i, label: 'TOIL — Admin', kind: 'toil', unit: 'hours', colour: 'teal' },
  { key: 'toil_toni_scientific', pattern: /toil.*scien|scien.*toil/i, label: 'TOIL — Scientific', kind: 'toil', unit: 'hours', colour: 'teal' },
  { key: 'toil_accrued', pattern: /toil/i, label: 'TOIL Accrued', kind: 'toil', unit: 'hours', colour: 'teal' },
  // No dollar figures here any more. These said "$450 per callout" and "$4.50
  // per hour"; the callout rate is $250. A number written down in two places
  // disagrees eventually, and the copy in the code is the one nobody updates.
  // Both now come off the Xero rate itself — see rateFacts below.
  // The $450 call-out of the 2027 contracts (Brent, 28 Dec 2026). Never a row
  // of its own: call-ins are tapped as before and the days from the person's
  // `callOutFrom` are moved here on submit (src/callOuts.js). Tested before
  // call_in; "Call-out" does not match /call\s*in/.
  { key: 'call_out', pattern: /call\s*-?\s*out/i, label: 'Call-out ($450)', kind: 'allowance', unit: 'count', colour: 'purple', hidden: true },
  { key: 'call_in', pattern: /call\s*in/i, label: 'Call-in', kind: 'allowance', unit: 'count', colour: 'purple' },
  { key: 'on_call', pattern: /on\s*call/i, label: 'On-call (roster)', kind: 'allowance', unit: 'hours', colour: 'purple' },
  { key: 'ordinary', pattern: /ordinary/i, label: 'Ordinary Hours', kind: 'ordinary', unit: 'hours', colour: 'navy' }
]


/**
 * What Xero actually says a unit of this rate is, and what it pays.
 *
 * This is the difference between a call-in paying $250 and paying one hour.
 * A timesheet line is always "units"; what a unit *means* is the earnings
 * rate's own setup. Enter 1 against a rate Xero holds as rate-per-unit/Hours
 * and Xero records one hour — which is exactly what has been happening to
 * call-ins.
 *
 * The app cannot fix a pay item's configuration from here. What it can do is
 * stop guessing: show the real figure, and say plainly when the unit a
 * category is entered in is not the unit the rate is paid in.
 */
function rateFacts(rate) {
  const units = String(rate?.TypeOfUnits ?? rate?.typeOfUnits ?? '').trim()
  const amount = Number(rate?.RatePerUnit ?? rate?.ratePerUnit)
  const rateType = String(rate?.RateType ?? rate?.rateType ?? '').trim()
  const earningsType = String(rate?.EarningsType ?? rate?.earningsType ?? '').trim()
  const current = rate?.CurrentRecord ?? rate?.currentRecord
  return {
    // Whether Xero will take this pay item on a timesheet (Ben, 14 Nov 2026:
    // "Earnings Rate … does not exist or is not valid for timesheets"). A
    // fixed-amount item, an archived one, or a lump sum / termination /
    // director's fee is paid through the pay run, never a timesheet.
    timesheetOk: !(/^FIXEDAMOUNT$/i.test(rateType) || current === false
      || /LUMPSUM|EMPLOYMENTTERMINATION|DIRECTORSFEES|BONUSES|PAIDPARENTAL|WORKERSCOMP/i.test(earningsType)),
    rateType: rateType || null,
    typeOfUnits: units || null,
    ratePerUnit: Number.isFinite(amount) ? amount : null,
    // "Hours" is the only unit type that means time. Anything else — Callouts,
    // Each, Days — is a thing you count.
    paidByTheHour: /^hours?$/i.test(units)
  }
}

/** The money line under a category, from Xero rather than from memory. */
function hintFor(facts) {
  if (facts.ratePerUnit == null) return ''
  const money = `$${facts.ratePerUnit.toFixed(2).replace(/\.00$/, '')}`
  const per = facts.typeOfUnits ? facts.typeOfUnits.replace(/s$/i, '').toLowerCase() : 'unit'
  return `${money} per ${per}`
}

/**
 * Whether a category is entered in one unit and paid in another.
 *
 * A call-in is counted — one call-in, two call-ins — and if its Xero rate is
 * set up in hours then entering 1 pays one hour instead of one call-in. That
 * is a payroll error the app is otherwise silent about, and the person it
 * short-changes is the one who got out of bed.
 */
export function unitMismatch(category) {
  if (!category || !category.typeOfUnits) return null
  if (category.unit === 'count' && category.paidByTheHour) {
    return `Xero pays ${category.xeroName} by the hour, so entering 1 records one `
      + 'hour rather than one call-in. The pay item needs its own unit in Xero.'
  }
  if (category.unit === 'hours' && !category.paidByTheHour) {
    return `Xero pays ${category.xeroName} per ${category.typeOfUnits.toLowerCase()}, `
      + 'not per hour, so hours entered here are not hours paid.'
  }
  return null
}

/**
 * Pay items that must never appear on a timesheet.
 *
 * Commission is worked out once a month by Brent, from figures nobody else
 * sees, and staff have no business entering their own. It is on their Xero pay
 * template because that is where it is paid from — which became a problem the
 * moment entitlements started coming from the template: the item would have
 * turned up on the fortnightly timesheet with a box to type a number into.
 *
 * Excluded by what the rate is called rather than by who has it, because the
 * rule is about the kind of pay and not about the person. Anything added here
 * disappears from every timesheet at once.
 */
const NOT_ON_TIMESHEETS = /commission|bonus|reimbursement|expense/i

/** Whether an earnings rate is one the team fills in for themselves. */
function enterableOnATimesheet(rate) {
  return !NOT_ON_TIMESHEETS.test(String(rate?.Name ?? rate?.name ?? ''))
}

function classify(rateName) {
  return CATEGORY_RULES.find(rule => rule.pattern.test(rateName || '')) || null
}

// Xero nests earnings rates under PayItems; shape has varied across API
// versions, so accept either the wrapper or a bare array.
function extractEarningsRates(payload) {
  const items = payload?.PayItems ?? payload
  const rates = items?.EarningsRates ?? items?.earningsRates
  return Array.isArray(rates) ? rates : []
}

export async function fetchEarningsRates() {
  const { token, tenantId } = await getXeroToken()
  const res = await fetch(`${XERO_API_BASE}/PayItems`, {
    headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' }
  })
  const { ok, data, error } = await readXero(res, 'Xero PayItems')
  if (!ok) throw new Error(error)
  return extractEarningsRates(data)
}

// The categories one staff member should see, in display order. Anything in
// Xero we do not recognise is returned too (as `kind: 'other'`) rather than
// hidden, so a new earnings rate is visible instead of silently missing.
export function categoriesForStaff(allRates, staffEmail, { assignedRateIds } = {}) {
  // Taken out once, here, so neither the recognised pass nor the catch-all
  // below can let one through.
  // Archived rates never (Claude in Chrome's audit, 15 Nov 2026: an archived
  // "Double time" at 1×, "Call in Cranial/Spinal", "Time off in Lieu (TOIL)"
  // would otherwise catch a loose name match and underpay).
  const earningsRates = (allRates || []).filter(enterableOnATimesheet)
    .filter(r => (r?.CurrentRecord ?? r?.currentRecord) !== false)
  const email = String(staffEmail || '').toLowerCase()
  const seen = new Set()
  const categories = []

  // What this person may claim.
  //
  // From Xero where their pay template says — that is the entitlement, kept by
  // whoever runs payroll, in the system that actually pays people. Add a pay
  // item to somebody there and it appears on their timesheet; nobody has to
  // remember to tell the app.
  //
  // The table in src/payOptions.js is the fallback for an employee Xero cannot
  // be asked about: no template set up, no matching record, or Xero down. An
  // empty timesheet is a worse answer than a reasonable default, and somebody
  // who cannot file their hours on a Sunday night does not care why.
  const assigned = Array.isArray(assignedRateIds) && assignedRateIds.length
    ? new Set(assignedRateIds)
    : null
  // Since 14 Nov 2026 every person on timesheets has a reviewed row — their
  // contract, confirmed by Brent. That row always applies; a Xero template,
  // when there is one, narrows it further (an item missing there cannot be
  // paid). The read-only payroll check reports where the two disagree.
  const allowed = (assigned && !isReviewed(email)) ? null : new Set(payItemsFor(email))
  // For a confirmed row the row alone decides (Brent, 15 Nov 2026: tidying
  // the Xero pay templates). On-call, call-ins and TOIL come off the
  // templates — left there they add a second, empty or fixed line to every
  // pay run — so a template no longer has to carry an item for the timesheet
  // to offer it. Xero is the judge when the timesheet is posted: a rate it
  // refuses is dropped and named (postDroppingRefused).
  const templateDecides = assigned && !isReviewed(email)

  for (const rule of CATEGORY_RULES) {
    if (allowed && !allowed.has(rule.key)) continue
    // On-call hours only for those paid them, and filled from the roster.
    if (rule.key === 'on_call' && !paidOnCall(email)) continue
    // Call-ins only for April, Ben, Mat and Aimee (14 Nov 2026).
    if (rule.key === 'call_in' && !paysCallIns(email)) continue
    if (rule.key === 'call_out' && !(paysCallIns(email) && callOutFrom(email))) continue

    // Xero's exact name first; the pattern only when no rate has it.
    const exactName = plainRate(EXACT_RATE_NAMES[rule.key])
    const candidates = exactName
      ? [...earningsRates.filter(r => plainRate(r.Name || r.name) === exactName),
        ...earningsRates.filter(r => plainRate(r.Name || r.name) !== exactName)]
      : earningsRates
    const match = candidates.find(r => {
      const id = r.EarningsRateID || r.earningsRateID
      if (seen.has(id)) return false
      // When Xero has told us what this person is assigned, that decides it.
      if (templateDecides && !assigned.has(id)) return false
      return classify(r.Name || r.name)?.key === rule.key
    })
    if (!match) continue

    const id = match.EarningsRateID || match.earningsRateID
    seen.add(id)
    categories.push({
      key: rule.key,
      earningsRateID: id,
      xeroName: match.Name || match.name,
      label: rule.label,
      kind: rule.kind,
      unit: rule.unit,
      colour: rule.colour,
      ...(rule.hidden ? { hidden: true } : {}),
      ...(rule.key === 'call_out' ? { from: callOutFrom(email) } : {}),
      ...rateFacts(match),
      hint: hintFor(rateFacts(match))
    })
  }

  for (const rate of earningsRates) {
    const id = rate.EarningsRateID || rate.earningsRateID
    if (seen.has(id) || !id) continue
    // An unrecognised rate is still shown rather than hidden — a new earnings
    // rate should be visible, not silently missing — but only to the people
    // Xero says have it.
    if (assigned && !assigned.has(id)) continue
    if (classify(rate.Name || rate.name)) continue // a known kind this staffer does not get
    categories.push({
      key: `other_${id}`,
      earningsRateID: id,
      xeroName: rate.Name || rate.name,
      label: rate.Name || rate.name,
      kind: 'other',
      // An unrecognised rate is entered in whatever Xero pays it in, rather
      // than assumed to be hours.
      unit: rateFacts(rate).paidByTheHour ? 'hours' : 'count',
      colour: 'navy',
      ...rateFacts(rate),
      hint: hintFor(rateFacts(rate))
    })
  }

  // Shown in the order people fill them in (Brent, 15 Nov 2026: "ordinary
  // hours should be at the top … the one everyone will alter"): ordinary,
  // overtime, TOIL, then call-ins and on-call, then anything unrecognised.
  // The matching above runs most-specific-first, which is not a display order.
  const RANK = { ordinary: 0, overtime: 1, toil: 2, allowance: 3, other: 4 }
  return categories
    .map((c, i) => [c, i])
    .sort((a, b) => (RANK[a[0].kind] ?? 5) - (RANK[b[0].kind] ?? 5) || a[1] - b[1])
    .map(([c]) => c)
}


/**
 * The earnings rates Xero says one of our staff is assigned.
 *
 * Null whenever the question cannot be answered — no matching employee, no pay
 * template, Xero unreachable — so the caller falls back to the table rather
 * than presenting somebody a timesheet with nothing on it. A payroll outage
 * must not stop the team recording their hours.
 */
export async function assignedRatesFor(staffName) {
  try {
    const { token, tenantId } = await getXeroToken()
    const employee = await findEmployee(token, tenantId, staffName)
    const id = employee?.EmployeeID || employee?.employeeID
    if (!id) return null
    return await assignedEarningsRateIds(token, tenantId, id)
  } catch {
    return null
  }
}


// ─── A timesheet with everything on it ───────────────────────────────────────
// Brent's own Xero pay template has one earnings rate on it, because he does
// not file a timesheet — so opening the screen to check it shows a single
// column and none of the parts worth checking: the callout counter, the
// on-call drawer, the Toni split, the TOIL balance.
//
// This builds the full set from CATEGORY_RULES rather than from a list written
// out by hand, so a category added to the app appears here without anybody
// remembering to. The rates are invented and say so: the IDs are not Xero IDs
// and could not be posted to a pay run if anything tried.
export const DEMO_RATE_PREFIX = 'demo-'

const DEMO_RATES = {
  ordinary: 48.5,
  ordinary_toni_admin: 44,
  ordinary_toni_scientific: 52,
  overtime_1_5: 72.75,
  overtime_double: 97,
  toil_accrued: 0,
  toil_toni_admin: 0,
  toil_toni_scientific: 0,
  call_in: 250,
  on_call: 4.5
}

const DEMO_UNITS = { call_in: 'Call Ins' }

/**
 * Every category the app knows how to show, as a timesheet would carry them.
 *
 * Not for filing anything. The earnings rate IDs are prefixed so the submit
 * path can refuse them outright rather than relying on nobody pressing the
 * button.
 */
export function demoCategories() {
  return CATEGORY_RULES.map(rule => {
    const typeOfUnits = DEMO_UNITS[rule.key] || (rule.unit === 'count' ? 'Each' : 'Hours')
    const facts = {
      rateType: 'RATEPERUNIT',
      typeOfUnits,
      ratePerUnit: DEMO_RATES[rule.key] ?? null,
      paidByTheHour: /^hours?$/i.test(typeOfUnits)
    }
    return {
      key: rule.key,
      earningsRateID: `${DEMO_RATE_PREFIX}${rule.key}`,
      xeroName: rule.label,
      label: rule.label,
      kind: rule.kind,
      unit: rule.unit,
      colour: rule.colour,
      ...facts,
      hint: hintFor(facts),
      demo: true
    }
  })
}

/** Whether a set of categories is the invented one. */
export const isDemo = categories =>
  (categories || []).some(c => String(c.earningsRateID || '').startsWith(DEMO_RATE_PREFIX))

export { rateFacts, classify, enterableOnATimesheet }
