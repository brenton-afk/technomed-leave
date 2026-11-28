import { describe, it, expect, vi, afterEach } from 'vitest'

// Brent, 29 Nov 2026: "Call in" was refused at submit until it went back on the
// pay templates. Approval tries every line again; one still refused is dropped.
vi.mock('./_xeroClient.js', () => ({
  getXeroToken: vi.fn(async () => ({ token: 't', tenantId: 'x' })),
  findEmployee: vi.fn()
}))
import { approveTimesheetInXero, payslipItems, earningsLinesFor } from './_timesheetXero.js'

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
function xero(refuse, existing = []) {
  globalThis.fetch = vi.fn(async (url, init) => {
    if (!init?.method || init.method === 'GET') {
      return new Response(JSON.stringify({ Timesheet: { TimesheetID: 'ts1', TimesheetLines: existing } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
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
  it('a call-in typed in Xero by hand is moved to the payslip, never lost', async () => {
    xero(true, [{ EarningsRateID: cats[0].earningsRateID, NumberOfUnits: [0, 1] }])
    const out = await approveTimesheetInXero(record, cats)
    expect(out.refusedRateIds).toEqual([cats[0].earningsRateID])
    expect(payslipItems(record, cats, out.refusedRateIds)).toEqual([{ key: 'call_in', earningsRateID: cats[0].earningsRateID, name: 'Call in', units: 2 }])
  })
  it('when every line is refused, there is no timesheet and it all goes on the payslip', async () => {
    xero(true)
    const only = { ...record, entries: { call_in: { [days[0]]: 1 } } }
    const out = await approveTimesheetInXero(only, cats)
    expect(out).toMatchObject({ status: 'NONE', refusedRateIds: [cats[0].earningsRateID] })
  })
})

describe('payslip earnings lines (29 Nov 2026)', () => {
  const item = { key: 'call_in', earningsRateID: 'r1', name: 'Call in', units: 2 }
  it('keeps every line already there and adds the call-ins', () => {
    const out = earningsLinesFor([{ EarningsRateID: 'sal', RatePerUnit: 10, NumberOfUnits: 76 }], [item])
    expect(out.lines).toEqual([{ EarningsRateID: 'sal', RatePerUnit: 10, NumberOfUnits: 76 }, { EarningsRateID: 'r1', NumberOfUnits: 2 }])
    expect(out.added).toHaveLength(1)
  })
  it('never doubles one already on the payslip', () => {
    const out = earningsLinesFor([{ EarningsRateID: 'r1', NumberOfUnits: 1 }], [item])
    expect(out.added).toHaveLength(0)
    expect(out.already[0]).toMatchObject({ onPayslip: 1 })
  })
})
