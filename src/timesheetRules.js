import { STAFF } from './staffConfig.js'

// ─── Hours over the contract become TOIL ─────────────────────────────────────
// "Can you allow staff to just enter the hours they worked? For Erin she is
// contracted 24 hours per week. For Aimee, Ben and Mat they are full time at
// 76 hours so anything over this should automatically accrue as TOIL unless
// they enter it as Overtime (double time)." — Brent, 2 Nov 2026
//
// So there is no per-day limit at all: a 9-hour day is a 9-hour day, and an
// 8-hour day is Erin's normal one. What is checked is the fortnight, and only
// for the people on a full-time contract with overflow to TOIL.
//
// Shared by the screen and the server so the split a person sees before they
// submit is the split that goes to Xero. The server applies it again on
// submit; it is idempotent, because once moved the ordinary hours are at the
// limit and there is nothing more to move.

const staffRow = email => STAFF.find(s => s.email.toLowerCase() === String(email || '').toLowerCase())

/**
 * The contract on someone's roster row, or null. Anyone who earns TOIL and has
 * no written contract gets one from their work pattern (Brent, 14 Nov 2026:
 * staff hours are variable — the fortnight is checked, not the day): Toni's
 * 5.5 × 3 days is a 33-hour fortnight.
 */
export function contractFor(email) {
  const row = staffRow(email)
  if (!row) return null
  if (row.contract) return row.contract
  if (!row.earnsToil) return null
  const hours = patternFortnight(row.workPattern)
  return hours ? { fortnightHours: hours, overflowToToil: true } : null
}

function patternFortnight(pattern) {
  if (pattern?.kind === 'fixed') return round2(2 * (pattern.days || []).reduce((s, h) => s + Number(h || 0), 0))
  if (pattern?.kind === 'flexible') return round2(2 * Number(pattern.weeklyHours || 0))
  return 0
}

/** The hours someone is expected on a day, from their pattern; 7.6 a weekday otherwise. */
export function expectedOnDay(email, date) {
  const pattern = staffRow(email)?.workPattern
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
  if (pattern?.kind === 'fixed') return Number(pattern.days?.[dow] || 0)
  const weekday = dow < 5
  if (pattern?.kind === 'flexible') return weekday ? round2(Number(pattern.weeklyHours || 0) / 5) : 0
  return weekday ? 7.6 : 0
}

/**
 * The fortnight against the contract (Brent, 14 Nov 2026: "submit hours and
 * then the portal automatically ask them if they are under hours, if they
 * would like to take TOIL, or if they are over hours if they would like to
 * add TOIL"). Ordinary hours worked + leave + TOIL taken, against the
 * contract. Pure.
 *
 * @returns {{kind: 'none'|'ok'|'under'|'over', hours: number, limit: number, counted: number}}
 */
export function fortnightBalance({ entries, categories, contract, leaveHours = 0, toilTaken = 0 }) {
  if (!contract?.fortnightHours) return { kind: 'none', hours: 0, limit: 0, counted: 0 }
  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  const worked = ordinary.reduce((sum, key) =>
    sum + Object.values(entries?.[key] || {}).reduce((s, v) => s + Number(v || 0), 0), 0)
  const counted = round2(worked + Number(leaveHours || 0) + Number(toilTaken || 0))
  const diff = round2(counted - contract.fortnightHours)
  if (Math.abs(diff) < 0.01) return { kind: 'ok', hours: 0, limit: contract.fortnightHours, counted }
  return { kind: diff > 0 ? 'over' : 'under', hours: Math.abs(diff), limit: contract.fortnightHours, counted }
}

/**
 * Where TOIL taken goes to cover a shortfall: onto the days furthest short of
 * the person's usual day (ordinary + leave + TOIL already there), earliest
 * first; anything left on the last working day. Xero holds TOIL taken as leave
 * on dates, so it needs days. Pure. Returns { [date]: hours } to add.
 */
export function spreadShortfall({ hours, email, days = [], entries = {}, categories = [], leaveByDay = {}, taken = {} }) {
  let left = round2(Number(hours || 0))
  const out = {}
  if (left <= 0) return out
  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  const onDay = d => ordinary.reduce((s, k) => s + Number(entries?.[k]?.[d] || 0), 0)
    + Number(leaveByDay?.[d] || 0) + Number(taken?.[d] || 0)
  const working = days.filter(d => expectedOnDay(email, d) > 0)
  for (const d of working) {
    if (left <= 0) break
    const gap = round2(expectedOnDay(email, d) - onDay(d))
    if (gap <= 0) continue
    const put = round2(Math.min(gap, left))
    out[d] = round2((out[d] || 0) + put)
    left = round2(left - put)
  }
  if (left > 0 && working.length) {
    const last = working[working.length - 1]
    out[last] = round2((out[last] || 0) + left)
  }
  return out
}

const round2 = n => Math.round(n * 100) / 100

