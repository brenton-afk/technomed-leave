import { STAFF } from '../staffConfig.js'
import { isDayOff } from '../publicHolidays.js'

// ─── The on-call weekend ─────────────────────────────────────────────────────
// A weekend on call runs from 17:00 Friday to 07:00 Monday. It is a rota: two
// weekends each, in turn, and from January 2027 two on and six off once Aimee
// joins it.
//
// None of that rotation is computed here, on purpose. The roster lives in the
// calendar, which is also where it gets amended — somebody falls ill, somebody
// swaps, and the entry moves. A rotation worked out from a start date and a
// cycle length would be right until the first swap and then confidently wrong
// for weeks, with nobody looking at it because it does not need checking.
//
// So this reads what the calendar says and turns it into hours. The calendar
// is the roster, the same way it is the record for everything else here.
//
// ── The hours ──
//
//   Friday    17:00 → 24:00   7
//   Saturday  00:00 → 24:00  24
//   Sunday    00:00 → 24:00  24
//   Monday    00:00 → 07:00   7
//                            ──
//                            62
//
// A public holiday next to the weekend extends it (Brent, 14 Nov 2026): the
// allowance runs through the holiday and ends at 07:00 the next working day.
// A midweek holiday is 17:00 the day before to 07:00 the day after.

/** 17:00 Friday. */
export const STARTS_AT = 17
/** 07:00 Monday. */
export const ENDS_AT = 7
/** What a whole weekend comes to. */
export const WEEKEND_HOURS = (24 - STARTS_AT) + 24 + 24 + ENDS_AT

/** Days, as an ISO weekday — 5 is Friday, 1 is Monday. */
const FRIDAY = 5

const isoWeekday = date => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1

const shift = (date, by) => {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + by)
  return at.toISOString().slice(0, 10)
}

/**
 * Whose weekend it is, from the calendar entry's title.
 *
 * Matched against the roster rather than taken as free text: "Brent on call"
 * must reach the same person as "On call — Brent", and a title naming nobody
 * must not become a staff member called "On".
 */
export function whoIsOnCall(title) {
  const text = String(title || '')
  if (!/on[\s-]*call/i.test(text)) return null
  for (const person of STAFF) {
    const names = [person.firstName, ...(person.aka || []), person.name.split(' ').pop()]
    if (names.some(n => n && new RegExp(`\\b${n}\\b`, 'i').test(text))) return person
  }
  return null
}

/**
 * The hours a weekend puts on each day, keyed by date.
 *
 * Given any day of the weekend, not only the Friday — an entry can be written
 * against the Saturday, and somebody reading a roster should not have to care.
 */
export function weekendHours(anyDayOfIt) {
  const date = String(anyDayOfIt || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return {}

  // The run of days off the entry belongs to: the one it falls in; else the
  // one starting the next day (a Friday, or the day before a holiday); else
  // the one that ended the day before (a Monday, or the day after one); else
  // the weekend behind it, as before.
  let first
  if (isDayOff(date)) first = date
  else if (isDayOff(shift(date, 1))) first = shift(date, 1)
  else if (isDayOff(shift(date, -1))) first = shift(date, -1)
  else {
    const weekday = isoWeekday(date)
    const back = weekday === 1 ? 3 : (weekday - FRIDAY + 7) % 7
    first = shift(shift(date, -back), 1)
  }
  while (isDayOff(shift(first, -1))) first = shift(first, -1)
  let last = first
  while (isDayOff(shift(last, 1))) last = shift(last, 1)

  // Public holidays (Brent, 14 Nov 2026): the allowance runs through them as
  // through a weekend — from 17:00 the last working day before to 07:00 the
  // first working day after. An Easter is Thursday evening to Tuesday morning.
  const out = { [shift(first, -1)]: 24 - STARTS_AT }
  for (let d = first; d <= last; d = shift(d, 1)) out[d] = 24
  out[shift(last, 1)] = ENDS_AT
  return out
}

/**
 * A block of on call written with its own times (Brent, 21 Dec 2026: the
 * Christmas roster — "Aimee ON-CALL (1730 Tuesday - 0700 Sunday)", an
 * all-day entry Tue 22 – Sun 27 Dec). From the start time on the first day
 * to the end time on the last, every day between whole. Only an all-day entry
 * over two or more days whose title gives two 24-hour times ("1730", "0700");
 * the weekend entries ("5:00pm Fri") keep weekendHours.
 *
 * @param {{title?: string, date?: string, endDate?: string}} entry  endDate exclusive, as Google gives it
 * @returns {Record<string, number>|null}
 */
export function blockHours(entry) {
  const first = String(entry?.date || '').slice(0, 10)
  const endExcl = String(entry?.endDate || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first) || !/^\d{4}-\d{2}-\d{2}$/.test(endExcl)) return null
  const last = shift(endExcl, -1)
  if (last <= first) return null
  const times = [...String(entry.title || '').matchAll(/(?<![\d:])([01]\d|2[0-3])([0-5]\d)(?![\d:])/g)]
  if (times.length < 2) return null
  const at = m => Number(m[1]) + Number(m[2]) / 60
  const from = at(times[0])
  const to = at(times[1])
  const out = {}
  for (let d = first; d <= last; d = shift(d, 1)) out[d] = 24
  out[first] = Math.round((24 - from) * 100) / 100
  out[last] = Math.round(to * 100) / 100
  for (const d of Object.keys(out)) if (!out[d]) delete out[d]
  return out
}

