// ─── Away entries on the Staff Leave calendar (Brent, 24 Nov 2026) ──────────
// Training days, RDOs, conferences: paid, but not available for cases. See
// src/clinicalPlan/away.js for the rules. Written in the leave colour so the
// team reads it as "not here"; never a leave application, never Xero.
//
// The portal keeps a short record of what it wrote (`away:entries`), so the
// sheet can list what is coming up and take one off again. The calendar entry
// is the truth for the week; the record is only how to find it to remove it.

import { redis, redisSetBody } from './_redis.js'
import { leaveCalendarRequest } from './_googleCalendar.js'
import { randomUUID } from 'node:crypto'
import { cleanAway, awayEvent, mayAddAway, kindOf, sameStatusEvent } from '../src/clinicalPlan/away.js'
import { STAFF_LEAVE_CALENDAR_ID } from './_googleCalendar.js'

const KEY = 'away:entries'
const KEEP = 200

// Everyone on the staff list may add a status (Brent, 25 Nov 2026); setting
// AWAY_EDITORS narrows it to those addresses.
export const awayEditors = () => {
  const env = String(process.env.AWAY_EDITORS || '').split(',').map(s => s.trim()).filter(Boolean)
  return env.length ? env : null
}
export const mayEditAway = email => mayAddAway(email, awayEditors())

async function readEntries() {
  const raw = await redis('GET', KEY)
  try { return Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [] } catch { return [] }
}
const writeEntries = list => redisSetBody(KEY, JSON.stringify(list.slice(-KEEP)))

/** Entries from today on, soonest first. */
export async function upcomingAway(today) {
  return (await readEntries()).filter(e => e.to >= today).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
}

/** Every entry touching from–to, for the who's-where strip. */
export async function awayBetween(from, to) {
  return (await readEntries()).filter(e => e.to >= from && e.from <= to)
}

/**
 * Training, Away and Leave are written to the Staff Leave calendar first, then
 * recorded; Theatre and Office are the portal's own and only recorded.
 */
export async function addAway(body, by) {
  const entry = cleanAway(body)
  if (entry.error) return { status: 400, error: entry.error }
  let id = `st-${randomUUID()}`
  let calendarId = null
  let adopted = false
  if (kindOf(entry.kind).calendar) {
    // Already on a calendar the same way (typed there by hand)? Keep that one
    // and record it, rather than writing a second (Brent, 30 Nov 2026).
    const there = await alreadyOnCalendar(entry)
    if (there) { id = there.event.id; calendarId = there.calendarId; adopted = true }
  }
  if (kindOf(entry.kind).calendar && !adopted) {
    const event = awayEvent(entry, by?.name || '')
    const done = await leaveCalendarRequest('POST', null, '', event)
    if (!done.ok) return { status: 502, error: 'The calendar would not take it. Try again shortly.' }
    id = done.data?.id
    calendarId = done.calendarId
  }
  const record = {
    id, calendarId, kind: entry.kind, ...(adopted ? { adopted: true } : {}),
    email: entry.person.email, firstName: entry.person.firstName, name: entry.person.name,
    from: entry.from, to: entry.to, allDay: entry.allDay, start: entry.start, end: entry.end,
    reason: entry.reason, where: entry.where, note: entry.note,
    by: by?.email || '', byName: by?.name || '', at: new Date().toISOString()
  }
  const list = await readEntries()
  list.push(record)
  await writeEntries(list)
  return { status: 200, entry: record }
}

const plusDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

/** The Staff Leave and bookings calendars' all-day entries over the days, read; first match. */
async function alreadyOnCalendar(entry) {
  if (!entry.allDay) return null
  const leave = (process.env.GOOGLE_LEAVE_CALENDAR_ID || STAFF_LEAVE_CALENDAR_ID).trim()
  const bookings = process.env.GOOGLE_CALENDAR_ID || 'bookings@technomed.com.au'
  const q = `?singleEvents=true&maxResults=250&timeMin=${encodeURIComponent(`${plusDays(entry.from, -1)}T00:00:00Z`)}&timeMax=${encodeURIComponent(`${plusDays(entry.to, 2)}T00:00:00Z`)}`
  for (const cal of [...new Set([leave, bookings])]) {
    const got = await leaveCalendarRequest('GET', cal, q).catch(() => ({ ok: false }))
    if (!got.ok) continue
    const event = sameStatusEvent(got.data?.items || [], entry)
    if (event) return { event, calendarId: got.calendarId }
  }
  return null
}

/** Takes the calendar entry off (where there is one), then the record. */
export async function removeAway(id) {
  const list = await readEntries()
  const found = list.find(e => e.id === id)
  if (!found) return { status: 404, error: 'Not found — it may already be off.' }
  if (found.calendarId || (found.kind ? kindOf(found.kind).calendar : true)) {
    const done = await leaveCalendarRequest('DELETE', found.calendarId, `/${encodeURIComponent(id)}`)
    if (!done.ok) return { status: 502, error: 'The calendar would not take it off. Try again shortly.' }
  }
  await writeEntries(list.filter(e => e.id !== id))
  return { status: 200, removed: id }
}
