import { describe, it, expect, vi, beforeEach } from 'vitest'

// Salaried staff submit their hours to Xero like everyone (Brent, 29 Nov
// 2026: "The hours must go to xero. Like a timesheet!"). Invented ids only.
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
      const body = JSON.parse(init.body)
      posts.push(body)
      if (body[0].TimesheetLines.some(l => l.EarningsRateID === 'rate-call')) {
        return json({ Message: 'Earnings Rate "Call in" does not exist or is not valid for timesheets' }, 400)
      }
      return json({ Timesheets: [{ ...body[0], TimesheetID: 'old-draft', Status: 'DRAFT' }] })
    }
    // An older draft for the fortnight is already in Xero.
    return json({ Timesheets: [{ TimesheetID: 'old-draft', EmployeeID: 'emp-1', StartDate: '/Date(1794787200000+0000)/', Status: 'DRAFT' }] })
  })
})

describe('a salaried person submitting', () => {
  it('sends the hours to Xero on the timesheet, updating the draft already there', async () => {
    const entries = { ordinary: { [days[0]]: 8, [days[1]]: 9 }, call_in: { [days[5]]: 1 } }
    const out = await submitTimesheetToXero({ staffName: 'Ben Test', start: days[0], end: days[13], entries, categories, days, salaried: true })
    expect(out.skipped).toBeUndefined()
    expect(out.refusedRateIds).toEqual(['rate-call'])
    const last = posts.at(-1)[0]
    expect(last.TimesheetID).toBe('old-draft')
    expect(last.TimesheetLines.map(l => l.EarningsRateID)).toEqual(['rate-ord'])
    expect(last.TimesheetLines[0].NumberOfUnits.slice(0, 2)).toEqual([8, 9])
  })

  it('with only ordinary hours, those hours are posted', async () => {
    const entries = { ordinary: { [days[0]]: 7.6 } }
    const out = await submitTimesheetToXero({ staffName: 'Ben Test', start: days[0], end: days[13], entries, categories, days, salaried: true })
    expect(out.skipped).toBeUndefined()
    expect(posts).toHaveLength(1)
    expect(posts[0][0].TimesheetLines[0].EarningsRateID).toBe('rate-ord')
  })
})
