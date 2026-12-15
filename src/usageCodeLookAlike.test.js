import { describe, it, expect } from 'vitest'
import { listedCodeFor, indexPriceBook } from './usagePriceCheck.js'

// Invented list rows — no real prices.
const book = { lists: { signus: [
  { code: 'MACNIT18470', description: 'Diplomat K-Wire Nitinol 1.8 x 470mm', price: 1 },
  { code: 'MACNIT18500', description: 'Diplomat K-Wire Nitinol 1.8 x 500mm', price: 1 },
  { code: 'AB0955-00085', description: 'Rod curved 5.5 x 85mm', price: 1 },
] } }

describe('a sticker read with letters for digits (Brent, 16 Dec 2026)', () => {
  const index = indexPriceBook(book)
  it('MACNITIB470 R/R is the 470mm K-wire', () => {
    expect(listedCodeFor('MACNITIB470 R/R', 'signus', book, index)).toEqual({ code: 'MACNIT18470', how: 'corrected' })
  })
  it('works without the suffix and with O for 0', () => {
    expect(listedCodeFor('MACNITI8470', 'signus', book, index)?.code).toBe('MACNIT18470')
    expect(listedCodeFor('AB0955-OOO85', 'signus', book, index)?.code).toBe('AB0955-00085')
  })
  it('an exact code is left as it is, and nothing is guessed when nothing fits', () => {
    expect(listedCodeFor('MACNIT18500', 'signus', book, index)).toEqual({ code: 'MACNIT18500', how: 'exact' })
    expect(listedCodeFor('MACNITIB999', 'signus', book, index)).toBe(null)
  })
  it('a list code that carries the suffix itself still matches', () => {
    const b2 = { lists: { signus: [{ code: 'MACNIT18470 R/R', description: 'K-wire', price: 1 }] } }
    expect(listedCodeFor('MACNITIB470 R/R', 'signus', b2, indexPriceBook(b2))?.code).toBe('MACNIT18470 R/R')
  })
})
