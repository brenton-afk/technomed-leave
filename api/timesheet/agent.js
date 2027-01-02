import { requireSession, requireAdmin } from '../_auth.js'
import { payrollCheck } from '../_payrollCheck.js'
import { STAFF, getStaffByEmail } from '../../src/staffConfig.js'
import {
  saveTimesheetDraft, getTimesheetDraft, clearTimesheetDraft,
  saveTimesheet, getTimesheet, getAllTimesheets, getAllApplications,
  getToilOpening, setToilOpening
} from '../_redis.js'
import {
  fetchEarningsRates, categoriesForStaff, CATEGORY_RULES, assignedRatesFor, unitMismatch,
  demoCategories, isDemo
} from '../_payItems.js'
import { payItemsFor, isReviewed, PAY_ITEMS } from '../../src/payOptions.js'
import { shownWarnings } from '../../src/timesheetFlags.js'
import { advancePayRun } from '../_payRun.js'
import { applyTimesheetFixes } from '../_timesheetFixes.js'
import { sendPayRunEmail } from '../_email.js'
import { submitTimesheetToXero, approveTimesheetInXero, buildTimesheetLines, notOnTimesheet, draftPayRunFor, toilToAccrue, addToilToPayslip, checkToilBalance, payslipItems, addEarningsToPayslip } from '../_timesheetXero.js'
import {
  getXeroToken, findEmployee, matchEmployee, leaveBalances, listEmployees,
  overlappingXeroLeave, submitToXero, listLeaveTypes, getEmployee, FALLBACK_LEAVE_TYPE_IDS
} from '../_xeroClient.js'
import { redis, redisSetBody } from '../_redis.js'
import { takeCancelledOutOfXero } from '../_leaveXeroRemove.js'
import {
  TOIL_TAKEN, earnsToil, leaveForPeriod, cancelledStillInXero, cleanToilTaken, totalOf, toilTakenCheck, runsOf, futureDays,
  SPECIAL_TAKEN, specialLeaveTypeFor, specialTakenCheck
} from '../../src/timesheetLeave.js'
import { toilBalanceFor, compareWithXero, toilLedgerFor, leaveOnDays } from '../../src/clinicalPlan/toil.js'
import { normaliseEntries, validate, totals } from '../_timesheetValidate.js'
import { callOutFrom, splitCallOuts } from '../../src/callOuts.js'
import { toilOverflow, overtimeOverflow, overtimeToToil, contractFor, toilSplit } from '../../src/timesheetRules.js'
import {
  onCallHoursFor, totalHours as onCallTotal, paidOnCall, paysCallIns, claimedWeekends, onCallAdHoc, openOnCall, onCallOpenOn
} from '../../src/clinicalPlan/onCall.js'
import { callInsFor, christmasDaytimeCases, onCallAt, COVERED_HOURS } from '../../src/clinicalPlan/callIn.js'
import { periodFor, currentPeriod, recentPeriods, isValidPeriodStart, periodChoices } from '../_fortnight.js'
import { getGoogleToken, getCalendarId, CALENDAR_SCOPE_READONLY, syncToilCalendar } from '../_googleCalendar.js'
import { sendTimesheetSubmittedEmail, sendTimesheetDecisionEmail } from '../_email.js'

// The spec's five endpoints — payitems, draft, submit, list, plus approve and
// reject — routed by ?action= in one function. Vercel's Hobby plan caps a
// deployment at 12 serverless functions and the app is at that ceiling, so the
// three read-only Xero routes were folded into api/xero/info.js to make room
// for this and the reminder cron. Same pattern as api/meetings/agent.js.

export default async function handler(req, res) {
  const action = req.query.action

  const session = await requireSession(req, res)
  if (!session) return

  try {
    // "Try it as…" (Brent, 15 Nov 2026): an admin opens someone else's
    // timesheet — their pay items, roster, leave and TOIL — to check it, or to
    // file it for them. Admins only; nothing of theirs is saved as a draft,
    // and a call-in is never logged into their draft from a preview.
    const asEmail = String(req.query.as || req.body?.as || '').trim()
    let subject = session
    if (asEmail) {
      const me = getStaffByEmail(session.email)
      if (!me?.isAdmin) return res.status(403).json({ error: 'Only an admin can open someone else\'s timesheet' })
      const target = getStaffByEmail(asEmail)
      if (!target?.hasTimesheets) return res.status(404).json({ error: 'That person is not on timesheets' })
      subject = { ...session, email: target.email, name: target.name }
      req.actingAs = { email: me.email, name: me.name }
      if (action === 'draft' && req.method !== 'GET') {
        return res.status(403).json({ error: 'A preview does not save drafts' })
      }
    }

    if (action === 'payitems') return await handlePayItems(req, res, subject)
    if (action === 'draft') return await handleDraft(req, res, subject)
    if (action === 'submit') return await handleSubmit(req, res, subject)
    if (action === 'callins') return await handleCallIns(req, res, subject)
    if (action === 'case-callin') return await handleCaseCallIn(req, res, session)
    if (action === 'mine') return await handleMine(req, res, subject)
    if (action === 'list') return await handleList(req, res)
    if (action === 'decide') return await handleDecide(req, res)
    if (action === 'payaudit') return await handlePayAudit(req, res)
    if (action === 'payrollcheck') {
      const admin = await requireAdmin(req, res)
      if (!admin) return
      return res.status(200).json(await payrollCheck())
    }
    // Every timesheet post to Xero and its answer (Brent, 29 Nov 2026). Admins.
    if (action === 'xerolog') {
      const admin = await requireAdmin(req, res)
      if (!admin) return
      const rows = await redis('lrange', 'timesheet:xerolog', '0', '49').catch(() => [])
      return res.status(200).json({ attempts: (rows || []).map(r => { try { return JSON.parse(r) } catch { return null } }).filter(Boolean) })
    }
    if (action === 'toil') return await handleToil(req, res, subject)
    if (action === 'toilopening') return await handleToilOpening(req, res)
    if (action === 'toilmatch') return await handleToilMatch(req, res)
    if (action === 'leavedays') return await handleLeaveDays(req, res, subject)
    if (action === 'balances') return await handleBalances(req, res, subject)
    if (action === 'toilretry') return await handleToilRetry(req, res)
    if (action === 'toilaccrued') return await handleToilAccrued(req, res)
    if (action === 'toil-settle') return await handleToilSettle(req, res)
    if (action === 'toil-audit') return await handleToilAudit(req, res)
    if (action === 'payslipextras-post') return await handlePayslipExtras(req, res, 'portal')
    if (action === 'payslipextras-done') return await handlePayslipExtras(req, res, 'hand')
    if (action === 'toilaccrual-post') return await handleToilAccrualPost(req, res)
    if (action === 'toilaccrual-check') return await handleToilAccrualCheck(req, res)
    return res.status(400).json({ error: 'Unknown or missing action' })
  } catch (err) {
    console.error(`timesheet/${action} failed:`, err.message)
    return res.status(err.status || 500).json({ error: err.message })
  }
}

function badRequest(message) {
  const err = new Error(message)
  err.status = 400
  return err
}

// ─── Two different questions ─────────────────────────────────────────────────
// "May I open this?" and "may I file one?" were the same check, and they are
// not the same question. The people payroll expects a fortnightly timesheet
// from are one group; the people who need to be able to look at the screen —
// to check it, to sit with somebody who is stuck on it — are a wider one.
//
// Keeping them joined meant an admin could not open their own timesheet at all,
// so the only way to find a bug in it was to be told about one by the person
// hitting it on a Sunday night.

/** Anyone who may open the screen: the people on timesheets, and admins. */
function requireTimesheetAccess(session) {
  const staff = getStaffByEmail(session.email)
  if (!staff) throw Object.assign(new Error('Not authorised'), { status: 403 })
  if (!staff.hasTimesheets && !staff.isAdmin) {
    throw Object.assign(new Error('Timesheets are not enabled for your account'), { status: 403 })
  }
  return staff
}

/**
 * Anyone who may actually file one.
 *
 * Narrower on purpose, and the reason is one line further down this file:
 * submitting posts to Xero. An admin filling the screen in to see how it
 * behaves must not put a draft timesheet into payroll under their own name —
 * particularly one who is not on timesheets and has no employee record for it
 * to attach to.
 */
function requireTimesheetSubmitter(session) {
  const staff = getStaffByEmail(session.email)
  if (!staff?.hasTimesheets) {
    throw Object.assign(new Error(
      'You are not on fortnightly timesheets, so this one cannot be submitted. '
      + 'Everything else on this screen works — it is here so it can be checked.'
    ), { status: 403 })
  }
  return staff
}

function resolvePeriod(raw) {
  if (!raw) return currentPeriod()
  if (!isValidPeriodStart(raw)) throw badRequest('That is not the start of a fortnight')
  return periodFor(raw)
}


// ─── What each person will actually be offered ───────────────────────────────
// Which pay items somebody sees is decided in two places that have to agree:
// the earnings rates Xero holds, and the entitlement table in src/payOptions.js.
// When they disagree nothing breaks and nothing is said — a category simply
// does not appear on a timesheet, which looks identical to not being entitled
// to it, and the first anybody hears is a short payslip.
//
// So this says it out loud, per person, in one place: what they will be
// offered, what the table asks for that Xero has no rate for, and what Xero
// offers that nobody is mapped to. Admin only — it is the whole payroll
// arrangement on one screen.
async function handlePayAudit(req, res) {
  const session = await requireAdmin(req, res)
  if (!session) return

  const rates = await fetchEarningsRates()
  const rateNames = rates.map(r => r.Name || r.name).filter(Boolean)

  const people = await Promise.all(STAFF.filter(s => s.hasTimesheets).map(async person => {
    const assignedRateIds = await assignedRatesFor(person.name)
    const categories = categoriesForStaff(rates, person.email, { assignedRateIds })
    const got = new Set(categories.map(c => c.key))
    return {
      name: person.name,
      email: person.email,
      role: person.role,
      // Where the answer came from. "xero" means their pay template says so,
      // which is the answer worth having; "fallback" means nobody could be
      // asked and the table in payOptions.js decided — worth seeing, because
      // it is a payroll record to go and set up rather than a fact about them.
      source: assignedRateIds ? 'xero' : 'fallback',
      reviewed: isReviewed(person.email),
      offered: categories.map(c => ({
        key: c.key,
        label: c.label,
        xeroName: c.xeroName,
        // What Xero actually pays, and in what unit. Both were hardcoded in
        // the app and one of them was wrong.
        rate: c.ratePerUnit,
        unitType: c.typeOfUnits,
        // The call-in problem: entered as a count, paid by the hour.
        mismatch: unitMismatch(c)
      })),
      // On the fallback only. With a pay template there is nothing to be
      // missing — the template is the list.
      missing: assignedRateIds ? [] : payItemsFor(person.email)
        .filter(key => !got.has(key))
        .map(key => ({ key, label: PAY_ITEMS[key] || key }))
    }
  }))

  return res.status(200).json({
    ok: true,
    people,
    // Rates the org has that no rule recognises. Not an error — a new earnings
    // rate is exactly what this should surface — but worth a look.
    unmapped: rateNames.filter(name =>
      !CATEGORY_RULES.some(rule => rule.pattern.test(name)))
  })
}

// ─── payitems: categories for this staff member ────────────

async function handlePayItems(req, res, session) {
  const staff = requireTimesheetAccess(session)
  const rates = await fetchEarningsRates()
  // Every pay item, invented, for checking the screen. Admin only, and it
  // announces itself — see demoCategories. Brent's own template has one rate
  // on it, so without this the screen he checks is not the screen anybody uses.
  if (req.query.demo === '1' && staff.isAdmin) {
    const categories = demoCategories().map(c => ({ ...c, mismatch: unitMismatch(c) || undefined }))
    return res.status(200).json({
      categories,
      period: currentPeriod(),
      periods: recentPeriods(6).map(p => ({ start: p.start, end: p.end, index: p.index })),
      demo: true,
      note: 'Made-up pay items, so every part of the screen is visible. Nothing here can be filed.'
    })
  }

  const assignedRateIds = await assignedRatesFor(staff.name)
  const categories = categoriesForStaff(rates, staff.email, { assignedRateIds })
    .map(c => ({ ...c, mismatch: unitMismatch(c) || undefined }))
  if (categories.length === 0) {
    throw new Error('No pay categories found in Xero. Check the payroll settings scope and reconnect Xero.')
  }
  const opening = await openingPeriod(staff.email)
  const { choices } = opening
  const asked = req.query.periodStart
  const period = asked && choices.some(c => c.start === asked) ? periodFor(asked) : opening.period
  return res.status(200).json({
    categories,
    period,
    choices,
    periods: recentPeriods(6).map(p => ({ start: p.start, end: p.end, index: p.index }))
  })
}

