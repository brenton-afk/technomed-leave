import { describe, it, expect } from 'vitest'
import { reassignedLoc } from './_kits.js'

// Brent, 30 Nov 2026: keep a set where it is and give it to the next case.
// Invented patients.
describe('keep a set here for another case', () => {
  const loc = { at: 'RHH', since: '2026-11-30T01:00:00Z', byName: 'Aimee', caseDate: '2026-11-30', surname: 'Testone', surgeon: 'Thani' }
  it('changes only the case, and keeps the one it was for', () => {
    const next = reassignedLoc(loc, { caseDate: '2026-12-02', surname: 'Testtwo', surgeon: 'Fowler' }, { firstName: 'Brent' })
    expect(next).toMatchObject({ at: 'RHH', since: loc.since, byName: 'Aimee', caseDate: '2026-12-02', surname: 'Testtwo', surgeon: 'Fowler', keptBy: 'Brent' })
    expect(next.previousCase).toEqual({ caseDate: '2026-11-30', surname: 'Testone', surgeon: 'Thani' })
  })
  it('refuses a set that is at home', () => {
    expect(() => reassignedLoc(null, { caseDate: '2026-12-02' })).toThrow(/at home/)
  })
})
