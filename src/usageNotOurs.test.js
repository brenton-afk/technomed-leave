import { describe, it, expect } from 'vitest'
import { splitNotOurs, codesToConfirm, priceCheckCase } from './usagePriceCheck.js'

// Brent, 15 Dec 2026: "if the codes do not exist in the price list they are
// not ours and should be excluded"; a code a slip from ours is put right and
// the rep confirms it; one of ours not on the list is asked about.
// Invented, price-free fixtures.
const rows = [
  { code: '28-3140', description: 'Forza XP 6.5mm x 10mm Wide x 24mm Lordotic Assembly', rebate: 'ER000', range: 'FORZA XP' },
  { code: '36-2101', description: 'Firebird NXG Body Top Loading', rebate: 'ER000', range: 'FIREBIRD' }
]
const book = { lists: { 'kt-private': rows, 'kt-rhh': rows, signus: [{ code: 'AB0855-00150', description: 'Rod straight 5.5X150mm', rebate: 'QQ1', range: 'Diplomat' }] } }
const line = (id, extra) => ({ id, quantity: 1, reviewReasons: [], ...extra })

describe('not ours', () => {
  it('a hospital product with a code on no list is left off', () => {
    const { items, notOurs } = splitNotOurs([line('a', { productName: 'Haemostatic sponge', referenceCode: '206520', distributorKey: null, reviewReasons: ['distributor not identified'] })], book)
    expect(items).toEqual([])
    expect(notOurs.map(i => i.id)).toEqual(['a'])
  })
  it('a line with no distributor whose code is on a list becomes that distributor\'s', () => {
    const { items } = splitNotOurs([line('b', { referenceCode: '36-2101', distributorKey: null, reviewReasons: ['distributor not identified'], manualReview: true })], book)
    expect(items[0]).toMatchObject({ distributorKey: 'kt', manualReview: false })
  })
  it('a line naming one of ours is kept, listed or not, and a line with no code stays', () => {
    const { items, notOurs } = splitNotOurs([
      line('c', { productName: 'Firebird rod', referenceCode: '99-9999', distributorKey: 'kt' }),
      line('d', { productName: 'Something', referenceCode: '', distributorKey: null })
    ], book)
    expect(items.map(i => i.id)).toEqual(['c', 'd'])
    expect(notOurs).toEqual([])
  })
})

describe('codes the rep confirms', () => {
  it('a corrected code and an unlisted code of ours are both asked; an answer clears them', () => {
    const items = priceCheckCase([
      line('e', { referenceCode: '28-31065', distributorKey: 'kt', description: 'Forza XP Lordotic', size: '6.5 x 10 x 24mm' }),
      line('f', { referenceCode: '36-9999', distributorKey: 'kt', productName: 'Firebird' }),
      line('g', { referenceCode: '36-2101', distributorKey: 'kt' })
    ], book)
    const asked = codesToConfirm(items)
    expect(asked.map(a => [a.id, a.kind])).toEqual([['e', 'corrected'], ['f', 'unlisted']])
    expect(asked[0]).toMatchObject({ from: '28-31065', to: '28-3140' })
    expect(codesToConfirm(items.map(i => ({ ...i, codeChecked: true })))).toEqual([])
  })
})
