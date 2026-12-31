import { inSituFor } from './priorImplants.js'
import { firstNameFrom, firstNamesWhereRepeated } from './firstName.js'
// ─── Derivation: calendar events → WeekPlan ───────────────────────────────────
// Pure. No fetching, no React, no dates from the ambient clock except the
// `generatedAt` that is passed in. This is what makes the same plan reusable by
// the UI, the text copy and the .docx export without any of them diverging.

import { classifyItem } from './itemKind.js'
import { readAwayTitle } from './away.js'
import { readTask, settleCopies } from './tasks.js'
import './types.js'
import {
  normaliseEvent, parseCaseTitle, detectHospital, stripIdentifiers, HOSPITALS, readBooking, isCancelled, isNotACase
} from './parse.js'
import { colourNameFor, colourHexFor, surgeonForColourName } from './colours.js'
import {
  formatWeekRange, formatDayHeading, weekdayName, formatTimeRange, formatClock,
  zonedCivil, parseDateStr, TZ, addCivilDays, toDateStr, mondayOf
} from './week.js'
import { tmLoanDispatches, alreadyTasked, dispatchTask } from './dispatch.js'
import { bySession, placesCollide } from './listPlace.js'
import { inventoryFor, suggestSupplyOnDay, askBeforeBorrowing } from './inventory.js'
import { rhhKitUndecided } from './traumaKits.js'
import { STAFF } from '../staffConfig.js'
import { whoIsOnCall, blockHours } from './onCall.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

// How a non-case event is classified. Order matters — the first match wins, so
// the more specific patterns are listed first. These are heuristics over
// free-text calendar titles, which is the only signal available.
// Checked before the meeting test: these are always flags, even when the title
// also reads like a meeting ("Handover: ..." contains a word the meeting
// pattern matches).
// A kit noun near a movement word. The gap is capped so a title that happens
// to mention a tray and, separately, a delivery does not become one task.
const KIT_NOUN = String.raw`(?:trays?|kits?|sets?|instruments?|loan|consignment|stock|implants?)`
const KIT_MOVE = String.raw`(?:transfer(?:s|red|ring)?|move[sd]?|moving|deliver(?:y|ed|ies)?|`
  + String.raw`collect(?:ion|ed)?|pick\s*-?\s*up|return(?:ed|ing)?|swap(?:ped)?|`
  + String.raw`sterilis\w*|steriliz\w*|courier(?:ed)?|drop\s*-?\s*off|send|sent|ship(?:ped|ment)?)`
// Kit with a destination and no verb — "Diplomat trays to Calvary" — which is
// how the team usually writes it. Anchored on a hospital rather than on "to",
// because a tray to anywhere would catch most of the calendar.
const SITE = String.raw`(?:RHH|Royal\s*Hobart|Calvary|Lenah|CLV|St\.?\s*Luke|St\.?\s*John|Hobart\s*Private)`
const KIT_ON_THE_MOVE = new RegExp(
  `\\b${KIT_NOUN}\\b[^.\\n]{0,24}\\b${KIT_MOVE}\\b`
  + `|\\b${KIT_MOVE}\\b[^.\\n]{0,24}\\b${KIT_NOUN}\\b`
  + `|\\b${KIT_NOUN}\\b\\s*(?:to|from|at|over\\s+to)\\s+${SITE}\\b`, 'i')