/**
 * On-call hours for one person over a pay period, from the calendar.
 *
 * Only the days inside the period are returned: a weekend straddling the
 * fortnight boundary is paid in two halves, in the fortnight each half falls
 * in, which is what the dates in the calendar already say.
 *
 * @param {Array<{title?: string, date?: string}>} entries  calendar on-call items
 * @param {{firstName?: string, email?: string}} person
 * @param {string[]} days  the period's dates
 * @returns {Record<string, number>} hours by date
 */
export function onCallHoursFor(entries, person, days) {
  const inPeriod = new Set(days || [])
  const hours = {}
  const seen = new Set()
  const isMe = who => person?.email ? who.email === person.email : person?.firstName ? who.firstName === person.firstName : true

  // A timed entry is someone covering part of a day of somebody else's
  // weekend (Brent, 9 Dec 2026: covering Mat 10–4 on a Saturday, "Mat's
  // hours should drop"). It is never a weekend of its own.
  const covers = []
  for (const entry of entries || []) {
    const who = whoIsOnCall(entry?.title)
    if (!who) continue
    if (entry.start && entry.end) {
      const span = (Date.parse(entry.end) - Date.parse(entry.start)) / 3600000
      if (span > 0 && span <= 24) covers.push({ who, date: entry.date, hours: span })
      continue
    }
    if (!isMe(who)) continue

    const spread = blockHours(entry) || weekendHours(entry.date)
    // One weekend, however many entries describe it — a Friday entry and a
    // Saturday entry are the same shift, and adding both would pay it twice.
    const key = Object.keys(spread).sort()[0]
    if (!key || seen.has(key)) continue
    seen.add(key)

    for (const [date, amount] of Object.entries(spread)) {
      if (inPeriod.has(date)) hours[date] = (hours[date] || 0) + amount
    }
  }
  for (const c of covers) {
    if (!inPeriod.has(c.date)) continue
    if (isMe(c.who)) {
      // Covering someone else: the hours are theirs to be paid.
      if (!hours[c.date]) hours[c.date] = c.hours
    } else if (hours[c.date]) {
      hours[c.date] = Math.max(0, hours[c.date] - c.hours)
      if (!hours[c.date]) delete hours[c.date]
    }
  }
  return hours
}

/** What that comes to, for a line on a screen. */
export function totalHours(byDay) {
  return Object.values(byDay || {}).reduce((n, h) => n + h, 0)
}

/**
 * Whether this person is paid the on-call allowance (Brent, 14 Nov 2026:
 * "Mat, Ben and Aimee will be entitled to it (not Brent even though he is on
 * call)"). `paidOnCall` in staffConfig.js. Their on-call hours come from the
 * roster on the calendar, never from what anyone types.
 */
export function paidOnCall(email) {
  const e = String(email || '').toLowerCase()
  return Boolean(STAFF.find(s => String(s.email).toLowerCase() === e)?.paidOnCall)
}

/**
 * Whether this person types their own on-call hours (Brent, 13 Dec 2026:
 * "April needs to be able to put on call hours in ad hoc — she is casual").
 * `onCallAdHoc` in staffConfig.js. Their row is an ordinary hours row; the
 * roster still fills any day it gives them that they leave blank.
 */
