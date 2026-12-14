import { describe, it, expect } from 'vitest'
import { leaveForPeriod } from './timesheetLeave.js'

// Brent, 14 Dec 2026: TOIL applied for in advance belongs on the TOIL taken
// row, apart from annual leave — never as a leave row of its own.
const DAYS = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 30 + i)); return d.toISOString().slice(0, 10)
})
const EMAIL = 'mat@technomed.com.au'

describe('TOIL applied for in advance', () => {
  it('comes out of the leave rows and onto the TOIL taken row', () => {
    const xero = [
      { id: 'a', typeName: 'Annual Leave', title: 'Mat - ANNUAL_LEAVE', start: '2026-12-04', end: '2026-12-04', hours: 7.6 },
      { id: 't', typeName: 'TOIL', title: 'Mat - TOIL', start: '2026-12-11', end: '2026-12-11', hours: 6.6 }
    ]
    const out = leaveForPeriod({ leave: {}, xero, xeroRead: true, email: EMAIL, days: DAYS })
    expect(out.rows.map(r => r.type)).toEqual(['ANNUAL_LEAVE'])
    expect(out.rows[0].byDay).toEqual({ '2026-12-04': 7.6 })
    expect(out.toil).toMatchObject({ total: 6.6, byDay: { '2026-12-11': 6.6 }, inXero: true })
    // Still time off, not time worked.
    expect(out.total).toBe(14.2)
    expect(out.byDay['2026-12-11']).toBe(6.6)
  })

  it('has no TOIL row when none was applied for', () => {
    const out = leaveForPeriod({ leave: {}, xero: [], xeroRead: true, email: EMAIL, days: DAYS })
    expect(out.toil).toBeNull()
  })

  it('flags advance TOIL approved in the portal but never sent to Xero', () => {
    const leave = { approved: [{ email: EMAIL, leaveType: 'TOIL', startDate: '2026-12-11', endDate: '2026-12-11', hours: [{ date: '2026-12-11', hours: 6.6 }] }] }
    const out = leaveForPeriod({ leave, xero: [], xeroRead: true, email: EMAIL, days: DAYS })
    expect(out.toil).toMatchObject({ total: 6.6, inXero: false })
    expect(out.rows).toEqual([])
  })
})
