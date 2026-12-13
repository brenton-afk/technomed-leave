// ─── Who's where (option B, Brent 25 Nov 2026) ───────────────────────────────
// One answer per person per day, for the strip of avatars on Cases and the
// whole-team page. Brent's answers: Theatre comes by itself from the bookings —
// a planned rep counts as well as the rep who attended; Office is the default
// for Erin and Toni; away, training and leave come from the Staff Leave
// calendar; anyone can add a status; leave shows as "Leave" only.
//
// Pure: the plan, the portal's own status entries and the staff list in, a
// row per person out. The order a status wins in:
//   Leave  >  Away / RDO  >  Training  >  a status someone added  >
//   Theatre from the bookings  >  Office for Toni on her days  >  nothing.

import { STAFF } from '../staffConfig.js'
import { publicHoliday } from '../publicHolidays.js'

/** Who appears: everyone who files a timesheet or is on the clinical team. */
export const WHO_PEOPLE = STAFF.filter(s => s.hasTimesheets || s.isClinicalTeam)

/** Office unless anything says otherwise (Brent, 25 Nov 2026). */
export const OFFICE_BY_DEFAULT = ['erin@technomed.com.au', 'toni@technomed.com.au']

/**
 * Whether the office default applies on this day (Brent, 28 Nov 2026: "how
 * have you managed to put Erin in the office every single day next week").
 * Only on a day the person's work pattern says they work: Toni's fixed days
 * (Mon, Wed, Thu); never for a flexible pattern (Erin — her days vary, so the
 * strip says nothing until she or someone adds a status); weekdays for someone
 * with no pattern. Never on a weekend or a Hobart public holiday.
 */
export function worksThatDay(person, date) {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return false
  const monFirst = (d.getUTCDay() + 6) % 7
  if (publicHoliday(date)) return false
  const pattern = person?.workPattern
  if (pattern?.kind === 'flexible') return false
  if (pattern?.kind === 'fixed') return Number(pattern.days?.[monFirst] || 0) > 0
  return monFirst < 5
}

export const WHO_KINDS = {
  theatre: { label: 'Theatre', tag: 'THEATRE' },
  office: { label: 'Office', tag: 'OFFICE' },
  wfh: { label: 'Working from home', tag: 'WFH' },
  training: { label: 'Training / travel', tag: 'TRAINING' },
  away: { label: 'Away', tag: 'AWAY' },
  leave: { label: 'Leave', tag: 'LEAVE' },
  notworking: { label: 'Not working', tag: 'NOT WORKING' },
  boysweek: { label: 'Boys week', tag: 'BOYS WK' }
}

export const initialsOf = person => {
  const parts = String(person.name || person.firstName || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return (parts[0] || '?').slice(0, 2).toUpperCase()
}

const namesOf = person => [person.firstName, person.name, ...(person.aka || [])]
  .filter(Boolean).map(n => n.toLowerCase())

/** Is this person named on the booking — attended or planned? */
function onCase(person, c) {
  const names = namesOf(person)
  const said = [
    ...String(c.rep || '').split(/[/,&+]| and /i),
    ...(Array.isArray(c.planned) ? c.planned : String(c.planned || '').split(/[/,&+]/))
  ].map(s => String(s || '').trim().toLowerCase()).filter(Boolean)
  return said.some(s => names.includes(s))
}

const shortHospital = h => {
  const t = String(h || '')
  if (/calvary/i.test(t)) return 'Calvary'
  if (/royal hobart|\brhh\b/i.test(t)) return 'RHH'
  if (/\blgh\b|launceston/i.test(t)) return 'LGH'
  return t
}

const covers = (e, date) => e.from <= date && e.to >= date

/**
 * A note on the calendar about a person — "Toni - TM office", "Aimee -
 * Brainlab Training MELB" (Brent, 25 Nov 2026: those sat under the cases as
 * "Also on"; they say where somebody is). The person's first name, a dash or
 * colon, then where: office words → office; training, course, conference or a
 * city → training / travel, with the rest as where.
 */
/**
 * Selected days as runs of consecutive days, for saving a calendar of picks
 * as a few entries rather than one per day (Brent, 28 Nov 2026: "bulk update
 * their days with a calendar style editor").
 */
export function dayRuns(days = []) {
  const sorted = [...new Set(days)].filter(Boolean).sort()
  const runs = []
  const next = d => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10) }
  for (const d of sorted) {
    const last = runs[runs.length - 1]
    if (last && next(last.to) === d) last.to = d
    else runs.push({ from: d, to: d })
  }
  return runs
}