/**
 * The entries with ordinary hours above the limit moved to TOIL.
 *
 * The limit is the contract less approved leave in the period: a fortnight
 * with a day of annual leave is a 68.4-hour fortnight of work, and the leave
 * is paid as leave.
 *
 * Moved from the end of the fortnight backwards — the hours over 76 are, by
 * any reading, the last ones worked — and onto the same days, since Xero
 * holds a timesheet as hours per day.
 *
 * @returns {{ entries, excess: number, moved: Array<{day, hours}>, toilKey: string|null, limit: number }}
 */
export function toilOverflow({ entries, categories, days, contract, leaveHours = 0, into = null }) {
  const none = { entries, excess: 0, moved: [], toilKey: null, limit: null }
  if (!contract?.overflowToToil || !contract.fortnightHours) return none

  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  // `into` names another pay item to move the hours to — overtime at double
  // time when the person claims it (overtimeOverflow below).
  const toil = into
    ? (categories || []).find(c => c.key === into)
    : (categories || []).find(c => c.key === 'toil_accrued') || (categories || []).find(c => c.kind === 'toil')
  const limit = round2(Math.max(0, contract.fortnightHours - Number(leaveHours || 0)))
  const worked = round2(ordinary.reduce((sum, key) =>
    sum + Object.values(entries?.[key] || {}).reduce((s, v) => s + Number(v || 0), 0), 0))
  const excess = round2(worked - limit)
  if (excess <= 0) return { ...none, limit }
  // No TOIL pay item on this person's timesheet: nowhere to put it. Said, not
  // guessed — the screen tells them, and the hours go as entered.
  if (!toil) return { ...none, excess, limit }

  const next = Object.fromEntries(Object.entries(entries || {}).map(([k, v]) => [k, { ...v }]))
  let left = excess
  const moved = []
  for (const day of [...days].reverse()) {
    if (left <= 0) break
    let fromDay = 0
    for (const key of [...ordinary].reverse()) {
      const have = Number(next[key]?.[day] || 0)
      if (!have || left <= 0) continue
      const take = round2(Math.min(have, left))
      const remaining = round2(have - take)
      if (remaining > 0) next[key][day] = remaining
      else delete next[key][day]
      left = round2(left - take)
      fromDay = round2(fromDay + take)
    }
    if (fromDay > 0) {
      // The 2027 contracts bank TOIL at double time — one hour over the
      // fortnight is two hours of TOIL (Brent, 28 Dec 2026). Overtime claimed
      // at double time (`into`) is paid at 2× by its Xero rate, so it moves
      // hour for hour.
      const banked = into ? fromDay : round2(fromDay * toilRateOn(contract, day))
      next[toil.key] = { ...(next[toil.key] || {}), [day]: round2(Number(next[toil.key]?.[day] || 0) + banked) }
      moved.push(banked === fromDay ? { day, hours: fromDay } : { day, hours: fromDay, banked })
    }
  }
  for (const key of Object.keys(next)) if (!Object.keys(next[key]).length) delete next[key]
  const banked = round2(moved.reduce((s, m) => s + (m.banked ?? m.hours), 0))
  return { entries: next, excess, banked, moved: moved.reverse(), toilKey: toil.key, limit }
}

/**
 * How many hours of TOIL one hour over the fortnight banks on a day: 2 from
 * the start of a 2027 contract (`toilRate`, `toilRateFrom`), else 1. Pure.
 */
export function toilRateOn(contract, day) {
  const rate = Number(contract?.toilRate || 1)
  if (rate === 1) return 1
  return !contract.toilRateFrom || String(day) >= contract.toilRateFrom ? rate : 1
}

// ─── Overtime at double time, approved by Erin (Brent, 14 Nov 2026) ──────────
// "If they are over hours and don't want TOIL another option is paid overtime
// (at double time) but this needs to be approved by Erin … If she rejects it,
// she can elect to bank it as TOIL instead of paid overtime."

/** The pay item overtime at double time goes on, or null if they have none. */
export const overtimeKeyOf = categories =>
  (categories || []).find(c => c.key === 'overtime_double')?.key || null

/** The hours over the fortnight moved to overtime at double time instead of TOIL. */
export function overtimeOverflow({ entries, categories, days, contract, leaveHours = 0 }) {
  const key = overtimeKeyOf(categories)
  if (!key) return { entries, excess: 0, moved: [], toilKey: null, limit: null }
  return toilOverflow({ entries, categories, days, contract, leaveHours, into: key })
}

/**
 * Claimed overtime, declined and banked as TOIL: the same hours on the same
 * days move from double time to TOIL. Only what was claimed moves — double
 * time the person typed in themselves is left as it is. Pure.
 */
