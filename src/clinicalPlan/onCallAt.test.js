import { describe, it, expect } from 'vitest'
import { onCallAt } from './callIn.js'

// Who is on call when a case starts (Brent, 2 Jan 2027). Invented cases.
const MAT_BLOCK = { title: 'Mat ON-CALL (0700 Thursday - 0700 Monday)', date: '2026-12-31', endDate: '2027-01-05' }
const BEN_BLOCK = { title: 'Ben ON-CALL (0700 Sunday - 0700 Thursday)', date: '2026-12-27', endDate: '2027-01-01' }
const names = list => list.map(p => p.firstName)

describe('who is on call when the case starts', () => {
  it('a Saturday 9am case inside Mat’s block is Mat', () => {
    expect(names(onCallAt([MAT_BLOCK, BEN_BLOCK], '2027-01-02T09:00:00+11:00'))).toEqual(['Mat'])
  })
  it('the handover day follows the hours: 6am Ben, 8am Mat', () => {
    expect(names(onCallAt([MAT_BLOCK, BEN_BLOCK], '2026-12-31T06:00:00+11:00'))).toEqual(['Ben'])
    expect(names(onCallAt([MAT_BLOCK, BEN_BLOCK], '2026-12-31T08:00:00+11:00'))).toEqual(['Mat'])
  })
  it('a weekend entry runs 5pm Friday to 7am Monday', () => {
    const weekend = [{ title: 'Aimee on Call 5:00pm Fri - 7:30am Mon', date: '2027-01-15', endDate: '2027-01-19' }]
    expect(names(onCallAt(weekend, '2027-01-15T18:00:00+11:00'))).toEqual(['Aimee'])
    expect(names(onCallAt(weekend, '2027-01-16T13:00:00+11:00'))).toEqual(['Aimee'])
    expect(names(onCallAt(weekend, '2027-01-15T10:00:00+11:00'))).toEqual([])
    expect(names(onCallAt(weekend, '2027-01-18T10:00:00+11:00'))).toEqual([])
  })
  it('a weekday with nobody on call is nobody', () => {
    expect(onCallAt([MAT_BLOCK], '2027-01-12T20:00:00+11:00')).toEqual([])
  })
  it('a timed cover is on call for its hours', () => {
    const cover = [{ title: 'Brent on Call 10:00am - 4:00pm (cover)', date: '2027-01-16', start: '2027-01-16T10:00:00+11:00', end: '2027-01-16T16:00:00+11:00' }]
    expect(names(onCallAt(cover, '2027-01-16T11:00:00+11:00'))).toEqual(['Brent'])
    expect(onCallAt(cover, '2027-01-16T17:00:00+11:00')).toEqual([])
  })
})
