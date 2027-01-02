import { readBooking } from './parse.js'
import { whoIsOnCall, weekendHours, blockHours, onCallOpenOn } from './onCall.js'

// ─── Being called in ─────────────────────────────────────────────────────────
// A call-in is a case attended outside ordinary hours by whoever was on call.
// It pays a flat allowance — $250, and $450 from January 2027 — which covers
// the first five hours. Past that, every hour or part thereof is paid at double
// the person's ordinary rate.
//
// ── What is and is not a call-in ──
//
// The suggestions used to be every timed calendar entry outside 7am–6pm, shown
// to whoever happened to be looking at their timesheet. That is wrong twice.
//
// "List Order" is the loudest example: it is a standing reminder for the team
// leader to ring the hospitals, it sits on the calendar every weekday, and it
// is not a case. Nobody has ever been called in to a list order, and offering
// it as one invites a claim for something that did not happen.
//
// And a case is attended by somebody in particular. The team records who was in
// the room — the rep is on the booking — so a case Ben attended is not a
// call-in for Aimee, and should not be put in front of her.

/** Ordinary hours. Outside these, a case is worth asking about. */
export const DAY_STARTS = 7
export const DAY_ENDS = 18

/** What the allowance covers before double time starts. */
export const COVERED_HOURS = 5

/**
 * The double-time hours a call-in earns beyond the allowance.
 *
 * "Every hour or part thereof" — so five and a quarter hours is one hour of
 * double time, not a quarter. Rounded up deliberately: the rule is written
 * that way because somebody dragged out of bed at two in the morning is not
 * being asked to account for the twenty minutes.
 */
export function extraDoubleTime(hoursOnSite, { covered = COVERED_HOURS } = {}) {
  const hours = Number(hoursOnSite)
  if (!Number.isFinite(hours) || hours <= covered) return 0
  return Math.ceil(hours - covered)
}

/**
 * Whether a calendar entry could be a call-in at all.
 *
 * It has to be a case. readBooking is the same reader the whole app uses, and
 * it returns nothing without both a patient and a surgeon — which is what
 * keeps the list-order reminder, the team meeting and the leave entry out.
 */
export function isAttendableCase(event) {
  if (!event?.start?.dateTime) return false      // all-day entries are not cases
  const read = readBooking(event.summary || '', event.description || '')
  return Boolean(read?.patient && read?.surgeon)
}

/** The Hobart hour, minute, date and weekday of an instant — daylight saving
 *  included (a fixed +10 read a summer 8am as 7am). */
const HOBART = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Hobart', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short'
})
const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
function hobart(startsAt) {
  const p = Object.fromEntries(HOBART.formatToParts(new Date(startsAt)).map(x => [x.type, x.value]))
  return {
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    date: `${p.year}-${p.month}-${p.day}`,
    weekday: WEEKDAYS[p.weekday]
  }
}

/** Whether a start time falls inside a day's on-call hours `{from, to}`. */
function inSpan(span, startsAt) {
  if (!span) return false
  const { hour, minute } = hobart(startsAt)
  const h = hour + minute / 60
  return h >= span.from && h < span.to
}

/** Whether it falls outside ordinary hours, which is what makes it askable. */
export function isOutOfHours(event) {
  const startsAt = event?.start?.dateTime
  if (!startsAt) return false
  const { hour, weekday } = hobart(startsAt)
  if (weekday === 0 || weekday === 6) return true
  return hour < DAY_STARTS || hour >= DAY_ENDS
}

/**
 * The call-ins worth putting to one person.
 *
 * A case is theirs if they are recorded as having attended it. Where nobody is
 * recorded, it falls to whoever the calendar says was on call that weekend —
 * the roster answers it, which is the whole reason the roster is read rather
 * than computed.
 *
 * Anything that matches neither is left out. An unattributed case shown to
 * everybody is four people deciding whether it was them, and at least three of
 * them wrong.
 */
