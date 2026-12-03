import { describe, it, expect, vi, afterEach } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'

// Brent, 3 Dec 2026: a CNS quote request was held for want of the surgeon
// and procedure when the calendar already had the case. Invented patient.

async function withCalendar(events) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_JSON', JSON.stringify({
    client_email: 'sa@test.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
  }))
  vi.stubEnv('GOOGLE_CALENDAR_ID', 'bookings@example.com')
  const asked = []
  vi.stubGlobal('fetch', vi.fn(async url => {
    if (String(url).includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 't', expires_in: 3599 }) }
    asked.push(String(url))
    return { ok: true, json: async () => ({ items: events }) }
  }))
  vi.resetModules()
  return { ...(await import('./_googleCalendar.js')), asked }
}

const booking = (day, summary = 'Testa DIPLOMAT - Dubey') => ({
  summary,
  description: `Surgeon: Dubey\nPatient: Testa\nHospital: Calvary\nProcedure: L4/5 PLIF\nKit: Diplomat / Global BMD PLIF`,
  start: { dateTime: `${day}T08:00:00+11:00` }
})

describe('a quote request is read with the booking the calendar already has', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('finds the one live booking ahead by surname', async () => {
    const cal = await withCalendar([booking('2026-12-15')])
    const b = await cal.findUpcomingBooking({ patientSurname: 'Testa', from: '2026-12-03' })
    expect(cal.asked[0]).toMatch(/q=testa/)
    expect(b).toMatchObject({ date: '2026-12-15', surgeon: 'Dubey', procedure: expect.stringMatching(/PLIF/) })
  })

  it('guesses nothing when two days have bookings, and skips a cancelled one', async () => {
    let cal = await withCalendar([booking('2026-12-15'), booking('2027-01-20')])
    expect(await cal.findUpcomingBooking({ patientSurname: 'Testa', from: '2026-12-03' })).toBeNull()
    cal = await withCalendar([booking('2026-12-10', 'CANCELLED - Testa DIPLOMAT - Dubey'), booking('2026-12-15')])
    expect((await cal.findUpcomingBooking({ patientSurname: 'Testa', from: '2026-12-03' })).date).toBe('2026-12-15')
  })

  it('gives the booking to the reader and the date to the quote summary', async () => {
    const { bookingNote, quoteSummary } = await import('./_quoteAuto.js')
    expect(bookingNote({ date: '2026-12-15', surgeon: 'Dubey', procedure: 'L4/5 PLIF', kit: 'Diplomat' })).toMatch(/Surgeon: Dubey[\s\S]*Procedure: L4\/5 PLIF/)
    expect(bookingNote(null)).toBe('')
    expect(quoteSummary({ surgeon: 'Dubey', patient: 'Testa', date: '15/12/2026' })).toMatch(/Date: 15\/12\/2026/)
  })
})

describe('which word the booking is under', () => {
  it('reads the surname either way round, then the subject', async () => {
    const { surnameCandidates } = await import('./_quoteAuto.js')
    expect(surnameCandidates('Testa, Anna')[0]).toBe('testa')
    expect(surnameCandidates('Mrs Anna Testa')[0]).toBe('testa')
    expect(surnameCandidates('', 'Uninsured quote request - Testa')).toEqual(['testa'])
  })
})

describe('a booking Google search has not caught up with', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('reads the day the request names', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_JSON', JSON.stringify({ client_email: 'sa@test.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }))
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'bookings@example.com')
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (String(url).includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 't', expires_in: 3599 }) }
      return { ok: true, json: async () => ({ items: String(url).includes('q=') ? [] : [booking('2026-12-15')] }) }
    }))
    vi.resetModules()
    const cal = await import('./_googleCalendar.js')
    expect(await cal.findUpcomingBooking({ patientSurname: 'Testa', from: '2026-12-03' })).toBeNull()
    expect(await cal.findUpcomingBooking({ patientSurname: 'Testa', from: '2026-12-03', day: '2026-12-15' })).toMatchObject({ date: '2026-12-15', surgeon: 'Dubey' })
  })
})

describe('a reply about one of our quotes is not a request', () => {
  it('reads the subject', async () => {
    const { aboutOurQuote } = await import('./_quoteRequests.js')
    expect(aboutOurQuote('Re: Quote QU-0500 from TechnoMed Pty Ltd for Centre for Neurosurgery')).toBe(true)
    expect(aboutOurQuote('URGENT REQUEST FOR UNINSURED QUOTE')).toBe(false)
    expect(aboutOurQuote('T8/9 DISCECTOMY + SINGLE LEVEL FIXATION - UNINSURED')).toBe(false)
  })
})