// Which fortnight the screen opens on, and which it may switch to.
export async function openingPeriod(email, nowMs = Date.now()) {
  let pick = periodChoices(nowMs)
  if (pick.choices.length > 1) {
    const filed = (await getAllTimesheets(100))
      .filter(r => r.email === email && r.status !== 'rejected')
      .map(r => r.periodStart)
    pick = periodChoices(nowMs, filed)
  }
  return { period: pick.open, choices: pick.choices.map(p => ({ start: p.start, end: p.end })) }
}

// ─── draft: save and resume ────────────────────────────────

/**
 * Once per draft (Brent, 21 Dec 2026: "ensure everyone's timesheet … is
 * populated with their Christmas on call hours"): the Christmas roster had
 * been read as ordinary weekends, and the screen keeps whatever a draft holds
 * on a Christmas day — so the wrong days stuck. The draft's on-call hours on
 * those days are taken off once (`onCallRoster` 2), and the screen fills them
 * again from the roster as now read (blockHours in onCall.js). Anything typed
 * after that stands, as before.
 */
export const ON_CALL_ROSTER_VERSION = 2
export function rosterRefill(draft, staff) {
  if (!draft || !paidOnCall(staff?.email) || onCallAdHoc(staff?.email)) return draft
  if ((draft.onCallRoster || 0) >= ON_CALL_ROSTER_VERSION) return draft
  const row = draft.entries?.on_call || {}
  const days = Object.keys(row).filter(onCallOpenOn)
  const touches = days.length || [draft.periodStart, draft.periodEnd].some(d => d && onCallOpenOn(d))
  if (!touches) return draft
  const kept = Object.fromEntries(Object.entries(row).filter(([d]) => !onCallOpenOn(d)))
  const entries = { ...(draft.entries || {}) }
  if (Object.keys(kept).length) entries.on_call = kept
  else delete entries.on_call
  return { ...draft, entries, onCallRoster: ON_CALL_ROSTER_VERSION }
}

async function handleDraft(req, res, session) {
  const staff = requireTimesheetAccess(session)

  if (req.method === 'GET') {
    const want = req.query.periodStart && isValidPeriodStart(req.query.periodStart) ? req.query.periodStart : undefined
    let draft = await getTimesheetDraft(staff.email, want)
    const fresh = rosterRefill(draft, staff)
    if (fresh !== draft) {
      draft = fresh
      await saveTimesheetDraft(staff.email, draft)
    }
    return res.status(200).json({ draft })
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const period = resolvePeriod(req.body?.periodStart)
  const draft = {
    email: staff.email,
    staffName: staff.name,
    periodStart: period.start,
    periodEnd: period.end,
    entries: req.body?.entries && typeof req.body.entries === 'object' ? req.body.entries : {},
    savedAt: new Date().toISOString()
  }
  // Which call-ins the portal logged stays with the draft, so a save from the
  // screen cannot make it log them again.
  const before = await getTimesheetDraft(staff.email, period.start)
  if (before?.periodStart === period.start && before.autoCallIns) draft.autoCallIns = before.autoCallIns
  if (before?.periodStart === period.start && before.offCallIns) draft.offCallIns = before.offCallIns
  if (before?.periodStart === period.start && before.onCallRoster) draft.onCallRoster = before.onCallRoster
  const own = ownDays(req.body?.onCallOwn)
  if (own) draft.onCallOwn = own
  await saveTimesheetDraft(staff.email, draft)
  const calendar = earnsToil(staff.email)
    ? await toilOnCalendar(staff, period, cleanToilTaken(draft.entries[TOIL_TAKEN], period.days))
    : { errors: [] }
  return res.status(200).json({ saved: true, savedAt: draft.savedAt, calendarErrors: calendar.errors.length ? calendar.errors : undefined })
}

// ─── submit ────────────────────────────────────────────────

/** Waiting for approval or returned — a new submission replaces it. */
export function mayResubmit(record) {
  return !record || record.status === 'submitted' || record.status === 'rejected'
}

async function handleSubmit(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const staff = requireTimesheetSubmitter(session)
  const period = resolvePeriod(req.body?.periodStart)

  // The latest submission replaces the earlier one (Brent, 13 Dec 2026:
  // "the latest submission needs to overwrite the old submission in Xero") —
  // while it is still waiting for approval, or was returned. Xero's DRAFT
  // timesheet is updated in place (submitTimesheetToXero sends its ID). Once
  // approved it is payroll's: Erin returns it first.
  const existing = await getTimesheet('submitted', staff.email, period.start)
  if (existing && !mayResubmit(existing)) {
    return res.status(409).json({
      error: `A timesheet for ${period.start} to ${period.end} has already been ${existing.status} — ask Erin or Brent to return it, then submit again`
    })
  }

  const rates = await fetchEarningsRates()
  // The same question the screen asked when it was filled in, so a timesheet
  // cannot be submitted against a category the person is not assigned.
  const assignedRateIds = await assignedRatesFor(staff.name)
  const categories = categoriesForStaff(rates, staff.email, { assignedRateIds })
  // Belt and braces. The demo set is only ever served to an admin, and an
  // admin cannot submit — but a pay item that cannot reach a pay run should be
  // refused by the thing that posts to the pay run, not by the two gates in
  // front of it happening to hold.
  if (isDemo(req.body?.categories) || isDemo(categories)) {
    return res.status(400).json({ error: 'Those are demonstration pay items and cannot be filed.' })
  }
  const roster = await withRosterOnCall(normaliseEntries(req.body?.entries, categories, period.days), staff, period, periodEvents, { own: ownDays(req.body?.onCallOwn) })
  // Call-ins from the person's 2027 contract start go on the $450 call-out
  // line (src/callOuts.js). Without that Xero rate they stay at $250 and the
  // record says so.
  const calls = splitCallOuts(roster.entries, { from: callOutFrom(staff.email), hasCallOut: categories.some(c => c.key === 'call_out') })
  const entered = calls.entries

  // TOIL taken (Brent, 12 Nov 2026): only for those who earn it, never more
  // than the balance. Kept apart from the pay items — it is leave, and goes to
  // Xero as a TOIL leave application when the timesheet is approved.
  const toilTaken = earnsToil(staff.email) ? cleanToilTaken(req.body?.entries?.[TOIL_TAKEN], period.days) : {}

  // The leave on these days — portal and Xero — kept with the timesheet, so
  // Erin approves exactly what was submitted.
  const periodLeave = await leaveFor(staff, period)

  // A day whose TOIL was applied for and approved in advance is already TOIL
  // leave in Xero (Brent, 14 Dec 2026). The same day typed again on the
  // timesheet would take it twice, so the typed hours are left off.
  const advanceToil = periodLeave.toil?.byDay || {}
  const takenTwice = Object.keys(toilTaken).filter(d => advanceToil[d]).sort()
  for (const d of takenTwice) delete toilTaken[d]

  // Special leave (Brent, 28 Dec 2026): only for someone whose contract has it,
  // never over the balance, and never on a day that already carries leave —
  // Xero refuses a second application on the same day.
  const specialType = specialLeaveTypeFor(staff.email)
  const specialTaken = specialType ? cleanToilTaken(req.body?.entries?.[SPECIAL_TAKEN], period.days) : {}
  if (totalOf(specialTaken) > 0) {
    const clash = Object.keys(specialTaken).filter(d => toilTaken[d] || periodLeave.byDay?.[d]).sort()
    if (clash.length) {
      return res.status(400).json({ error: `There is already leave or TOIL on ${clash.join(', ')} — take special leave off ${clash.length === 1 ? 'that day' : 'those days'}, or change the other leave first.` })
    }
    const room = await specialRoom(staff, { except: period.start })
    const check = specialTakenCheck({ taken: totalOf(specialTaken), balance: room.balance, alreadyClaimed: room.claimed })
    if (!check.ok) return res.status(400).json({ error: check.error, available: check.available })
  }

  if (totalOf(toilTaken) > 0) {
    const room = await toilRoom(staff, { except: period.start })
    const check = toilTakenCheck({ taken: totalOf(toilTaken), balance: room.balance, alreadyClaimed: room.claimed })
    if (!check.ok) return res.status(400).json({ error: check.error, available: check.available })
  }

  // Ordinary hours past a full-time contract go to TOIL — the same split the
  // screen showed before submit. See src/timesheetRules.js. Leave and TOIL
  // taken both come off the contract: neither is time worked.
  const leaveHours = periodLeave.total + totalOf(toilTaken) + totalOf(specialTaken)
  // Banked unless the person chose to keep the extra hours as paid hours when
  // the screen asked (Brent, 14 Nov 2026) — `bankToil: false`.
  // Or claimed as overtime at double time, for Erin to approve (Brent, 14 Nov
  // 2026) — `overflowAs: 'overtime'`; she may bank it as TOIL instead.
  const asOvertime = req.body?.overflowAs === 'overtime'
  const claim = asOvertime
    ? overtimeOverflow({ entries: entered, categories, days: period.days, contract: contractFor(staff.email), leaveHours })
    : null
  if (asOvertime && !categories.some(c => c.key === 'overtime_double')) {
    return res.status(400).json({ error: 'Overtime at double time is not one of your pay items — bank the hours as TOIL or keep them as paid hours.' })
  }
  const overflow = asOvertime
    ? { entries: claim.entries, excess: 0, moved: [], limit: claim.limit }
    // Over the fortnight is banked as TOIL unless overtime is asked for (Brent,
    // 29 Nov 2026: TOIL "is the default option. Otherwise they must request
    // approval for overtime from Erin") — no "keep as paid hours" any more, so
    // `bankToil: false` from an older screen banks it too.
    : toilOverflow({ entries: entered, categories, days: period.days, contract: contractFor(staff.email), leaveHours,
        // Toni chooses admin or science TOIL (14 Nov 2026) — only a TOIL item she has.
        into: categories.some(c => c.kind === 'toil' && c.key === req.body?.toilInto) ? req.body.toilInto : null })
  const entries = overflow.entries
  const overtimeClaim = claim?.moved?.length
    ? { hours: claim.excess, limit: claim.limit, moved: claim.moved, key: claim.toilKey, status: 'pending' }
    : null

  const check = validate(entries, categories, period.days)
  if (!check.ok) return res.status(400).json({ error: check.errors[0], errors: check.errors })

  // A dry run (Brent, 15 Nov 2026, "Try it as…"): everything above — the
  // roster, leave, TOIL and overtime rules, validation — and the exact lines
  // Xero would be sent, without sending them or saving anything.
  if (req.body?.dryRun) {
    const byId = new Map(categories.map(c => [c.earningsRateID, c]))
    return res.status(200).json({
      dryRun: true,
      staffName: staff.name,
      period: { start: period.start, end: period.end },
      salaried: Boolean(staff.salaried),
      recorded: {
        worked: check.totals.totalHours,
        ordinary: Math.round(categories.filter(c => c.kind === 'ordinary')
          .reduce((sum, c) => sum + totalOf(entries[c.key] || {}), 0) * 100) / 100,
        contract: contractFor(staff.email)?.fortnightHours || null
      },
      lines: buildTimesheetLines(entries, categories, period.days, { salaried: Boolean(staff.salaried) }).map(l => ({
        payItem: byId.get(l.EarningsRateID)?.xeroName || byId.get(l.EarningsRateID)?.label || l.EarningsRateID,
        units: l.NumberOfUnits,
        total: Math.round(l.NumberOfUnits.reduce((a, b) => a + b, 0) * 100) / 100
      })),
      notOnTimesheet: notOnTimesheet(entries, categories, period.days),
      toilTaken: totalOf(toilTaken),
      specialTaken: totalOf(specialTaken),
      overtimeClaim: overtimeClaim ? { hours: overtimeClaim.hours } : null,
      toilBanked: overflow.moved.length ? (overflow.banked ?? overflow.excess) : 0,
      warnings: [...check.warnings, ...(roster.warning ? [roster.warning] : []), ...roster.claimed.map(claimWarning), ...(roster.changed?.length ? [openChangeWarning(roster.changed)] : [])],
      totals: check.totals
    })
  }

  // Xero first: if it rejects, nothing is recorded as submitted and the staff
  // member can correct and retry.
  const xero = await submitTimesheetToXero({
    staffName: staff.name,
    start: period.start,
    end: period.end,
    entries,
    categories,
    days: period.days,
    salaried: Boolean(staff.salaried)
  })

  const record = {
    email: staff.email,
    staffName: staff.name,
    periodStart: period.start,
    periodEnd: period.end,
    days: period.days,
    entries,
    onCallClaimed: roster.claimed,
    ...(roster.changed?.length ? { onCallChanged: roster.changed } : {}),
    ...(roster.own ? { onCallOwn: roster.own } : {}),
    categories: categories.map(c => ({ key: c.key, label: c.label, unit: c.unit, earningsRateID: c.earningsRateID })),
    totals: check.totals,
    warnings: [
      ...check.warnings,
      ...(calls.missing.length ? [`Call-outs on ${calls.missing.map(m => m.day).join(', ')} should be $450, but Xero has no "Call-out ($450)" pay item yet — sent at $250; add the difference in the pay run`] : []),
      ...(takenTwice.length ? [`TOIL typed on ${takenTwice.join(', ')} left off — that TOIL was already applied for and approved, so it is in Xero once`] : []),
      ...(overflow.moved.length ? [overflow.banked && overflow.banked !== overflow.excess
        ? `${overflow.excess}h over the ${overflow.limit}h fortnight banked as ${overflow.banked}h TOIL (2 for 1 under the 2027 contract)`
        : `${overflow.excess}h over the ${overflow.limit}h fortnight banked as TOIL`] : []),
      ...(overtimeClaim ? [`${overtimeClaim.hours}h over the ${overtimeClaim.limit}h fortnight claimed as overtime at double time — needs Erin's approval`] : []),
      ...(roster.warning ? [roster.warning] : []),
      ...roster.claimed.map(claimWarning),
      ...(roster.changed?.length ? [openChangeWarning(roster.changed)] : []),
      ...(xero.skipped ? [xero.existingDraft
        ? `Xero already has a ${String(xero.existingDraft.status || 'draft').toLowerCase()} timesheet for ${staff.name} this fortnight — delete it in Xero so the salary is paid as normal`
        : (xero.refusedRateIds || []).length
          // Mat, 29 Nov 2026: his only line was a call-in, which Xero's API
          // refuses — it goes on the payslip, not "nothing on top".
          ? 'Salaried — the only extras this fortnight are pay items Xero will not take on a timesheet, so they go on the draft payslip at approval instead'
          : 'Salaried — nothing on top of the salary this fortnight, so no Xero timesheet was needed'] : []),
      // Kept on the record, not sent: Xero takes these only in the pay run.
      // Pay items Xero refuses on a timesheet go onto the payslip at approval
      // (addEarningsToPayslip) — no note to add them by hand (29 Nov 2026).
      ...(overflow.excess > 0 && !overflow.toilKey
        ? [`${overflow.excess}h over the ${overflow.limit}h fortnight, but there is no TOIL pay item to bank it in — check with Brent`] : [])
    ],
    toilOverflow: overflow.moved.length ? { excess: overflow.excess, limit: overflow.limit, moved: overflow.moved } : null,
    overtimeClaim,
    leave: { rows: periodLeave.rows, toil: periodLeave.toil || null, byDay: periodLeave.byDay, pending: periodLeave.pending, total: periodLeave.total, notes: periodLeave.notes, source: periodLeave.source, xeroError: periodLeave.xeroError || undefined },
    toilTaken,
    ...(specialType ? { specialTaken } : {}),
    status: 'submitted',
    xero,
    submittedAt: new Date().toISOString(),
    ...(existing?.status === 'submitted'
      ? { replaced: [...(existing.replaced || []), { submittedAt: existing.submittedAt, totalHours: existing.totals?.totalHours ?? null }].slice(-10) }
      : {}),
    // Filed by an admin for this person ("Try it as…", 15 Nov 2026).
    ...(req.actingAs ? { submittedBy: req.actingAs } : {})
  }
  await saveTimesheet('submitted', record)
  await clearTimesheetDraft(staff.email, period.start)
  if (earnsToil(staff.email)) await toilOnCalendar(staff, period, toilTaken).catch(() => {})

  let emailError = null
  try {
    await sendTimesheetSubmittedEmail(record)
  } catch (err) {
    emailError = err.message
    console.error('Timesheet submit email:', err.message)
  }

  return res.status(200).json({ record, emailError })
}

// ─── mine: this staff member's own timesheets ──────────────

async function handleMine(req, res, session) {
  const staff = requireTimesheetAccess(session)
  const all = await getAllTimesheets(100)
  const mine = all
    .filter(r => r.email === staff.email)
    .sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))
  return res.status(200).json({ records: mine })
}

