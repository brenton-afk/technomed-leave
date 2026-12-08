import { describe, it, expect } from 'vitest'
import { inventoryFor, suggestSupply, SYSTEM_BUTTONS } from './inventory.js'
import { findSystems } from './systems.js'
import { suggestSystems } from './systemSuggestions.js'
import { describeBooking } from '../../api/_bookingNotices.js'
import { detectDistributor } from '../../api/_distributors.js'

// Brent, 30 Nov 2026: X-Core 2 and the Citadel anterior lumbar plate, both
// distributor loan sets from Globus / NuVasive, never consigned.
describe('X-Core 2 and Citadel', () => {
  it('are booking buttons, Globus loan-only systems', () => {
    for (const s of ['X-Core 2', 'Citadel']) {
      expect(SYSTEM_BUTTONS).toContain(s)
      expect(inventoryFor(s)).toMatchObject({ distributor: 'globus', mainlandOnly: true })
      expect(suggestSupply(s, 'RHH')).toBe('Distributor Loan')
      expect(suggestSupply(s, 'CLV')).toBe('Distributor Loan')
    }
  })
  it('are read off a kit line however it is typed, never XCore Mini', () => {
    expect(findSystems('XCore 2 + CITADEL plate').map(s => s.name)).toEqual(expect.arrayContaining(['X-Core 2', 'Citadel']))
    expect(findSystems('X-Core').map(s => s.name)).toContain('X-Core 2')
    expect(findSystems('XCore Mini').map(s => s.name)).not.toContain('X-Core 2')
  })
  it('are offered for a corpectomy', () => {
    const { systems } = suggestSystems({ operation: 'L1 corpectomy and anterior plating', surgeon: 'Fowler', hospital: 'RHH' })
    expect(systems).toEqual(expect.arrayContaining(['X-Core 2', 'Citadel']))
  })
  it('ask Globus for both loan sets', () => {
    const b = describeBooking({
      summary: 'Testone X-CORE 2 + CITADEL - Fowler',
      description: 'Hospital: RHH\nProcedure: L1 corpectomy\nKit: X-Core 2, Citadel',
      start: { dateTime: '2026-12-08T09:00:00+11:00' }
    })
    expect(b.loans.globus).toEqual(expect.arrayContaining(['X-Core 2', 'Citadel']))
  })
  it('route a usage line to Globus', () => {
    expect(detectDistributor('CITADEL bone screw 6.5 x 36')).toBe('globus')
    expect(detectDistributor('XCore 2 core')).toBe('globus')
  })
})
