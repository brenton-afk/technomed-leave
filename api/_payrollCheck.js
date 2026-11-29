// ─── Read-only payroll check (Brent, 14 Nov 2026: "Do a read only check") ────
// Does Xero's payroll match what the portal has been told about each person?
// Reads the org's earnings rates and leave types, and each timesheet person's
// pay template, and lays them against their contract row in src/payOptions.js.
// Nothing is written to Xero. Pay amounts on a person's own template are not
// returned — only which pay items they have; the org-wide rate on an
// allowance (call-in, on-call) is, because that is what the portal relies on.

import { getXeroToken, findEmployee, getEmployee, listLeaveTypes } from './_xeroClient.js'
import { fetchEarningsRates, categoriesForStaff, rateFacts, classify, enterableOnATimesheet } from './_payItems.js'
import { STAFF } from '../src/staffConfig.js'
import { payItemsFor, PAY_ITEMS } from '../src/payOptions.js'
import { contractFor } from '../src/timesheetRules.js'
import { paidOnCall, paysCallIns } from '../src/clinicalPlan/onCall.js'
import { earnsToil } from '../src/timesheetLeave.js'

/**
 * What belongs on a Xero pay template: ordinary hours, and call-ins and
 * on-call for the people paid them (Brent, 29 Nov 2026), with no units — the
 * timesheet brings the numbers. Pure, exported for tests.
 */
export const TEMPLATE_ALLOWANCES = ['call_in', 'on_call']
export function onTemplate(key, email) {
  if (/^ordinary/.test(key)) return true
  if (key === 'call_in') return paysCallIns(email)
  if (key === 'on_call') return paidOnCall(email)
  return false
}

const idOf = r => r?.EarningsRateID || r?.earningsRateID
const nameOf = r => r?.Name || r?.name || ''

/** Pure: one person's contract against Xero. Exported for tests. */
export function comparePerson({ person, rates, templateIds }) {
  const wanted = payItemsFor(person.email)
  const byId = new Map(rates.map(r => [idOf(r), r]))
  const template = (templateIds || []).map(id => byId.get(id)).filter(Boolean)
  const templateKeys = new Map(template.map(r => [classify(nameOf(r))?.key || `other:${nameOf(r)}`, nameOf(r)]))
  const offered = categoriesForStaff(rates, person.email, { assignedRateIds: templateIds })
  const offeredKeys = new Set(offered.map(c => c.key))
  const problems = []
  if (!templateIds) problems.push('No pay template found in Xero (or the employee could not be matched by name).')
  for (const key of wanted) {
    if (offeredKeys.has(key)) continue
    // Toni's TOIL fallback is only needed when the split rates are missing.
    if (key === 'toil_accrued' && wanted.includes('toil_toni_admin') && offeredKeys.has('toil_toni_admin')) continue
    const exists = rates.some(r => classify(nameOf(r))?.key === key)
    if (!exists) problems.push(`${PAY_ITEMS[key]} is in their contract but Xero has no earnings rate for it.`)
  }
  // Since 15 Nov 2026 only ordinary hours belong on the template; the rest
  // come in on the timesheet.
  if (templateIds) {
    // Only ordinary hours must be there. Call-ins and on-call MAY sit on the
    // template (no units) but need not: the Xero log of 29 Nov 2026 shows
    // Ben's 55h "On Call Hourly Rate" taken on his timesheet with it off his
    // template, and Aimee's "Call in" refused with it on hers — the template
    // was never what decided it, so its absence is not a problem.
    for (const key of wanted.filter(k => /^ordinary/.test(k))) {
      if (!templateKeys.has(key) && rates.some(r => classify(nameOf(r))?.key === key)) {
        problems.push(`${PAY_ITEMS[key]} is not on their Xero pay template — it should be (Xero only takes a timesheet line for a pay item on the template).`)
      }
    }
  }
  for (const [key, name] of templateKeys) {
    if (key.startsWith('other:')) {
      // A fixed-amount allowance on the template (Aimee's Motor Vehicle
      // Allowance) is Xero's to pay every pay run — nothing for the portal.
      const r = template.find(t => nameOf(t) === name)
      if (r && /^FIXEDAMOUNT$/i.test(String(r.RateType || r.rateType || '')) && /ALLOWANCE/i.test(String(r.EarningsType || r.earningsType || ''))) continue
      if (!enterableOnATimesheet({ Name: name })) {
        problems.push(`"${name}" is on their pay template — it belongs only in the monthly commission pay run; remove it from the template.`)
      } else problems.push(`"${name}" is on their Xero template; the portal does not know what it is.`)
      continue
    }
    if (/^ordinary/.test(key) || TEMPLATE_ALLOWANCES.includes(key)) {
      if (!wanted.includes(key) || !onTemplate(key, person.email)) problems.push(`"${name}" is on their Xero template but not in their contract.`)
      continue
    }
    problems.push(`"${name}" is on their pay template — remove it. The timesheet brings it into the pay run; on the template it adds a second line every pay run${key === 'on_call' ? ' (and a fixed number of hours there is paid whether or not they were on call)' : ''}.`)
  }
  const fixedOnTemplate = new Set(template.filter(r => /^FIXEDAMOUNT$/i.test(String(r.RateType || r.rateType || '')) && /ALLOWANCE/i.test(String(r.EarningsType || r.earningsType || ''))).map(nameOf))
  for (const c of offered) {
    if (c.timesheetOk === false && !fixedOnTemplate.has(c.xeroName)) problems.push(`"${c.xeroName}" cannot go on a Xero timesheet (fixed amount, archived or lump sum) — it has to be added in the pay run.`)
    if (c.key === 'call_in' && c.paidByTheHour) problems.push(`"${c.xeroName}" is paid by the hour in Xero — one call-in would pay one hour, not $250.`)
    if (c.key === 'on_call' && c.typeOfUnits && !c.paidByTheHour) problems.push(`"${c.xeroName}" is not paid by the hour in Xero, but on-call is sent in hours.`)
  }
  return {
    name: person.name,
    contract: {
      fortnightHours: contractFor(person.email)?.fortnightHours ?? null,
      earnsToil: earnsToil(person.email),
      paidOnCall: paidOnCall(person.email),
      paidCallIns: paysCallIns(person.email),
      items: wanted.map(k => PAY_ITEMS[k] || k)
    },
    xeroTemplate: [...templateKeys.values()],
    willSee: offered.map(c => c.label),
    problems
  }
}