// ─── callins: after-hours cases, and the on-call weekend ───

/** The bookings calendar over a pay period, and its on-call roster entries. */
async function periodEvents(period) {
  const token = await getGoogleToken(CALENDAR_SCOPE_READONLY)
  const timeMin = `${period.start}T00:00:00+10:00`
  const timeMax = `${period.end}T23:59:59+10:00`
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(getCalendarId())}/events`
    + `?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`
    + '&singleEvents=true&orderBy=startTime&maxResults=250'
  const eventsRes = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  const data = await eventsRes.json()
  if (data.error) throw new Error(data.error.message)
  const events = data.items || []
  const onCallEntries = events
    .map(e => ({ title: e.summary || '', date: (e.start?.dateTime || e.start?.date || '').slice(0, 10), start: e.start?.dateTime || null, end: e.end?.dateTime || null, endDate: e.end?.date || null }))
    .filter(e => e.date)
  return { events, onCallEntries }
}

/**
 * On-call hours are the roster's, never typed (Brent, 14 Nov 2026: "should
 * not be an option for staff to put in … allocated … as an hourly rate on
 * their on call weekends", 17:00 Friday to 07:00 Monday). For the people
 * paid it (`paidOnCall`) the row is replaced with the calendar's hours;
 * anybody else's is emptied. A roster that cannot be read leaves the row
 * empty with a warning for Erin rather than trusting what was sent.
 */
export async function withRosterOnCall(entries, staff, period, read = periodEvents, { own } = {}) {
  const out = { ...entries }
  const typed = out.on_call || {}
  delete out.on_call
  if (!paidOnCall(staff.email)) return { entries: out, warning: '', claimed: [], changed: [] }
  let byDay = {}
  let warning = ''
  try {
    const { onCallEntries } = await read(period)
    byDay = onCallHoursFor(onCallEntries, staff, period.days)
  } catch {
    warning = 'On-call hours could not be read from the roster — check any on-call weekends claimed below'
  }
  // A weekend the roster does not show, claimed by tapping it (April, 13 Dec
  // 2026) — whole weekends at the roster's hours, never a typed number, and
  // flagged for Erin. See claimedWeekends in src/clinicalPlan/onCall.js.
  // A casual (April, 13 Dec 2026) types her own on-call hours, any day, any
  // amount — kept as typed, the roster filling only days left blank.
  if (onCallAdHoc(staff.email)) {
    const own = Object.fromEntries(Object.entries(typed)
      .filter(([d, v]) => period.days.includes(d) && Number(v) > 0 && Number(v) <= 24)
      .map(([d, v]) => [d, Number(v)]))
    const merged = { ...byDay, ...own }
    if (Object.keys(merged).length) out.on_call = merged
    return { entries: out, warning, claimed: [], changed: [] }
  }
  // The calendar is the roster, every day of the year, and the person may
  // change any day (Brent, 21 Dec 2026: "anything entered into the calendar
  // is also updated in the timesheet with regards to on call … not locked.
  // And staff can edit it if they need to"). `own` lists the days the person
  // changed themselves: those stand as typed (blank is 0); every other day is
  // the roster as it is now. Erin sees each day that differs.
  if (Array.isArray(own)) {
    const mine = new Set(own.filter(d => period.days.includes(d)))
    const ownRow = Object.fromEntries(period.days.filter(d => mine.has(d)).map(d => [d, Number(typed[d]) || 0]))
    const changes = changedFromRoster(ownRow, byDay, [...mine])
    const merged = { ...Object.fromEntries(Object.entries(byDay).filter(([d]) => !mine.has(d))), ...changes.byDay }
    if (Object.keys(merged).length) out.on_call = merged
    return { entries: out, warning, claimed: [], changed: changes.changed, own: [...mine].sort() }
  }
  // Over Christmas (Brent, 16 Dec 2026) what the person typed stands on
  // those days, blank included; Erin sees each day that differs from the
  // roster. See ON_CALL_OPEN in src/clinicalPlan/onCall.js.
  const open = openOnCall(typed, byDay, period.days)
  const outside = obj => Object.fromEntries(Object.entries(obj).filter(([d]) => !onCallOpenOn(d)))
  const claim = claimedWeekends(outside(typed), outside(byDay), period.days.filter(d => !onCallOpenOn(d)))
  const merged = { ...claim.byDay, ...outside(byDay), ...open.byDay }
  if (Object.keys(merged).length) out.on_call = merged
  return { entries: out, warning, claimed: claim.weekends, changed: open.changed }
}

const shortDay = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** The line Erin sees for each weekend claimed off the roster. */
/** Erin's line for on-call hours changed from the roster over Christmas. */
export const openChangeWarning = changed => `On-call hours changed from the roster (${changed
  .map(c => `${shortDay(c.day)} ${c.hours}h${c.roster ? `, roster ${c.roster}h` : ''}`).join('; ')}) — check before approving`

/** Days the screen says the person changed themselves; null from an older screen. */
export function ownDays(list) {
  if (!Array.isArray(list)) return null
  return [...new Set(list.map(String).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()
}

/** The person's own on-call days (0–24h) and how each differs from the roster. */
export function changedFromRoster(ownRow, roster, days) {
  const byDay = {}
  const changed = []
  for (const d of [...days].sort()) {
    const v = Number(ownRow[d])
    const hours = v > 0 && v <= 24 ? v : 0
    if (hours) byDay[d] = hours
    const was = Number(roster?.[d]) || 0
    if (hours !== was) changed.push({ day: d, hours, roster: was })
  }
  return { byDay, changed }
}

export const claimWarning = w => `On call ${shortDay(w.from)} – ${shortDay(w.to)} (${w.hours}h) claimed — not on the roster, check before approving`

/**
 * What the person filing might need to claim.
 *
 * Both halves come off one read of the calendar: the cases they may have been
 * called in to, and the weekends the roster says they were on call.
 *
 * The suggestions used to be every timed entry outside 7am–6pm, shown to
 * whoever was looking. That offered "List Order" — a standing reminder for the
 * team leader to ring the hospitals, on the calendar every weekday and never a
 * case — as something to claim a callout for, and it offered everybody else's
 * cases to everybody. Both are now decided in src/clinicalPlan/callIn.js.
 */
async function handleCallIns(req, res, session) {
  const staff = requireTimesheetAccess(session)
  const period = resolvePeriod(req.query.periodStart)

  const { events, onCallEntries } = await periodEvents(period)

  // Only for people paid call-ins (Brent, 7 Nov 2026: "I am also attending
  // but I'm not on call and I don't get paid call-ins as a director"): somebody
  // not on timesheets, or without the call-in allowance among their pay items,
  // is neither offered one nor has one logged.
  const suggestions = paidCallIns(staff)
    ? callInsFor(events, staff, period.days, { onCallEntries })
    : []

  // Logged, not just offered (Brent, 7 Nov 2026: "the portal should auto log
  // call-ins … and prepopulate their timesheets"). A case out of hours on the
  // person's own on-call weekend, where they are on the booking or nobody is,
  // goes into their draft as one call-in on that day — once: the ids logged
  // are kept on the draft, so a call-in somebody takes back out stays out.
  // Never into a fortnight already filed, and only for people whose pay
  // items include the call-in allowance.
  const logged = req.actingAs ? [] : await logCallIns(staff, period, suggestions.filter(s => s.auto))

  // The roster, read rather than computed — see src/clinicalPlan/onCall.js.
  // Only for those paid it; filled from the roster, never typed (14 Nov 2026).
  const onCall = paidOnCall(staff.email) ? onCallHoursFor(onCallEntries, staff, period.days) : {}

  return res.status(200).json({
    suggestions,
    logged,
    onCall: {
      byDay: onCall,
      hours: onCallTotal(onCall),
      offered: Object.keys(onCall).length > 0
    },
    // What a long call-in earns on top of the allowance, so the screen does
    // not have to know the rule.
    coveredHours: COVERED_HOURS,
    period: { start: period.start, end: period.end }
  })
}

/** Whether this person is paid call-ins at all. */
export function paidCallIns(staff) {
  return Boolean(staff?.hasTimesheets) && paysCallIns(staff.email) && payItemsFor(staff.email).includes('call_in')
}

export async function logCallIns(staff, period, auto) {
  if (!auto.length || !paidCallIns(staff)) return []
  const filed = (await getAllTimesheets(100))
    .find(r => r.email === staff.email && r.periodStart === period.start && r.status !== 'rejected')
  if (filed) return filed.status === 'submitted' ? addCallInsToSubmitted(staff, period, auto) : []
  const draft = await getTimesheetDraft(staff.email, period.start)
  const base = draft?.periodStart === period.start
    ? draft
    : { email: staff.email, staffName: staff.name, periodStart: period.start, periodEnd: period.end, entries: {} }
  const done = new Set(base.autoCallIns || [])
  const fresh = auto.filter(s => !done.has(s.id))
  if (!fresh.length) return []
  const row = { ...(base.entries?.call_in || {}) }
  for (const s of fresh) row[s.day] = (Number(row[s.day]) || 0) + 1
  await saveTimesheetDraft(staff.email, {
    ...base,
    entries: { ...(base.entries || {}), call_in: row },
    autoCallIns: [...done, ...fresh.map(s => s.id)],
    savedAt: new Date().toISOString()
  })
  return fresh.map(({ id, day, title, time }) => ({ id, day, title, time }))
}

/**
 * The submitted record with these call-ins added. Pure. Already-logged ids and
 * ones taken off are skipped; returns null when there is nothing new.
 */
export function withCallInsAdded(record, auto, at = new Date().toISOString()) {
  const done = new Set([...(record.autoCallIns || []), ...(record.offCallIns || [])])
  const fresh = (auto || []).filter(s => !done.has(s.id) && (record.days || []).includes(s.day))
  if (!fresh.length) return null
  const row = { ...(record.entries?.call_in || {}) }
  for (const c of fresh) row[c.day] = (Number(row[c.day]) || 0) + 1
  const totals = record.totals
    ? {
        ...record.totals,
        byCategory: { ...(record.totals.byCategory || {}), call_in: (Number(record.totals.byCategory?.call_in) || 0) + fresh.length },
        callouts: (Number(record.totals.callouts) || 0) + fresh.length
      }
    : record.totals
  const words = fresh.map(c => `${c.day.slice(8)}/${c.day.slice(5, 7)}`).join(', ')
  return {
    record: {
      ...record,
      entries: { ...(record.entries || {}), call_in: row },
      totals,
      autoCallIns: [...(record.autoCallIns || []), ...fresh.map(c => c.id)],
      callInsAdded: [...(record.callInsAdded || []), ...fresh.map(c => ({ id: c.id, day: c.day, title: c.title, at }))],
      warnings: [...(record.warnings || []), `Call-in added after submitting (${words}) — a case attended while on call`]
    },
    fresh
  }
}

/**
 * A call-in found after the timesheet went in but before it is approved
 * (Brent, 24 Dec 2026: "Make sure Aimee's time sheet reflects that case
 * yesterday as a call in"). Added to the submitted record, so approval sends
 * it to Xero with the rest; an approved timesheet is never changed here.
 */
async function addCallInsToSubmitted(staff, period, auto) {
  const record = await getTimesheet('submitted', staff.email, period.start)
  if (!record || record.status !== 'submitted') return []
  // Hours an admin corrected stand as they set them (Brent, 27 Dec 2026).
  if (record.editedByAdmin) return []
  const out = withCallInsAdded(record, auto)
  if (!out) return []
  await saveTimesheet('submitted', out.record)
  return out.fresh.map(({ id, day, title, time }) => ({ id, day, title, time, addedToSubmitted: true }))
}

/**
 * The draft or submitted timesheet without these logged call-ins. Pure. Only
 * ones the portal logged by itself — never one tapped on the case (kept in
 * callInsTappedBy) — and never on an approved timesheet. Returns null when
 * nothing comes off.
 */
export function withCallInsTakenBack(record, wrong, at = new Date().toISOString()) {
  const tapped = record.callInsTappedBy || {}
  const logged = new Set(record.autoCallIns || [])
  const gone = (wrong || []).filter(c => logged.has(c.id) && !tapped[c.id])
  if (!gone.length) return null
  const row = { ...(record.entries?.call_in || {}) }
  for (const c of gone) {
    row[c.day] = Math.max(0, (Number(row[c.day]) || 0) - 1)
    if (!row[c.day]) delete row[c.day]
  }
  const ids = new Set(gone.map(c => c.id))
  const next = {
    ...record,
    entries: { ...(record.entries || {}), call_in: row },
    autoCallIns: [...logged].filter(id => !ids.has(id)),
    callInsAdded: (record.callInsAdded || []).filter(c => !ids.has(c.id)),
    takenBackCallIns: [...(record.takenBackCallIns || []), ...gone.map(c => ({ ...c, at }))]
  }
  if (record.totals) {
    next.totals = {
      ...record.totals,
      byCategory: { ...(record.totals.byCategory || {}), call_in: Math.max(0, (Number(record.totals.byCategory?.call_in) || 0) - gone.length) },
      callouts: Math.max(0, (Number(record.totals.callouts) || 0) - gone.length)
    }
    const words = gone.map(c => `${c.day.slice(8)}/${c.day.slice(5, 7)}`).join(', ')
    next.warnings = [...(record.warnings || []), `Call-in taken off (${words}) — the case was after on call ended`]
  }
  return { record: next, gone }
}

async function takeBackCallIns(staff, period, wrong) {
  const filed = (await getAllTimesheets(100))
    .find(r => r.email === staff.email && r.periodStart === period.start && r.status !== 'rejected')
  if (filed) {
    if (filed.status !== 'submitted') return []
    const record = await getTimesheet('submitted', staff.email, period.start)
    if (!record || record.status !== 'submitted' || record.editedByAdmin) return []
    const out = withCallInsTakenBack(record, wrong)
    if (!out) return []
    await saveTimesheet('submitted', out.record)
    return out.gone
  }
  const draft = await getTimesheetDraft(staff.email, period.start)
  if (draft?.periodStart !== period.start) return []
  const out = withCallInsTakenBack(draft, wrong)
  if (!out) return []
  await saveTimesheetDraft(staff.email, { ...out.record, savedAt: new Date().toISOString() })
  return out.gone
}

/**
 * Every person paid call-ins, for these periods: the call-ins the calendar
 * says they are owed, logged on their draft (or their submitted timesheet).
 * Run hourly, so nobody has to open their timesheet for it. Never throws.
 */
export async function sweepCallIns(periods) {
  const out = {}
  for (const period of periods) {
    try {
      const { events, onCallEntries } = await periodEvents(period)
      for (const staff of STAFF.filter(s => paidCallIns(s))) {
        const auto = callInsFor(events, staff, period.days, { onCallEntries }).filter(s => s.auto)
        const logged = await logCallIns(staff, period, auto)
        if (logged.length) out[`${staff.firstName} ${period.start}`] = logged.map(l => l.day)
        const owed = new Set(auto.map(a => a.id))
        const wrong = christmasDaytimeCases(events, staff, period.days).filter(c => !owed.has(c.id))
        const back = wrong.length ? await takeBackCallIns(staff, period, wrong) : []
        if (back.length) out[`${staff.firstName} ${period.start} taken back`] = back.map(b => b.day)
      }
    } catch (err) {
      console.error('call-in sweep', period.start, err.message)
    }
  }
  return out
}

// ─── An after-hours call-in tapped on the case (Brent, 16 Nov 2026) ─────────
// "An after hours call in button next to the button where you tap your name as
// having attended a case … added to their timesheet as a call in if it tapped
// for the respective employee." Keyed by the booking's id — the same id the
// automatic logging uses (callInsFor), so a case is never a call-in twice.
// Off again takes the one call-in away and remembers it, so the automatic
// logging does not put it back.

/** Whether this case is a call-in on this person's draft. Pure. */
export function caseCallInOn(draft, id, periodStart) {
  if (!draft || draft.periodStart !== periodStart) return false
  return (draft.autoCallIns || []).includes(id) && !(draft.offCallIns || []).includes(id)
}

/** Turns one case's call-in on or off in a person's draft. */
export async function setCaseCallIn(staff, { id, day, on }, by) {
  if (!paidCallIns(staff)) throw Object.assign(new Error(`${staff.firstName || staff.name} is not paid call-ins`), { status: 400 })
  const period = periodFor(day)
  const filed = (await getAllTimesheets(100))
    .find(r => r.email === staff.email && r.periodStart === period.start && r.status !== 'rejected')
  if (filed) {
    // Submitted and still waiting: a call-in is added to it, once, as the
    // hourly logging does (Brent, 2 Jan 2027: make it fool proof).
    if (on && filed.status === 'submitted') {
      const record = await getTimesheet('submitted', staff.email, period.start)
      if ((record?.autoCallIns || []).includes(id) && !(record?.offCallIns || []).includes(id)) return { on: true }
      const added = await addCallInsToSubmitted(staff, period, [{ id, day, title: 'Case', time: '' }])
      if (added.length) return { on: true }
    }
    throw Object.assign(new Error(`${staff.firstName}'s timesheet for that fortnight is already ${filed.status === 'submitted' ? 'submitted' : 'approved'} — ask Erin to change the call-in there`), { status: 409 })
  }
  const draft = await getTimesheetDraft(staff.email, period.start)
  const base = draft?.periodStart === period.start
    ? draft
    : { email: staff.email, staffName: staff.name, periodStart: period.start, periodEnd: period.end, entries: {} }
  const was = caseCallInOn(base, id, period.start)
  if (Boolean(on) === was) return { on: was }
  const row = { ...(base.entries?.call_in || {}) }
  row[day] = Math.max(0, (Number(row[day]) || 0) + (on ? 1 : -1))
  if (!row[day]) delete row[day]
  const auto = new Set(base.autoCallIns || [])
  const off = new Set(base.offCallIns || [])
  if (on) { auto.add(id); off.delete(id) } else { off.add(id) }
  await saveTimesheetDraft(staff.email, {
    ...base,
    entries: { ...(base.entries || {}), call_in: row },
    autoCallIns: [...auto],
    offCallIns: [...off],
    callInsTappedBy: { ...(base.callInsTappedBy || {}), [id]: by },
    savedAt: new Date().toISOString()
  })
  return { on: Boolean(on) }
}