export function overtimeToToil({ entries, categories, moved = [], overtimeKey = 'overtime_double' }) {
  const toil = (categories || []).find(c => c.key === 'toil_accrued') || (categories || []).find(c => c.kind === 'toil')
  if (!toil) return { entries, ok: false }
  const next = Object.fromEntries(Object.entries(entries || {}).map(([k, v]) => [k, { ...v }]))
  for (const { day, hours } of moved) {
    const have = Number(next[overtimeKey]?.[day] || 0)
    const take = round2(Math.min(have, Number(hours || 0)))
    if (take <= 0) continue
    const left = round2(have - take)
    if (left > 0) next[overtimeKey][day] = left
    else delete next[overtimeKey][day]
    next[toil.key] = { ...(next[toil.key] || {}), [day]: round2(Number(next[toil.key]?.[day] || 0) + take) }
  }
  for (const key of Object.keys(next)) if (!Object.keys(next[key]).length) delete next[key]
  return { entries: next, ok: true, toilKey: toil.key }
}


// ─── TOIL taken after the timesheet was submitted (Brent, 14 Dec 2026) ───────
// Mat submitted 71h with 7.6h of leave, so 2.6h was banked; his 6.6h TOIL
// application for Fri 11 Dec was approved after that. With 14.2h off, only
// 61.8h of the 76 needed working — 9.2h over, not 2.6. Approval works the
// banking out again from the leave as it now stands.

/** The entries as typed, before hours over the fortnight were moved to TOIL. Pure. */
export function undoToilOverflow(entries, moved = [], categories = []) {
  const next = Object.fromEntries(Object.entries(entries || {}).map(([k, v]) => [k, { ...v }]))
  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  const toilKeys = (categories || []).filter(c => c.kind === 'toil' || c.key === 'toil_accrued').map(c => c.key)
  for (const { day, hours, banked } of moved || []) {
    // Banked at double time, the TOIL line holds twice what came off ordinary.
    const off = banked ?? hours
    const from = toilKeys.find(k => Number(next[k]?.[day] || 0) >= off - 0.001)
    if (!from || !ordinary.length) continue
    const left = round2(Number(next[from][day]) - off)
    if (left > 0) next[from][day] = left; else delete next[from][day]
    const to = ordinary.find(k => next[k]?.[day]) || ordinary[0]
    next[to] = { ...(next[to] || {}), [day]: round2(Number(next[to]?.[day] || 0) + hours) }
  }
  for (const key of Object.keys(next)) if (!Object.keys(next[key]).length) delete next[key]
  return next
}

/**
 * The fortnight's TOIL in one line: the Xero balance now, banked this
 * fortnight, taken this fortnight (applied for in advance and typed), and what
 * is left after the pay run. Pure.
 */
export function toilReconcile({ entries, moved = [], categories = [], contract, leaveTotal = 0, typed = 0, advance = 0, balance = null }) {
  const base = undoToilOverflow(entries, moved, categories)
  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  const worked = round2(ordinary.reduce((s, k) => s + Object.values(base[k] || {}).reduce((t, v) => t + Number(v || 0), 0), 0))
  const limit = contract?.fortnightHours ? round2(Math.max(0, contract.fortnightHours - Number(leaveTotal || 0) - Number(typed || 0))) : null
  const banked = limit === null || !contract?.overflowToToil ? 0 : round2(Math.max(0, worked - limit) * Number(contract?.toilRate || 1))
  const taken = round2(Number(advance || 0) + Number(typed || 0))
  const end = balance === null || balance === undefined ? null : round2(Number(balance) + banked - taken)
  return { worked, limit, banked, taken, start: balance ?? null, end }
}

// ─── The Ordinary / TOIL Accrued split as approval sends it (Brent, 14 Dec 2026)
// For a contract that banks the excess (76h a fortnight), Ordinary Hours sent
// to Xero are never more than the contract less the leave and TOIL taken; the
// rest is TOIL Accrued. Mat: 71h worked, 14.2h off → 61.8 Ordinary + 9.2 TOIL.

const sumKeys = (entries, keys) => round2(keys.reduce((s, k) =>
  s + Object.values(entries?.[k] || {}).reduce((t, v) => t + Number(v || 0), 0), 0))

/**
 * The timesheet's hours worked out again against the leave as it stands. Pure.
 * Returns the entries to send and the split before and after, or null where
 * the person has no contract that banks the excess.
 */
export function toilSplit({ entries, moved = [], categories = [], days, contract, leaveHours = 0 }) {
  if (!contract?.fortnightHours || !contract.overflowToToil) return null
  const ordinary = (categories || []).filter(c => c.kind === 'ordinary').map(c => c.key)
  const toil = (categories || []).filter(c => (c.kind === 'toil' || c.key === 'toil_accrued') && c.key !== 'toil_taken').map(c => c.key)
  const base = undoToilOverflow(entries, moved, categories)
  const over = toilOverflow({ entries: base, categories, days, contract, leaveHours })
  return {
    entries: over.entries,
    moved: over.moved,
    banked: over.moved.length ? round2(over.banked ?? over.excess) : 0,
    limit: round2(Math.max(0, contract.fortnightHours - Number(leaveHours || 0))),
    was: { ordinary: sumKeys(entries, ordinary), toil: sumKeys(entries, toil) },
    now: { ordinary: sumKeys(over.entries, ordinary), toil: sumKeys(over.entries, toil) }
  }
}
