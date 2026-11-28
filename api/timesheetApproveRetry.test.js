import { describe, it, expect, vi, afterEach } from 'vitest'

// Brent, 29 Nov 2026: "Call in" was refused at submit until it went back on the
// pay templates. Approval tries every line again; one still refused is dropped.
vi.mock('./_xeroClient.js', () => ({
  getXeroToken: vi.fn(async () => ({ token: 't', tenantId: 'x' })),
  findEmployee: vi.fn()
}))
import { approveTimesheetInXero } from './_timesheetXero.js'

const days = ['2026-11-16', '2026-11-17']
const cats = [
  { key: 'call_in', earningsRateID: '11111111-1111-1111-1111-111111111111', xeroName: 'Call in', unit: 'count' },
  { key: 'on_call', earningsRateID: '22222222-2222-2222-2222-222222222222', xeroName: 'On Call Hourly Rate', unit: 'hours' }
]
const record = {
  periodStart: days[0], periodEnd: days[1], days,
  entries: { call_in: { [days[0]]: 2 }, on_call: { [days[1]]: 7 } },
  xero: { timesheetID: 'ts1', employeeID: 'e1', salaried: true, refusedRateIds: [cats[0].earningsRateID] }
}
const sentLines = []
function xero(refuse) {
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = JSON.parse(init.body)[0]
    sentLines.push(body.TimesheetLines.map(l => l.EarningsRateID))
    if (refuse && body.TimesheetLines.some(l => l.EarningsRateID === cats[0].earningsRateID)) {
      return new Response(JSON.stringify({ Message: 'Earnings Rate "Call in" does not exist or is not valid for timesheets.' }), { status: 400, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ Timesheets: [{ TimesheetID: 'ts1', Status: 'APPROVED' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
}
afterEach(() => { sentLines.length = 0 })

describe('approval tries again what submit was refused', () => {
  it('sends the call-in now the template has it', async () => {
    xero(false)
    const out = await approveTimesheetInXero(record, cats)
    expect(sentLines[0]).toContain(cats[0].earningsRateID)
    expect(out.refusedRateIds).toEqual([])
  })
  it('drops it again, and says so, if Xero still refuses', async () => {
    xero(true)
    const out = await approveTimesheetInXero(record, cats)
    expect(sentLines.at(-1)).toEqual([cats[1].earningsRateID])
    expect(out.refusedRateIds).toEqual([cats[0].earningsRateID])
  })
})