export function callInsFor(events, person, days, { onCallEntries = [] } = {}) {
  const inPeriod = new Set(days || [])
  const firstName = person?.firstName
  if (!firstName) return []

  // The weekends this person was on call, as a set of dates — and, for a
  // block with its own times (the Christmas roster), the hours of each day it
  // covers, so a case can be placed inside it.
  const theirWeekends = new Set()
  const blockSpan = {}
  for (const entry of onCallEntries) {
    const who = whoIsOnCall(entry?.title)
    if (who?.email !== person.email) continue
    // Each day's on-call hours, from a Christmas block's own times or the
    // weekend's (17:00 Friday to 07:00 Monday) — a Monday case at 10am is
    // after on call ended (Brent, 26 Dec 2026: Mat's 21 Dec case).
    const hours = blockHours(entry) || weekendHours(entry.date)
    const dates = Object.keys(hours).sort()
    for (const d of dates) {
      theirWeekends.add(d)
      const from = d === dates[0] ? 24 - hours[d] : 0
      const to = d === dates[dates.length - 1] && dates.length > 1 ? hours[d] : 24
      const had = blockSpan[d]
      blockSpan[d] = had ? { from: Math.min(had.from, from), to: Math.max(had.to, to) } : { from, to }
    }
  }

  const found = []
  for (const event of events || []) {
    if (!isAttendableCase(event)) continue
    const { hour, minute, date } = hobart(event.start.dateTime)
    if (!inPeriod.has(date)) continue

    const read = readBooking(event.summary || '', event.description || '')
    const reps = read?.reps?.length ? read.reps : (read?.rep ? [read.rep] : [])
    const attended = reps.some(r => String(r).toLowerCase() === firstName.toLowerCase())
    // Christmas on call (Brent, 24 Dec 2026: "If people are on call, eg during
    // Christmas they should be paid a call in any day or time during their on
    // call period, that they attend a case"). In an ON_CALL_OPEN window, a
    // case the on-call person attended inside their on-call hours is a
    // call-in whatever the clock says — the office is shut, so 8am is not a
    // working day.
    const christmas = attended && onCallOpenOn(date) && inSpan(blockSpan[date], event.start.dateTime)
    if (!christmas && !isOutOfHours(event)) continue
    // Attributed to somebody else: not this person's to claim.
    if (reps.length && !attended) continue
    // Nobody recorded, and not their weekend either.
    if (!reps.length && !theirWeekends.has(date)) continue

    found.push({
      id: event.id,
      day: date,
      title: event.summary || 'Case',
      time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      location: event.location || null,
      // Why it is being asked about, so the prompt can say.
      reason: christmas ? 'you were on call (Christmas)' : attended ? 'you are down as the rep' : 'your on-call weekend',
      // On call that day as well (Brent, 7 Nov 2026: "Mat gets a call-in
      // logged for pt White"). The roster and the booking agree, so the
      // portal logs it on their timesheet rather than asking.
      onCall: theirWeekends.has(date),
      auto: theirWeekends.has(date),
      christmas: Boolean(christmas)
    })
  }
  return found
}

/**
 * Cases this person attended on a Christmas on-call day during ordinary hours.
 * Each is a call-in only if it fell inside their on-call hours (callInsFor
 * decides). Used to take back one logged by the first version of the rule,
 * which counted the whole of a weekend's Monday (Brent, 26 Dec 2026: Mat's
 * 10am case on Mon 21 Dec — his on call ended at 7am).
 */
export function christmasDaytimeCases(events, person, days) {
  const inPeriod = new Set(days || [])
  const name = String(person?.firstName || '').toLowerCase()
  if (!name) return []
  const out = []
  for (const event of events || []) {
    if (!isAttendableCase(event) || isOutOfHours(event)) continue
    const { date } = hobart(event.start.dateTime)
    if (!inPeriod.has(date) || !onCallOpenOn(date)) continue
    const read = readBooking(event.summary || '', event.description || '')
    const reps = read?.reps?.length ? read.reps : (read?.rep ? [read.rep] : [])
    if (reps.some(r => String(r).toLowerCase() === name)) out.push({ id: event.id, day: date })
  }
  return out
}

/**
 * Who the calendar has on call when a case starts (Brent, 2 Jan 2027: "Only
 * offer after hours call in when there is no one on the calendar on call").
 * A weekend or Christmas block counts for its own hours (17:00 Friday to
 * 07:00 Monday, or the block's times); a timed cover for its start to end.
 * With no start time, anyone on call that day. Pure.
 */
export function onCallAt(onCallEntries, startsAt, date) {
  const day = date || (startsAt ? hobart(startsAt).date : '')
  const out = []
  for (const entry of onCallEntries || []) {
    const who = whoIsOnCall(entry?.title)
    if (!who || out.some(p => p.email === who.email)) continue
    if (entry.start && entry.end) {
      const t = Date.parse(startsAt || '')
      const inside = startsAt
        ? t >= Date.parse(entry.start) && t < Date.parse(entry.end)
        : String(entry.start).slice(0, 10) === day
      if (inside) out.push(who)
      continue
    }
    const hours = blockHours(entry) || weekendHours(entry.date)
    const dates = Object.keys(hours).sort()
    if (!dates.includes(day)) continue
    const from = day === dates[0] ? 24 - hours[day] : 0
    const to = day === dates[dates.length - 1] && dates.length > 1 ? hours[day] : 24
    if (!startsAt || inSpan({ from, to }, startsAt)) out.push(who)
  }
  return out
}
