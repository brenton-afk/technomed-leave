import { describe, it, expect, vi } from 'vitest'
import { takeCancelledOutOfXero } from './_leaveXeroRemove.js'
import { cancelledStillInXero } from '../src/timesheetLeave.js'
import { isRejectedLeave, rejectXeroLeave } from './_xeroClient.js'
import { readFileSync } from 'node:fs'

// Brent, 12 Dec 2026: "I don't want to have to update Xero separately to the
// portal." Cancelled leave is rejected in Xero by the portal. Invented people.
const XID = '4ff1e5cc-9835-40d5-bb18-09fdb118db9c'
const record = { id: 'a1', email: 'test@technomed.com.au', status: 'cancelled', leaveType: 'ANNUAL_LEAVE',
  startDate: '2026-12-02', endDate: '2026-12-02', xero: { ok: true, id: XID },
  cancelled: { by: 'Erin', note: 'x', xeroToRemove: true } }

describe('cancelled leave comes out of Xero', () => {
  it('rejects the Xero application and notes it on the record', async () => {
    const reject = vi.fn(async () => ({ removed: true }))
    const saved = {}
    const next = await takeCancelledOutOfXero(record, { reject, load: async () => record,
      save: async (k, v) => { saved[k] = JSON.parse(v) } })
    expect(reject).toHaveBeenCalledWith(XID, null)
    expect(next.cancelled.xeroToRemove).toBe(false)
    expect(next.cancelled.xeroRemoved).toMatchObject({ by: 'the portal', auto: true, id: XID })
    expect(saved['leave:a1'].cancelled.xeroToRemove).toBe(false)
  })
  it('saves nothing when Xero refuses', async () => {
    const save = vi.fn()
    await expect(takeCancelledOutOfXero(record, { reject: async () => { throw new Error('processed') }, save }))
      .rejects.toThrow('processed')
    expect(save).not.toHaveBeenCalled()
  })
  it('the timesheet finds cancelled leave Xero still holds, by id or by days and type', () => {
    const xero = [{ id: XID, start: '2026-12-02', end: '2026-12-02', title: 'Annual Leave' },
      { id: 'other', start: '2026-12-03', end: '2026-12-03', title: 'Annual Leave' }]
    expect(cancelledStillInXero({ leave: { cancelled: [record] }, xero, email: record.email }))
      .toEqual([{ record, xeroId: XID }])
    const noId = { ...record, xero: { ok: true } }
    expect(cancelledStillInXero({ leave: { cancelled: [noId] }, xero, email: record.email })[0].xeroId).toBe(XID)
    expect(cancelledStillInXero({ leave: { cancelled: [record] }, xero, email: 'someone@else' })).toEqual([])
  })
  it('a rejected application is not leave any more', () => {
    expect(isRejectedLeave({ LeavePeriods: [{ LeavePeriodStatus: 'REJECTED' }] })).toBe(true)
    expect(isRejectedLeave({ LeavePeriods: [{ LeavePeriodStatus: 'SCHEDULED' }] })).toBe(false)
    expect(isRejectedLeave({ LeavePeriods: [] })).toBe(false)
  })
  it('only a Xero id is ever sent to Xero', async () => {
    await expect(rejectXeroLeave('../Employees')).rejects.toThrow(/no Xero record/)
  })
  it('cancelling and the timesheet both take it out; the admin screen can try again', () => {
    expect(readFileSync('api/admin/action.js', 'utf8')).toMatch(/takeCancelledOutOfXero\(next/)
    expect(readFileSync('api/timesheet/agent.js', 'utf8')).toMatch(/cancelledStillInXero\(/)
    expect(readFileSync('src/pages/admin/AdminPortal.jsx', 'utf8')).toMatch(/data-xero-remove-now/)
  })
})
