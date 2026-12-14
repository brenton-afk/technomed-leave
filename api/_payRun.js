// ─── The draft pay run, made by the portal (Brent, 29 Nov 2026) ──────────────
// "Staff submit, Erin approves, draft pay run written and submitted from
// timesheet upload, Brent approves draft pay run and executes pays."
// Timesheets are due Monday 12pm, pay day is Tuesday.
//
// Once every timesheet of a fortnight is approved — or the deadline has passed
// and nothing is left waiting for Erin — the portal makes the DRAFT pay run in
// Xero (so every approved timesheet is in it: Xero only takes timesheets
// approved before the draft is made), writes banked TOIL and anything Xero
// would not take on a timesheet onto the payslips, and emails Brent. After he
// posts it, each banked TOIL balance is read back and he is emailed only if one
// does not match. Nothing is ever posted or paid by the portal.
//
// State per fortnight in Redis `payrun:{periodStart}`; the hourly cron and
// every approval call `advancePayRun`, which does the next step and stops.

import { redis } from './_redis.js'
import { getTimesheet, saveTimesheet, getAllTimesheets } from './_redis.js'
import { STAFF } from '../src/staffConfig.js'
import { applyTimesheetFixes } from './_timesheetFixes.js'
import { periodFor, periodDeadline, isPeriodClosed, addDays, FORTNIGHT_DAYS } from './_fortnight.js'
import { xeroCall, addToilToPayslip, addEarningsToPayslip, checkToilBalance, noDraftReason } from './_timesheetXero.js'

