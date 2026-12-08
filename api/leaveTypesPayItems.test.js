import { describe, it, expect } from 'vitest'
import { leaveTypesFromPayItems } from './_xeroClient.js'

// Payroll AU 1.0 has no /LeaveTypes (404, 29 Nov 2026) — leave types come with /PayItems.
describe('leave types from /PayItems', () => {
  it('reads them from the PayItems wrapper', () => {
    const payload = { PayItems: { EarningsRates: [], LeaveTypes: [{ LeaveTypeID: 't', Name: 'TOIL' }] } }
    expect(leaveTypesFromPayItems(payload)).toEqual([{ LeaveTypeID: 't', Name: 'TOIL' }])
  })
  it('says null when there are none, so /LeaveTypes is tried', () => {
    expect(leaveTypesFromPayItems({ PayItems: { EarningsRates: [] } })).toBeNull()
  })
})