/** GET: who on the roster is paid call-ins, and whether this case is one for each. POST: set one. */
async function handleCaseCallIn(req, res, session) {
  const body = req.method === 'POST' ? (req.body || {}) : req.query
  const id = String(body.id || '').trim()
  const day = String(body.day || '').trim()
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ error: 'The case and its day are needed' })
  const paid = STAFF.filter(s => paidCallIns(s))
  // Who is on call when the case starts (Brent, 2 Jan 2027). With someone on
  // call, there is no after-hours call-in button: the on-call person's
  // call-in is logged when they are ticked as attended, and nobody else's is.
  const onCall = await onCallForCase(id, day)
  if (req.method === 'POST') {
    const who = paid.find(s => s.firstName === String(body.firstName || '').trim() || s.email === body.email)
    if (!who) return res.status(400).json({ error: 'Not someone who is paid call-ins' })
    if (onCall?.length && !onCall.includes(who.firstName)) {
      return res.status(409).json({ error: `${onCall.join(' and ')} ${onCall.length > 1 ? 'were' : 'was'} on call for this case — ${who.firstName} is not logged a call-in for it` })
    }
    const me = getStaffByEmail(session.email)
    try {
      return res.status(200).json(await setCaseCallIn(who, { id, day, on: Boolean(body.on) }, me?.firstName || session.email))
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message })
    }
  }
  const period = periodFor(day)
  const all = await getAllTimesheets(100)
  const people = await Promise.all(paid.map(async s => ({
    firstName: s.firstName, on: await callInOnFor(s, id, period, all)
  })))
  return res.status(200).json({ people, onCall })
}