const KEY = start => `payrun:${start}`
const xeroDay = v => {
  const ms = /\/Date\((-?\d+)/.exec(String(v || ''))
  return ms ? new Date(Number(ms[1])).toISOString().slice(0, 10) : String(v || '').slice(0, 10)
}

/** Everybody who files a timesheet. */
export const expectedPeople = (staff = STAFF) => staff.filter(s => s.hasTimesheets).map(s => ({ email: s.email, name: s.name }))

/**
 * Whether a fortnight is ready for its pay run. Pure.
 * records: the 'submitted'-key record of each person (or null).
 */
export function readiness({ people, records, closed }) {
  const approved = []; const waiting = []; const missing = []
  people.forEach((p, i) => {
    const r = records[i]
    if (!r || r.status === 'rejected') missing.push(p.name)
    else if (r.status === 'approved' || r.status === 'cleared') approved.push(p.name)
    else waiting.push(p.name)
  })
  const ready = approved.length > 0 && waiting.length === 0 && (missing.length === 0 || closed)
  return { ready, approved, waiting, missing }
}

/** The fortnight a pay run is being made for now: the one most recently ended. */
export function payPeriodNow(todayStr) {
  return periodFor(addDays(periodFor(todayStr).start, -1))
}

async function readState(start) {
  try { return JSON.parse(await redis('get', KEY(start)) || 'null') } catch { return null }
}
async function writeState(start, state) {
  await redis('set', KEY(start), JSON.stringify({ ...state, updatedAt: new Date().toISOString() }), 'EX', String(60 * 60 * 24 * 60))
}

async function payRunFor(start) {
  const data = await xeroCall('GET', '/PayRuns')
  return (data.PayRuns || []).find(r => xeroDay(r.PayRunPeriodStartDate) === start && String(r.PayRunStatus).toUpperCase() !== 'DELETED') || null
}

async function makePayRun(start, employeeID) {
  const emp = await xeroCall('GET', `/Employees/${employeeID}`)
  const calendarID = (emp.Employees || [])[0]?.PayrollCalendarID
  if (!calendarID) throw new Error('Could not find the pay calendar in Xero')
  const made = await xeroCall('POST', '/PayRuns', [{ PayrollCalendarID: calendarID }])
  const run = (made.PayRuns || [])[0]
  if (!run?.PayRunID) throw new Error('Xero did not make the pay run')
  const madeFor = xeroDay(run.PayRunPeriodStartDate)
  if (madeFor !== start) {
    throw new Error(`Xero made the draft pay run for the period starting ${madeFor}, not ${start} — check it in Xero (Payroll → Pay runs)`)
  }
  return run
}

/** Banked TOIL and refused pay items onto the payslips. */
async function fillPayslips(start, people) {
  const done = []; const failed = []
  for (const p of people) {
    const r = await getTimesheet('submitted', p.email, start)
    if (!r || r.status !== 'approved' || !r.xero?.employeeID) continue
    let next = r; let changed = false
    if (r.toilAccrual && !r.toilAccrual.done) {
      try {
        const res = await addToilToPayslip({ employeeID: r.xero.employeeID, periodStart: start, lines: r.toilAccrual.lines })
        next = { ...next, toilAccrual: { ...next.toilAccrual, posted: res, done: res.status === 'added', error: null } }
        if (res.status !== 'added') failed.push(`${p.name}: TOIL ${res.status}`)
        else done.push(`${p.name}: TOIL`)
      } catch (err) { next = { ...next, toilAccrual: { ...next.toilAccrual, error: err.message } }; failed.push(`${p.name}: TOIL — ${err.message}`) }
      changed = true
    }
    if (r.payslipExtras && !r.payslipExtras.done) {
      try {
        const res = await addEarningsToPayslip({ employeeID: r.xero.employeeID, periodStart: start, items: r.payslipExtras.items })
        const ok = res.status === 'added' || res.status === 'already'
        next = { ...next, payslipExtras: { ...next.payslipExtras, posted: res, done: ok, error: null } }
        if (!ok) failed.push(`${p.name}: ${res.status}`); else done.push(`${p.name}: ${r.payslipExtras.items.map(i => i.name).join(', ')}`)
      } catch (err) { next = { ...next, payslipExtras: { ...next.payslipExtras, error: err.message } }; failed.push(`${p.name}: ${err.message}`) }
      changed = true
    }
    if (changed) { await saveTimesheet('submitted', next); await saveTimesheet('approved', next) }
  }
  return { done, failed }
}

/**
 * Carried forward (Brent, 14 Dec 2026: Mat's and Aimee's 18 Nov call-ins and
 * Ben's banked TOIL sat "for the wrong fortnight" at the top of the page —
 * that fortnight's pay run had been posted without them). Anything still
 * waiting from an earlier fortnight whose pay run Xero has POSTED goes on this
 * fortnight's draft payslip, on top of what is there. Claimed on the record
 * first (`carried`), so a failure part way never adds it twice: a claim left
 * at 'sending' is for a person to check, not to retry.
 */
export async function carryForward(start, people, { records } = {}) {
  if (!records) await applyTimesheetFixes()
  const emails = new Set(people.map(p => String(p.email).toLowerCase()))
  const oldest = addDays(start, -FORTNIGHT_DAYS * 3)
  const list = (records || await getAllTimesheets(200)).filter(r => r?.status === 'approved' && r.xero?.employeeID
    && r.periodStart < start && r.periodStart >= oldest && emails.has(String(r.email).toLowerCase()))
  const postedCache = new Map()
  const isPosted = async ps => {
    if (!postedCache.has(ps)) postedCache.set(ps, (await noDraftReason(ps)).status === 'posted')
    return postedCache.get(ps)
  }
  const done = []; const failed = []
  for (const r of list) {
    for (const kind of ['payslipExtras', 'toilAccrual']) {
      const x = r[kind]
      if (!x || x.done || x.carried) continue
      if (!(await isPosted(r.periodStart))) continue
      const at = new Date().toISOString()
      let rec = { ...r, [kind]: { ...x, carried: { to: start, at, status: 'sending' } } }
      await saveTimesheet('submitted', rec); await saveTimesheet('approved', rec)
      let carried
      try {
        const res = kind === 'payslipExtras'
          ? await addEarningsToPayslip({ employeeID: r.xero.employeeID, periodStart: start, items: x.items, add: true })
          : await addToilToPayslip({ employeeID: r.xero.employeeID, periodStart: start, lines: x.lines, add: true })
        const ok = res.status === 'added'
        carried = ok
          ? { ...x, carried: { to: start, at, status: 'added', payRunID: res.payRunID }, done: true, doneBy: 'portal (carried forward)', error: null }
          // Nothing written (no draft, not on it): the claim is let go to try again.
          : { ...x, carried: undefined, error: null }
        ;(ok ? done : failed).push(`${r.staffName}: ${kind === 'payslipExtras' ? 'call-ins' : 'TOIL'} from ${r.periodStart}${ok ? '' : ` — ${res.status}`}`)
      } catch (err) {
        carried = { ...x, carried: { to: start, at, status: 'check', error: err.message } }
        failed.push(`${r.staffName}: ${err.message}`)
      }
      rec = { ...r, [kind]: carried }
      r[kind] = carried
      await saveTimesheet('submitted', rec); await saveTimesheet('approved', rec)
    }
  }
  return { done, failed }
}

/** After the pay run is posted: every banked TOIL balance read back. */
async function checkBalances(start, people) {
  const mismatches = []
  for (const p of people) {
    const r = await getTimesheet('submitted', p.email, start)
    const posted = r?.toilAccrual?.posted
    if (!posted?.payRunID || r.toilAccrual.balanceCheck?.status === 'ok') continue
    const taken = Object.values(r.toilTaken || {}).reduce((s, v) => s + Number(v || 0), 0)
    const staff = STAFF.find(s => s.email === p.email)
    const check = await checkToilBalance({ employeeID: r.xero.employeeID, payRunID: posted.payRunID, lines: posted.lines || [],
      takenByType: taken > 0 ? { [staff?.toilLeaveType || 'TOIL']: taken } : {} })
    const next = { ...r, toilAccrual: { ...r.toilAccrual, balanceCheck: check } }
    await saveTimesheet('submitted', next); await saveTimesheet('approved', next)
    if (check.status === 'mismatch') mismatches.push(`${p.name}: ${check.mismatches.map(m => `${m.leaveType} Xero ${m.actual ?? 'none'}h, expected ${m.expected}h`).join('; ')}`)
  }
  return mismatches
}

/**
 * Takes the fortnight's pay run one step further: made → payslips filled →
 * Brent told → (after he posts) balances checked. Safe to call any number of
 * times; each step is done once. `notify` sends Brent's emails.
 */
export async function advancePayRun(periodStart, { now = Date.now(), notify = async () => {}, people = expectedPeople(), force = false } = {}) {
  const start = periodStart
  const state = (await readState(start)) || { step: 'waiting' }
  if (state.step === 'finished') return state

  if (state.step === 'waiting') {
    const records = await Promise.all(people.map(p => getTimesheet('submitted', p.email, start)))
    const r = readiness({ people, records, closed: isPeriodClosed(start, now) })
    if (!r.ready && !force) {
      const next = { ...state, step: 'waiting', ...r }
      if (JSON.stringify(next.waiting) !== JSON.stringify(state.waiting) || JSON.stringify(next.missing) !== JSON.stringify(state.missing)) await writeState(start, next)
      return next
    }
    const lock = await redis('set', `${KEY(start)}:lock`, '1', 'NX', 'EX', '120')
    if (lock !== 'OK') return { ...state, busy: true }
    try {
      let run = await payRunFor(start)
      if (!run) {
        const someone = records.find(x => x?.xero?.employeeID)
        if (!someone) throw new Error('No approved timesheet has a Xero employee')
        run = await makePayRun(start, someone.xero.employeeID)
      }
      Object.assign(state, { step: 'made', payRunID: run.PayRunID, status: run.PayRunStatus, missing: r.missing, approved: r.approved, madeAt: new Date().toISOString(), error: null })
      await writeState(start, state)
    } catch (err) {
      const next = { ...state, error: err.message, triedAt: new Date().toISOString() }
      await writeState(start, next)
      if (!state.errorSent) { await notify({ kind: 'error', start, error: err.message }); next.errorSent = true; await writeState(start, next) }
      return next
    } finally { await redis('del', `${KEY(start)}:lock`) }
  }

  if (state.step === 'made') {
    const filled = await fillPayslips(start, people)
    const carried = await carryForward(start, people).catch(err => ({ done: [], failed: [err.message] }))
    filled.done.push(...carried.done); filled.failed.push(...carried.failed)
    Object.assign(state, { step: 'told', filled })
    await notify({ kind: 'ready', start, end: addDays(start, FORTNIGHT_DAYS - 1), missing: state.missing || [], filled })
    await writeState(start, state)
    return state
  }

  if (state.step === 'told') {
    const runs = await xeroCall('GET', `/PayRuns/${state.payRunID}`)
    const status = String((runs.PayRuns || [])[0]?.PayRunStatus || '').toUpperCase()
    if (status === 'DRAFT') {
      // A late approval or a payslip that could not be written yet: try again.
      const again = await fillPayslips(start, people)
      const carried = await carryForward(start, people).catch(() => ({ done: [], failed: [] }))
      again.done.push(...carried.done)
      if (again.done.length) Object.assign(state, { filled: { done: [...(state.filled?.done || []), ...again.done], failed: again.failed } })
      await writeState(start, state)
      return state
    }
    if (status !== 'POSTED') return state
    const mismatches = await checkBalances(start, people)
    Object.assign(state, { step: 'finished', postedSeen: new Date().toISOString(), mismatches })
    if (mismatches.length) await notify({ kind: 'mismatch', start, mismatches })
    await writeState(start, state)
    return state
  }
  return state
}

export { periodDeadline }
