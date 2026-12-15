import { describe, it, expect } from 'vitest'
import { listedCodeFor, priceCheckCase } from './usagePriceCheck.js'

// Brent, 15 Dec 2026: the Forza XP sticker prints "REF: 28-31__" and the rep
// wrote "065" (the 6.5 height) after it. The list code is 28-3140.
// Invented, price-free fixtures shaped like KT's list.
const rows = [
  ['28-2140', 'Forza XP 6.5mm x 10mm Wide x 24mm Non-Lordotic Assembly'],
  ['28-3140', 'Forza XP 6.5mm x 10mm Wide x 24mm Lordotic Assembly'],
  ['28-3142', 'Forza XP 8.5mm x 10mm Wide x 24mm Lordotic Assembly'],
  ['28-3180', 'Forza XP 6.5mm x 10mm Wide x 28mm Lordotic Assembly'],
  ['28-3240', 'Forza XP 6.5mm x 12mm Wide x 24mm Lordotic Assembly']
].map(([code, description]) => ({ code, description, rebate: 'ER000', range: 'FORZA XP' }))
const book = { lists: { 'kt-private': rows, 'kt-rhh': rows } }

describe('a code printed short and finished by hand', () => {
  it('28-31065 for a 6.5 x 10 x 24 lordotic is 28-3140', () => {
    const words = 'FORZA XP Lordotic Assembly 6.5 x 10 x 24mm'
    expect(listedCodeFor('28-31065', 'kt', book, undefined, { words })?.code).toBe('28-3140')
    expect(listedCodeFor('28-31.065', 'kt', book, undefined, { words })?.code).toBe('28-3140')
    const [line] = priceCheckCase([{ referenceCode: '28-31065', distributorKey: 'kt', quantity: 2, description: 'Forza XP Lordotic Assembly', size: '6.5 x 10 x 24mm' }], book)
    expect(line.referenceCode).toBe('28-3140')
    expect(line.codeAsRead).toBe('28-31065')
  })
  it('other sizes pick their own code', () => {
    expect(listedCodeFor('28-31085', 'kt', book, undefined, { words: 'Lordotic 8.5 x 10 x 24mm' })?.code).toBe('28-3142')
  })
  it('never guesses without the sizes, or when the start is not shared', () => {
    expect(listedCodeFor('28-31065', 'kt', book)).toBe(null)
    expect(listedCodeFor('28-31065', 'kt', book, undefined, { words: 'Lordotic Assembly' })).toBe(null)
    expect(listedCodeFor('29-99065', 'kt', book, undefined, { words: '6.5 x 10 x 24mm' })).toBe(null)
  })
})
