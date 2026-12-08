import { describe, it, expect } from 'vitest'
import { SYSTEM_BUTTONS, inventoryFor, suggestSupply } from './inventory.js'
import { suggestSystems } from './systemSuggestions.js'
import { findSystems } from './systems.js'
import { detectDistributor } from '../../api/_distributors.js'

// Brent, 8 Dec 2026: "General Nuvasive tab should be removed. The systems we
// use are Reline (Pedicle Screws) X-Core and X-Core Mini and Fortify."
describe('Nuvasive / Globus systems', () => {
  it('offers no general Nuvasive or Globus button, and X-Core Mini and Fortify by name', () => {
    expect(SYSTEM_BUTTONS).not.toContain('Nuvasive')
    expect(SYSTEM_BUTTONS).not.toContain('Globus')
    for (const s of ['REline', 'X-Core 2', 'X-Core Mini', 'Fortify']) expect(SYSTEM_BUTTONS).toContain(s)
  })
  it('reads X-Core Mini and Fortify from a kit line, never Mini as X-Core 2', () => {
    expect(findSystems('XCore Mini (Distributor Loan)').map(s => s.name)).toEqual(['X-Core Mini'])
    expect(findSystems('X-Core 2 + Citadel').map(s => s.name).sort()).toEqual(['Citadel', 'X-Core 2'])
    expect(findSystems('Fortify + ACP').map(s => s.name)).toEqual(['Fortify'])
    expect(inventoryFor('X-Core Mini').distributor).toBe('globus')
    expect(suggestSupply('Fortify', 'RHH')).toBe('Distributor Loan')
    expect(suggestSupply('X-Core Mini', 'Calvary')).toBe('Distributor Loan')
  })
  it('still reads an old "Nuvasive loan" booking as a Globus loan', () => {
    expect(inventoryFor('Nuvasive').distributor).toBe('globus')
    expect(suggestSupply('Nuvasive', 'RHH')).toBe('Distributor Loan')
  })
  it('offers the named systems for a corpectomy', () => {
    const offered = JSON.stringify(suggestSystems({ operation: 'C5 corpectomy', surgeon: 'Fowler', hospital: 'RHH' }))
    expect(offered).toContain('X-Core Mini')
    expect(offered).toContain('Fortify')
    expect(offered).not.toContain('"Nuvasive"')
  })
  it('sends Fortify and REline usage to Globus', () => {
    expect(detectDistributor('FORTIFY expandable spacer')).toBe('globus')
    expect(detectDistributor('RELINE polyaxial screw 6.5 x 45')).toBe('globus')
  })
})
