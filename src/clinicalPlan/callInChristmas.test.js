import { describe, it, expect } from 'vitest'
import { callInsFor, isOutOfHours } from './callIn.js'
import { STAFF } from '../staffConfig.js'

// Brent, 24 Dec 2026: "If people are on call, eg during Christmas they should
// be paid a call in any day or time during their on call period, that they
// attend a case."

const aimee = STAFF.find(s => s.firstName === 'Aimee')
const ben = STAFF.find(s => s.firstName === 'Ben')
const ev = (id, summary, startsAt) => ({
  id, summary, description: 'Surgeon: Thani\nPatient: Example\nHospital: RHH', location: 'RHH', start: { dateTime: startsAt }
})
const block = { title: 'Aimee ON-CALL (1730 Tuesday - 0700 Sunday)', date: '2026-12-22', endDate: '2026-12-28' }
const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(14 + i).padStart(2, '0')}`)

describe('Christmas on call: any case attended while on call is a call-in', () => {
  it('counts an 8am case on a weekday inside the block', () => {
    const e = ev('w', 'Example DIPLOMAT - Thani (Aimee)', '2026-12-23T08:00:00+11:00')
    expect(isOutOfHours(e)).toBe(false)
    const [c] = callInsFor([e], aimee, days, { onCallEntries: [block] })
    expect(c).toMatchObject({ day: '2026-12-23', auto: true, christmas: true, time: '08:00' })
  })

  it('not before the block starts (3pm on the Tuesday, on call from 5:30pm)', () => {
    const e = ev('s', 'Example SHORELINE - JPW (Aimee)', '2026-12-22T15:00:00+11:00')
    expect(callInsFor([e], aimee, days, { onCallEntries: [block] })).toEqual([])
  })

  it('after it starts that evening', () => {
    const e = ev('s', 'Example SHORELINE - JPW (Aimee)', '2026-12-22T19:00:00+11:00')
    expect(callInsFor([e], aimee, days, { onCallEntries: [block] })).toHaveLength(1)
  })

  it('only for the person who attended and was on call', () => {
    const e = ev('w', 'Example DIPLOMAT - Thani (Ben)', '2026-12-23T08:00:00+11:00')
    expect(callInsFor([e], aimee, days, { onCallEntries: [block] })).toEqual([])
    expect(callInsFor([e], ben, days, { onCallEntries: [block] })).toEqual([])
  })

  it('outside Christmas a daytime weekday case is still not a call-in', () => {
    const e = ev('x', 'Example DIPLOMAT - Thani (Aimee)', '2026-11-18T08:00:00+11:00')
    const nov = { title: 'Aimee ON-CALL (1730 Tuesday - 0700 Sunday)', date: '2026-11-17', endDate: '2026-11-23' }
    expect(callInsFor([e], aimee, ['2026-11-18'], { onCallEntries: [nov] })).toEqual([])
  })

  it('reads the summer clock: 7am AEDT is out of hours, 8am is not', () => {
    expect(isOutOfHours(ev('a', 'x', '2026-11-18T06:30:00+11:00'))).toBe(true)
    expect(isOutOfHours(ev('b', 'x', '2026-11-18T08:00:00+11:00'))).toBe(false)
  })
})

describe('a weekend on call ends 7am Monday (Mat, 21 Dec 2026)', () => {
  const mat = { firstName: 'Mat', email: 'mat@technomed.com.au' }
  const weekend = [{ date: '2026-12-18', title: 'Mat on Call 5:00pm Fri - 7:30am Mon' }]
  const ev = (id, iso) => ({ id, summary: `Example DIPLOMAT - Fowler (Mat)`, description: 'Surgeon: Fowler\nPatient: Example',
    start: { dateTime: iso }, end: { dateTime: iso } })
  const days = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21']
  it('a 10am Monday case is not a call-in', () => {
    const r = callInsFor([ev('a', '2026-12-21T10:00:00+11:00')], mat, days, { onCallEntries: weekend })
    expect(r).toEqual([])
  })
  it('a 2pm Saturday case is', () => {
    const r = callInsFor([ev('b', '2026-12-19T14:00:00+11:00')], mat, days, { onCallEntries: weekend })
    expect(r.map(x => x.christmas)).toEqual([true])
  })
  it('a 3pm Friday case is not; 6pm Friday is', () => {
    const r = callInsFor([ev('c', '2026-12-18T15:00:00+11:00'), ev('d', '2026-12-18T18:00:00+11:00')], mat, days, { onCallEntries: weekend })
    expect(r.map(x => x.id)).toEqual(['d'])
  })
})