const PRIORITY_FLAG_RULES = [
  // Who is not there when the day starts goes at the top, where the morning
  // reads it (Brent, 8 Nov 2026: Ben's 9am appointment, "not available for an
  // early start", sat at the foot of the day).
  { kind: 'recurringStaffing', boxed: true, test: /late start|early start|early finish|reduced hours|boy'?s week|\bappointment\b|not available|unavailable/i },
  // "team leader" used to be in here, so a calendar entry naming one produced
  // a claim that competed with the portal's. That is how Mat could be shown as
  // Spine Team Leader during a week he was on TOIL: a stale entry nobody had
  // moved, read as fact, next to a rota that said otherwise. The portal owns
  // who the leader is; a handover is still a handover.
  { kind: 'handover', boxed: false, test: /handover/i },
  // On-call is deliberately separate from travel. Both used to be one rule, which
  // is how "Brent on call" ended up in the week's opening paragraph beside a
  // conference in another state. It is a standing rota, so it belongs on its day
  // and nowhere else.
  { kind: 'onCall', boxed: false, test: /on call|on-call/i },
  { kind: 'travel', boxed: false, test: /conference|offsite|off-site|travel|depart|flight/i },
  { kind: 'clinicalAlert', boxed: false, test: /revision|loan kit|resupply|urgent|shortage|recall/i },
  // Kit on the move: something somebody has to physically do, on a day.
  //
  // "CYLOX tray transfer" read as a meeting — "transfer" is in the grey-block
  // pattern — so it sat at the foot of the day under "Also on", below the
  // cases, which is where a thing that needs doing goes to be forgotten. The
  // one that did show in red only managed it by having "urgent" in its title.
  //
  // Matched as a kit word near a movement word, in either order, rather than
  // on "transfer" alone: a patient transfer is not a tray. Last in the list,
  // so the existing alert words keep the kind they already had.
  { kind: 'kitTask', boxed: false, test: KIT_ON_THE_MOVE }
]

// Checked only after the meeting test, so "Spine Logistics Meeting" renders as
// a grey-bar block (as the document does) rather than as a logistics flag.
const LATE_FLAG_RULES = [
  { kind: 'logistics', boxed: false, test: /sterilis|steriliz|stock|resupply/i }
]

// Meetings and named logistics entries get their own grey-bar block rather than
// being rolled into the "Other:" line.
const NON_SURGEON_BLOCK = /meeting|catch up|catch-up|transfer|logistics|handover|review|huddle/i

// Routine markers that belong on the "Other:" roll-up line.
const ROLLUP_HINT = /wfh|office|tm office|list order|day off|annual leave|personal leave|leave\b/i

// Bookings that were probably meant to be cases but did not parse. A title has
// to match `<Patient> <KIT> - <Surgeon>` with a *known* surgeon, so a locum, a
// spelling variant or initials quietly demoted the booking to a line of italic
// text. Anything carrying a separator or a surgeon's colour is called out
// instead, because a case that silently disappears is the worst failure this
// screen can have.
function looksLikeMisfiledCase(event, title) {
  if (event.allDay) return false
  if (isNotACase(title, event.description)) return false
  if (ROLLUP_HINT.test(title)) return false
  const hasSeparator = /\s+[-–—]\s+/.test(title)
  const wearsSurgeonColour = Boolean(surgeonForColourName(colourNameFor(event.colorId)))
  return hasSeparator || wearsSurgeonColour
}

function classifyFlag(title, rules) {
  for (const rule of rules) {
    if (rule.test.test(title)) return rule
  }
  return null
}

function isAlertFlag(kind) {
  return kind === 'clinicalAlert'
}

/** Groups events by the Hobart calendar day they start on. */
/** How far past the week a TM loan kit's case can be and still be sent within it. */
const DISPATCH_AHEAD_DAYS = 4

function bucketByDay(events, days, tz) {
  const buckets = new Map(days.map(d => [d, []]))
  for (const event of events) {
    const dayKeys = daysCovered(event, days, tz)
    for (const key of dayKeys) {
      if (buckets.has(key)) buckets.get(key).push(event)
    }
  }
  return buckets
}

// An all-day event spanning several days appears on each day it covers; a timed
// event belongs to the day it starts.
function daysCovered(event, days, tz) {
  if (event.allDay && event.startDate) {
    const from = event.startDate
    // Google's all-day end date is exclusive.
    const toExclusive = event.endDate || event.startDate
    return days.filter(d => d >= from && d < toExclusive || d === from)
  }
  if (!event.start) return []
  // A calendar entry with an unreadable date used to throw from inside the
  // timezone maths and take the whole week's plan with it. One bad booking should
  // cost that booking, not the plan.
  const at = new Date(event.start)
  if (Number.isNaN(at.getTime())) return []
  const civil = zonedCivil(at, tz)
  const key = `${civil.year}-${String(civil.month).padStart(2, '0')}-${String(civil.day).padStart(2, '0')}`
  return [key]
}

/**
 * The first name on call that day, from the calendar's on-call entries. A
 * weekend ends at 7:30 on the Monday, so an entry whose last day is a Monday
 * (the portal's own run Fri to Tue exclusive) is not shown on that Monday.
 * The team's older entries end on the Sunday (Fri to Mon exclusive) and show
 * Friday to Sunday as written (Brent, 5 Dec 2026: Sunday was missing).
 */
export function onCallOn(dayEvents, dayDate) {
  let main = null
  const covers = []
  for (const event of dayEvents) {
    const person = whoIsOnCall(event.title)
    if (!person) continue
    // A timed entry is someone covering part of the day (Brent, 9 Dec 2026:
    // "a note on the portal showing that I am covering for Mat on Saturday
    // from 10-4"): "Mat · Brent 10–4".
    if (!event.allDay && event.start && event.end) {
      const label = `${person.firstName} ${shortHours(event.start, event.end)}`
      if (!covers.includes(label)) covers.push(label)
      continue
    }
    if (event.allDay && event.startDate && event.endDate) {
      const last = new Date(Date.parse(`${event.endDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
      const isMonday = new Date(`${last}T00:00:00Z`).getUTCDay() === 1
      if (dayDate === last && last !== event.startDate && isMonday) continue
    }
    // A handover day (Brent, 31 Dec 2026: "Mat commenced today at 0700"):
    // Ben's block ends 0700 Thursday and Mat's starts then, both all-day
    // entries on the Thursday. The one with more of the day is on call.
    const share = event.allDay ? blockHours({ title: event.title, date: event.startDate, endDate: event.endDate })?.[dayDate] : null
    const hours = share ?? 24
    if (!main || hours > main.hours) main = { name: person.firstName, hours }
  }
  main = main?.name || null
  const parts = [main, ...covers].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** "10–4", "9:30–2:30" — Hobart time, no am/pm, for a chip. */
function shortHours(startIso, endIso) {
  const one = iso => formatClock(iso).replace(/:00(?=[ap]m)/, '').replace(/[ap]m$/, '')
  return `${one(startIso)}–${one(endIso)}`
}

/** What the team calls each site. */
const SHORT_NAME = {
  [HOSPITALS.CALVARY]: 'Calvary',
  [HOSPITALS.ST_JOHNS]: "St John's",
  [HOSPITALS.ST_LUKES]: "St Luke's"
}

// The order the week is read in: the two we are at constantly, then the Hobart
// campus we are at occasionally, then Launceston, then anywhere else.
const SITE_ORDER = [HOSPITALS.RHH, HOSPITALS.CALVARY, HOSPITALS.ST_JOHNS, HOSPITALS.ST_LUKES]
const siteRank = h => {
  const at = SITE_ORDER.indexOf(h)
  return at === -1 ? SITE_ORDER.length : at
}


/**
 * Who is away this week, from the leave already on the calendar.
 *
 * Mat was showing as Spine Team Leader through a week he spent on TOIL. Two
 * facts the app held at the same time, neither checked against the other —
 * and leave is the one the app is certain about, because it writes most of it
 * itself.
 *
 * Matched on the names the roster knows rather than on whatever words are in
 * the entry, so "Mat — TOIL", "Matthew Usher Annual Leave" and "Matt A/L" all
 * reach the same person, and an entry naming nobody reaches none.
 */
/** The staff a leave entry is about, by any name the team writes them under. */
function peopleNamedIn(text) {
  return STAFF.filter(person => {
    const names = [person.firstName, ...(person.aka || []), person.name.split(' ').pop()]
    return names.some(n => n && new RegExp(`\\b${n}\\b`, 'i').test(String(text || '')))
  })
}

// "Toni - Personal leave for today is doubled up." — Brent, 2 Nov 2026.
//
// The same leave can sit on both calendars the portal reads: typed by hand on
// Staff Leave ("Toni - PERSONAL LEAVE") and written by the portal on approval
// ("Toni Hoppitt — Personal Leave"), which falls back to the bookings calendar
// when it cannot write to Staff Leave. Different titles, different ids, so
// nothing caught it. One person away is said once a day: a later leave entry
// is dropped when everybody it names is already away that day. An entry naming
// nobody on the roster is always kept — it cannot be shown to be a repeat.
function oncePerPerson(items) {
  const away = new Set()
  return items.filter(item => {
    if (item.kind !== 'leave') return true
    // A timed entry (part of the day) is never a repeat and never hides an
    // all-day one (Brent, 11 Dec 2026).
    if (item.allDay === false) return true
    const people = peopleNamedIn(item.text || item.title).map(p => p.email)
    if (people.length && people.every(e => away.has(e))) return false
    people.forEach(e => away.add(e))
    return true
  })
}

function whoIsAway(dayPlans) {
  const found = new Map()
  for (const day of dayPlans) {
    const items = [...(day.nonSurgeonItems || []), ...(day.otherRollup || [])]
    for (const item of items) {
      if (item.kind !== 'leave') continue
      const text = String(item.text || item.title || '')
      // An Away entry (training day, RDO) is "not here" too, but it is not
      // leave — the chip says so (Brent, 24 Nov 2026).
      const away = readAwayTitle(item.title || item.text)
      for (const person of peopleNamedIn(text)) {
        const already = found.get(person.email) || { ...person, days: [], why: {}, reason: {}, hours: {}, wholeDay: {} }
        if (!already.days.includes(day.date)) already.days.push(day.date)
        // A timed entry ("Mat — Away · 11:30am–2:30pm") is part of the day,
        // not all of it (Brent, 11 Dec 2026: a 12–2:30 meeting read as Mat
        // away all day). Kept as `hours`; any all-day entry that day wins.
        if (item.allDay === false && item.time) {
          if (!already.wholeDay[day.date]) already.hours[day.date] = [already.hours[day.date], item.time].filter(Boolean).join(', ')
        } else {
          already.wholeDay[day.date] = true
          delete already.hours[day.date]
        }
        // The reason too ("Conference"), so the who's-where strip can say it
        // even for an entry the portal has no record of (Brent, 25 Nov 2026).
        if (away?.reason && away.reason !== away.word && !already.reason[day.date]) already.reason[day.date] = away.reason
        if (away && !already.why[day.date]) already.why[day.date] = away.word
        else if (!away) already.why[day.date] = 'Leave'
        found.set(person.email, already)
      }
    }
  }
  return [...found.values()].map(p => ({
    email: p.email, firstName: p.firstName, name: p.name, days: p.days, why: p.why,
    ...(Object.keys(p.reason).length ? { reason: p.reason } : {}),
    ...(Object.keys(p.hours).length ? { hours: p.hours } : {})
  }))
}

function caseCountLine(allCases, nonSurgeonItems) {
  // Cancelled bookings still appear in the day, struck through, but they are not
  // cases anybody is going to. Counting them would have the plan promise four
  // cases on a day with three.
  //
  // Nor are the ones the hospital told us about and said we are not needed at.
  // They stay on the day — it is why a theatre is busy and why a surgeon is
  // unavailable — but counting them staffs the day for cases nobody is going
  // to, which is the one thing this line is used for.
  const onTheDay = allCases.filter(c => !c.cancelled)
  const cases = onTheDay.filter(c => !c.notRequired)
  const calledOff = allCases.length - onTheDay.length
  const notNeeded = onTheDay.length - cases.length
  const suffix = [
    calledOff ? `${calledOff} cancelled` : '',
    notNeeded ? `${notNeeded} we are not needed at` : ''
  ].filter(Boolean).map(part => ` · ${part}`).join('')
  if (cases.length === 0) {
    if ((calledOff || notNeeded) && !nonSurgeonItems.length) {
      return `No surgical cases${suffix.replace(' · ', ' — ')}`
    }
    if (nonSurgeonItems.length === 1) return `No surgical cases — 1 internal meeting${suffix}`
    if (nonSurgeonItems.length > 1) return `No surgical cases — ${nonSurgeonItems.length} internal meetings${suffix}`
    return 'No surgical cases'
  }
  const byHospital = new Map()
  for (const c of cases) byHospital.set(c.hospital, (byHospital.get(c.hospital) || 0) + 1)
  const shortName = h => SHORT_NAME[h] || h
  // Same order the case blocks use, so the count line reads in the order the
  // reader is about to scan.
  const rank = siteRank
  const breakdown = [...byHospital.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([h, n]) => `${n} ${shortName(h)}`).join(', ')
  return `${cases.length} case${cases.length === 1 ? '' : 's'} — ${breakdown}${suffix}`
}

// Morning, then anything nobody has told us about, then the afternoon.
//
// Not "known before unknown", which is what this did first and which read
// backwards on a real day: Thursday has several RHH cases with no recorded
// order and one Calvary case known to be an afternoon list, and ranking
// unknown last put the afternoon one on top.
//
// An ordinary list starts in the morning and runs on, so a case nobody has
// rung about belongs in the middle — after a list known to be first up, and
// before one known to be after lunch.
const MORNING = 0
const UNKNOWN = 50
const AFTERNOON = 100

/**
 * How early a hospital's day starts, for ordering the groups.
 *
 * Only the cases somebody is actually going to count — a case we are not
 * needed at, or one called off, must not drag a hospital up or down the day on
 * behalf of people who are not attending it.
 */
function startsAt(cases) {
  const going = cases.filter(c => !c.cancelled && !c.notRequired)
  const pool = going.length ? going : cases
  if (!pool.length) return UNKNOWN

  let earliest = Infinity
  for (const c of pool) {
    const place = c.listPlace
    const known = place?.session || place?.position
    const base = !known ? UNKNOWN
      : place.session === 'afternoon' ? AFTERNOON
        : place.session === 'morning' ? MORNING
          // A position with no session is an order within an ordinary day.
          : UNKNOWN
    const at = known && place.session ? base + (place.position || 1) : base
    earliest = Math.min(earliest, at)
  }
  return earliest
}

function groupByHospital(cases) {
  const order = []
  const map = new Map()
  for (const c of cases) {
    if (!map.has(c.hospital)) { map.set(c.hospital, []); order.push(c.hospital) }
    map.get(c.hospital).push(c)
  }
  // Whichever hospital runs first is read first.
  //
  // This used to be a fixed rank — RHH, then Calvary, then the rest — which is
  // the order the emailed document always used and is right on an ordinary
  // day. It is wrong on the days that matter: a Calvary morning list sat
  // underneath an RHH afternoon one, so the page said the opposite of the
  // running order somebody had just entered.
  //
  // The fixed rank is still the tie-break, for the days nobody has rung about.
  order.sort((a, b) => {
    const first = startsAt(map.get(a))
    const second = startsAt(map.get(b))
    if (first !== second) return first - second
    return siteRank(a) - siteRank(b) || a.localeCompare(b)
  })
  return order.map(hospital => ({
    hospital,
    // By the clock first, which is the order the calendar was laid out in, and
    // then by the running order the hospital gave us where anybody has recorded
    // one. A recorded place beats an assumed one.
    cases: withDaySupplies(byList(bySession(
      map.get(hospital).slice().sort((a, b) => String(a.start).localeCompare(String(b.start))))), hospital)
  }))
}

/**
 * Each surgeon's cases together, in the order their lists start.
 *
 * "The JPW cases are split in the portal with the Imogen Ibbett case probably
 * due to timing … the JPW and Ibbett lists are two separate lists running
 * concurrently" — Brent, 4 Nov 2026. Sorting a hospital by the clock
 * interleaves two theatres' lists; grouping by surgeon keeps each list whole.
 * Within a surgeon the order is unchanged — the clock, then any running order
 * the hospital gave — and the surgeon whose first case is earliest comes first.
 */
/**
 * The day's cases in list order when they are one list (Aimee via Brent,
 * 21 Dec 2026: Fowler 1st, Dubey 2nd, Fowler 3rd at the RHH were drawn
 * Fowler, Fowler, Dubey). Two surgeons claiming the same place are two
 * theatres (placesCollide), kept apart by surgeon as before.
 */
export function byList(cases) {
  const placed = cases.filter(c => !c.cancelled && !c.notRequired && c.listPlace?.position)
  // Only two or more surgeons with places on one numbered list say it is one
  // list; otherwise each surgeon's cases stay together as before.
  const surgeons = new Set(placed.map(c => String(c.surgeon || '').trim().toLowerCase()))
  if (surgeons.size < 2 || placesCollide(cases)) return bySurgeon(cases)
  return cases
}

export function bySurgeon(cases) {
  const order = []
  const groups = new Map()
  for (const c of cases) {
    const key = String(c.surgeon || '').trim().toLowerCase() || `\u0000${order.length}`
    if (!groups.has(key)) { groups.set(key, []); order.push(key) }
    groups.get(key).push(c)
  }
  return order.flatMap(key => groups.get(key))
}

/**
 * Each unstated supply suggested with the day in view: the first cases at a
 * hospital take its consigned sets, and the next one is told where its kit
 * comes from instead (suggestSupplyOnDay). A case that has said loan does not
 * use up a shelf set; one that has said consignment does.
 */
function withDaySupplies(cases, hospital) {
  const taken = new Map()
  return cases.map(c => {
    if (c.cancelled || !c.supplies?.length) return c
    const supplies = c.supplies.map(entry => {
      const item = inventoryFor(entry.system)
      if (!item || entry.navigation) return entry
      if (entry.supply && entry.supply !== 'Consignment') return entry
      const nth = (taken.get(item) || 0) + 1
      taken.set(item, nth)
      if (entry.supply) return entry
      // Past the shelf with only RHH's trauma kit in reach: asked, not given
      // (Brent, 10 Dec 2026) — `ask` is what the card's "RHH kit? Ask" reads.
      const ask = askBeforeBorrowing(entry.system, c.hospital || hospital, nth)
      return { ...entry, suggested: suggestSupplyOnDay(entry.system, c.hospital || hospital, nth), ...(ask ? { ask: true } : {}) }
    })
    const rhhKitAsk = rhhKitUndecided({ hospital: c.hospital || hospital, supplies,
      notes: (c.notes || []).map(n => n.text) }).map(x => x.name)
    return { ...c, supplies, ...(rhhKitAsk.length ? { rhhKitAsk } : {}) }
  })
}

// ─── Derived prose (§6.1, §6.3) ─────────────────────────────
// Templated from what the events actually say. Deliberately mechanical: it
// states what is on rather than trying to imitate a person's editorial voice.

/**
 * The days something falls on, short enough to sit in brackets.
 *
 * A run becomes a range — Mon–Thu, which is what a Boy's Week is — and
 * anything else is listed. One day is just that day, which is the case that
 * started this: a Friday arrangement read as a standing one because nothing
 * said Friday.
 */
function whichDays(dates) {
  const names = [...new Set(dates)].sort().map(d => weekdayName(d).slice(0, 3))
  if (names.length === 1) return names[0]
  // Consecutive in the week they were taken from, so a gap stays a list.
  const sorted = [...new Set(dates)].sort()
  const consecutive = sorted.every((d, i) =>
    i === 0 || Date.parse(`${d}T00:00:00Z`) - Date.parse(`${sorted[i - 1]}T00:00:00Z`) === 86400000)
  return consecutive && names.length > 2
    ? `${names[0]}–${names[names.length - 1]}`
    : names.join(', ')
}

function listPhrase(items) {
  if (items.length === 0) return ''
  if (items.length === 1) return items[0]
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
function countWord(n) {
  return COUNT_WORDS[n] || String(n)
}

function buildSummaryLine(allCases, surgeons, days) {
  if (allCases.length === 0) {
    const meetings = days.reduce((n, d) => n + d.nonSurgeonItems.length, 0)
    return meetings
      ? `No surgical cases this week; ${meetings} internal meeting${meetings === 1 ? '' : 's'} scheduled.`
      : 'No surgical cases or meetings scheduled this week.'
  }

  const headline = []
  for (const day of days) {
    for (const flag of day.flags) {
      if (flag.kind === 'travel') headline.push(flag.text)
    }
  }
  const unique = [...new Set(headline)].slice(0, 3)

  const base = `${allCases.length} surgical case${allCases.length === 1 ? '' : 's'} across `
    + `${countWord(surgeons.length)} surgeon${surgeons.length === 1 ? '' : 's'}`
  return unique.length ? `${base}, plus ${listPhrase(unique)}.` : `${base}.`
}

/**
 * The short paragraph at the top of the week.
 *
 * Only what changes the week's coverage. It has been trimmed twice, and what came
 * out is as informative as what stayed:
 *
 *   colour faults — the calendar is the colour now, so there is nothing to fault
 *   on-call       — a standing rota, and it appears on its own day anyway
 *   handovers     — the team leader arrangement is known; it is not week news
 *
 * Someone away interstate does belong here, because it is the one thing that
 * changes who can physically cover a list.
 */
function buildNotes(days) {
  const parts = []
  const travel = [...new Set(days.flatMap(d => d.flags.filter(f => f.kind === 'travel').map(f => f.text)))]
  if (travel.length) parts.push(`${listPhrase(travel)}; factor into on-site coverage.`)

  const alerts = [...new Set(days.flatMap(d => d.flags.filter(f => isAlertFlag(f.kind)).map(f => f.text)))]
  if (alerts.length) parts.push(`${listPhrase(alerts)}.`)

  return parts.join(' ') || 'No outstanding issues flagged for this week.'
}

// ─── Key flags (§6.7) ───────────────────────────────────────

function buildKeyFlags(allCases, days, surgeons) {
  const flags = []

  if (allCases.length) {
    const perSurgeon = surgeons.map(surgeon => {
      const own = allCases.filter(c => c.surgeon === surgeon)
      const dayNames = [...new Set(own.map(c => weekdayName(c.dayDate).slice(0, 3)))]
      const hospitals = [...new Set(own.map(c => c.hospital === HOSPITALS.CALVARY ? 'Calvary' : c.hospital))]
      return `${surgeon} (${own.length} case${own.length === 1 ? '' : 's'} ${dayNames.join('/')}, ${hospitals.join(' & ')})`
    })
    flags.push({ label: 'Surgeon load', text: perSurgeon.join(', ') + '.' })
  }

  const byKind = kind => [...new Set(days.flatMap(d => d.flags.filter(f => f.kind === kind).map(f => f.text)))]

  const handover = byKind('handover')
  if (handover.length) flags.push({ label: 'Team leader handover', text: listPhrase(handover) + '.' })

  // ── Staffing, with the day it is on ──
  //
  // "Ben's early finish this week is only Friday at 2.30pm. It's listed in the
  // portal as a note at the bottom of each day under staffing. It's JUST
  // Friday on his non-Boy weeks."
  //
  // The day flags were right all along — the entry is on the Friday and shows
  // on the Friday. This line was the problem: it collected the text off
  // whichever days carried it and threw the days away, so a Friday
  // arrangement appeared under the week as "Ben - EARLY FINISH 2.30pm" with
  // nothing to say when. Read next to a day, that is a statement about that
  // day; read under a week, it is a statement about the week. Both wrong.
  //
  // It says which days now. The Boy's Week entry really does run Monday to
  // Thursday and will say so, which is the same fact told properly rather than
  // two different-looking rules.
  const staffingDays = new Map()
  for (const day of days) {
    for (const flag of day.flags) {
      if (flag.kind !== 'recurringStaffing' && flag.kind !== 'staffing') continue
      if (!staffingDays.has(flag.text)) staffingDays.set(flag.text, [])
      staffingDays.get(flag.text).push(day.date)
    }
  }
  const staffing = [...staffingDays.entries()]
    .map(([text, on]) => `${text} (${whichDays(on)})`)
  if (staffing.length) flags.push({ label: 'Staffing', text: listPhrase(staffing) + '.' })

  const travel = byKind('travel')
  if (travel.length) flags.push({ label: 'Travel', text: listPhrase(travel) + '.' })

  const logistics = [
    ...byKind('logistics'),
    ...byKind('kitTask'),
    ...[...new Set(days.flatMap(d => d.otherRollup.filter(o => /list order/i.test(o.text)).map(() => 'Daily List Order call')))]
  ]
  if (logistics.length) flags.push({ label: 'Logistics', text: listPhrase([...new Set(logistics)]) + '.' })

  const alerts = byKind('clinicalAlert')
  if (alerts.length) flags.push({ label: 'Clinical alerts', text: listPhrase(alerts) + '.' })

  const unrecognised = days.flatMap(d => d.needsAttention || [])
  if (unrecognised.length) {
    flags.push({
      label: 'Bookings needing attention',
      text: `${unrecognised.length} booking${unrecognised.length === 1 ? '' : 's'} on the calendar `
        + `could not be read as a case and ${unrecognised.length === 1 ? 'is' : 'are'} not counted above — `
        + unrecognised.map(u => `"${u.text}"`).join('; ')
        + '. Check the title reads "<Patient> <KIT> - <Surgeon>" with a known surgeon.'
    })
  }

  // Always present, so a reader can see the check ran even in a clean week.
  // No colour-coding summary. It restated, in a paragraph of prose, what the
  // per-case markers already say in place, and it was the longest thing on the
  // page while being the least actionable. The colour data is still used where it
  // does work: attributing a surgeon to a booking whose title does not name one.
  return flags
}

/**
 * @param {Array<object>} rawEvents  Google Calendar events (bookings + leave)
 * @param {{ startDate: string, endDate: string, days: string[] }} window
 * @param {{ generatedAt?: string, tz?: string }} [opts]
 * @returns {import('./types.js').WeekPlan}
 */
export function buildWeekPlan(rawEvents, window, opts = {}) {
  const tz = opts.tz || TZ
  const generatedAt = opts.generatedAt || new Date().toISOString()
  const days = window.days
  const events = (rawEvents || []).map(normaliseEvent)
  const buckets = bucketByDay(events, days, tz)

  // First pass: identify every case, so the colour check knows which surgeons
  // actually have work this week.
  const allCases = []
  for (const dayDate of days) {
    for (const event of buckets.get(dayDate) || []) {
      // The colour is a real signal, not decoration: the team's guide exists so
      // surgeon allocation is visible at a glance. Where the title does not
      // name a surgeon, the colour is allowed to.
      const colourSurgeon = surgeonForColourName(colourNameFor(event.colorId))
      if (event.allDay) continue
      // One reader for the whole booking, shared with the calendar view, so each
      // fact lands in exactly one field however the booking is written and both
      // screens say the same thing. See readBooking.
      const read = readBooking(event.rawTitle, event.description,
        { colourSurgeon, knownPatient: event.knownPatient })
      if (!read) continue
      allCases.push({
        id: event.id,
        // Struck through and not counted, rather than dropped. See isCancelled.
        cancelled: isCancelled(event.rawTitle, event.description) || undefined,
        // Carried through to the card. It was being read and then left behind.
        selfFunding: read.selfFunding,
        selfFundingQuote: read.selfFundingQuote,
        patient: read.patient,
        // The given name from the notes; kept below only where the surname
        // repeats that week (Brent, 21 Dec 2026).
        firstName: firstNameFrom(event.description, read.patient) || undefined,
        // Booked, not yet named. The kit still has to be there.
        awaitingName: read.awaitingName,
        surgeon: read.surgeon,
        // The title's raw middle section is not kept: it ran the operation and
        // the system together, which is exactly the ambiguity being removed.
        operation: read.operation,
        system: read.system,
        supply: read.supply,
        // The supply for each system named, where there is more than one.
        //
        // `supply` is a single answer for the whole booking, and on a case
        // with two systems it is whichever one was read first — so a card
        // reading "Mariner / E4 Global BMD PLIF · Distributor Loan" said both
        // were on loan when only the Mariner was. Reported exactly that way.
        supplies: read.supplies,
        kit: read.kit,
        // Who attended, or who is covering. Written into the title by
        // markAttendance when a usage form is scanned.
        rep: read.rep || undefined,
        // Who the team leader allocated. See Task 10 / EditBooking.
        planned: read.planned?.length ? read.planned : undefined,
        // Whatever the title said that no field claimed. Shown rather than
        // dropped — see leftoverOf in parse.js.
        unread: read.unread || undefined,
        navigation: read.navigation,
        // Booked but not used on the day, and no implants used (Brent, 30 Nov /
        // 1 Dec 2026). Read off the notes; the card says so.
        navigationNotUsed: read.navigationNotUsed || undefined,
        noImplantsUsed: read.noImplantsUsed || undefined,
        // Told about, not attending. Drawn quietly and labelled, rather than
        // looking like every other case on the day.
        notRequired: read.notRequired,
        // Where we are on the hospital's running order, once somebody has rung
        // and been told. The fact that decides who is on site at half seven.
        listPlace: read.listPlace,
        etbs: read.etbs,
        brainlab: read.brainlab,
        hospital: detectHospital(event.location, event.description, { caseEvent: true }),
        start: event.start,
        end: event.end,
        calendarColorName: colourNameFor(event.colorId) || undefined,
        // What the booking is drawn in. Taken from the calendar so the app and
        // Google cannot disagree about a case's colour.
        colourHex: colourHexFor(event.colorId) || undefined,
        surgeonSource: read.surgeonSource,
        // What the team wrote in the booking that no field has a name for: why
        // a case moved, who called it in, what still has to be ordered. The plan
        // used to show a tidy case while the calendar held the reason it moved.
        notes: (read.notes || []).map(text => ({ text, kind: 'booking' })),
        // An extension, a connection to an existing construct, a revision: the
        // team leader finds what is in situ. Not when the booking already says
        // what is in there — written, set by hand, or a removal's own kit
        // (inSituFor in priorImplants.js). The note is the card's flag
        // ("Diplomat in situ", Brent 18 Nov 2026).
        ...(() => {
          const s = inSituFor({ title: event.rawTitle, operation: read.operation, notes: read.notes, kit: read.kit })
          return { inSitu: s.inSitu || undefined, inSituNote: s.note || undefined }
        })(),
        dayDate,
        _event: event
      })
    }
  }
  // ── TM loan kits to send out (Brent, 5 Nov 2026) ──
  // A kit for Monday or Tuesday has to leave the Friday before, so the week
  // also looks at the four days after it: bookings there are read only to
  // work out what has to be sent on a day of this week.
  const lastDay = days[days.length - 1]
  const ahead = Array.from({ length: DISPATCH_AHEAD_DAYS },
    (_, i) => toDateStr(addCivilDays(parseDateStr(lastDay), i + 1)))
  const aheadBuckets = bucketByDay(events, ahead, tz)
  const aheadCases = []
  for (const dayDate of ahead) {
    for (const event of aheadBuckets.get(dayDate) || []) {
      if (event.allDay) continue
      const read = readBooking(event.rawTitle, event.description, {
        colourSurgeon: surgeonForColourName(colourNameFor(event.colorId)), knownPatient: event.knownPatient
      })
      if (!read) continue
      aheadCases.push({
        id: event.id, date: dayDate, start: event.start, surgeon: read.surgeon, supplies: read.supplies,
        cancelled: isCancelled(event.rawTitle, event.description) || undefined,
        hospital: detectHospital(event.location, event.description, { caseEvent: true })
      })
    }
  }
  // A first name shows only where the surname repeats that week.
  const kept = firstNamesWhereRepeated(allCases, c => toDateStr(mondayOf(parseDateStr(c.dayDate))))
  allCases.forEach((c, i) => { if (!kept[i].firstName) delete c.firstName })
  const dispatches = tmLoanDispatches([...allCases.map(c => ({ ...c, date: c.dayDate })), ...aheadCases])

  const surgeonsWithCases = [...new Set(allCases.map(c => c.surgeon))]

  // Second pass: note where a surgeon was inferred from a colour rather than named.
  for (const c of allCases) {
    if (c.surgeonSource === 'colour') {
      // Attributed *by* its colour, so checking it against its colour would
      // report a fault that cannot exist. Say where the surgeon came from
      // instead, so the inference is visible rather than silent.
      c.notes.push({
        text: `Surgeon read from the calendar colour (${c.calendarColorName}) — the title does not name one`,
        kind: 'info'
      })
      continue
    }
    // No colour check. The plan now draws each case in the colour its booking
    // actually carries, so there is nothing left to check it against — a booking
    // cannot disagree with itself. The guide is a booking convention the team
    // already knows, and a note telling them a case is the wrong colour told them
    // something they could see.
  }

  // Third pass: the day blocks.
  const dayPlans = settleCopies(days.map(dayDate => {
    const dayEvents = buckets.get(dayDate) || []
    const cases = allCases.filter(c => c.dayDate === dayDate)
    const caseIds = new Set(cases.map(c => c.id))

    /** @type {import('./types.js').DayFlag[]} */
    const flags = []
    const nonSurgeonItems = []
    const otherRollup = []
    const needsAttention = []
    const tasks = []

    for (const event of dayEvents) {
      if (caseIds.has(event.id)) continue

      // A job somebody has to do, as opposed to an operation. Taken first: the
      // prefix is unambiguous, and nothing after this should get the chance to
      // read "TASK: Get Athlet back from RHH" as a meeting and roll it up with
      // the things nobody acts on.
      const task = readTask(event.title, event.description)
      if (task) {
        tasks.push({ ...task, id: event.id, date: dayDate })
        continue
      }

      // "There is another calendar entry down the bottom for team leader, but
      // that's a double up as well. That doesn't need to be there."
      //
      // "Ben - Spine Team Leader" is a real all-day entry on the calendar and
      // it was falling through to the day's other items, so the page said who
      // the leader was twice: once in the strip at the top that can change it,
      // and once as a line nobody can act on.
      //
      // Dropped from the day rather than from the calendar. The entry is how
      // the roster is kept and it stays exactly where it is; it is simply not
      // news on a page that already carries the answer. A handover is still a
      // handover and still shows — that is an event, not a standing fact.
      if (/team\s*leader/i.test(event.title) && !/handover/i.test(event.title)) continue
      // An untitled event used to be skipped outright, which meant it vanished
      // from the app while still sitting on the calendar.
      const title = stripIdentifiers(event.title) || '(untitled booking)'

      const timeRange = formatTimeRange(event.start, event.end, tz)
      // Leave, rostered hours, a meeting, a reminder. The merged view shows
      // these alongside cases and has to say which is which — a week's planning
      // information read as one undifferentiated list otherwise.
      const { kind, label: kindLabel } = classifyItem({
        title: event.title, description: event.description,
        colourName: colourNameFor(event.colorId)
      })
      const shared = {
        kind,
        kindLabel,
        colourHex: colourHexFor(event.colorId) || undefined,
        start: event.start || undefined,
        end: event.end || undefined,
        allDay: Boolean(event.allDay),
        time: timeRange || undefined
      }
      const asFlag = rule => {
        flags.push({ text: timeRange && !event.allDay ? `${title} · ${timeRange}` : title, kind: rule.kind, boxed: rule.boxed })
      }

      // Leave and away are "not here", never an alert — "Mat — Away ·
      // Conference" was a travel banner over the cases for the word Conference,
      // as well as Mat on the who's-where strip (Brent, 25 Nov 2026).
      const isAway = kind === 'leave'
      const priority = isAway ? null : classifyFlag(title, PRIORITY_FLAG_RULES)
      if (priority) { asFlag(priority); continue }

      if (!event.allDay && NON_SURGEON_BLOCK.test(title)) {
        nonSurgeonItems.push({ ...shared, title, text: timeRange ? `${title} · ${timeRange}` : title })
        continue
      }

      const late = isAway ? null : classifyFlag(title, LATE_FLAG_RULES)
      if (late) { asFlag(late); continue }
      if (looksLikeMisfiledCase(event, title)) {
        needsAttention.push({
          ...shared,
          id: event.id,
          title,
          text: timeRange ? `${title} · ${timeRange}` : title,
          reason: /\s+[-–—]\s+/.test(title)
            ? 'Reads like a case but the surgeon was not recognised'
            : `Coloured as a surgeon's case but the title does not parse`,
          start: event.start || undefined,
          end: event.end || undefined
        })
        continue
      }
      otherRollup.push({
        ...shared,
        title,
        text: event.allDay ? `${title} (all day)` : (timeRange ? `${title} ${timeRange}` : title)
      })
    }

    // What is in situ (Brent, 9 Nov 2026): one flag per case, for the team
    // leader, until the Dropbox usage files are redacted and it can be looked
    // up automatically.
    for (const c of cases) {
      if (!c.inSitu || c.cancelled || c.notRequired) continue
      const who = [c.patient, c.surgeon].filter(Boolean).join(' · ')
      flags.push({
        kind: 'inSitu', boxed: true,
        text: `Check what is in situ — ${who} (${c.inSitu}): team leader to find the previous usage in Dropbox.`,
        // The answer is looked up for this case (api/_inSitu.js, Brent 17 Nov
        // 2026) and drawn in place of the text once it comes.
        inSituCase: { id: c.id, patient: c.patient, surgeon: c.surgeon, date: dayDate, inSitu: c.inSitu, who }
      })
    }

    // Boxed recurring-staffing flags first, then the rest — flags render above
    // the hospital subheading (§6.4.4).
    flags.sort((a, b) => Number(b.boxed) - Number(a.boxed))

    return {
      date: dayDate,
      weekday: weekdayName(dayDate),
      caseCountLine: caseCountLine(cases, nonSurgeonItems),
      flags,
      casesByHospital: groupByHospital(cases.map(stripInternals)),
      // Kit to move, trays to get back, things to restock. Not operations, and
      // the part of the week that actually goes wrong.
      tasks,
      nonSurgeonItems,
      otherRollup: oncePerPerson(otherRollup),
      needsAttention,
      // Who is on call, shown on the day itself (Brent, 5 Dec 2026: "you
      // shouldn't need to tap the day or the team tab to see who is on call").
      onCall: onCallOn(dayEvents, dayDate)
    }
  }))

  const surgeons = surgeonsWithCases.slice().sort()
  const hospitals = [...new Set(allCases.map(c => c.hospital))]
  const hospitalLabel = hospitals.length
    ? hospitals.map(h => h === HOSPITALS.CALVARY ? 'Calvary (Lenah Valley)' : h).join(' & ')
    : 'No hospitals booked'

  const startCivil = parseDateStr(window.startDate)
  const endCivil = parseDateStr(window.endDate)
  const fridayCivil = parseDateStr(days[4])

  // Each dispatch on its day, unless a real task already covers it.
  const realTasks = dayPlans.flatMap(d => d.tasks || [])
  for (const dispatch of dispatches) {
    const day = dayPlans.find(d => d.date === dispatch.date)
    if (!day || alreadyTasked(dispatch, realTasks)) continue
    day.tasks = [...(day.tasks || []), dispatchTask(dispatch)]
  }

  return {
    weekStart: window.startDate,
    weekEnd: window.endDate,
    title: `TechnoMed Clinical Plan — ${formatWeekRange(window.startDate, window.endDate)}`,
    // The exported document must carry both the range and the hospitals (§6.1).
    subtitle: `${formatDayHeading(days[0])} – ${formatDayHeading(days[4])} ${fridayCivil.year} · ${hospitalLabel}`
      .replace(`${MONTHS[startCivil.month - 1]} –`, '–'),
    summaryLine: buildSummaryLine(allCases, surgeons, dayPlans),
    surgeons,
    notes: buildNotes(dayPlans),
    days: dayPlans,
    // Who is on leave this week, so anything that depends on somebody being
    // here can check rather than assume. See whoIsAway.
    away: whoIsAway(dayPlans),
    keyFlags: buildKeyFlags(allCases, dayPlans, surgeons),
    readings: buildReadings(days, buckets, allCases),
    lastGeneratedAt: generatedAt,
    _endYear: endCivil.year
  }
}

