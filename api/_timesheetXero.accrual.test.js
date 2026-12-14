import { describe, it, expect } from 'vitest'
import { accrualLinesFor, toilBalanceMismatches } from './_timesheetXero.js'

describe('banked TOIL onto the draft payslip (15 Nov 2026)', () => {
  const ANNUAL = { LeaveTypeID: 'annual', NumberOfUnits: 5.85, AutoCalculate: true }
  it('keeps Xero\'s own accrual lines and adds the TOIL as a positive manual line', () => {
    const { lines, added, already } = accrualLinesFor([ANNUAL], [{ leaveType: 'TOIL', hours: 3.5, leaveTypeID: 'toil' }])
    expect(lines).toEqual([ANNUAL, { LeaveTypeID: 'toil', NumberOfUnits: 3.5, AutoCalculate: false }])
    expect(added).toHaveLength(1)
    expect(already).toEqual([])
  })
  it('never adds a second line where one of that type is already on the payslip', () => {
    const { lines, added, already } = accrualLinesFor([ANNUAL, { LeaveTypeID: 'toil', NumberOfUnits: 3.5, AutoCalculate: false }], [{ leaveType: 'TOIL', hours: 3.5, leaveTypeID: 'toil' }])
    expect(lines.filter(l => l.LeaveTypeID === 'toil')).toHaveLength(1)
    expect(added).toEqual([])
    expect(already[0].onPayslip).toBe(3.5)
  })
  it("Toni's admin and science TOIL are two lines", () => {
    const { lines } = accrualLinesFor([], [{ leaveType: 'TOIL - Admin', hours: 2, leaveTypeID: 'a' }, { leaveType: 'TOIL - Science', hours: 1, leaveTypeID: 's' }])
    expect(lines.map(l => [l.LeaveTypeID, l.NumberOfUnits])).toEqual([['a', 2], ['s', 1]])
  })
  it('flags a balance that is not before + banked − taken', () => {
    const lines = [{ leaveType: 'TOIL', hours: 4, before: 10 }]
    expect(toilBalanceMismatches(lines, { toil: 14 })).toEqual([])
    expect(toilBalanceMismatches(lines, { toil: 12 }, { TOIL: 2 })).toEqual([])
    expect(toilBalanceMismatches(lines, { toil: 10 })).toEqual([{ leaveType: 'TOIL', expected: 14, actual: 10 }])
  })
})

// Mat Usher, 30 Nov – 13 Dec 2026 (Brent, 14 Dec 2026): "TOIL: Xero 0.96h,
// expected 6.96h". The portal banked 2.6h and read 4.36h from Xero when it put
// that on the draft payslip; Xero's balance on 29 Nov was 12.56h and the
// fortnight took 14.2h, all of it applied for in advance.
import { toilPayslipMismatches, mismatchWords } from './_timesheetXero.js'
describe("Mat's after-the-pay-run check (14 Dec 2026)", () => {
  const lines = [{ leaveType: 'TOIL', hours: 2.6, before: 4.36 }]
  it('the old check gives 6.96 — it took off only TOIL typed on the timesheet, from a snapshot', () => {
    expect(toilBalanceMismatches(lines, { toil: 0.96 }, {})).toEqual([{ leaveType: 'TOIL', expected: 6.96, actual: 0.96 }])
  })
  it("Xero's 0.96 is right: 12.56 on 29 Nov + 2.6 banked − 14.2 taken", () => {
    expect(Math.round((12.56 + 2.6 - 14.2) * 100) / 100).toBe(0.96)
  })
  it('the new check reads the TOIL accrual on the posted payslip: 2.6 banked, 2.6 there, no mismatch', () => {
    expect(toilPayslipMismatches(lines, { toil: 2.6 }, { toil: 0.96 })).toEqual([])
  })
  it('it says so when the payslip carries something else', () => {
    const m = toilPayslipMismatches(lines, { toil: 3 }, { toil: 1.36 })
    expect(m).toEqual([{ leaveType: 'TOIL', what: 'accrual', expected: 2.6, actual: 3, balance: 1.36 }])
    expect(mismatchWords(m[0])).toBe('TOIL accrual on the posted payslip 3h, the portal banked 2.6h')
    expect(toilPayslipMismatches(lines, {}, {})[0].actual).toBeNull()
  })
})