/** The status a person's own portal entries give a day (newest wins), for the planner. */
export function plannedOn(entries, email, date) {
  const e = String(email || '').toLowerCase()
  const mine = entries.filter(x => String(x.email || '').toLowerCase() === e && covers(x, date))
  const place = mine.filter(x => x.kind !== 'boysweek').sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null
  return { place, boys: mine.some(x => x.kind === 'boysweek'), entries: mine }
}

export function noteStatus(person, items = []) {
  const first = String(person.firstName || '').toLowerCase()
  if (!first) return null
  for (const item of items) {
    const title = String(item.title || item.text || '').trim()
    const m = /^([A-Za-z]+)\s*[-–—:]\s*(.+)$/.exec(title)
    if (!m || m[1].toLowerCase() !== first) continue
    const rest = m[2].replace(/\s*·.*$/, '').trim()
    if (/\b(leave|rdo|away)\b/i.test(rest)) continue // the Staff Leave calendar answers these
    if (/\bwfh\b|work(ing)? from home|\bfrom home\b/i.test(rest)) return { kind: 'wfh', where: 'Working from home', note: '' }
    if (/\boffice\b/i.test(rest)) {
      // "office - 1pm start", "office 10-2": the office, with the time as a note
      // (Brent, 28 Nov 2026 — Erin writes her own days this way).
      const note = rest.replace(/\b(?:tm|technomed)\b/ig, '').replace(/\boffice\b/i, '').replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, '').trim()
      const elsewhere = note && !/\d|start|finish|until|from|am\b|pm\b|late|early/i.test(note)
      return { kind: 'office', where: elsewhere ? rest : 'TechnoMed office', note: elsewhere ? '' : note }
    }
    if (/training|course|conference|congress|workshop|meeting in|melb|melbourne|sydney|brisbane|adelaide|perth|launceston|interstate|travel|flight/i.test(rest)) {
      return { kind: 'training', where: rest, note: '' }
    }
  }
  return null
}

/** "All day", or "08:00–12:00". */
const whenOf = e => (e && e.allDay === false && e.start ? `${e.start}–${e.end}` : 'All day')

/** A status added in the portal: Theatre, Office, Working from home, Not working. */
function addedRow(base, own) {
  if (own.kind === 'wfh') {
    return { ...base, kind: 'wfh', short: 'WFH', where: own.where || 'Working from home', when: whenOf(own), note: own.note || '', entry: own, source: 'added' }
  }
  if (own.kind === 'notworking') {
    return { ...base, kind: 'notworking', short: 'OFF', where: 'Not working', when: whenOf(own), note: own.note || '', entry: own, source: 'added' }
  }
  const isTheatre = own.kind === 'theatre'
  return {
    ...base, kind: own.kind, short: isTheatre ? 'THEATRE' : 'OFFICE',
    where: own.where || (isTheatre ? 'Theatre' : 'TechnoMed office'), when: whenOf(own), note: own.note || '',
    entry: own, source: 'added'
  }
}

/** Leave / Training / Away saved in the portal, shown before the calendar is read again. */
function calendarKindRow(base, e) {
  const k = e.kind || 'away'
  if (k === 'leave') return { ...base, kind: 'leave', short: 'LEAVE', where: 'On leave', when: whenOf(e), entry: e, source: 'added' }
  if (k === 'training') {
    const where = e.where || e.reason || ''
    return { ...base, kind: 'training', short: (where || 'TRAINING').toUpperCase().slice(0, 9), where: where || 'Training / travel', when: whenOf(e), note: e.note || '', entry: e, source: 'added' }
  }
  const why = e.reason || ''
  const rdo = /^rdo$/i.test(why)
  return { ...base, kind: 'away', short: rdo ? 'RDO' : (why ? why.toUpperCase().slice(0, 12) : 'AWAY'), where: rdo ? 'RDO' : (why ? `Away · ${why}` : 'Away'), when: whenOf(e), note: e.note || '', entry: e, source: 'added' }
}

/**
 * The day for every person. `day` is a day of the week plan (its
 * casesByHospital), `away` the plan's whoIsAway, `entries` the portal's status
 * records. Each row: { person, initials, kind, short, where, when, note,
 * entry, source } — kind null when nothing is known.
 */