/**
 * What the plan made of every booking in the window, side by side with what was
 * typed into the calendar.
 *
 * Bookings are free text, so the plan is always an interpretation of them. Until
 * now that interpretation was invisible: a booking read the wrong way looked
 * exactly like a booking entered the wrong way, and there was no way to tell
 * which — or to see that a case had been dropped entirely. This makes the
 * interpretation inspectable, so a title that reads badly can be either retyped
 * or reported.
 *
 * Identifiers are stripped, as everywhere else — a diagnostic is not a licence to
 * show more than the plan does.
 */
function buildReadings(days, buckets, allCases) {
  const readCases = new Map(allCases.map(c => [c.id, c]))
  const out = []

  for (const dayDate of days) {
    for (const event of buckets.get(dayDate) || []) {
      const title = stripIdentifiers(event.rawTitle || '')
      if (!title) continue
      const read = readCases.get(event.id)
      out.push({
        date: dayDate,
        title,
        // First line only. The rest is usually logistics prose, and the point
        // here is what the plan read, not to reproduce the note.
        note: stripIdentifiers((event.description || '').split(/\r?\n/).find(l => l.trim()) || ''),
        colour: colourNameFor(event.colorId) || undefined,
        allDay: Boolean(event.allDay),
        read: read
          ? {
            patient: read.patient,
            surgeon: read.surgeon,
            surgeonSource: read.surgeonSource,
            operation: read.operation,
            system: read.system,
            supply: read.supply,
            kit: read.kit
          }
          : undefined,
        // Why it is not on the plan as a case. An all-day entry or a meeting is
        // expected; a booking that looks like a case but did not parse is not.
        status: read ? 'case' : (event.allDay ? 'all-day entry' : 'not read as a case')
      })
    }
  }
  return out
}

// The internal helpers used during derivation never reach the rendered plan.
function stripInternals(c) {
  const { dayDate, _event, ...rest } = c
  return rest
}
