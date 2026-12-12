import { describe, it, expect } from 'vitest'
import { leaveForPeriod } from './timesheetLeave.js'

// 7 Dec 2026: an annual leave day cancelled in the portal still showed on the
// timesheet, because the Xero application stays until deleted there.
// Invented person and dates.
const email = 'someone@example.test'
const days = ['2026-12-02', '2026-12-03']
const cancelledApp = (extra = {}) => ({ email, leaveType: 'ANNUAL_LEAVE', startDate: '2026-12-02', endDate: '2026-12-02', status: 'cancelled', ...extra })

describe('leave cancelled in the portal', () => {
  it('is not counted though Xero still holds it, and says to delete it there', () => {
    const out = leaveForPeriod({
      email, days, xeroRead: true,
      leave: { approved: [], cancelled: [cancelledApp({ xero: { ok: true, id: 'x9' } })] },
      xero: [{ id: 'x9', title: '', typeName: 'Annual Leave', start: '2026-12-02', end: '2026-12-02', hours: 7.6 }]
    })
    expect(out.rows).toHaveLength(0)
    expect(out.total).toBe(0)
    expect(out.notes.join(' ')).toMatch(/cancelled in the portal but Xero would not take it out/)
  })

  it('matches by day and type when the record has no Xero id', () => {
    const out = leaveForPeriod({
      email, days, xeroRead: true,
      leave: { approved: [], cancelled: [cancelledApp()] },
      xero: [{ id: 'x10', title: '', typeName: 'Annual Leave', start: '2026-12-02', end: '2026-12-02', hours: 7.6 }]
    })
    expect(out.total).toBe(0)
  })

  it('leaves other Xero leave alone', () => {
    const out = leaveForPeriod({
      email, days, xeroRead: true,
      leave: { approved: [], cancelled: [cancelledApp({ xero: { ok: true, id: 'x9' } })] },
      xero: [{ id: 'x11', title: '', typeName: 'Annual Leave', start: '2026-12-03', end: '2026-12-03', hours: 7.6 }]
    })
    expect(out.total).toBe(7.6)
  })
})
