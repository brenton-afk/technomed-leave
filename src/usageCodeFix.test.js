import { describe, it, expect } from 'vitest'
import { priceCheckCase, priceCheckResupply, withListedCodes, listedCodeFor } from './usagePriceCheck.js'
import { compareResupply } from '../api/_resupply.js'

// Brent, 27 Nov 2026 (Ben's resupply): the usage read the rod as AB0805-00-150;
// the list has AB0855-00150, so the resupply of AB0855-00150 matched nothing.
// Codes are invented-price-free fixtures shaped like the Signus list.
const book = { lists: { signus: [
  { code: 'AB0855-00150', rebate: 'QQ740', range: 'Diplomat', description: 'DIPLOMAT Titanium rod straight 5.5X150mm' },
  { code: 'AB0321-65045', rebate: 'QQ745', range: 'Diplomat', description: 'DIPLOMAT Ped screw 6.5x45' },
  { code: 'AB0321-55040', rebate: 'QQ745', range: 'Diplomat', description: 'DIPLOMAT Ped screw 5.5x40' },
  { code: 'AB0321-55045', rebate: 'QQ745', range: 'Diplomat', description: 'DIPLOMAT Ped screw 5.5x45' },
  { code: 'MACNIT18470 R/R', rebate: '', range: 'Diplomat', description: 'Nitinol k-wire 1.8 x 470mm' }
] } }
const item = (referenceCode, extra = {}) => ({ referenceCode, distributorKey: 'signus', quantity: 1, productName: 'SIGNUS DIPLOMAT', ...extra })

describe('a misread code is put right from the price list', () => {
  it('the rod: AB0805-00-150 becomes AB0855-00150, the reading kept', () => {
    const [it0] = priceCheckCase([item('AB0805-00-150')], book)
    expect(it0.referenceCode).toBe('AB0855-00150')
    expect(it0.codeAsRead).toBe('AB0805-00-150')
    expect(it0.priceCheck.status).toBe('listed')
    expect(it0.rebateCode).toBe('QQ740')
  })
  it('a listed code in another layout is written as the list writes it', () => {
    expect(priceCheckCase([item('AB0321-650-45')], book)[0].referenceCode).toBe('AB0321-65045')
  })
  it('a missed suffix is filled in', () => {
    expect(priceCheckCase([item('MACNIT18470')], book)[0].referenceCode).toBe('MACNIT18470 R/R')
    expect(priceCheckCase([item('MACNIT18470 R/W')], book)[0].referenceCode).toBe('MACNIT18470 R/R')
  })
  it('never guesses between two list codes', () => {
    // AB0321-55049 is one apart from both 55040 and 55045.
    expect(listedCodeFor('AB0321-55049', 'signus', book)).toBe(null)
    expect(priceCheckCase([item('AB0321-55049')], book)[0].referenceCode).toBe('AB0321-55049')
  })
  it('Ben\'s resupply now matches the usage it came from', () => {
    const record = { items: [item('AB0805-00-150', { quantity: 2, productName: 'SIGNUS DIPLOMAT Rod Straight' })] }
    const paper = priceCheckResupply({ distributorKey: 'signus', lines: [{ referenceCode: 'AB0855-00150', quantity: 2, description: 'DIPLOMAT Titanium rod straight 5.5x150mm' }] }, book)
    const before = compareResupply(record, 'signus', paper.lines)
    const after = compareResupply(withListedCodes(record, book), 'signus', paper.lines)
    expect(JSON.stringify(after)).not.toEqual(JSON.stringify(before))
    const row = (after.rows || after.items || []).find(r => /AB0855/.test(r.referenceCode))
    expect(row.now).toBe(2)
  })
})

// Brent, 10 Dec 2026: Mariner fenestrated screws read as "SEA-MF1-2550" for the
// list's SEA-MF1-255050 (5.50 x 50). Invented, price-free fixture.
describe('a code read short is found by its sizes', () => {
  const dbook = { lists: { device: [
    { code: 'SEA-MF1-255045', range: 'Mariner MIS', description: 'FENESTRATED SCREW CANNULATED 5.50 X 45' },
    { code: 'SEA-MF1-255050', range: 'Mariner MIS', description: 'FENESTRATED SCREW CANNULATED 5.50 X 50' },
    { code: 'SEA-MF1-275050', range: 'Mariner MIS', description: 'FENESTRATED SCREW CANNULATED 7.50 X 50' }
  ] } }
  const d = (referenceCode, extra) => ({ referenceCode, distributorKey: 'device', quantity: 1, ...extra })
  it('5.5 x 50 and 7.5 x 50 are put right, the reading kept', () => {
    const [a, b] = priceCheckCase([
      d('SEA-MF1-2550', { description: 'Fenestrated/Cannulated screw', size: '5.5 x 50 mm' }),
      d('SEA-MF1-2750', { description: 'Fenestrated/Cannulated screw 7.5 x 50mm' })
    ], dbook)
    expect(a.referenceCode).toBe('SEA-MF1-255050')
    expect(a.codeAsRead).toBe('SEA-MF1-2550')
    expect(b.referenceCode).toBe('SEA-MF1-275050')
    expect(b.priceCheck.status).toBe('listed')
  })
  it('no sizes on the line, or another family, and nothing is guessed', () => {
    expect(priceCheckCase([d('SEA-MF1-2550', { description: 'Fenestrated screw' })], dbook)[0].referenceCode).toBe('SEA-MF1-2550')
    expect(priceCheckCase([d('SEA-MD1-2550', { size: '5.5 x 50' })], dbook)[0].referenceCode).toBe('SEA-MD1-2550')
  })
})

