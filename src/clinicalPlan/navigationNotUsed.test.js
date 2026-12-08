import { describe, it, expect } from 'vitest'
import { navigationNotUsed, notesWithNavigationNotUsed, NAVIGATION_NOT_USED_LINE } from './systems.js'
import { brainlabService } from './brainlabBilling.js'
import { readBooking } from './parse.js'

// Brent, 30 Nov 2026: AIRO was booked and then not used.
describe('navigation booked but not used', () => {
  it('reads the ways it is said, and not the ordinary navigation line', () => {
    expect(navigationNotUsed('Navigation not used')).toBe(true)
    expect(navigationNotUsed('AIRO not used')).toBe(true)
    expect(navigationNotUsed('AIRO + Curve - not utilised')).toBe(true)
    expect(navigationNotUsed('Navigation: AIRO + Curve')).toBe(false)
    expect(navigationNotUsed('L4/5 PSF')).toBe(false)
  })
  it('adds and takes off one line, keeping the rest of the notes', () => {
    const on = notesWithNavigationNotUsed('Pt in ICU', true)
    expect(on).toBe(`Pt in ICU\n${NAVIGATION_NOT_USED_LINE}`)
    expect(notesWithNavigationNotUsed(on, true)).toBe(on)
    expect(notesWithNavigationNotUsed(on, false)).toBe('Pt in ICU')
  })
  it('bills nothing to Brainlab', () => {
    const c = { hospital: 'RHH', procedure: 'L3-5 PSF', kit: 'Diplomat' }
    expect(brainlabService(c).kind).toBe('airo')
    expect(brainlabService({ ...c, notes: 'Navigation not used' })).toMatchObject({ kind: null, why: 'Navigation booked but not used' })
    // A Brainlab line written on the booking still decides first.
    expect(brainlabService({ ...c, notes: 'Navigation not used', brainlab: 'AIRO' }).kind).toBe('airo')
  })
  it('the case carries it, with the navigation still named', () => {
    const c = readBooking('Testone DIPLOMAT - Thani', 'Hospital: RHH\nProcedure: L3-5 PSF\nNotes: Navigation not used')
    expect(c.navigation).toMatch(/AIRO/)
    expect(c.navigationNotUsed).toBe(true)
  })
})
