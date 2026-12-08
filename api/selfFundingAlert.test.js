import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, key, value, ...rest) => {
    if (cmd === 'set') {
      if (rest.includes('NX') && store.has(key)) return null
      store.set(key, value); return 'OK'
    }
    if (cmd === 'del') { store.delete(key); return 1 }
    return null
  })
}))

const { selfFundingAlerts } = await import('./_selfFundingAlert.js')

// Brent, 9 Dec 2026: "Email to the team leader before the case important."
const base = {
  today: '2026-12-09',
  addDays: (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) },
  leaderEmailOn: async () => 'mat@technomed.com.au'
}
const cases = [
  { id: 'e1', date: '2026-12-10', surgeon: 'Gupta', operation: 'L4/5 PLIF', hospital: 'CLV', selfFunding: 'QU-0492' },
  { id: 'e2', date: '2026-12-10', surgeon: 'Thani', operation: 'ACDF', hospital: 'CLV', selfFunding: null }
]

describe('self-funding case tomorrow, to the team leader', () => {
  beforeEach(() => store.clear())
  it('emails the leader once for tomorrow\'s self-funding case, with the quote', async () => {
    const send = vi.fn(async () => ({}))
    const quoteFor = vi.fn(async n => ({ filename: `Self funding quote ${n}.pdf`, content: 'x' }))
    const out = await selfFundingAlerts({ ...base, casesOn: async day => (day === '2026-12-10' ? cases : []), send, quoteFor })
    expect(out.alerted).toBe(1)
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: 'mat@technomed.com.au', quoteNumber: 'QU-0492', quote: expect.objectContaining({ filename: 'Self funding quote QU-0492.pdf' }) }))
    const again = await selfFundingAlerts({ ...base, casesOn: async () => cases, send, quoteFor })
    expect(again.alerted).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('a failed send is tried again next time', async () => {
    const send = vi.fn(async () => { throw new Error('Resend down') })
    const out = await selfFundingAlerts({ ...base, casesOn: async () => cases, send })
    expect(out.failed).toHaveLength(1)
    expect(store.size).toBe(0)
  })
  it('skips cancelled cases', async () => {
    const send = vi.fn(async () => ({}))
    const out = await selfFundingAlerts({ ...base, casesOn: async () => [{ ...cases[0], cancelled: true }], send })
    expect(out.alerted).toBe(0)
  })
})
