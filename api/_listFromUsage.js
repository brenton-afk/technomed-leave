// ─── The running order, learned from the usages (Brent, 21 Dec 2026) ─────────
// "The list order must follow the update to when case usages are put in. So
// if a different case is scanned first, the portal must learn that this case
// was done first." After a usage is filed, the day's bookings at that hospital
// are read, the day's usages there scanned ON the case day are put in scan
// order, and each list's places are given out again in that order
// (orderFromUsage in src/clinicalPlan/listPlace.js). Only the List line of a
// booking that moves is rewritten. A usage scanned on a later day says nothing
// about the running order and is left out. Never throws.

import { getGoogleToken, getCalendarId, updateCalendarEvent, CALENDAR_SCOPE_READONLY } from './_googleCalendar.js'
import { readBooking, isCancelled, detectHospital } from '../src/clinicalPlan/parse.js'
import { siteCode } from '../src/clinicalPlan/inventory.js'
import { orderFromUsage, withListPlace } from '../src/clinicalPlan/listPlace.js'
import { surnameKey } from '../src/ledger/model.js'
import { getUsageRecordsBulk } from './_redis.js'
import { isDistributorEmail } from '../src/clinicalPlan/bookingSources.js'

const hobartDay = iso => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Australia/Hobart' })
}

/** The day's usages at one hospital that were scanned on the case day. Pure. */
export function scannedOnTheDay(records = [], { date, site }) {
  return records
    .filter(r => r && !r.removed && r.date === date && siteCode(r.hospital) === site
      && hobartDay(r.createdAt) === date && r.patientSurname)
    .map(r => ({ surname: r.patientSurname, at: r.createdAt }))
}

async function dayCases(date, site) {
  const token = await getGoogleToken(CALENDAR_SCOPE_READONLY)
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(getCalendarId())}/events`
    + `?timeMin=${encodeURIComponent(`${date}T00:00:00+11:00`)}`
    + `&timeMax=${encodeURIComponent(`${date}T23:59:59+10:00`)}`
    + '&singleEvents=true&orderBy=startTime&maxResults=250&timeZone=Australia%2FMelbourne'
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  const data = await res.json()
  if (data.error) throw new Error(data.error.message)
  return (data.items || [])
    .filter(e => e.start?.dateTime && !isDistributorEmail(e.organizer?.email) && !isCancelled(e.summary || '', e.description || ''))
    .map(e => {
      const read = readBooking(e.summary || '', e.description || '', { knownPatient: e?.extendedProperties?.private?.tmPatient || null })
      if (!read?.patient) return null
      const where = siteCode(read.hospital || detectHospital(e.location, e.description, { caseEvent: true }) || e.location)
      if (where !== site) return null
      return { id: e.id, description: e.description || '', patient: read.patient, surgeon: read.surgeon || '',
        listPlace: read.listPlace || null, notRequired: Boolean(read.notRequired) }
    })
    .filter(Boolean)
}

export async function learnListOrder({ date, hospital, records } = {}, deps = {}) {
  try {
    const site = siteCode(hospital)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !site) return { moved: [] }
    const usages = scannedOnTheDay(records || await (deps.records || getUsageRecordsBulk)(150), { date, site })
    if (!usages.length) return { moved: [] }
    const cases = await (deps.dayCases || dayCases)(date, site)
    const moves = orderFromUsage(cases, usages, { surnameKey })
    const update = deps.update || updateCalendarEvent
    const moved = []
    for (const m of moves) {
      const c = cases.find(x => x.id === m.id)
      try {
        await update(c.id, { description: withListPlace(c.description, m.place) })
        moved.push(m)
      } catch { /* one booking that will not take it is not a reason to stop */ }
    }
    return { moved }
  } catch (err) {
    return { moved: [], error: err.message }
  }
}