/** Whether this case is a call-in on the person's draft, or on the timesheet they have filed. */
async function callInOnFor(staff, id, period, all) {
  const draft = await getTimesheetDraft(staff.email, period.start)
  if (caseCallInOn(draft, id, period.start)) return true
  const filed = (all || [])
    .find(r => r.email === staff.email && r.periodStart === period.start && r.status !== 'rejected')
  return Boolean(filed && (filed.autoCallIns || []).includes(id) && !(filed.offCallIns || []).includes(id))
}

/** First names of staff on call when this case starts, from the calendar; null if it cannot be read. */
async function onCallForCase(id, day) {
  try {
    const { events, onCallEntries } = await periodEvents(periodFor(day))
    const event = events.find(e => e.id === id)
    return onCallAt(onCallEntries, event?.start?.dateTime || null, day).map(p => p.firstName)
  } catch {
    return null
  }
}

// ─── The TOIL balance ────────────────────────────────────────────────────────
// Xero accrues nothing from a timesheet — "TOIL Accrued" is an earnings rate,
// which records hours and does not move a leave balance — so the balance has
// been kept by hand. The app already held both halves and never put them
// together: the TOIL on every timesheet it has filed, and every TOIL leave
// application it has sent to Xero.
//
// It does not write the answer back. A number worked out here and posted into
// payroll with nobody looking would be a poor way to find out it was wrong.
// What it does is end the arithmetic, and say whether Xero has kept pace.
/**
 * Annual, sick and TOIL balances, read from Xero.
 *
 * Asked for so Erin can see that somebody actually has the leave they are
 * applying for, which until now meant opening Xero in another tab beside the
 * application. The numbers come from payroll rather than being recomputed
 * here: Xero is what pays people, and a second opinion on a leave balance is
 * worse than none — it invites somebody to approve against the wrong one.
 *
 * `all=1` for an admin returns the team; everybody else gets their own, which
 * is also worth having. Somebody who can see they have 38 hours of annual
 * leave before they apply is somebody who does not apply for 50.
 */
async function handleBalances(req, res, session) {
  const staff = requireTimesheetAccess(session)
  const everyone = req.query.all === '1' && staff.isAdmin
  const who = everyone ? STAFF.filter(s => s.hasTimesheets) : [staff]

  let token
  let tenantId
  try {
    ;({ token, tenantId } = await getXeroToken())
  } catch {
    // Not connected, or the refresh failed. Said plainly rather than as seven
    // people with no leave — an empty balance beside an application reads as
    // "they have none", which is the opposite of "we could not check".
    return res.status(200).json({ connected: false, people: [] })
  }

  // One employee list for everybody and one person at a time — Xero allows
  // five calls at once, and the whole team in parallel was well over that.
  let employees = null
  try { employees = await listEmployees(token, tenantId) } catch { /* each falls back to its own lookup */ }
  const people = []
  for (const person of who) {
    try {
      const employee = await findStaffInXero(token, tenantId, person, employees)
      const balances = await leaveBalances(token, tenantId, employee.EmployeeID)
      // TOIL from every record and every TOIL line, the same figure the
      // timesheet and leave screens show — see toilInXero.
      const toil = await toilInXero(token, tenantId, person, employees).catch(() => null)
      if (balances && toil && toil.hours !== null) {
        balances.toil = { ...(balances.toil || { kind: 'toil', units: 'Hours' }),
          name: toil.parts.length === 1 ? toil.parts[0].name : 'TOIL',
          hours: toil.hours, parts: toil.parts }
      }
      people.push({ name: person.name, email: person.email, matched: true, balances })
    } catch {
      // One person's lookup failing must not take the other eight with it.
      people.push({ name: person.name, email: person.email, matched: false, balances: null })
    }
  }

  return res.status(200).json({ connected: true, people })
}

async function handleToil(req, res, session) {
  const staff = requireTimesheetAccess(session)
  // An admin can ask about the whole team; everybody else gets their own.
  const everyone = req.query.all === '1' && staff.isAdmin
  const who = everyone ? STAFF.filter(s => s.hasTimesheets) : [staff]

  const [timesheets, leave] = await Promise.all([
    getAllTimesheets(200),
    getAllApplications().catch(() => ({ approved: [], pending: [] }))
  ])

  // Xero once for the whole team — the token and the employee list — then one
  // person at a time. Asking about seven people at once was ~25 calls in
  // parallel against Xero's limit of five, and each one refused came back as
  // an error on that person's card.
  let xero = null
  let xeroDown = ''
  try {
    const { token, tenantId } = await getXeroToken()
    xero = { token, tenantId, employees: await listEmployees(token, tenantId) }
  } catch (err) {
    xeroDown = err.message || 'Xero could not be read'
  }

  const people = []
  for (const person of who) people.push(await (async () => {
    const opening = await getToilOpening(person.email).catch(() => null)
    const ours = toilBalanceFor({ timesheets, leave, email: person.email, opening })
    const ledger = toilLedgerFor({ timesheets, leave, email: person.email, opening })
    // Xero's is the number that pays people, so it is the one staff are shown.
    // Every TOIL line is read — Toni has one per role — and a failure to find
    // somebody is said, not swallowed: "none" for Mat was indistinguishable
    // from Xero saying he had none.
    let inXero = null
    let xeroParts = []
    let xeroError = ''
    let xeroNote = ''
    if (xero) {
      try {
        const found = await toilInXero(xero.token, xero.tenantId, person, xero.employees)
        inXero = found.hours
        xeroParts = found.parts
        // Not having TOIL set up in Xero is a fact about the person, not a
        // fault — most of the team never accrue any. Said quietly.
        if (found.hours === null) xeroNote = found.error
      } catch (err) {
        xeroError = plainXeroError(err, person)
      }
    }
    return {
      name: person.name,
      email: person.email,
      ...ours,
      xero: inXero,
      xeroParts,
      xeroError,
      xeroNote,
      // What staff see as "in the bank": Xero's, where Xero answered, plus
      // nothing the app has not yet sent there. The app's own sum is the
      // check, shown to admins beside it.
      bank: inXero !== null ? inXero : ours.balance,
      bankSource: inXero !== null ? 'xero' : 'portal',
      check: compareWithXero(ours, inXero),
      ledger,
      openingNote: opening?.note || ''
    }
  })())

  return res.status(200).json({
    ok: true, people: everyone ? people : undefined, me: people[0],
    // Said once, at the top, when Xero itself could not be reached — not as
    // the same error on every card.
    xeroError: xeroDown ? plainXeroError(new Error(xeroDown)) : ''
  })
}

/** A Xero failure as a sentence an admin can act on, not Xero's raw words. */
function plainXeroError(err, person = null) {
  const text = String(err?.message || err || '')
  if (/not found in Xero/i.test(text)) {
    return `${person?.name || 'This person'} is not in Xero under that name — check the employee's name in Xero payroll.`
  }
  if (/429|rate limit|too many/i.test(text)) return 'Xero was busy — refresh the page in a minute.'
  if (/401|403|token|unauthori[sz]ed|forbidden|connect/i.test(text)) {
    return 'Xero needs reconnecting — Admin → Xero → Connect.'
  }
  return `Xero could not be read (${text.slice(0, 120)})`
}

/**
 * A staff member's Xero employee record, trying every name they go by.
 *
 * Mat is "Mat Usher" on the roster and may be "Matthew Usher" in Xero; the
 * roster's `aka` already lists that, so it is tried before giving up.
 */
async function findStaffInXero(token, tenantId, person, employees = null) {
  const names = [person.name, ...(person.aka || []).filter(n => /\s/.test(n))]
  let lastError = null
  for (const name of names) {
    try {
      const found = employees
        ? matchEmployee(employees, name)
        : await findEmployee(token, tenantId, name)
      if (found) return found
    } catch (err) {
      lastError = err
    }
  }
  throw lastError || new Error(`${person.name} was not found in Xero`)
}

/**
 * Everything Xero holds as TOIL for one staff member, added up.
 *
 * Two ways a person's TOIL can be split, and both are read: several TOIL leave
 * types on one employee record, or — where payroll keeps a second role as a
 * second employee — several records under the same name. Toni has 12h for her
 * admin role and 13.5h for her science role; showing either alone is wrong.
 *
 * @returns {{hours: number|null, parts: Array<{name, hours}>, error: string}}
 */
export async function toilInXero(token, tenantId, person, employees = null) {
  const primary = await findStaffInXero(token, tenantId, person, employees)
  const fullName = e => `${e.FirstName || ''} ${e.LastName || ''}`.trim().toLowerCase()
  let records = [primary]
  try {
    const everyone = employees || await listEmployees(token, tenantId)
    records = [primary, ...everyone.filter(e =>
      e.EmployeeID !== primary.EmployeeID && fullName(e) === fullName(primary))]
  } catch {
    // The primary record alone is still a correct answer for most people.
  }
  const parts = []
  const seen = []
  for (const record of records) {
    const balances = await leaveBalances(token, tenantId, record.EmployeeID)
    for (const part of balances?.toil?.parts || []) parts.push(part)
    for (const line of balances?.all || []) seen.push(line.name)
  }
  const counted = parts.filter(p => p.hours !== null)
  const hours = counted.length
    ? Math.round(counted.reduce((sum, p) => sum + p.hours, 0) * 100) / 100
    : null
  const error = hours !== null ? ''
    : `Xero has no TOIL balance for ${person.name}`
      + (seen.length ? ` (it has: ${[...new Set(seen)].join(', ')})` : '')
  return { hours, parts, error }
}

/**
 * Sets the portal's TOIL history to agree with Xero, today. Admin only.
 *
 * "We need to make sure these are accurate and talking to each other." The
 * portal's own balance starts from what it has seen — approved timesheets and
 * TOIL leave since it began — so anything earlier was missing, which is why it
 * showed nothing for Mat. This sets the opening balance to whatever makes the
 * portal's total equal Xero's now, with a note saying so; from then on the
 * two move together and any difference is a real one.
 */
async function handleToilMatch(req, res) {
  const admin = await requireAdmin(req, res)
  if (!admin) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const person = STAFF.find(s => s.email === req.body?.email && s.hasTimesheets)
  if (!person) return res.status(400).json({ error: 'Not somebody on timesheets' })
  const { token, tenantId } = await getXeroToken()
  const found = await toilInXero(token, tenantId, person)
  const xero = found.hours
  if (xero === null) {
    return res.status(400).json({ error: found.error || 'Xero has no TOIL balance for this person to match' })
  }
  const [timesheets, leave] = await Promise.all([
    getAllTimesheets(200), getAllApplications().catch(() => ({ approved: [], pending: [] }))
  ])
  const without = toilBalanceFor({ timesheets, leave, email: person.email, opening: 0 })
  const hours = Math.round((xero - without.balance) * 100) / 100
  const today = new Date().toISOString().slice(0, 10)
  const opening = {
    hours,
    note: `Matched to Xero (${xero}h${found.parts.length > 1
      ? ` — ${found.parts.map(p => `${p.name} ${p.hours}h`).join(', ')}` : ''}) on ${today}`,
    asAt: today,
    by: admin.name || admin.email,
    at: new Date().toISOString()
  }
  await setToilOpening(person.email, opening)
  return res.status(200).json({ ok: true, opening, xero })
}