export function onCallAdHoc(email) {
  const e = String(email || '').toLowerCase()
  return Boolean(STAFF.find(s => String(s.email).toLowerCase() === e)?.onCallAdHoc)
}

/**
 * Days on which everyone paid on-call types their own on-call hours (Brent,
 * 16 Dec 2026, Aimee: "My timesheet … has locked in that I'm on call this
 * weekend instead of from the 22nd to 27th 7am" — "we have different on call
 * periods coming up because of Christmas so all staff need the ability to
 * adjust their on call base rate hours for the Christmas period"). Inside a
 * window the row starts from the roster and what is typed stands, blank
 * included; outside it the roster decides, as before. Erin sees every day
 * that differs from the roster before she approves.
 */
export const ON_CALL_OPEN = [
  { from: '2026-12-14', to: '2027-01-10', why: 'Christmas' }
]

export function onCallOpenOn(day) {
  return ON_CALL_OPEN.some(w => day >= w.from && day <= w.to)
}

/**
 * The on-call row for a window day as the person left it, and the days it
 * differs from the roster. `typed` is the row sent; days outside a window are
 * left to the roster.
 */
export function openOnCall(typed, roster, days) {
  const byDay = {}
  const changed = []
  for (const d of days || []) {
    if (!onCallOpenOn(d)) continue
    const v = Number(typed?.[d])
    const own = v > 0 && v <= 24 ? v : 0
    if (own) byDay[d] = own
    const was = Number(roster?.[d]) || 0
    if (own !== was) changed.push({ day: d, hours: own, roster: was })
  }
  return { byDay, changed }
}

/**
 * Whether this person is paid call-ins (Brent, 14 Nov 2026: "call ins … are
 * only for April, Ben, Mat and Aimee"). `paidCallIns` in staffConfig.js.
 */
export function paysCallIns(email) {
  const e = String(email || '').toLowerCase()
  return Boolean(STAFF.find(s => String(s.email).toLowerCase() === e)?.paidCallIns)
}

/**
 * A weekend on call the roster does not show (April, 13 Dec 2026: "couldn't
 * add my on call hours last weekend and Friday just gone" — the orthopaedic
 * on-call is on no calendar the portal reads, so her row stayed empty and
 * could not be typed in).
 *
 * The person taps a day of the weekend; the whole weekend is claimed, at the
 * same hours the roster would give it (`weekendHours`), never a typed number.
 * Only for days that belong to a weekend or holiday run, only where the
 * roster gives this person nothing that weekend, and only inside the period.
 * Erin sees each claim on the timesheet before she approves.
 *
 * @param {Record<string, number>} typed   the on-call row as sent
 * @param {Record<string, number>} roster  the roster's hours for this person
 * @param {string[]} days  the period's dates
 * @returns {{byDay: Record<string, number>, weekends: Array<{from: string, to: string, hours: number}>}}
 */
export function claimedWeekends(typed, roster, days) {
  const inPeriod = new Set(days || [])
  const byDay = {}
  const weekends = []
  const seen = new Set()
  for (const [day, value] of Object.entries(typed || {}).sort()) {
    if (!(Number(value) > 0) || !inPeriod.has(day) || roster?.[day]) continue
    const spread = weekendHours(day)
    if (!(day in spread)) continue
    const dates = Object.keys(spread).sort()
    if (seen.has(dates[0])) continue
    seen.add(dates[0])
    if (dates.some(d => roster?.[d])) continue
    let hours = 0
    for (const d of dates) {
      if (!inPeriod.has(d)) continue
      byDay[d] = spread[d]
      hours += spread[d]
    }
    if (hours) weekends.push({ from: dates.find(d => inPeriod.has(d)), to: [...dates].reverse().find(d => inPeriod.has(d)), hours })
  }
  return { byDay, weekends }
}

/** The days a tap on `day` claims or unclaims: that weekend's, inside the period. */
export function weekendDaysOf(day, days) {
  const spread = weekendHours(day)
  if (!(day in spread)) return {}
  const inPeriod = new Set(days || [])
  return Object.fromEntries(Object.entries(spread).filter(([d]) => inPeriod.has(d)))
}
