import { describe, it, expect } from 'vitest'
import { rateWords } from './TimesheetApprovals.jsx'

describe('how Xero has a pay item, in words (28 Nov 2026)', () => {
  it('a call-in at $250 a unit', () => {
    expect(rateWords({ rate: 250, unit: 'Call-ins', rateType: 'RATEPERUNIT', earningsType: 'ALLOWANCE' })).toBe('$250 per call-ins · allowance')
  })
  it('a fixed amount, and an hourly rate', () => {
    expect(rateWords({ rate: 250, rateType: 'FIXEDAMOUNT', earningsType: 'ALLOWANCE' })).toBe('fixed amount of $250 · allowance')
    expect(rateWords({ unit: 'Hours', rateType: 'RATEPERUNIT', earningsType: 'ORDINARYTIMEEARNINGS' })).toBe('by the hour · ordinary earnings')
  })
})
