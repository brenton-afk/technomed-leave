import { describe, it, expect } from 'vitest'
import { withoutCallIns, TIMESHEET_FIXES } from './_timesheetFixes.js'

// Brent, 14 Dec 2026: no call-in for 16–29 Nov — off the timesheet and the
// payslip list, so the carry-forward never pays it.
const fix = TIMESHEET_FIXES[0]

describe('removing the 18 Nov call-ins', () => {
  it('takes them off the entries, totals and payslip list, and says who and why', () => {
    const rec = {
      entries: { ordinary: { '2026-11-18': 7.6 }, call_in: { '2026-11-18': 1 } },
      totals: { totalHours: 7.6, callouts: 1, byCategory: { ordinary: 7.6, call_in: 1 } },
      payslipExtras: { items: [{ name: 'Call in', units: 1, earningsRateID: 'c' }], done: false }
    }
    const out = withoutCallIns(rec, fix, '2026-12-14T06:00:00Z')
    expect(out.entries.call_in).toBeUndefined()
    expect(out.entries.ordinary).toEqual({ '2026-11-18': 7.6 })
    expect(out.totals).toMatchObject({ callouts: 0, totalHours: 7.6 })
    expect(out.totals.byCategory.call_in).toBeUndefined()
    expect(out.payslipExtras).toMatchObject({ done: true, items: [] })
    expect(out.removedCallIns).toMatchObject({ by: 'Brent', was: { '2026-11-18': 1 } })
  })
  it('is for Mat and Aimee, 16 Nov only', () => {
    expect(fix.periodStart).toBe('2026-11-16')
    expect(fix.people).toEqual(['mat@technomed.com.au', 'aimee@technomed.com.au'])
  })
})
