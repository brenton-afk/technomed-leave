import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Brent, 18 Dec 2026: Mat answered "what happens to the kit after the case?"
// on a booking three days ahead, and "finished with — back to Calvary" went to
// RHH loans before the case. Nothing is decided about a case not yet done.
// Names invented.

let events
vi.mock('./_auth.js', () => ({
  requireSession: vi.fn(async () => ({ name: 'Mat Test', email: 'mat@technomed.com.au' }))
}))
vi.mock('./_googleCalendar.js', () => ({
  CALENDAR_SCOPE_READONLY: 'r', CALENDAR_SCOPE_WRITE: 'w', BOOKING_TZ: 'Australia/Hobart',
  getGoogleToken: vi.fn(async () => 'token'),
  getCalendarId: () => 'bookings@example.test',
  serviceAccountEmail: () => 'sa@example.test',
  getCalendarEvent: vi.fn(), updateCalendarEvent: vi.fn(), createBookingEvent: vi.fn(),
  createTaskEvent: vi.fn(), deleteCalendarEvent: vi.fn()
}))
const redisCalls = []
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (...args) => { redisCalls.push(args); return null }),
  redisSetBody: vi.fn(async (...args) => { redisCalls.push(['set', ...args]) })
}))
vi.mock('./_gmail.js', () => ({}))
vi.mock('./_dropbox.js', () => ({ dropboxConfigured: () => false, searchUsage: vi.fn() }))
vi.mock('./_readBookingDocument.js', () => ({ readBookingDocument: vi.fn() }))
vi.mock('./_readDictatedBooking.js', () => ({ readDictatedBooking: vi.fn() }))
vi.mock('./_voiceCommand.js', () => ({ readVoiceCommand: vi.fn() }))
vi.mock('./_kits.js', async orig => ({ ...(await orig()), listKits: vi.fn(async () => []) }))

vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items: [...events.values()] }) })))

const { default: handler } = await import('./calendar/today.js')

async function call(method, payload) {
  const res = {
    statusCode: 0, payload: null,
    status(code) { this.statusCode = code; return this },
    json(data) { this.payload = data; return this },
    setHeader() {}, end() { return this }
  }
  await handler({ method, query: { action: 'kit-after', ...(method === 'GET' ? payload : {}) }, headers: {}, body: method === 'POST' ? payload : {} }, res)
  return res
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-17T23:31:00Z')) // Fri 18 Dec, 10:31am Hobart
  redisCalls.length = 0
  events = new Map([['evt-1', {
    id: 'evt-1', etag: '"v1"', summary: 'Testa MARINER - Fowler',
    description: 'Surgeon: Fowler\nPatient: Testa\nDate: 21/12/2026\nHospital: RHH\nProcedure: T12/L1 posterior fixation, extension\nKit: Mariner (Consignment) / Mariner Outrigger (DNO) (Calvary Loan)',
    location: 'RHH',
    start: { dateTime: '2026-12-21T08:00:00+11:00' }, end: { dateTime: '2026-12-21T09:00:00+11:00' }
  }]])
})
afterEach(() => vi.useRealTimers())

describe('the kit after a case that has not happened', () => {
  it('is refused, and no email is drafted', async () => {
    const res = await call('POST', { id: 'evt-1', date: '2026-12-21', key: 'mariner outrigger', outcome: 'return', email: true })
    expect(res.statusCode).toBe(409)
    expect(res.payload.notYet).toBe(true)
    expect(res.payload.notices).toBeUndefined()
    expect(redisCalls.some(c => c[0] === 'set')).toBe(false)
  })

  it('is allowed on the day', async () => {
    vi.setSystemTime(new Date('2026-12-21T05:00:00Z')) // Mon 21 Dec, 4pm Hobart
    const res = await call('POST', { id: 'evt-1', date: '2026-12-21', key: 'nothing-here', outcome: 'return' })
    expect(res.statusCode).not.toBe(409)
  })
})
