// ─── The on-call roster and swaps (Brent, 5 Dec 2026) ─────────────────────────
// "Can we build an on call swap platform in the portal … The portal should know
// what the on call roster is for 2027 based on the attached suggested roster
// (note we have adopted this on call roster for 2027) … for the first 6 months
// of 2027, with a review to be planned in June/July."
//
// The adopted roster is the "Final on call (clashes swapped)" column of
// 2027_Weekend_On_Call_Roster.xlsx: one person a weekend, 17:00 Friday to 07:00
// Monday, keyed here by the Friday. Pure rules only — the store, the calendar
// and the emails are in api/_onCallSwaps.js.

import { STAFF } from '../staffConfig.js'

/** The first half of 2027, as adopted. Friday → first name. */
export const ROSTER_2027 = {
  '2027-01-08': 'Aimee', '2027-01-15': 'Ben', '2027-01-22': 'Aimee', '2027-01-29': 'Ben',
  '2027-02-05': 'Brent', '2027-02-12': 'Brent', '2027-02-19': 'Mat', '2027-02-26': 'Mat',
  '2027-03-05': 'Aimee', '2027-03-12': 'Ben', '2027-03-19': 'Aimee', '2027-03-26': 'Ben',
  '2027-04-02': 'Brent', '2027-04-09': 'Brent', '2027-04-16': 'Mat', '2027-04-23': 'Mat',
  '2027-04-30': 'Aimee', '2027-05-07': 'Ben', '2027-05-14': 'Aimee', '2027-05-21': 'Ben',
  '2027-05-28': 'Brent', '2027-06-04': 'Brent', '2027-06-11': 'Mat', '2027-06-18': 'Mat',
  '2027-06-25': 'Aimee'
}

/** The last weekend set. July onwards is the review's to decide. */
export const ROSTER_UNTIL = '2027-06-25'
/** From when the screen asks for the review ("planned in June/July"). */
export const REVIEW_FROM = '2027-06-01'

/** Ben has his boys every second weekend, from Fri 8 Jan 2027 (the roster's own column). */
export const BOYS_ANCHOR = '2027-01-08'

/** How far either side of a weekend a swap is looked for. */
export const SUGGEST_WEEKS = 10

const dayNo = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000)
export const addDays = (d, n) => new Date((dayNo(d) + n) * 86400000).toISOString().slice(0, 10)
export const isFriday = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && new Date(`${d}T00:00:00Z`).getUTCDay() === 5

/** The people on the roster, as staff records. */
export const ROSTER_PEOPLE = ['Ben', 'Aimee', 'Brent', 'Mat']
  .map(n => STAFF.find(s => s.firstName === n)).filter(Boolean)

export const personByFirst = first => ROSTER_PEOPLE.find(p => p.firstName === first) || null
export const personByEmail = email => ROSTER_PEOPLE.find(p => p.email === String(email || '').toLowerCase()) || null
export const onRoster = email => Boolean(personByEmail(email))

/** The roster as stored: Friday → email. */
export function seedRoster() {
  const weekends = {}
  for (const [friday, first] of Object.entries(ROSTER_2027)) weekends[friday] = personByFirst(first).email
  return { weekends, version: 1 }
}

/** Whether Ben has his boys that weekend. */
export const benHasBoys = friday => isFriday(friday) && dayNo(friday) >= dayNo(BOYS_ANCHOR)
  && (dayNo(friday) - dayNo(BOYS_ANCHOR)) % 14 === 0

/** The calendar entry's title — the team's own wording. */
export const onCallTitle = first => `${first} on Call 5:00pm Fri - 7:30am Mon`

/**
 * A request, checked against the roster as it is now. Returns an error
 * sentence, or null when it can go ahead.
 *   swap:  from gives `give`, to gives `take` — they trade.
 *   cover: to takes `give`, nothing back.
 */
