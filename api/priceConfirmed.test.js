import { describe, it, expect } from 'vitest'
import { confirmNotes } from './_priceStore.js'

describe('KT RHH pricing confirmed (Brent, 10 Dec 2026)', () => {
  it('replaces the workbook caution on that file with a confirmation', () => {
    const out = confirmNotes({ 'kt-rhh': 'Source: 2024_JULY_RHH.xlsx … Currency of this data is being checked with KT Medical. Use with caution until confirmed.', signus: 'x' })
    expect(out['kt-rhh']).toMatch(/Confirmed accurate by Brent/)
    expect(out['kt-rhh']).not.toMatch(/caution/)
    expect(out.signus).toBe('x')
  })
  it('leaves a newer file’s note alone', () => {
    const note = 'Source: 2027_RHH.xlsx. Use with caution until confirmed.'
    expect(confirmNotes({ 'kt-rhh': note })['kt-rhh']).toBe(note)
  })
})
