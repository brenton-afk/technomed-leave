// Brent, 21 Dec 2026: a case where no implants were used ("No usage" in Edit
// booking) must say so in the case tracker — "the single source of truth".
import { describe, it, expect } from 'vitest'
import { bookingsFromEvents, mergeCalendar, distributorStatus, isComplete, notOwedReason, exportTable } from './model.js'

const event = notes => ({
  id: 'ev1', summary: 'Example L4/5 PLIF MARINER OPEN - Thani', colorId: '2',
  start: { dateTime: '2026-12-10T08:00:00+11:00' }, end: { dateTime: '2026-12-10T10:00:00+11:00' },
  location: 'Calvary Lenah Valley',
  description: `Patient: Example\nSurgeon: Thani\nProcedure: L4/5 PLIF\nKit: Mariner Open (Distributor Loan)\n${notes}`
})

describe('no implants used', () => {
  const [b] = bookingsFromEvents([event('No implants used')])
  const [row] = mergeCalendar([], [b], { today: '2026-12-21' })
  it('is read from the booking', () => {
    expect(b.noImplantsUsed).toBe(true)
    expect(row.calendar.noImplantsUsed).toBe(true)
  })
  it('the distributor is n/a, the case complete and no commission owed', () => {
    const s = distributorStatus(row, 'device', { today: '2026-12-21' })
    expect(s.state).toBe('na')
    expect(s.label).toMatch(/no implants used/)
    expect(isComplete(row, { today: '2026-12-21' })).toBe(true)
    expect(notOwedReason(row, 'device')).toBe('No implants used')
  })
  it('the download says it', () => {
    const { header, body } = exportTable([row], { isAdmin: false })
    expect(body[0][header.indexOf('System')]).toMatch(/No implants used/)
  })
  it('a usage that went still counts', () => {
    const sent = { ...row, scans: { device: { sent: '2026-12-11' } } }
    expect(distributorStatus(sent, 'device', { today: '2026-12-21' }).state).not.toBe('na')
  })
  it('an ordinary booking is unchanged', () => {
    const [b2] = bookingsFromEvents([event('')])
    expect(b2.noImplantsUsed).toBe(false)
  })
})
