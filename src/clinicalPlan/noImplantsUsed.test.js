import { describe, it, expect } from 'vitest'
import { noImplantsUsed, notesWithNoImplants, NO_IMPLANTS_LINE } from './systems.js'
import { readBooking } from './parse.js'
import { suppliesFor } from '../pages/CaseWeek.jsx'
import { brainlabService } from './brainlabBilling.js'

// Brent, 1 Dec 2026: "When you click No usage; it should appear on the case
// tab … instead of still listing the system" — and the AIRO spin is still billed.
describe('no implants used', () => {
  it('reads its own line only', () => {
    expect(noImplantsUsed('Pt in ICU\nNo implants used')).toBe(true)
    expect(noImplantsUsed('No usage')).toBe(true)
    expect(noImplantsUsed('No usage form found in the car')).toBe(false)
    expect(notesWithNoImplants('Pt in ICU', true)).toBe(`Pt in ICU\n${NO_IMPLANTS_LINE}`)
    expect(notesWithNoImplants(`Pt in ICU\n${NO_IMPLANTS_LINE}`, false)).toBe('Pt in ICU')
  })
  it('the card says No implants used instead of the booked system', () => {
    const c = readBooking('Testone MARINER - Atallah', 'Hospital: RHH\nProcedure: L3-5 PSF\nKit: Mariner (Consignment)\nNotes: No implants used')
    expect(c.noImplantsUsed).toBe(true)
    expect(suppliesFor(c).map(s => s.system)).toEqual(['No implants used'])
  })
  it('still bills the AIRO spin', () => {
    expect(brainlabService({ hospital: 'RHH', procedure: 'L3-5 PSF', kit: 'Mariner', notes: 'No implants used' }).kind).toBe('airo')
  })
})
