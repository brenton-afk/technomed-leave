import { describe, it, expect } from 'vitest'
import { blockHours, onCallHoursFor } from './onCall.js'
import { STAFF } from '../staffConfig.js'

const who = n => STAFF.find(s => s.firstName === n)
const days = (from, to) => {
  const out = []
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10))
  return out
}
// The Christmas roster as the bookings calendar has it (all-day entries, end exclusive).
const roster = [
  { title: 'Mat on Call 5:00pm Fri - 7:30 Mon', date: '2026-12-18', endDate: '2026-12-21' },
  { title: 'Aimee ON-CALL (1730 Tuesday - 0700 Sunday)', date: '2026-12-22', endDate: '2026-12-28' },
  { title: 'Ben ON-CALL (0700 Sunday - 0700 Thursday) ', date: '2026-12-27', endDate: '2027-01-01' },
  { title: 'Mat ON-CALL (0700 Thursday - 0700 Monday)', date: '2026-12-31', endDate: '2027-01-05' }
]
const first = days('2026-12-14', '2026-12-27')
const second = days('2026-12-28', '2027-01-10')

describe('the Christmas on-call blocks (Brent, 21 Dec 2026)', () => {
  it('Aimee: 5:30pm Tue 22 to 7am Sun 27 Dec', () => {
    expect(onCallHoursFor(roster, who('Aimee'), first)).toEqual({
      '2026-12-22': 6.5, '2026-12-23': 24, '2026-12-24': 24, '2026-12-25': 24, '2026-12-26': 24, '2026-12-27': 7
    })
    expect(onCallHoursFor(roster, who('Aimee'), second)).toEqual({})
  })
  it('Ben: 7am Sun 27 to 7am Thu 31 Dec, split across the fortnights', () => {
    expect(onCallHoursFor(roster, who('Ben'), first)).toEqual({ '2026-12-27': 17 })
    expect(onCallHoursFor(roster, who('Ben'), second)).toEqual({
      '2026-12-28': 24, '2026-12-29': 24, '2026-12-30': 24, '2026-12-31': 7
    })
  })
  it('Mat: his weekend before, then 7am Thu 31 Dec to 7am Mon 4 Jan', () => {
    expect(onCallHoursFor(roster, who('Mat'), first)).toEqual({
      '2026-12-18': 7, '2026-12-19': 24, '2026-12-20': 24, '2026-12-21': 7
    })
    expect(onCallHoursFor(roster, who('Mat'), second)).toEqual({
      '2026-12-31': 17, '2027-01-01': 24, '2027-01-02': 24, '2027-01-03': 24, '2027-01-04': 7
    })
  })
  it('a weekend entry is not a block', () => {
    expect(blockHours(roster[0])).toBe(null)
    expect(blockHours({ title: 'Aimee on Call 5:00pm Fri - 7:30am Mon', date: '2027-01-08', endDate: '2027-01-12' })).toBe(null)
  })
})