// Brent, 10 Dec 2026: "12-1065", "12-2075", "99-1018-12" read without SeaSpine's SEA-.
describe("the maker's prefix left off", () => {
  const dbook = { lists: { device: [
    { code: 'SEA-12-1065', description: 'PRECONTOURED ROD, 5.5 x 65mm' },
    { code: 'SEA-12-2075', description: 'Contoured Crossbar, Large' },
    { code: 'SEA-99-1018-12', description: 'Parallel, Top/Side-Loading, 10mm' }
  ] } }
  it('is put back', () => {
    const got = priceCheckCase(['12-1065', '12-2075', '99-1018-12'].map(c => ({ referenceCode: c, distributorKey: 'device', quantity: 1 })), dbook)
    expect(got.map(g => g.referenceCode)).toEqual(['SEA-12-1065', 'SEA-12-2075', 'SEA-99-1018-12'])
    expect(got.every(g => g.priceCheck.status === 'listed')).toBe(true)
  })
  it('digits in front are not a prefix', () => {
    expect(priceCheckCase([{ referenceCode: '2-1065', distributorKey: 'device' }], dbook)[0].referenceCode).toBe('2-1065')
  })
})

// Brent, 10 Dec 2026 (Reynolds, RHH): KT's Lonestar cage read as "84-53" for
// 84-5306, 15mm x 13mm x 6mm. Invented, price-free fixture.
describe('a KT cage code read short', () => {
  const kbook = { lists: {
    'kt-rhh': [
      { code: '84-5306', description: 'LONESTAR SRR 15mm W x 13mm L x 6mm 7°' },
      { code: '84-5308', description: 'LONESTAR SRR 15mm W x 13mm L x 8mm 7°' },
      { code: '84-5506', description: 'LONESTAR SRR 17mm W x 13mm L x 6mm 7°' }
    ],
    'kt-private': [{ code: '84-5306', description: 'LONESTAR SRR 15mm W x 13mm L x 6mm 7°' }]
  } }
  it('is found by its sizes', () => {
    const [a] = priceCheckCase([{ referenceCode: '84-53', distributorKey: 'kt', quantity: 1, description: 'LONESTAR Interbody SRR 15mm x 13mm x 6mm' }], kbook, { hospital: 'RHH' })
    expect(a.referenceCode).toBe('84-5306')
  })
  it('two that fit, and nothing changes', () => {
    expect(priceCheckCase([{ referenceCode: '84-5', distributorKey: 'kt', quantity: 1, description: 'LONESTAR 15 x 13' }], kbook, { hospital: 'RHH' })[0].referenceCode).toBe('84-5')
  })
})

// Brent, 11 Dec 2026 (Brandall): a curved rod read "AB0955-00.06" — the list
// has AB0955-00060 and AB0955-00065. Price-free fixture.
describe('a code near two list codes', () => {
  const rbook = { lists: { signus: [
    { code: 'AB0955-00060', description: 'DIPLOMAT Titanium rod curved 5.5X60mm' },
    { code: 'AB0955-00065', description: 'DIPLOMAT Titanium rod curved 5.5X65mm' }
  ] } }
  it('is settled by the size on the line', () => {
    const [a] = priceCheckCase([{ referenceCode: 'AB0955-00.06', distributorKey: 'signus', quantity: 2, description: 'Curved rod, 60mm', size: '60 mm' }], rbook)
    expect(a.referenceCode).toBe('AB0955-00060')
    expect(a.codeAsRead).toBe('AB0955-00.06')
  })
  it('with no size, nothing is guessed', () => {
    expect(priceCheckCase([{ referenceCode: 'AB0955-00.06', distributorKey: 'signus', quantity: 2, description: 'Curved rod' }], rbook)[0].referenceCode).toBe('AB0955-00.06')
  })
})

// Brent, 11 Dec 2026: the Mariner fascial blade read "SEA-MM2-000321"; the list
// has SEA-MM2-000231. Price-free fixture.
describe('two digits swapped', () => {
  const fbook = { lists: { device: [
    { code: 'SEA-MM2-000231', description: 'FASCIAL BLADE' },
    { code: 'SEA-MM2-100050', description: 'GUIDEWIRE SINGLE SHARP' }
  ] } }
  it('is put right', () => {
    const [a] = priceCheckCase([{ referenceCode: 'SEA-MM2-000321', distributorKey: 'device', quantity: 1 }], fbook)
    expect(a.referenceCode).toBe('SEA-MM2-000231')
    expect(a.codeAsRead).toBe('SEA-MM2-000321')
  })
  it('two swaps apart is not', () => {
    expect(priceCheckCase([{ referenceCode: 'SEA-MM2-003201', distributorKey: 'device' }], fbook)[0].referenceCode).toBe('SEA-MM2-003201')
  })
})

describe('zeros padded into the last part (Brent, 11 Dec 2026)', () => {
  const rbook = { lists: { e4: [
    { code: '55-ST-5120', description: '3.5 x 120mm Straight Rod, Titanium' },
    { code: '55-ST-5020', description: '3.5 x 20mm Straight Rod, Titanium' }
  ] } }
  it('55-ST-005120 is 55-ST-5120', () => {
    const [a] = priceCheckCase([{ referenceCode: '55-ST-005120', distributorKey: 'e4', quantity: 2 }], rbook)
    expect(a.referenceCode).toBe('55-ST-5120')
  })
})