export function checkChange(roster, { kind, from, to, give, take }, today) {
  const w = roster?.weekends || {}
  if (kind !== 'swap' && kind !== 'cover') return 'Choose a swap or a cover.'
  if (!onRoster(from) || !onRoster(to)) return 'Only people on the on-call roster can swap.'
  if (from === to) return 'Choose someone else.'
  if (!w[give]) return 'That weekend is not on the roster.'
  if (w[give] !== from) return 'That weekend is not yours any more.'
  if (today && give < today) return 'That weekend has already started.'
  if (kind === 'swap') {
    if (!w[take]) return 'Their weekend is not on the roster.'
    if (w[take] !== to) return `That weekend is not ${personByEmail(to)?.firstName}'s any more.`
    if (today && take < today) return 'Their weekend has already started.'
  }
  return null
}

/** The roster after a change (a new object; the old one is left alone). */
export function applyChange(roster, { kind, from, to, give, take }) {
  const weekends = { ...(roster?.weekends || {}) }
  weekends[give] = to
  if (kind === 'swap') weekends[take] = from
  return { ...roster, weekends, version: (roster?.version || 0) + 1 }
}

/** Whose weekends change, for the calendar: [{friday, from, to}]. */
export function changedWeekends({ kind, from, to, give, take }) {
  const out = [{ friday: give, from, to }]
  if (kind === 'swap') out.push({ friday: take, from: to, to: from })
  return out
}

/** Weekends in a row this person would be on, around `friday`, on `weekends`. */
function runLength(weekends, email, friday) {
  let n = 1
  for (let d = addDays(friday, -7); weekends[d] === email; d = addDays(d, -7)) n++
  for (let d = addDays(friday, 7); weekends[d] === email; d = addDays(d, 7)) n++
  return n
}

/**
 * Why this person cannot take this weekend, or null. Away is a map of email →
 * [{from, to}] (leave, away, training) read from the portal and the Staff Leave
 * calendar — "lay respect to the fact that I am on leave until January 11".
 */
export function cannotTake(email, friday, weekends, away = {}) {
  const person = personByEmail(email)
  if (!person) return 'not on the roster'
  if (person.firstName === 'Ben' && benHasBoys(friday)) return 'has the boys'
  const sun = addDays(friday, 2)
  if ((away[email] || []).some(a => a.from <= sun && a.to >= friday)) return 'on leave'
  if (runLength({ ...weekends, [friday]: email }, email, friday) > 2) return 'three weekends in a row'
  return null
}

/**
 * Weekends to suggest.
 *   swap with someone: their weekends near mine that both can do, closest first.
 *   cover: people free to take mine, fewest weekends first.
 * @returns {Array<{friday?: string, email: string, firstName: string, weeksAway?: number}>}
 */
export function suggest(roster, { kind = 'swap', from, give, to = null, today = '', away = {}, limit = 6 }) {
  const w = roster?.weekends || {}
  if (!w[give] || w[give] !== from) return []
  if (kind === 'cover') {
    const count = email => Object.values(w).filter(e => e === email).length
    return ROSTER_PEOPLE
      .filter(p => p.email !== from && (!to || p.email === to))
      .filter(p => !cannotTake(p.email, give, { ...w, [give]: p.email }, away))
      .sort((a, b) => count(a.email) - count(b.email))
      .slice(0, limit)
      .map(p => ({ email: p.email, firstName: p.firstName }))
  }
  const out = []
  for (const [friday, email] of Object.entries(w)) {
    if (email === from || (to && email !== to)) continue
    if (today && friday < today) continue
    const weeksAway = Math.round((dayNo(friday) - dayNo(give)) / 7)
    if (Math.abs(weeksAway) > SUGGEST_WEEKS) continue
    const after = { ...w, [give]: email, [friday]: from }
    if (cannotTake(from, friday, after, away) || cannotTake(email, give, after, away)) continue
    out.push({ friday, email, firstName: personByEmail(email).firstName, weeksAway })
  }
  return out.sort((a, b) => Math.abs(a.weeksAway) - Math.abs(b.weeksAway) || a.friday.localeCompare(b.friday)).slice(0, limit)
}

/** The weekend a date falls in (Fri–Sun → that Friday), or null on a weekday. */
export function weekendOf(date) {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (wd === 5) return date
  if (wd === 6) return addDays(date, -1)
  if (wd === 0) return addDays(date, -2)
  return null
}
