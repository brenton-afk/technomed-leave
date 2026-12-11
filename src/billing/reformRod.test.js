import { describe, it, expect } from 'vitest'
import { priceLine } from './model.js'

// Brent, 11 Dec 2026: a Reform straight rod not on the list costs what a
// prelordosed one does. Invented prices.
const book = { lists: { e4: [
  { code: '55-LT-5060', description: '3.5 x 60mm Curved Rod, Titanium', price: 100, setting: 'All hospitals' },
  { code: '55-ST-5020', description: '3.5 x 20mm Straight Rod, Titanium', price: 100, setting: 'All hospitals' }
] } }

describe('a Reform straight rod not on the list', () => {
  it('takes the prelordosed rod price', () => {
    const l = priceLine({ referenceCode: '55-ST-5999', distributorKey: 'e4', quantity: 2 }, book, undefined, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'priced', unit: 100, amount: 200 })
  })
  it('a padded read of a listed rod is priced as that rod', () => {
    const l = priceLine({ referenceCode: '55-ST-005020', distributorKey: 'e4', quantity: 1 }, book, undefined, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'priced', code: '55-ST-5020', unit: 100 })
  })
  it('other E4 codes are not', () => {
    expect(priceLine({ referenceCode: '71-XX-1', distributorKey: 'e4', quantity: 1 }, book, undefined, { hospital: 'CLV' }).status).toBe('unpriced')
  })
})
