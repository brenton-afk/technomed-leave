import { describe, it, expect } from 'vitest'
import { needsCage, kitWithAutoCage, cageFor } from './autoCage.js'

// Brent, 2 Dec 2026: "it must add the cage if a PLIF or TLIF is booked".
describe('a PLIF or TLIF always has its cage', () => {
  it('adds the surgeon\'s cage to screws booked alone', () => {
    expect(kitWithAutoCage({ procedure: 'L3/4 PLIF extension', kit: 'Diplomat (Consignment) / Mariner Outrigger (DNO) (Consignment)', surgeon: 'Gupta', hospital: 'CLV' }))
      .toBe('Diplomat (Consignment) / Mariner Outrigger (DNO) (Consignment) / Global BMD PLIF')
    expect(kitWithAutoCage({ procedure: 'L4/5 TLIF', kit: 'Orthofix Firebird', surgeon: 'JPW', hospital: 'CLV' })).toBe('Orthofix Firebird / Forza XP')
    expect(kitWithAutoCage({ procedure: 'L5/S1 P/TLIF', kit: '', surgeon: 'Sample', hospital: 'RHH' })).toBe('Global BMD PLIF')
  })
  it('leaves a kit that already has a cage', () => {
    for (const kit of ['Mariner MIS / Global BMD PLIF', 'Diplomat / E4 BMD', 'Firebird / Forza XP', 'Diplomat / MOBIS', 'Diplomat / Stryker Tritanium cages']) {
      expect(needsCage({ procedure: 'L4/5 PLIF', kit })).toBe(false)
    }
  })
  it('only for a PLIF or TLIF, never when the notes say no cage, never cranial', () => {
    expect(needsCage({ procedure: 'L4/5 posterior fixation', kit: 'Diplomat' })).toBe(false)
    expect(needsCage({ procedure: 'C5/6 ACDF', kit: 'Shoreline' })).toBe(false)
    expect(needsCage({ procedure: 'L4/5 PLIF', kit: 'Diplomat', notes: 'No cage — screws only' })).toBe(false)
    expect(needsCage({ procedure: 'L4/5 PLIF', kit: 'Diplomat', notes: 'Cages not required' })).toBe(false)
    expect(needsCage({ procedure: 'Transforaminal lumbar interbody fusion L4/5', kit: 'Diplomat' })).toBe(true)
  })
  it('picks the cage from the surgeon rules', () => {
    expect(cageFor('Gupta', 'CLV')).toBe('Global BMD PLIF')
    expect(cageFor('JPW')).toBe('Forza XP')
    expect(cageFor('Nobody')).toBe('Global BMD PLIF')
  })
})