export function whosWhere({ date, day, away = [], entries = [], people = WHO_PEOPLE } = {}) {
  const cases = (day?.casesByHospital || [])
    .flatMap(g => (g.cases || []).map(c => ({ ...c, hospital: c.hospital || g.hospital })))
    .filter(c => !c.cancelled && !c.notRequired)

  const rowOf = (person, entries, { ignoreOff = false } = {}) => {
    const email = person.email.toLowerCase()
    const base = { person, initials: initialsOf(person), kind: null, short: '', where: '', when: '', note: '', entry: null, source: null }
    const mine = entries.filter(e => String(e.email || '').toLowerCase() === email && covers(e, date))
    const entryOf = kind => mine.find(e => (e.kind || 'away') === kind) || null

    // The calendar's answer: leave, away, RDO or training.
    const off = ignoreOff ? null : away.find(a => String(a.email || '').toLowerCase() === email && (a.days || []).includes(date))

    // Away for part of the day is not away (Brent, 13 Dec 2026: "Today Mat and
    // Brent and Toni and Erin have a meeting from 12-2.30pm. It says Brent and
    // Mat are 'away' … but we're not actually away"). Where they are comes
    // from everything else; the hours are said on top — "Meeting 12–2:30pm,
    // not available for cases" — and only with nothing else known is the row
    // the busy hours themselves (kind 'busy', never Away).
    const offWordNow = off ? (off.why?.[date] || 'Leave') : ''
    const partOff = off && offWordNow !== 'Leave' && offWordNow !== 'Training' && off.hours?.[date]
      ? { when: off.hours[date], why: off.reason?.[date] || '' } : null
    const timedOwn = mine.filter(e => (e.kind || 'away') === 'away' && e.allDay === false && e.start)
    if (partOff || timedOwn.length) {
      const busy = partOff || { when: whenOf(timedOwn[0]), why: timedOwn[0].reason || '' }
      const own = timedOwn[0] || entryOf('away')
      const row = rowOf(person, entries.filter(e => !timedOwn.includes(e)), { ignoreOff: Boolean(partOff) || ignoreOff })
      return withBusy(row, { ...busy, why: busy.why || own?.reason || '', entry: own })
    }

    // The newest status saved in the portal for this day is the answer
    // (Brent, 27 Nov 2026: "not saving our locations … when we change them" —
    // they were saved, but a Training / Away day on the calendar beat them).
    // The one exception: Leave on the calendar with no record of the portal
    // writing it (approved through the leave form) is never hidden.
    const latest = [...mine].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0]
    const offWord = off ? (off.why?.[date] || 'Leave') : null
    const leaveStands = offWord === 'Leave' && !mine.some(e => e.kind === 'leave')
    if (latest && !leaveStands) {
      const k = latest.kind || 'away'
      if (['theatre', 'office', 'wfh', 'notworking'].includes(k)) return addedRow(base, latest)
      if (!off) return calendarKindRow(base, latest)
    }

    if (off) {
      const word = off.why?.[date] || 'Leave'
      if (word === 'Leave') {
        const e = entryOf('leave')
        return { ...base, kind: 'leave', short: 'LEAVE', where: 'On leave', when: whenOf(e), entry: e, source: 'calendar' }
      }
      const said = off.reason?.[date] || ''
      if (word === 'Training') {
        const e = entryOf('training')
        const where = e?.where || e?.reason || said
        return { ...base, kind: 'training', short: (where || 'TRAINING').toUpperCase().slice(0, 9), where: where || 'Training / travel', when: whenOf(e), note: [e?.reason && e.reason !== where ? e.reason : '', e?.note].filter(Boolean).join(' · '), entry: e, source: 'calendar' }
      }
      const e = entryOf('away')
      const why = e?.reason || said
      return { ...base, kind: 'away', short: word === 'RDO' ? 'RDO' : (why ? why.toUpperCase().slice(0, 12) : 'AWAY'), where: word === 'RDO' ? 'RDO' : (why ? `Away · ${why}` : 'Away'), when: off.hours?.[date] || whenOf(e), note: e?.note || '', entry: e, source: 'calendar' }
    }

    // A status somebody added in the portal (Theatre, Office, WFH, Not working), newest first.
    const own = [...mine].filter(e => ['theatre', 'office', 'wfh', 'notworking'].includes(e.kind)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]
    if (own) return addedRow(base, own)

    // A note on the calendar saying where they are ("Toni - TM office").
    const noted = noteStatus(person, [...(day?.nonSurgeonItems || []), ...(day?.otherRollup || [])])
    if (noted) {
      return {
        ...base, kind: noted.kind, where: noted.where, when: 'All day', note: noted.note || '', source: 'calendar note',
        short: noted.kind === 'office' ? 'OFFICE' : noted.kind === 'wfh' ? 'WFH' : noted.where.toUpperCase().slice(0, 12)
      }
    }

    // Theatre, read off the bookings: attended or planned.
    const theirs = cases.filter(c => onCase(person, c))
    if (theirs.length) {
      const places = [...new Set(theirs.map(c => shortHospital(c.hospital)).filter(Boolean))]
      const note = theirs.map(c => [c.patient, c.surgeon].filter(Boolean).join(' · ')).filter(Boolean).join('; ')
      return { ...base, kind: 'theatre', short: places.length === 1 ? places[0].toUpperCase().slice(0, 9) : 'THEATRE', where: places.join(' & ') || 'Theatre', when: 'All day', note, source: 'bookings', cases: theirs.length }
    }

    if (OFFICE_BY_DEFAULT.includes(email) && worksThatDay(person, date)) {
      return { ...base, kind: 'office', short: 'OFFICE', where: 'TechnoMed office', when: 'All day', source: 'default' }
    }
    return base
  }

  // Ben's boys week (Brent, 28 Nov 2026: "the week he has his boys and has
  // late starts and early finishes"): never where he is — that still comes
  // from everything above — but said on top of it.
  return people.map(person => {
    const email = person.email.toLowerCase()
    const mineAll = entries.filter(e => String(e.email || '').toLowerCase() === email)
    const boys = mineAll.find(e => e.kind === 'boysweek' && covers(e, date))
    const row = rowOf(person, entries.filter(e => e.kind !== 'boysweek'))
    return boys ? withBoysWeek(row, boys) : row
  })
}

