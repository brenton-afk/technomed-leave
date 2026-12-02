import { describe, it, expect } from 'vitest'
import { resolveKit } from './systems.js'

// Brent, 2 Dec 2026: "Drop the ST from all bookings irrespective of if it
// appears in the original booking info."
describe('CYLOX is one name', () => {
  it('drops ST and writes it in capitals', () => {
    expect(resolveKit('Cylox ST (Consignment)')).toBe('CYLOX (Consignment)')
    expect(resolveKit('CYLOX-ST')).toBe('CYLOX')
    expect(resolveKit('Cylox (Consignment)')).toBe('CYLOX (Consignment)')
    expect(resolveKit('CYLOX')).toBe('CYLOX')
    expect(resolveKit('Dakota / Cylox ST')).toBe('Dakota / CYLOX')
  })
})
