import { describe, it, expect, vi, beforeEach } from 'vitest'

// Brent, 14 Dec 2026: call-ins and banked TOIL from a fortnight Xero already
// paid go on the next draft pay run — no hangovers.
const saved = []
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async () => null),
  getTimesheet: vi.fn(async () => null),
  saveTimesheet: vi.fn(async (_k, r) => { saved.push(JSON.parse(JSON.stringify(r))) }),
  getAllTimesheets: vi.fn(async () => [])
}))
const xero = {
  noDraftReason: vi.fn(async () => ({ status: 'posted' })),
  addEarningsToPayslip: vi.fn(async () => ({ status: 'added', payRunID: 'run2' })),
  addToilToPayslip: vi.fn(async () => ({ status: 'added', payRunID: 'run2' })),
  xeroCall: vi.fn(), checkToilBalance: vi.fn()
}
vi.mock('./_timesheetXero.js', () => xero)
const { carryForward } = await import('./_payRun.js')

const person = { email: 'a@x', name: 'Alpha' }
const old = (extra) => ({ email: 'a@x', staffName: 'Alpha', status: 'approved', periodStart: '2026-11-16', xero: { employeeID: 'e1' }, ...extra })

describe('carryForward', () => {
  beforeEach(() => { saved.length = 0; vi.clearAllMocks() })
  it('adds a paid fortnight’s call-ins on top of the new draft, once', async () => {
    const rec = old({ payslipExtras: { items: [{ earningsRateID: 'c', units: 1, name: 'Call in' }], done: false } })
    const out = await carryForward('2026-11-30', [person], { records: [rec] })
    expect(xero.addEarningsToPayslip).toHaveBeenCalledWith(expect.objectContaining({ periodStart: '2026-11-30', add: true }))
    expect(out.done).toHaveLength(1)
    expect(saved[0].payslipExtras.carried.status).toBe('sending')
    expect(saved.at(-1).payslipExtras).toMatchObject({ done: true, carried: { status: 'added', to: '2026-11-30' } })
    // Run again: nothing more is added.
    await carryForward('2026-11-30', [person], { records: [saved.at(-1)] })
    expect(xero.addEarningsToPayslip).toHaveBeenCalledTimes(1)
  })
  it('leaves a fortnight not yet paid alone', async () => {
    xero.noDraftReason.mockResolvedValueOnce({ status: 'no-draft' })
    const rec = old({ toilAccrual: { lines: [{ leaveType: 'TOIL', hours: 2.75 }], done: false } })
    await carryForward('2026-11-30', [person], { records: [rec] })
    expect(xero.addToilToPayslip).not.toHaveBeenCalled()
  })
  it('lets the claim go when nothing was written, and keeps it for a check when Xero failed part way', async () => {
    xero.addToilToPayslip.mockResolvedValueOnce({ status: 'no-draft' })
    const rec = old({ toilAccrual: { lines: [{ leaveType: 'TOIL', hours: 2.75 }], done: false } })
    await carryForward('2026-11-30', [person], { records: [rec] })
    expect(saved.at(-1).toilAccrual.carried).toBeUndefined()
    xero.addEarningsToPayslip.mockRejectedValueOnce(new Error('timeout'))
    await carryForward('2026-11-30', [person], { records: [old({ payslipExtras: { items: [{ earningsRateID: 'c', units: 1 }], done: false } })] })
    expect(saved.at(-1).payslipExtras.carried.status).toBe('check')
  })
})