/**
 * Sets somebody's TOIL opening balance. Admin only.
 *
 * "Allow an opening balance per person (e.g. from Xero) with a note." The
 * hours the app could not have seen — accrued before it kept the balance —
 * and where the number came from, so the ledger's first line explains itself.
 */
async function handleToilOpening(req, res) {
  const admin = await requireAdmin(req, res)
  if (!admin) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { email, hours, note, asAt } = req.body || {}
  const person = STAFF.find(s => s.email === email && s.hasTimesheets)
  if (!person) return res.status(400).json({ error: 'Not somebody on timesheets' })
  const value = Number(hours)
  if (!Number.isFinite(value) || Math.abs(value) > 500) {
    return res.status(400).json({ error: 'Hours must be a number' })
  }
  const opening = {
    hours: Math.round(value * 100) / 100,
    note: String(note || '').trim().slice(0, 200),
    asAt: /^\d{4}-\d{2}-\d{2}$/.test(String(asAt || '')) ? asAt : '',
    by: admin.name || admin.email,
    at: new Date().toISOString()
  }
  await setToilOpening(person.email, opening)
  return res.status(200).json({ ok: true, opening })
}

/**
 * Approved leave on the days of a pay period, for the person filing it.
 *
 * So the timesheet can show it, and the standard week can leave those hours
 * out rather than claim them twice — once as leave, once as ordinary time.
 */
async function handleLeaveDays(req, res, session) {
  const staff = requireTimesheetAccess(session)
  const start = String(req.query.periodStart || '')
  if (!isValidPeriodStart(start)) return res.status(400).json({ error: 'periodStart is not a period start' })
  // An admin may look at someone else's (Erin, checking a timesheet).
  const who = req.query.email && staff.isAdmin ? getStaffByEmail(String(req.query.email)) : staff
  if (!who) return res.status(404).json({ error: 'No such person' })
  const period = periodFor(start)
  const leave = await getAllApplications().catch(() => ({ approved: [] }))
  const periodLeave = await leaveFor(who, period, leave)
  let toil = null
  if (earnsToil(who.email)) {
    const room = await toilRoom(who, { except: start })
    toil = { balance: room.balance, claimed: room.claimed, source: room.source,
      available: room.balance === null ? null : Math.round((room.balance - room.claimed) * 100) / 100 }
  }
  let special = null
  if (specialLeaveTypeFor(who.email)) {
    const room = await specialRoom(who, { except: start })
    special = { ...room, available: room.balance === null ? null : Math.round((room.balance - room.claimed) * 100) / 100 }
  }
  return res.status(200).json({
    days: leaveOnDays({ leave, email: who.email, days: period.days }),
    leave: periodLeave,
    earnsToil: earnsToil(who.email),
    toil,
    special
  })
}

// ─── Leave and TOIL taken on the timesheet (Brent, 12 Nov 2026) ──────────────
// See src/timesheetLeave.js for the rules.

/** This person's leave over a fortnight: the portal's and Xero's own. */
async function leaveFor(person, period, leaveIn = null) {
  const leave = leaveIn || await getAllApplications().catch(() => ({ approved: [], pending: [] }))
  let xero = []
  let xeroError = ''
  let xeroRead = false
  try {
    const { token, tenantId } = await getXeroToken()
    const employee = await findStaffInXero(token, tenantId, person)
    xero = await overlappingXeroLeave(token, tenantId, employee.EmployeeID, period.start, period.end)
    // The leave type's name, so "Personal/Carer's Leave" reads as personal leave
    // whatever the application's title says.
    const types = await listLeaveTypes(token, tenantId).catch(() => [])
    const nameOf = new Map(types.map(t => [t.LeaveTypeID, t.Name]))
    // The list needs payroll.settings; without it Toni's personal leave came
    // back unnamed and showed as plain "Leave" beside the same hours as
    // "Personal leave" (14 Nov 2026). The person's own balances name every
    // type they hold, and the two known ids are a last resort.
    if (!nameOf.size) {
      const emp = await getEmployee(token, tenantId, employee.EmployeeID).catch(() => null)
      for (const l of emp?.LeaveBalances || []) if (l.LeaveTypeID) nameOf.set(l.LeaveTypeID, l.LeaveName || '')
    }
    if (!nameOf.has(FALLBACK_LEAVE_TYPE_IDS.ANNUAL_LEAVE)) nameOf.set(FALLBACK_LEAVE_TYPE_IDS.ANNUAL_LEAVE, 'Annual Leave')
    if (!nameOf.has(FALLBACK_LEAVE_TYPE_IDS.SICK)) nameOf.set(FALLBACK_LEAVE_TYPE_IDS.SICK, 'Personal Leave')
    xero = xero.map(x => ({ ...x, typeName: nameOf.get(x.leaveTypeId) || '' }))
    xeroRead = true
    // Leave cancelled in the portal that Xero still holds is taken out of Xero
    // here, so nobody has to delete it there (Brent, 12 Dec 2026). One that
    // Xero refuses stays in the list and leaveForPeriod notes it.
    for (const { record, xeroId } of cancelledStillInXero({ leave, xero, email: person.email })) {
      try {
        await takeCancelledOutOfXero(record, { xeroId, auth: { token, tenantId } })
        xero = xero.filter(x => x.id !== xeroId)
      } catch { /* left for the note and Admin → Leave */ }
    }
  } catch (err) {
    xeroError = `Xero could not be read, so this shows the portal's own leave records (${err.message})`
  }
  return { ...leaveForPeriod({ leave, xero, xeroRead, email: person.email, days: period.days }), xeroError }
}

const hobartToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())

/**
 * How much TOIL this person can take: Xero's balance (the portal's where Xero
 * cannot say), less TOIL taken on their timesheets awaiting approval, and on
 * ones approved in the last fortnight — Xero's balance only moves when the
 * pay run is processed, so those hours are spoken for but not yet off it.
 */
async function toilRoom(person, { except = '' } = {}) {
  const [timesheets, leave] = await Promise.all([
    getAllTimesheets(200), getAllApplications().catch(() => ({ approved: [], pending: [] }))
  ])
  const mine = timesheets.filter(t => String(t.email).toLowerCase() === person.email.toLowerCase() && t.periodStart !== except)
  const cutoff = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10)
  let balance = null
  let source = 'xero'
  try {
    const { token, tenantId } = await getXeroToken()
    balance = (await toilInXero(token, tenantId, person)).hours
  } catch { /* falls back below */ }
  const portalTaken = t => totalOf(t.toilTaken)
  let claimed = mine.filter(t => t.status === 'submitted').reduce((s, t) => s + portalTaken(t), 0)
  if (balance === null) {
    source = 'portal'
    const opening = await getToilOpening(person.email).catch(() => null)
    balance = toilBalanceFor({ timesheets, leave, email: person.email, opening }).balance
  } else {
    claimed += mine.filter(t => t.status === 'approved' && String(t.periodEnd) >= cutoff).reduce((s, t) => s + portalTaken(t), 0)
  }
  return { balance, claimed: Math.round(claimed * 100) / 100, source }
}

/**
 * How much special leave this person can take: the balance of their own Xero
 * leave type, less what is on timesheets awaiting approval or approved in the
 * last fortnight, as toilRoom. Null when Xero cannot say — then none is taken.
 */
async function specialRoom(person, { except = '' } = {}) {
  const wanted = specialLeaveTypeFor(person.email)
  const plain = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim()
  let balance = null
  try {
    const { token, tenantId } = await getXeroToken()
    const employee = await findStaffInXero(token, tenantId, person)
    const held = await leaveBalances(token, tenantId, employee.EmployeeID)
    balance = (held?.all || []).find(b => plain(b.name) === plain(wanted))?.hours ?? null
  } catch { /* unknown: refused by specialTakenCheck */ }
  const cutoff = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10)
  const claimed = (await getAllTimesheets(200))
    .filter(t => String(t.email).toLowerCase() === person.email.toLowerCase() && t.periodStart !== except)
    .filter(t => t.status === 'submitted' || (t.status === 'approved' && String(t.periodEnd) >= cutoff))
    .reduce((s, t) => s + totalOf(t.specialTaken), 0)
  return { balance, claimed: Math.round(claimed * 100) / 100 }
}

/** Future TOIL days on the leave calendar, kept in step with the timesheet. */
async function toilOnCalendar(person, period, toilTaken) {
  const key = `toilcal:${person.email}:${period.start}`
  let existing = {}
  try { existing = JSON.parse(await redis('get', key) || '{}') || {} } catch { existing = {} }
  const today = hobartToday()
  const want = futureDays(toilTaken, today)
  if (!Object.keys(want).length && !Object.keys(existing).some(d => d >= today)) return { errors: [] }
  try {
    const { entries, errors } = await syncToilCalendar({ name: person.name, want, existing, today })
    await redisSetBody(key, JSON.stringify(entries))
    return { errors }
  } catch (err) {
    return { errors: [`The leave calendar could not be updated (${err.message})`] }
  }
}

/**
 * TOIL taken on an approved timesheet, sent to Xero as TOIL leave — one
 * application per run of consecutive days — and kept in the portal's leave
 * store (source 'timesheet') so the TOIL balance and ledger count it. Each run
 * is done once: what Xero already accepted is remembered on the record.
 */
const sendToilTaken = (record, staff) => sendTaken(record, staff, {
  taken: record.toilTaken, sent: record.toilLeave, leaveType: 'TOIL', word: 'TOIL',
  // Toni's TOIL is two balances in Xero (15 Nov 2026); taken from admin.
  leaveTypeName: staff.toilLeaveType || undefined
})

/** Special leave the same way, as the person's own Xero leave type (28 Dec 2026). */
const sendSpecialTaken = (record, staff) => sendTaken(record, staff, {
  taken: record.specialTaken, sent: record.specialLeave, leaveType: 'SPECIAL', word: 'Special leave',
  leaveTypeName: specialLeaveTypeFor(staff.email) || undefined
})

async function sendTaken(record, staff, { taken, sent, leaveType, leaveTypeName, word }) {
  const done = { ...(sent?.done || {}) }
  const errors = []
  for (const run of runsOf(taken)) {
    const key = run[0].date
    if (done[key]) continue
    try {
      const result = await submitToXero({
        name: staff.name, startDate: run[0].date, endDate: run[run.length - 1].date, leaveType,
        leaveTypeName,
        reason: `${word} taken on the timesheet for ${record.periodStart} to ${record.periodEnd}`,
        hours: run
      })
      const id = `ts-${staff.email.split('@')[0]}-${key}-${Math.random().toString(36).slice(2, 7)}`
      const application = {
        id, email: staff.email, name: staff.name, division: staff.division, leaveType,
        startDate: run[0].date, endDate: run[run.length - 1].date, hours: run,
        totalHours: Math.round(run.reduce((s, d) => s + d.hours, 0) * 100) / 100,
        reason: `${word} taken on timesheet ${record.periodStart}`, status: 'approved', source: 'timesheet',
        xero: { ok: true, id: result?.leaveApplicationID || null, at: new Date().toISOString() },
        createdAt: new Date().toISOString()
      }
      await redisSetBody(`leave:${id}`, JSON.stringify(application))
      await redis('lpush', 'leave:approved', id)
      done[key] = { xeroId: result?.leaveApplicationID || null, leaveId: id, hours: application.totalHours }
    } catch (err) {
      errors.push(`${key}: ${err.message}`)
    }
  }
  return { ok: errors.length === 0, done, error: errors.join(' · ') || undefined, at: new Date().toISOString() }
}

/** Admin: try again to send TOIL taken that Xero refused at approval. */
async function handleToilRetry(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart } = req.body || {}
  const record = await getTimesheet('submitted', email, periodStart)
  if (!record || record.status !== 'approved') return res.status(404).json({ error: 'No approved timesheet to send TOIL for' })
  const staff = getStaffByEmail(email)
  const next = { ...record }
  if (totalOf(record.toilTaken) > 0) next.toilLeave = await sendToilTaken(record, staff)
  if (totalOf(record.specialTaken) > 0) next.specialLeave = await sendSpecialTaken(record, staff)
  await saveTimesheet('submitted', next)
  await saveTimesheet('approved', next)
  return res.status(200).json({ record: next })
}

