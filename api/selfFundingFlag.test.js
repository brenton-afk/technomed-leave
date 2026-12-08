import { describe, it, expect, vi, afterEach } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { readBooking, selfFundingQuote } from '../src/clinicalPlan/parse.js'

// Toni via Brent, 8 Dec 2026: once a self-funding quote is sent, flag the
// booking, link the quote, and say it at the time of the case. Invented patient.

describe('the self-funding line on a booking', () => {
  it('is added once, under the notes, and never twice', async () => {
    const { descriptionWithSelfFunding } = await import('./_googleCalendar.js')
    const once = descriptionWithSelfFunding('Surgeon: Dubey\nPatient: Testa', 'QU-0492')
    expect(once).toBe('Surgeon: Dubey\nPatient: Testa\n\nSelf funding: QU-0492')
    expect(descriptionWithSelfFunding(once, 'QU-0492')).toBeNull()
    expect(descriptionWithSelfFunding('', 'QU-0492')).toBe('Self funding: QU-0492')
    expect(descriptionWithSelfFunding('x', '')).toBeNull()
  })

  it('is read as a self-funding case with its quote', () => {
    const read = readBooking('Testa DIPLOMAT - Dubey', 'Surgeon: Dubey\nPatient: Testa\nHospital: Calvary\nProcedure: L4/5 PLIF\n\nSelf funding: QU-0492')
    expect(read.selfFunding).toBe(true)
    expect(read.selfFundingQuote).toBe('QU-0492')
    expect(selfFundingQuote('self-funding: qu0123')).toBe('QU0123')
    expect(selfFundingQuote('Patient is self funding')).toBe('')
  })

  it('is said in the usage reminder', async () => {
    const { caseLine } = await import('./_usageReminders.js')
    expect(caseLine({ surgeon: 'Dubey', operation: 'PLIF', hospital: 'Calvary', selfFunding: 'QU-0492' }))
      .toBe('Dubey · PLIF · Calvary — self funding (quote QU-0492)')
    expect(caseLine({ surgeon: 'Dubey', operation: 'PLIF', hospital: 'Calvary', selfFunding: true }))
      .toBe('Dubey · PLIF · Calvary — self funding')
    expect(caseLine({ surgeon: 'Dubey', operation: 'PLIF', hospital: 'Calvary' })).toBe('Dubey · PLIF · Calvary')
  })
})

describe('marking the booking in Google', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('patches the description, version-checked, and leaves the title alone', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_JSON', JSON.stringify({ client_email: 'sa@test.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }))
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'bookings@example.com')
    const calls = []
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      if (String(url).includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 't', expires_in: 3599 }) }
      calls.push({ url: String(url), init })
      if (!init.method) return { ok: true, json: async () => ({ id: 'ev1', etag: '"7"', summary: 'Testa DIPLOMAT - Dubey', description: 'Patient: Testa' }) }
      return { ok: true, json: async () => ({}) }
    }))
    vi.resetModules()
    const { markSelfFunding } = await import('./_googleCalendar.js')
    expect(await markSelfFunding({ eventId: 'ev1', quoteNumber: 'QU-0492' })).toEqual({ updated: true })
    const patch = calls.find(c => c.init.method === 'PATCH')
    expect(JSON.parse(patch.init.body)).toEqual({ description: 'Patient: Testa\n\nSelf funding: QU-0492' })
    expect(patch.init.headers['If-Match']).toBe('"7"')
  })
})

describe('opening the quote', () => {
  it('only a quote number, and only a path the portal filed', async () => {
    const { QUOTE_NUMBER } = await import('./_quoteAuto.js')
    expect(QUOTE_NUMBER.test('QU-0492')).toBe(true)
    expect(QUOTE_NUMBER.test('../../etc')).toBe(false)
  })
})

describe('a renumbered quote (Brent, 9 Dec 2026)', () => {
  it('changes the Self funding line instead of adding a second', async () => {
    const { descriptionWithSelfFunding } = await import('./_googleCalendar.js')
    expect(descriptionWithSelfFunding('Patient: Testa\n\nSelf funding: QU-0510', 'QU-0512')).toBe('Patient: Testa\n\nSelf funding: QU-0512')
  })
})