export async function payrollCheck() {
  const rates = await fetchEarningsRates()
  const { token, tenantId } = await getXeroToken()
  let leaveTypes = []
  let leaveTypesError = ''
  try { leaveTypes = (await listLeaveTypes(token, tenantId)).map(t => ({ name: t.Name, unit: t.TypeOfUnits, paid: t.IsPaidLeave })) }
  catch (err) { leaveTypesError = err.message }

  const people = []
  for (const person of STAFF.filter(s => s.hasTimesheets)) {
    let templateIds = null
    try {
      const employee = await findEmployee(token, tenantId, person.name)
      const id = employee?.EmployeeID || employee?.employeeID
      if (id) {
        const full = await getEmployee(token, tenantId, id)
        const lines = full?.PayTemplate?.EarningsLines || []
        templateIds = lines.length ? [...new Set(lines.map(l => l.EarningsRateID || l.earningsRateID).filter(Boolean))] : null
      }
    } catch { templateIds = null }
    people.push(comparePerson({ person, rates, templateIds }))
  }

  return {
    checkedAt: new Date().toISOString(),
    earningsRates: rates.map(r => {
      const facts = rateFacts(r)
      const key = classify(nameOf(r))?.key || null
      return {
        name: nameOf(r),
        portalItem: key ? PAY_ITEMS[key] : null,
        earningsType: r.EarningsType || null,
        rateType: facts.rateType,
        unit: facts.typeOfUnits,
        // Org-wide rates only matter for allowances; ordinary rates are per person.
        rate: /call|allowance/i.test(nameOf(r)) || r.EarningsType === 'ALLOWANCE' ? facts.ratePerUnit : undefined,
        onTimesheets: facts.timesheetOk,
        archived: r.CurrentRecord === false || undefined
      }
    }),
    leaveTypes,
    leaveTypesError: leaveTypesError || undefined,
    people,
    allClear: people.every(p => !p.problems.length)
  }
}