// ─── list / decide: admin ──────────────────────────────────

async function handleList(req, res) {
  const admin = await requireAdmin(req, res)
  if (!admin) return

  await applyTimesheetFixes()
  const all = await getAllTimesheets(100)
  await recheckOldBalanceChecks(all)
  const byStatus = { submitted: [], approved: [], rejected: [], cleared: [] }
  for (const r of all) (byStatus[r.status] ||= []).push(r)

  const period = currentPeriod()
  const expected = STAFF.filter(s => s.hasTimesheets)
  const submittedThisPeriod = new Set(all.filter(r => r.periodStart === period.start).map(r => r.email))

  return res.status(200).json({
    ...byStatus,
    currentPeriod: { start: period.start, end: period.end },
    outstanding: expected
      .filter(s => !submittedThisPeriod.has(s.email))
      .map(s => ({ name: s.name, email: s.email }))
  })
}

/**
 * A submitted timesheet with an admin's corrected hours. Pure. Each cell that
 * changed is a line in `adminEdits` and a warning, so the change is on the
 * record for whoever approves it.
 */
export function adminCorrected(record, entries, totals, admin, at = new Date().toISOString()) {
  const before = record.entries || {}
  const changes = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(entries)])) {
    for (const day of new Set([...Object.keys(before[key] || {}), ...Object.keys(entries[key] || {})])) {
      const was = Number(before[key]?.[day] || 0)
      const now = Number(entries[key]?.[day] || 0)
      if (was !== now) changes.push({ key, day, was, now })
    }
  }
  const label = k => (record.categories || []).find(c => c.key === k)?.label || k
  const who = admin.name || admin.email
  const words = changes.map(c => `${label(c.key)} ${c.day.slice(8)}/${c.day.slice(5, 7)}: ${c.was} → ${c.now}`).join('; ')
  return {
    ...record,
    entries,
    totals,
    editedByAdmin: true,
    adminEdits: [...(record.adminEdits || []), { by: admin.email, byName: who, at, changes }],
    warnings: [...(record.warnings || []), `Changed by ${who}: ${words}`]
  }
}

async function handleDecide(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return

  const { email, periodStart, decision, reason, entries, overtime } = req.body || {}
  if (!email || !periodStart) throw badRequest('email and periodStart are required')
  if (!['approve', 'reject', 'clear', 'save'].includes(decision)) throw badRequest('decision must be approve, reject, clear or save')

  const record = await getTimesheet('submitted', email, periodStart)
  if (!record) return res.status(404).json({ error: 'Timesheet not found' })
  if (record.status !== 'submitted') {
    return res.status(409).json({ error: `This timesheet has already been ${record.status}` })
  }

  // Clear (Brent, 23 Nov 2026: old timesheets "need clearing from the portal
  // memory"): taken off the approvals list as dealt with outside the portal.
  // Nothing is emailed and Xero is not touched; the record is kept, marked.
  if (decision === 'clear') {
    const cleared = {
      ...record, status: 'cleared', clearedReason: String(reason || '').trim() || 'Dealt with outside the portal',
      decidedBy: admin.email, decidedAt: new Date().toISOString()
    }
    await saveTimesheet('submitted', cleared)
    return res.status(200).json({ record: cleared })
  }

  if (decision === 'reject') {
    if (!String(reason || '').trim()) throw badRequest('A reason is required when returning a timesheet')
    const rejected = {
      ...record, status: 'rejected', rejectionReason: reason,
      decidedBy: admin.email, decidedAt: new Date().toISOString()
    }
    await saveTimesheet('submitted', rejected)
    let emailError = null
    try { await sendTimesheetDecisionEmail(rejected, 'rejected', reason) } catch (err) { emailError = err.message }
    return res.status(200).json({ record: rejected, emailError })
  }

  // An admin may correct hours before approving; re-validate whatever they send.
  const staff = getStaffByEmail(email)
  const rates = await fetchEarningsRates()
  const categories = categoriesForStaff(rates, email)

  // Save an admin's corrections without approving (Brent, 27 Dec 2026: "I
  // need to be able to tap timesheet cells and edit them myself"). The record
  // stays waiting; approval then sends it as corrected.
  if (decision === 'save') {
    if (!entries || typeof entries !== 'object') throw badRequest('entries are required to save changes')
    const cleanEntries = normaliseEntries(entries, categories, record.days)
    const check = validate(cleanEntries, categories, record.days)
    if (!check.ok) return res.status(400).json({ error: check.errors[0], errors: check.errors })
    if (JSON.stringify(cleanEntries) === JSON.stringify(record.entries || {})) return res.status(200).json({ record, unchanged: true })
    const saved = adminCorrected(record, cleanEntries, check.totals, admin)
    await saveTimesheet('submitted', saved)
    return res.status(200).json({ record: saved })
  }
  let finalEntries = entries
    ? splitCallOuts(normaliseEntries(entries, categories, record.days),
      { from: callOutFrom(email), hasCallOut: categories.some(c => c.key === 'call_out') }).entries
    : record.entries

  // Leave approved after the timesheet was submitted (Brent, 14 Dec 2026:
  // Mat's 6.6h TOIL for 11 Dec came after his timesheet, which had banked
  // 2.6h on 7.6h of leave). The hours over the fortnight are worked out again
  // from the leave as it now stands, so the banked TOIL is right — no
  // returning the timesheet, nothing left over. Not when Erin has edited the
  // hours or overtime was claimed: those are decided as they stand.
  // And always (Brent, 14 Dec 2026, item 3): for a 76h contract the Ordinary
  // Hours sent to Xero are never more than 76 less the leave and TOIL taken
  // as they stand at approval — the rest is TOIL Accrued. Hours Erin typed
  // are kept, only their excess moves.
  let recalc = null
  let toilTakenNow = record.toilTaken || {}
  let leaveNow = null
  if (!record.overtimeClaim && contractFor(email)?.overflowToToil) {
    let live = null
    try { live = await leaveFor(staff || { email, name: record.staffName }, periodFor(record.periodStart)) } catch { /* as submitted */ }
    const was = Math.round(Number(record.leave?.total || 0) * 100) / 100
    const now = live ? Math.round(Number(live.total || 0) * 100) / 100 : was
    if (live) {
      const advance = live.toil?.byDay || {}
      toilTakenNow = Object.fromEntries(Object.entries(toilTakenNow).filter(([d]) => !advance[d]))
    }
    const split = toilSplit({ entries: entries ? finalEntries : record.entries, moved: (entries || record.editedByAdmin) ? [] : (record.toilOverflow?.moved || []),
      categories, days: record.days, contract: contractFor(email), leaveHours: now + totalOf(toilTakenNow) + totalOf(record.specialTaken) })
    if (split && JSON.stringify(split.entries) !== JSON.stringify(finalEntries)) {
      finalEntries = split.entries
      if (live) leaveNow = live
      recalc = { leaveWas: was, leaveNow: now, bankedWas: record.toilOverflow?.excess || 0, bankedNow: split.banked,
        was: split.was, now: split.now,
        toilOverflow: split.moved.length ? { excess: split.banked, limit: split.limit, moved: split.moved } : null }
    }
  }

  // On call follows the calendar up to approval (Brent, 21 Dec 2026): a day
  // the person did not change themselves takes the roster as it is now, so a
  // swap or cover made after they submitted is paid as the calendar says.
  // Not when Erin has edited the hours — those are decided as they stand.
  let onCallNow = null
  if (!entries && !record.editedByAdmin && Array.isArray(record.onCallOwn) && paidOnCall(email) && !onCallAdHoc(email)) {
    try {
      const again = await withRosterOnCall(finalEntries, staff || { email, firstName: record.staffName }, periodFor(record.periodStart), periodEvents, { own: record.onCallOwn })
      if (!again.warning && JSON.stringify(again.entries.on_call || {}) !== JSON.stringify(finalEntries.on_call || {})) {
        onCallNow = { was: finalEntries.on_call || {}, now: again.entries.on_call || {} }
        finalEntries = again.entries
      }
    } catch { /* as submitted */ }
  }

  // Overtime claimed at double time must be decided (Brent, 14 Nov 2026):
  // paid as claimed, or banked as TOIL on the same days.
  const claimed = record.overtimeClaim?.status === 'pending' ? record.overtimeClaim : null
  if (claimed && !['approve', 'toil'].includes(overtime)) {
    return res.status(400).json({ error: `${record.staffName} claimed ${claimed.hours}h overtime at double time — approve it or bank it as TOIL.`, overtimeNeeded: true })
  }
  let overtimeClaim = record.overtimeClaim || null
  if (claimed) {
    if (overtime === 'toil') {
      const banked = overtimeToToil({ entries: finalEntries, categories, moved: claimed.moved, overtimeKey: claimed.key || 'overtime_double' })
      if (!banked.ok) return res.status(400).json({ error: `${record.staffName} has no TOIL pay item to bank the overtime in — check their pay items in Xero.` })
      finalEntries = banked.entries
    }
    overtimeClaim = { ...claimed, status: overtime === 'toil' ? 'banked' : 'approved', decidedBy: admin.email, decidedAt: new Date().toISOString() }
  }

  const check = validate(finalEntries, categories, record.days)
  if (!check.ok) return res.status(400).json({ error: check.errors[0], errors: check.errors })

  const edited = Boolean(record.editedByAdmin) || (entries ? JSON.stringify(finalEntries) !== JSON.stringify(record.entries) : false)
  const approvedRecord = {
    ...record,
    staffName: staff?.name || record.staffName,
    entries: finalEntries,
    totals: check.totals,
    overtimeClaim,
    ...(recalc ? {
      toilOverflow: recalc.toilOverflow,
      toilTaken: toilTakenNow,
      ...(leaveNow ? { leave: { rows: leaveNow.rows, toil: leaveNow.toil || null, byDay: leaveNow.byDay, pending: leaveNow.pending, total: leaveNow.total, notes: leaveNow.notes, source: leaveNow.source } } : {}),
      recalculated: { at: new Date().toISOString(), leaveWas: recalc.leaveWas, leaveNow: recalc.leaveNow, bankedWas: recalc.bankedWas, bankedNow: recalc.bankedNow, was: recalc.was, now: recalc.now },
      warnings: [...(record.warnings || []).filter(w => !/banked as TOIL$/.test(w)),
        `Worked out again at approval${Math.abs(recalc.leaveNow - recalc.leaveWas) >= 0.01 ? ` (leave changed after submitting: ${recalc.leaveWas}h → ${recalc.leaveNow}h)` : ''}: Ordinary ${recalc.was.ordinary}h → ${recalc.now.ordinary}h, TOIL Accrued ${recalc.was.toil}h → ${recalc.now.toil}h`]
    } : {}),
    ...(onCallNow ? { onCallAtApproval: onCallNow } : {}),
    status: 'approved',
    editedByAdmin: edited,
    decidedBy: admin.email,
    decidedAt: new Date().toISOString()
  }

  if (onCallNow) {
    const total = row => Object.values(row).reduce((n, h) => n + Number(h || 0), 0)
    approvedRecord.warnings = [...(approvedRecord.warnings || []),
      `On call updated from the calendar at approval: ${total(onCallNow.was)}h → ${total(onCallNow.now)}h`]
  }

  // TOIL taken is checked against the balance again — it may have moved since
  // the timesheet was submitted. Over it, the timesheet is not approved.
  const taking = totalOf(approvedRecord.toilTaken)
  if (taking > 0) {
    const room = await toilRoom(staff || { email, name: record.staffName }, { except: record.periodStart })
    const check = toilTakenCheck({ taken: taking, balance: room.balance, alreadyClaimed: room.claimed })
    if (!check.ok) {
      return res.status(400).json({ error: `${record.staffName}: ${check.error.replace(/^You have/, 'has')} Return the timesheet to have it corrected.` })
    }
  }

  const takingSpecial = totalOf(approvedRecord.specialTaken)
  if (takingSpecial > 0) {
    const room = await specialRoom(staff || { email, name: record.staffName }, { except: record.periodStart })
    const check = specialTakenCheck({ taken: takingSpecial, balance: room.balance, alreadyClaimed: room.claimed })
    if (!check.ok) {
      return res.status(400).json({ error: `${record.staffName}: ${check.error.replace(/^You have/, 'has')} Return the timesheet to have it corrected.` })
    }
  }

  // Push the approval to Xero before recording it, so an approved record always
  // means Xero agrees.
  const refusedAtSubmit = approvedRecord.xero?.refusedRateIds || []
  const xeroResult = await approveTimesheetInXero(approvedRecord, categories)
  approvedRecord.xero = { ...approvedRecord.xero, ...xeroResult }
  // A pay item refused at submit and taken now (a pay template put right
  // since) is said, so the submit's "add it in the pay run" is not followed.
  approvedRecord.warnings = shownWarnings(approvedRecord)
  // Compared by pay item, not rate id: "Call in" was replaced by a new rate
  // between Aimee's submit and approval (29 Nov 2026), so the old id was
  // "not refused now" although the new one was — and the note told Brent the
  // call-in was on the timesheet when it had gone to the payslip.
  const keyOfRate = id => categories.find(c => c.earningsRateID === id)?.key || (record.categories || []).find(c => c.earningsRateID === id)?.key || id
  const refusedNow = new Set((xeroResult.refusedRateIds || []).map(keyOfRate))
  if (xeroResult.skipped) for (const id of refusedAtSubmit) refusedNow.add(keyOfRate(id))
  const takenNow = refusedAtSubmit.filter(id => !refusedNow.has(keyOfRate(id)))
  if (takenNow.length) {
    const names = takenNow.map(id => categories.find(c => c.earningsRateID === id)?.xeroName || (record.categories || []).find(c => c.earningsRateID === id)?.label || 'A pay item')
    approvedRecord.warnings = [...(approvedRecord.warnings || []),
      `${names.join(', ')}: refused at submit, accepted by Xero on approval — already on the timesheet, do not add it in the pay run`]
  }

  // Then the TOIL taken, as TOIL leave in Xero. A failure does not undo the
  // approval: it is said on the timesheet with Try again.
  if (taking > 0) approvedRecord.toilLeave = await sendToilTaken(approvedRecord, staff || { email, name: record.staffName })

  if (takingSpecial > 0) approvedRecord.specialLeave = await sendSpecialTaken(approvedRecord, staff || { email, name: record.staffName })

  // Banked TOIL does not reach the Xero balance by itself — listed for Erin
  // to add as a leave accrual on the payslip (Claude in Chrome's audit).
  const accrue = toilToAccrue(finalEntries)
  // A draft pay run made before this approval will not include it.
  const draft = await draftPayRunFor(record.periodStart)
  if (draft) approvedRecord.payRunDraft = { ...draft, seenAt: new Date().toISOString() }
  // Pay items Xero's API would not take on the timesheet — "Call in" (29 Nov
  // 2026) — go onto the draft payslip as earnings lines, by themselves.
  const extras = payslipItems(approvedRecord, categories, xeroResult.refusedRateIds || [])
  if (extras.length) {
    approvedRecord.payslipExtras = { items: extras, done: false }
    if (draft && approvedRecord.xero?.employeeID) approvedRecord.payslipExtras = await postExtras(approvedRecord)
  }
  // Banked TOIL goes onto the draft payslip as a leave accrual (Brent,
  // 15 Nov 2026). No draft pay run yet: Admin → Timesheets offers it again.
  if (accrue.length) {
    approvedRecord.toilAccrual = { lines: accrue, done: false }
    if (draft && approvedRecord.xero?.employeeID) approvedRecord.toilAccrual = await postAccrual(approvedRecord)
  }

  await saveTimesheet('submitted', approvedRecord)
  await saveTimesheet('approved', approvedRecord)
  // Every timesheet of the fortnight approved: the portal makes the draft pay
  // run now (29 Nov 2026). Never stops the approval.
  if (!process.env.VITEST || process.env.PAYRUN === 'on') try { await advancePayRun(record.periodStart, { notify: sendPayRunEmail }) } catch (err) { console.error('pay run after approval:', err.message) }

  let emailError = null
  try { await sendTimesheetDecisionEmail(approvedRecord, 'approved') } catch (err) { emailError = err.message }

  return res.status(200).json({ record: approvedRecord, emailError })
}

