import { describe, it, expect } from 'vitest'
import { onCallHoursFor, totalHours } from './onCall.js'
import { onCallOn } from './buildWeekPlan.js'

// Brent, 9 Dec 2026: covering Mat 10–4 on a Saturday — "a note on the portal
// showing that I am covering … Mat's hours should drop".
const FORTNIGHT = Array.from({ length: 14 }, (_, i) => {
  const d = new Date('2026-09-28T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + i)
  return d.toISOString().slice(0, 10)
})
const weekend = { title: 'Mat on Call 5:00pm Fri - 7:30am Mon', date: '2026-10-02' }
const cover = { title: 'Brent on Call 10:00am - 4:00pm (cover)', date: '2026-10-03',
  start: '2026-10-03T10:00:00+10:00', end: '2026-10-03T16:00:00+10:00' }

describe('part of a weekend covered by someone else', () => {
  it('takes the covered hours off the person on call', () => {
    const hours = onCallHoursFor([weekend, cover], { email: 'mat@technomed.com.au' }, FORTNIGHT)
    expect(hours['2026-10-03']).toBe(18)
    expect(totalHours(hours)).toBe(56)
  })
  it('never makes the cover a weekend of its own', () => {
    const hours = onCallHoursFor([cover], { email: 'brenton@technomed.com.au' }, FORTNIGHT)
    expect(hours).toEqual({ '2026-10-03': 6 })
  })
  it('the chip names both', () => {
    const day = [
      { title: weekend.title, allDay: true, startDate: '2026-10-02', endDate: '2026-10-06' },
      { title: cover.title, allDay: false, start: cover.start, end: cover.end }
    ]
    expect(onCallOn(day, '2026-10-03')).toBe('Mat · Brent 10–4')
  })
})
