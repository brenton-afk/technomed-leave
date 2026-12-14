import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import TimesheetApprovals, { payslipStatusText } from './TimesheetApprovals.jsx'

// Brent, 14 Dec 2026: "Add to payslip button doesn't actually do anything";
// "there should be no hangovers".
const r = { staffName: 'Alpha Bravo', periodStart: '2026-11-16', periodEnd: '2026-11-29' }

describe('what reaching the payslip found', () => {
  it('says when that pay run is already posted', () => {
    expect(payslipStatusText({ status: 'posted', at: '2026-12-14T03:00:00Z' }, r).text).toMatch(/already posted/)
  })
  it('a carry that failed part way asks for a check in Xero', () => {
    expect(payslipStatusText({ status: 'posted' }, r, { status: 'check', to: '2026-11-30' }).bad).toBe(true)
  })
  it('says when Xero could not be asked', () => {
    expect(payslipStatusText({ status: 'unreadable', error: 'timed out' }, r).text).toMatch(/timed out/)
  })
})
