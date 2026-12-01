import { describe, it, expect } from 'vitest'
import { cancelledRecord } from './admin/action.js'
import { readFileSync } from 'node:fs'

// Erin, 1 Dec 2026: "a 'cancel leave' button, where I can add in a note,
// cancel the leave and keep the record". Invented people.
describe('cancelling leave', () => {
  const app = { id: 'a1', name: 'Test Person', status: 'approved', leaveType: 'ANNUAL_LEAVE', startDate: '2026-12-10', endDate: '2026-12-12', xero: { ok: true, id: 'x1' } }
  it('keeps the whole record, with who, when, why and what it was', () => {
    const next = cancelledRecord(app, { by: 'Erin', note: '  Trip postponed ', at: '2026-12-01T00:00:00Z' })
    expect(next).toMatchObject({ id: 'a1', name: 'Test Person', startDate: '2026-12-10', status: 'cancelled',
      cancelled: { by: 'Erin', note: 'Trip postponed', at: '2026-12-01T00:00:00Z', wasStatus: 'approved', xeroToRemove: true } })
  })
  it('only asks for Xero to be cleaned up when the leave reached Xero', () => {
    expect(cancelledRecord({ ...app, status: 'pending', xero: undefined }, { by: 'Erin', note: 'x' }).cancelled.xeroToRemove).toBe(false)
    expect(cancelledRecord({ ...app, xero: { ok: false } }, { by: 'Erin', note: 'x' }).cancelled.xeroToRemove).toBe(false)
  })
  it('the admin screen offers it on pending and approved leave, with a note', () => {
    const src = readFileSync('src/pages/admin/AdminPortal.jsx', 'utf8')
    expect(src).toMatch(/data-cancel-leave/)
    expect(src).toMatch(/action: 'cancel', note/)
    expect(src).toMatch(/label: 'Cancelled'/)
    expect(src).toMatch(/data-xero-to-remove/)
  })
})
