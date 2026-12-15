import { describe, it, expect } from 'vitest'
import { kitWithAutoCage, notesWithCageOptOut, cageOptedOut, kitWithoutCage, kitHasCage, cageApplies } from './autoCage.js'

// Brent, 15 Dec 2026: an Ibbett PLIF kept getting Global BMD PLIF back.
describe('no cage for this case', () => {
  const base = { procedure: 'L4/5 PLIF', surgeon: 'Ibbett', hospital: 'CLV' }
  it('the opt-out line stops the cage being put back', () => {
    expect(kitWithAutoCage({ ...base, kit: 'Diplomat (Consignment)' })).toMatch(/Global BMD PLIF/)
    const notes = notesWithCageOptOut('Back up 1st', true)
    expect(cageOptedOut(notes)).toBe(true)
    expect(kitWithAutoCage({ ...base, kit: 'Diplomat (Consignment)', notes })).toBe('Diplomat (Consignment)')
  })
  it('unticking takes the line out again and keeps other notes', () => {
    const on = notesWithCageOptOut('Back up 1st', true)
    expect(notesWithCageOptOut(on, false)).toBe('Back up 1st')
  })
  it('takes the cage off the kit line, leaving the rest', () => {
    const kit = 'Diplomat (Consignment) / Global BMD PLIF (Consignment)'
    expect(kitHasCage(kit)).toBe(true)
    expect(kitWithoutCage(kit)).toBe('Diplomat (Consignment)')
  })
  it('is offered only for a PLIF or TLIF', () => {
    expect(cageApplies('L4/5 TLIF')).toBe(true)
    expect(cageApplies('C5/6 ACDF')).toBe(false)
  })
})

describe('another company cage on the booking', () => {
  it('a Cascadia booking gets no Global BMD PLIF', () => {
    const kit = 'Diplomat / Cascadia; Lumus MRI; (Spinal)'
    expect(kitWithAutoCage({ procedure: 'L5/S1 PLIF', kit, surgeon: 'Ibbett', hospital: 'CLV' })).toBe(kit)
  })
})
