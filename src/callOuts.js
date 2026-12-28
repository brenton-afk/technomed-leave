// ─── The $450 call-out (2027 contracts; Brent, 28 Dec 2026) ───────────────────
// Ben's, Aimee's and Mat's 2027 contracts pay $450 a call-out (covering up to
// five hours; past five is double time, typed on Overtime — Double that day)
// from the contract's start: Mat 1 Jan 2027, Ben and Aimee 8 Jan 2027. April's
// stays $250. Xero has the two as separate earnings rates — "Call in" ($250)
// and "Call-out ($450)" — so a call-in tapped on a day from the person's
// `callOutFrom` is moved to the $450 line when the timesheet is submitted.
// Nobody chooses: the call-in row is tapped exactly as before. Pure.

import { STAFF } from './staffConfig.js'

/** The first day someone's call-outs are paid at $450, "YYYY-MM-DD", or null. */
export function callOutFrom(email) {
  const row = STAFF.find(s => s.email === String(email || '').toLowerCase())
  return row?.callOutFrom || null
}

/**
 * Call-ins on days from `from` moved onto the call-out line.
 *
 * When the person has no call-out pay item (`hasCallOut` false — the Xero rate
 * not made yet) nothing moves, and `missing` lists the days that should have
 * been $450, so the pay run can be put right rather than quietly underpaid.
 */
export function splitCallOuts(entries, { from, hasCallOut = true } = {}) {
  const calls = entries?.call_in || {}
  const days = Object.keys(calls).filter(d => from && d >= from && Number(calls[d]) > 0).sort()
  if (!days.length) return { entries, moved: [], missing: [] }
  if (!hasCallOut) return { entries, moved: [], missing: days.map(day => ({ day, count: Number(calls[day]) })) }
  const callIn = { ...calls }
  const callOut = { ...(entries.call_out || {}) }
  const moved = []
  for (const day of days) {
    const count = Number(callIn[day])
    callOut[day] = Number(callOut[day] || 0) + count
    delete callIn[day]
    moved.push({ day, count })
  }
  const next = { ...entries, call_out: callOut }
  if (Object.keys(callIn).length) next.call_in = callIn
  else delete next.call_in
  return { entries: next, moved, missing: [] }
}
