import { describe, it, expect, vi, beforeEach } from 'vitest'

// Salaried staff must always be able to submit their hours (Brent, 29 Nov
// 2026). Invented ids and hours only.
vi.mock('./_xeroClient.js', () => ({
  getXeroToken: vi.fn(async () => ({ token: 't', tenantId: 'x' })),
  findEmployee: vi.fn(async () => ({ EmployeeID: 'emp-1', FirstName: 'Ben', LastName: 'Test' })),
  leaveTypesFromPayItems: vi.fn(() => [])
}))
vi.mock('./_redis.js', () => ({ redis: vi.fn(async () => null) }))

const { submitTimesheetToXero } = await import('./_timesheetXero.js')

const days = Array.from({ length: 14 }, (_, i) => `2026-11-${String(16 + i).padStart(2, '0')}`)
const categories = [
  { key: 'ordinary', kind: 'ordinary', unit: 'hours', earningsRateID: 'rate-ord', label: 'Ordinary Hours' },
  { key: 'call_in', kind: 'allowance', unit: 'count', earningsRateID: 'rate-call', label: 'Call-in', xeroName: 'Call in' }
]
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) })

let posts
beforeEach(() => {
  posts = []
  global.fetch = vi.fn(async (url, init = {}) => {
    if (init.method === 'POST') {
      posts.push(JSON.parse(init.body))
      return json({ Message: 'Earnings Rate "Call in" does not exist or is not valid for timesheets' }, 400)
    }
    // An older draft for the fortnight is already in Xero.
    return json({ Timesheets: [{ TimesheetID: 'old-draft', EmployeeID: 'emp-1', StartDate: '/Date(1794787200000+0000)/', Status: 'DRAFT' }] })
  })
})

describe('a salaried person submitting', () => {
  it('goes through even when Xero refuses every extra and an old draft is there', async () => {
    const entries = { ordinary: { [days[0]]: 8, [days[1]]: 9 }, call_in: { [days[5]]: 1 } }
    const out = await submitTimesheetToXero({ staffName: 'Ben Test', start: days[0], end: days[13], entries, categories, days, salaried: true })
    expect(out).toMatchObject({ skipped: true, salaried: true, refusedRateIds: ['rate-call'] })
    expect(out.existingDraft).toMatchObject({ id: 'old-draft' })
    // Ordinary hours never went to Xero.
    expect(posts.every(p => p[0].TimesheetLines.every(l => l.EarningsRateID !== 'rate-ord'))).toBe(true)
  })

  it('with nothing on top of the salary, nothing is posted at all', async () => {
    const entries = { ordinary: { [days[0]]: 7.6 } }
    const out = await submitTimesheetToXero({ staffName: 'Ben Test', start: days[0], end: days[13], entries, categories, days, salaried: true })
    expect(out).toMatchObject({ skipped: true, salaried: true })
    expect(posts).toHaveLength(0)
  })
})