/** Writes a record's banked TOIL onto its draft payslip. Never throws. */
async function postAccrual(record) {
  const acc = record.toilAccrual
  try {
    const result = await addToilToPayslip({ employeeID: record.xero?.employeeID, periodStart: record.periodStart, lines: acc.lines })
    return { ...acc, posted: result, done: result.status === 'added', error: null }
  } catch (err) {
    return { ...acc, error: err.message }
  }
}

async function postExtras(record) {
  const ex = record.payslipExtras
  try {
    const result = await addEarningsToPayslip({ employeeID: record.xero?.employeeID, periodStart: record.periodStart, items: ex.items })
    return { ...ex, posted: result, done: result.status === 'added' || result.status === 'already', error: null }
  } catch (err) {
    return { ...ex, error: err.message }
  }
}

/** Try again to put refused pay items on the payslip, or mark them added by hand. */
async function handlePayslipExtras(req, res, by) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart } = req.body || {}
  const record = await getTimesheet('approved', email, periodStart)
  if (!record?.payslipExtras) return res.status(404).json({ error: 'Nothing to add to the payslip on this timesheet' })
  let ex
  if (by === 'hand') ex = { ...record.payslipExtras, done: true, doneBy: admin.email, doneAt: new Date().toISOString() }
  else {
    if (!record.xero?.employeeID) return res.status(400).json({ error: 'This timesheet has no Xero employee — add it by hand' })
    ex = await postExtras(record)
  }
  const next = { ...record, payslipExtras: ex }
  await saveTimesheet('submitted', next)
  await saveTimesheet('approved', next)
  return res.status(200).json({ record: next })
}

/** TOIL taken on the timesheet, per Xero leave type, for the balance check. */
function takenByType(record) {
  const staff = getStaffByEmail(record.email)
  const taken = totalOf(record.toilTaken)
  return taken > 0 ? { [staff?.toilLeaveType || 'TOIL']: taken } : {}
}

/** Try again to put banked TOIL on the draft payslip (once the pay run is made). */
async function handleToilAccrualPost(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart } = req.body || {}
  const record = await getTimesheet('approved', email, periodStart)
  if (!record?.toilAccrual) return res.status(404).json({ error: 'No banked TOIL on this timesheet' })
  if (!record.xero?.employeeID) return res.status(400).json({ error: 'This timesheet has no Xero employee — add the accrual by hand' })
  const next = { ...record, toilAccrual: await postAccrual(record) }
  await saveTimesheet('submitted', next)
  await saveTimesheet('approved', next)
  return res.status(200).json({ record: next })
}

// ─── Leave changed after approval (Brent, 14 Dec 2026) ───────────────────────

/**
 * A balance check made the old way (a snapshot plus what was banked) is made
 * again the new way — the TOIL accrual on the posted payslip — once. Mat's
 * "Xero 0.96h, expected 6.96h" was the old way. Never throws.
 */
async function recheckOldBalanceChecks(all) {
  const old = (all || []).filter(r => r.status === 'approved' && r.toilAccrual?.balanceCheck?.status === 'mismatch'
    && !r.toilAccrual.balanceCheck.how && r.toilAccrual.posted?.payRunID && !r.toilAccrual.doneBy)
  for (const r of old.slice(0, 4)) {
    try {
      const posted = r.toilAccrual.posted
      const check = await checkToilBalance({ employeeID: r.xero.employeeID, payRunID: posted.payRunID, payslipID: posted.payslipID, lines: posted.lines || [], takenByType: takenByType(r) })
      if (check.status === 'not-posted') continue
      const next = { ...r, toilAccrual: { ...r.toilAccrual, balanceCheck: { ...check, was: r.toilAccrual.balanceCheck } } }
      await saveTimesheet('submitted', next); await saveTimesheet('approved', next)
      Object.assign(r, next)
    } catch (err) { console.error('toil recheck', err.message) }
  }
}

/** Leave changed after approval: settled by a person, with what was done. */
async function handleToilSettle(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart, note } = req.body || {}
  const record = await getTimesheet('approved', email, periodStart)
  if (!record) return res.status(404).json({ error: 'Timesheet not found' })
  const next = { ...record, leaveChangeSettled: { by: admin.name || admin.email, at: new Date().toISOString(), note: String(note || 'Left as paid').slice(0, 300) } }
  await saveTimesheet('submitted', next); await saveTimesheet('approved', next)
  return res.status(200).json({ record: next })
}

/**
 * Every approved timesheet since 1 Nov 2026 whose leave changed after it was
 * submitted, with the split it should have had. Reads only — Xero is not
 * changed (Brent: "List any you find; don't change Xero").
 */
async function handleToilAudit(req, res) {
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const from = String(req.query?.from || '2026-11-01')
  const all = await getAllTimesheets(200)
  const found = []
  const rates = await fetchEarningsRates()
  for (const r of all.filter(x => x.status === 'approved' && x.periodStart >= from && contractFor(x.email)?.overflowToToil)) {
    try {
      const staff = getStaffByEmail(r.email) || { email: r.email, name: r.staffName }
      const live = await leaveFor(staff, periodFor(r.periodStart))
      const was = Math.round(Number(r.leave?.total || 0) * 100) / 100
      const now = Math.round(Number(live.total || 0) * 100) / 100
      if (Math.abs(now - was) < 0.01) continue
      const advance = live.toil?.byDay || {}
      const typed = totalOf(Object.fromEntries(Object.entries(r.toilTaken || {}).filter(([d]) => !advance[d])))
      const categories = categoriesForStaff(rates, r.email)
      const split = r.overtimeClaim ? null : toilSplit({ entries: r.entries, moved: r.toilOverflow?.moved || [], categories, days: r.days, contract: contractFor(r.email), leaveHours: now + typed + totalOf(r.specialTaken) })
      found.push({ name: r.staffName, email: r.email, periodStart: r.periodStart, leaveWas: was, leaveNow: now,
        was: split?.was || null, should: split?.now || null, settled: r.leaveChangeSettled || null, overtimeClaim: Boolean(r.overtimeClaim) })
    } catch (err) {
      found.push({ name: r.staffName, email: r.email, periodStart: r.periodStart, error: err.message })
    }
  }
  return res.status(200).json({ from, found })
}

/** After the pay run is posted: is each TOIL balance what it should be? */
async function handleToilAccrualCheck(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart } = req.body || {}
  const record = await getTimesheet('approved', email, periodStart)
  const posted = record?.toilAccrual?.posted
  if (!posted?.payRunID) return res.status(404).json({ error: 'The TOIL was not put on a payslip by the portal' })
  let check
  try {
    check = await checkToilBalance({ employeeID: record.xero.employeeID, payRunID: posted.payRunID, payslipID: posted.payslipID, lines: posted.lines || [], takenByType: takenByType(record) })
  } catch (err) {
    return res.status(502).json({ error: err.message })
  }
  if (check.status === 'not-posted') return res.status(200).json({ record, check })
  const next = { ...record, toilAccrual: { ...record.toilAccrual, balanceCheck: check } }
  await saveTimesheet('submitted', next)
  await saveTimesheet('approved', next)
  return res.status(200).json({ record: next, check })
}

/** Erin has added the banked TOIL to the payslip in Xero. */
async function handleToilAccrued(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const admin = await requireAdmin(req, res)
  if (!admin) return
  const { email, periodStart } = req.body || {}
  const record = await getTimesheet('approved', email, periodStart)
  if (!record?.toilAccrual) return res.status(404).json({ error: 'No banked TOIL to mark' })
  const next = { ...record, toilAccrual: { ...record.toilAccrual, done: true, doneBy: admin.email, doneAt: new Date().toISOString() } }
  await saveTimesheet('submitted', next)
  await saveTimesheet('approved', next)
  return res.status(200).json({ record: next })
}

export { totals }