/** "Meeting · 12–2:30pm — not available for cases", on whatever the row already says. */
function withBusy(row, { when, why, entry }) {
  const what = why && !/^(away|unavailable|unavailable for cases|not available)$/i.test(why) ? why : ''
  const words = `${what || 'Busy'} ${when} — not available for cases`
  const busy = { when, why: what, entry: entry || null }
  if (row.kind) return { ...row, note: [row.note, words].filter(Boolean).join(' · '), busy }
  return {
    ...row, kind: 'busy', short: /meeting/i.test(what) ? 'MEETING' : 'BUSY', where: what || 'Busy',
    when, note: 'Not available for cases', entry: entry || null, source: entry ? 'added' : 'calendar', busy
  }
}

export const BOYS_WEEK_NOTE = 'Boys week — late start, early finish'

function withBoysWeek(row, entry) {
  const note = [row.note, BOYS_WEEK_NOTE].filter(Boolean).join(' · ')
  if (!row.kind) {
    return { ...row, kind: 'boysweek', short: 'BOYS WK', where: 'Boys week', when: 'Late start · early finish', note: entry.note || '', entry, source: 'added', boysWeek: true }
  }
  return { ...row, note, boysWeek: true, boysEntry: entry }
}

/**
 * The day's other calendar items still worth listing in the Team sheet: not a
 * note about where someone is (who's where says it), not leave, and not the
 * daily List Order call (Brent, 25 Nov 2026: "The team tap page should have
 * killed those things").
 */
export function otherItemsWorthListing(items = [], people = WHO_PEOPLE) {
  return items.filter(item => item.kind !== 'leave'
    && !/^\s*list order\b/i.test(String(item.title || item.text || ''))
    && !people.some(person => noteStatus(person, [item])))
}

/** The whole-team page's groups, in the mock-up's order. */
export function groupWhosWhere(rows) {
  const order = [
    ['theatre', 'Theatre'], ['office', 'Office'], ['wfh', 'Working from home'], ['training', 'Training / travel'],
    ['off', 'Away / leave'], ['busy', 'Busy part of the day'], ['notworking', 'Not working'], ['boysweek', 'Boys week'], ['none', 'No entry']
  ]
  const keyOf = r => (!r.kind ? 'none' : (r.kind === 'away' || r.kind === 'leave') ? 'off' : r.kind)
  return order.map(([key, label]) => ({ key, label, rows: rows.filter(r => keyOf(r) === key) }))
    .filter(g => g.rows.length)
}
