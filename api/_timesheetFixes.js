import { redis, getTimesheet, saveTimesheet } from './_redis.js'

// ─── One-off timesheet corrections, applied once each ────────────────────────
// Brent, 14 Dec 2026: "There should be no call in for that fortnight so please
// remove any reference to that" — Mat's and Aimee's call-in on Wed 18 Nov
// (16–29 Nov) sat waiting to reach a payslip, and the carry-forward would have
// put it on the next pay run. Taken off the timesheet and the payslip list,
// with who and why kept on the record.

export const TIMESHEET_FIXES = [
  {
    id: 'no-callins-2026-11-16',
    periodStart: '2026-11-16',
    people: ['mat@technomed.com.au', 'aimee@technomed.com.au'],
    removeCallIns: true,
    by: 'Brent',
    reason: 'No call-in for that fortnight (Brent, 14 Dec 2026)'
  }
]

const r2 = n => Math.round((Number(n) || 0) * 100) / 100

/** The record without its call-ins. Pure. */
export function withoutCallIns(record, fix, at = new Date().toISOString()) {
  const calls = record.entries?.call_in
  const had = calls ? Object.values(calls).reduce((s, v) => s + Number(v || 0), 0) : 0
  const entries = { ...(record.entries || {}) }
  delete entries.call_in
  const byCategory = { ...(record.totals?.byCategory || {}) }
  delete byCategory.call_in
  const totals = record.totals ? { ...record.totals, byCategory, callouts: r2(Math.max(0, (record.totals.callouts || 0) - had)) } : record.totals
  const extras = record.payslipExtras
  const items = (extras?.items || []).filter(i => !/call/i.test(i.name || ''))
  const payslipExtras = !extras ? extras
    : items.length ? { ...extras, items }
      : { ...extras, items: [], done: true, doneBy: `${fix.by} (removed)`, doneAt: at, carried: undefined }
  return {
    ...record, entries, totals, payslipExtras,
    removedCallIns: { was: calls || null, by: fix.by, at, reason: fix.reason }
  }
}

/** Runs every correction not yet run. Never throws. */
export async function applyTimesheetFixes() {
  if (process.env.VITEST && process.env.TIMESHEET_FIXES !== 'on') return []
  const done = []
  for (const fix of TIMESHEET_FIXES) {
    try {
      const claim = await redis('set', `timesheet:fixes:${fix.id}`, new Date().toISOString(), 'NX')
      if (claim !== 'OK') continue
      for (const email of fix.people) {
        for (const status of ['approved', 'submitted']) {
          const rec = await getTimesheet(status, email, fix.periodStart)
          if (!rec || rec.removedCallIns) continue
          if (fix.removeCallIns) await saveTimesheet(status, withoutCallIns(rec, fix))
        }
      }
      done.push(fix.id)
    } catch (err) {
      console.error('timesheet fix', fix.id, err.message)
    }
  }
  return done
}
