// The patient's first name on the calendar title when a surname repeats that
// week (Brent, 21 Dec 2026: "yes, add the first name to the calendar titles").
// The first name comes from the booking's own notes ("Patient: Sam Example");
// the title becomes "Example, Sam DIPLOMAT - Thani". Only the title is changed,
// each write checked against the version read (If-Match), and never fatal.
import { getGoogleToken, getCalendarId, calendarChanged, CALENDAR_SCOPE_READONLY, CALENDAR_SCOPE_WRITE } from './_googleCalendar.js'
import { readBooking, isCancelled, plainDescription } from '../src/clinicalPlan/parse.js'
import { firstNameFrom, titlesToAddFirstNames } from '../src/clinicalPlan/firstName.js'
import { mondayOf, parseDateStr, toDateStr, addCivilDays } from '../src/clinicalPlan/week.js'

const weekOf = date => toDateStr(mondayOf(parseDateStr(date)))

/** Bookings between two days as {id, title, patient, firstName, date, cancelled, etag}. */
export function casesFromEvents(events) {
  const out = []
  for (const e of events || []) {
    if (!e?.start?.dateTime || e.status === 'cancelled') continue
    const title = String(e.summary || '')
    const description = plainDescription(String(e.description || ''))
    const read = readBooking(title, description)
    if (!read?.patient) continue
    out.push({
      id: e.id, title, etag: e.etag, patient: read.patient,
      firstName: firstNameFrom(description, read.patient) || undefined,
      date: String(e.start.dateTime).slice(0, 10),
      cancelled: isCancelled(title, description) || undefined
    })
  }
  return out
}

/**
 * Adds the first names for the weeks from `from` for `days`. `deps` lets tests
 * stand in for Google: list(fromDate, toDate) → events, patch(id, summary, etag).
 */
export async function addFirstNamesToTitles({ from, days = 21 } = {}, deps = {}) {
  // Off under vitest unless asked for: other tests count their fetches.
  if (!deps.list && process.env.VITEST && process.env.FIRSTNAME_TITLES !== 'on') return { skipped: true }
  const list = deps.list || listEvents
  const patch = deps.patch || patchTitle
  const start = weekOf(from)
  const end = toDateStr(addCivilDays(parseDateStr(from), days))
  const cases = casesFromEvents(await list(start, end))
  const want = titlesToAddFirstNames(cases, weekOf)
  const byId = new Map(cases.map(c => [c.id, c]))
  const done = [], failed = []
  for (const w of want) {
    try { await patch(w.id, w.title, byId.get(w.id)?.etag); done.push(w.id) } catch (err) { failed.push({ id: w.id, error: String(err.message).slice(0, 120) }) }
  }
  if (done.length && !deps.patch) calendarChanged()
  return { checked: cases.length, retitled: done.length, failed }
}

async function listEvents(fromDate, toDate) {
  const token = await getGoogleToken(CALENDAR_SCOPE_READONLY)
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(getCalendarId())}/events`
  const events = []
  let pageToken = ''
  for (let i = 0; i < 10; i++) {
    const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '250',
      timeMin: `${fromDate}T00:00:00+10:00`, timeMax: `${toDate}T23:59:59+11:00` })
    if (pageToken) q.set('pageToken', pageToken)
    const r = await fetch(`${base}?${q}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`Calendar read failed (${r.status})`)
    const body = await r.json()
    events.push(...(body.items || []))
    if (!body.nextPageToken) break
    pageToken = body.nextPageToken
  }
  return events
}

async function patchTitle(id, summary, etag) {
  const token = await getGoogleToken(CALENDAR_SCOPE_WRITE)
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(getCalendarId())}/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : {}) },
    body: JSON.stringify({ summary })
  })
  if (!r.ok) throw new Error(`Calendar update failed (${r.status})`)
}
