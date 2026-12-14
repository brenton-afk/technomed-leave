import { describe, it, expect } from 'vitest'
import { payslipStatusText } from './TimesheetApprovals.jsx'

// Brent, 14 Dec 2026: "Add to payslip button doesn't actually do anything".
const r = { staffName: 'Alpha Bravo', periodStart: '2026-11-16', periodEnd: '2026-11-29' }

describe('what Add to payslip found', () => {
  it('says the fortnight was already paid without it', () => {
    const out = payslipStatusText({ status: 'posted', paymentDate: '2026-12-01', at: '2026-12-14T03:00:00Z' }, r)
    expect(out.bad).toBe(true)
    expect(out.text).toMatch(/already posted/)
    expect(out.text).toMatch(/next pay run by hand/)
    expect(out.text).toMatch(/checked/)
  })
  it('says there is no draft yet, and that the portal will add it', () => {
    const out = payslipStatusText({ status: 'no-draft', at: '2026-12-14T03:00:00Z' }, r)
    expect(out.bad).toBe(false)
    expect(out.text).toMatch(/no draft pay run/)
  })
  it('says when Xero could not be asked', () => {
    expect(payslipStatusText({ status: 'unreadable', error: 'timed out' }, r).text).toMatch(/timed out/)
  })
})
