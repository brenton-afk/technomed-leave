import { describe, it, expect } from 'vitest'
import { reassignedLoc, draftKeepEmail } from './_kits.js'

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

  it('drafts the keep-and-turn-around email to the loans team where the set is', () => {
    const contacts = [
      { id: 'rhh_loans', name: 'RHH loans', greeting: 'Katelin', to: ['rhh-loans@example.org'], cc: [] },
      { id: 'calvary_loans', name: 'Calvary loans', greeting: 'Sharon', to: ['clv-loans@example.org'], cc: [] }
    ]
    const kit = { system: 'TM Screw Removal', kind: 'consignment', home: 'CLV', trays: ['TM Screw Removal Tray'] }
    const e = draftKeepEmail({ kit, at: 'RHH', caseDate: '2026-12-02', surname: 'Testtwo', surgeon: 'Fowler',
      previous: { surname: 'Testone' }, today: '2026-11-30', contacts, team: ['brenton@technomed.com.au'] })
    expect(e.to).toEqual(['rhh-loans@example.org'])
    expect(e.cc).toEqual(['bookings@technomed.com.au', 'brenton@technomed.com.au'])
    expect(e.text).toMatch(/^Hi Katelin,/)
    expect(e.text).toContain('keep the Calvary TM Screw Removal consignment set at RHH after pt Testone')
    expect(e.text).toContain('Pt Testtwo · Fowler · Wednesday 2 December')
    expect(e.text).toContain('- TM Screw Removal Tray')
    expect(e.text).not.toMatch(/priority/)
    const soon = draftKeepEmail({ kit, at: 'RHH', caseDate: '2026-12-01', surname: 'Testtwo', today: '2026-11-30', contacts, team: [] })
    expect(soon.text).toMatch(/priority/)
  })
  it('has no email where the hospital has no loans contact', () => {
    expect(draftKeepEmail({ kit: { system: 'X' }, at: 'office', caseDate: '2026-12-02', contacts: [], team: [] })).toBeNull()
  })
})
