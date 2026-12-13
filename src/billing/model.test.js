import { describe, it, expect } from 'vitest'
import { priceLine, priceCase, monthBilling, settingClass, commissionRateFor, spreadsheetRows } from './model.js'
import { indexPriceBook } from '../usagePriceCheck.js'
import { DEFAULT_RULES } from '../commissions/rules.js'

// Invented codes and prices only — nothing from a real price list.
const row = (code, price, extra = {}) => ({ code, description: `Thing ${code}`, range: 'Testrange', type: 'Implant', rebate: '', price, setting: 'All', udi: '', artg: '', supply: '', notes: '', ...extra })
const BOOK = {
  meta: { file: 'Invented.xlsx', readAt: '2026-12-01T00:00:00Z' },
  lists: {
    signus: [
      row('ZZ100-01', 100, { range: 'Fakeplomat' }),
      row('ZZ200-02', 250, { setting: 'Public (RHH)' }),
      row('ZZ200-02', 300, { setting: 'Private (PL)' }),
      row('ZZ300-03', null),
      row('ZZ400-04', 0),
      row('ZZ410-04', 0, { notes: 'Included in the cage price — billed $0' }),
      row('BMDSLT999999', 0),
      row('71-DV-9999', 0),
      row('ZZ500-05', 80, { setting: 'Public (RHH)' }),
      row('ZZ600-06', 40, { supply: 'Loan' }),
      row('ZZ600-06', 45, { supply: 'Consignment' }),
      row('ZZ0855-00150', 120)
    ],
    'kt-private': [row('QQ-77', 500, { setting: 'Private (PL)' }), row('QQ-88', 60, { setting: 'Private (PL)' }), row('83-3414', null, { setting: 'Private (PL)' }), row('49-5130', null, { setting: 'Private (PL)' }), row('DTBVCBM10014', 700, { setting: 'Private (PL)' })],
    'kt-rhh': [row('QQ-77', 480, { setting: 'Public (RHH)' }), row('83-3414', 99, { setting: 'Public (RHH)', notes: 'Charged at RHH; no charge on the private list (integrated cage screw)' }), row('83-7110', 33, { setting: 'Public (RHH)', notes: 'Charged at RHH; no charge on the private list' }), row('49-0040', null, { setting: 'Public (RHH)' })],
    device: [row('DV-1', 1000, { range: 'Fakeiner', description: 'Mariner screw' })]
  }
}
const idx = indexPriceBook(BOOK)
const item = (code, extra = {}) => ({ referenceCode: code, productName: 'Invented', quantity: 1, distributorKey: 'signus', ...extra })

describe('pricing a line', () => {
  it('prices a listed code and multiplies by the quantity', () => {
    const l = priceLine(item('ZZ100-01', { quantity: 3 }), BOOK, idx, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'priced', unit: 100, qty: 3, amount: 300, list: 'signus', listLabel: 'Signus' })
  })

  it('takes the hospital\'s own price where the list has one per setting', () => {
    expect(priceLine(item('ZZ200-02'), BOOK, idx, { hospital: 'RHH' }).unit).toBe(250)
    expect(priceLine(item('ZZ200-02'), BOOK, idx, { hospital: 'CLV' }).unit).toBe(300)
    expect(settingClass('Public (RHH)')).toBe('RHH')
    expect(settingClass('Private (PL)')).toBe('private')
    expect(settingClass('All')).toBe('all')
  })

  it('flags a code with only the other hospital\'s price', () => {
    const l = priceLine(item('ZZ500-05'), BOOK, idx, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'unpriced', reason: 'other-hospital' })
    expect(l.amount).toBeUndefined()
  })

  it('uses KT\'s RHH list at the RHH and its private list elsewhere', () => {
    const kt = code => item(code, { distributorKey: 'kt' })
    expect(priceLine(kt('QQ-77'), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ unit: 480, list: 'kt-rhh' })
    expect(priceLine(kt('QQ-77'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ unit: 500, list: 'kt-private' })
    // On the private list only: no RHH price, so not guessed.
    expect(priceLine(kt('QQ-88'), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ status: 'unpriced', reason: 'other-hospital' })
  })

  it('flags an unlisted line, a blank price, $0 and an unknown distributor', () => {
    expect(priceLine(item('NOPE-999999'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'not-listed' })
    expect(priceLine(item('ZZ300-03'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'no-price' })
    expect(priceLine(item('ZZ400-04'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'zero' })
    // A DTBV graft with no line on KT's list is flagged, never guessed.
    expect(priceLine(item('GRAFT-1', { distributorKey: 'dtbv' }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'not-listed' })
    expect(priceLine(item('QQ-77', { distributorKey: 'e4' }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'no-list' })
  })

  it('prices the Fathom alignment clip at no charge, though no list has it', () => {
    const got = priceLine(item('SEA-MR2-102010', { distributorKey: 'device', productName: 'Seaspine Fathom Alignment Clip' }), BOOK, idx, { hospital: 'CLV' })
    expect(got).toMatchObject({ status: 'priced', amount: 0, noCharge: true })
  })

  it('prices a fascial blade read with two digits swapped', () => {
    const book = { ...BOOK, lists: { ...BOOK.lists, device: [...BOOK.lists.device, row('SEA-MM2-000231', 250)] } }
    expect(priceLine(item('SEA-MM2-000321', { distributorKey: 'device' }), book, indexPriceBook(book), { hospital: 'CLV' })).toMatchObject({ status: 'priced', unit: 250, code: 'SEA-MM2-000231' })
  })

  it('prices a Lonestar bone screw at $0 at a private hospital, and at the RHH list price', () => {
    const kt = c => item(c, { distributorKey: 'kt', quantity: 4 })
    expect(priceLine(kt('83-3414'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', amount: 0, included: true })
    expect(priceLine(kt('83-3414'), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ status: 'priced', unit: 99, amount: 396 })
    expect(priceLine(item('83-7110', { distributorKey: 'kt', quantity: 3 }), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ status: 'priced', unit: 33, amount: 99 })
  })
  it('a Lonestar cover plate is $0 at a private hospital (KT bills the cage price alone)', () => {
    expect(priceLine(item('83-7110', { distributorKey: 'kt', quantity: 2 }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', amount: 0, included: true })
  })
  it('Pillar SA screws and cover plate are in the cage price at a private hospital', () => {
    expect(priceLine(item('49-5130', { distributorKey: 'kt', quantity: 4 }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', amount: 0, included: true })
    expect(priceLine(item('49-0040', { distributorKey: 'kt' }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', amount: 0, included: true })
  })
  it('a graft read with its allograft ID is priced by the barcode in its words', () => {
    const l = priceLine(item('CBM-000000-25-27', { distributorKey: 'dtbv', description: 'Cancellous bone matrix (barcode DTBVCBM10014)', size: '10cc' }), BOOK, idx, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'priced', unit: 700, code: 'DTBVCBM10014' })
  })

  it('prices a DTBV graft at the RHH from its private price, while KT keeps its RHH list', () => {
    expect(priceLine(item('QQ-77', { distributorKey: 'dtbv' }), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ status: 'priced', unit: 500 })
    expect(priceLine(item('QQ-77', { distributorKey: 'dtbv' }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', unit: 500 })
    expect(priceLine(item('QQ-77', { distributorKey: 'kt' }), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ unit: 480, list: 'kt-rhh' })
  })

  it('prices at $0, unflagged, a line the list says comes in another item\'s price', () => {
    expect(priceLine(item('ZZ410-04', { quantity: 4 }), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', unit: 0, amount: 0, included: true })
  })

  it('prices a BMD ALIF or Dakota screw at $0 with its cage, even with no note on the list', () => {
    expect(priceLine(item('BMDSLT999999', { quantity: 3 }), BOOK, idx, { hospital: 'RHH' })).toMatchObject({ status: 'priced', amount: 0, included: true })
    expect(priceLine(item('71-DV-9999'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'priced', amount: 0, included: true })
  })

  it('flags a code the list prices by loan or consignment, rather than choosing', () => {
    expect(priceLine(item('ZZ600-06'), BOOK, idx, { hospital: 'CLV' })).toMatchObject({ status: 'unpriced', reason: 'by-supply' })
  })

  it('puts a misread code right from the list before pricing', () => {
    const l = priceLine(item('ZZ0805-00150', { quantity: 2 }), BOOK, idx, { hospital: 'CLV' })
    expect(l).toMatchObject({ status: 'priced', code: 'ZZ0855-00150', codeAsRead: 'ZZ0805-00150', amount: 240 })
  })
})

describe('a case and a month', () => {
  const record = {
    id: 'u1', date: '2026-11-04', patientSurname: 'Exampleton', surgeonSurname: 'Thani', hospital: 'Calvary', procedure: 'PLIF',
    emailsSent: [{ key: 'signus', ok: true }, { key: 'device', ok: true, test: true }],
    items: [
      item('ZZ100-01', { quantity: 2 }),
      item('ZZ200-02'),
      item('FLOSEAL', { excluded: true, distributorKey: null }),
      item('ZZ100-01', { manualReview: true }),
      item('DV-1', { distributorKey: 'device' })
    ]
  }

  it('prices only lines that went to a distributor, skipping excluded ones', () => {
    const c = priceCase(record, BOOK, { rows: DEFAULT_RULES.rows })
    expect(c.lines).toHaveLength(2)
    expect(c.total).toBe(500)
    expect(c.notSent).toBe(1) // Device had a test send only
    expect(c.byDistributor).toEqual([expect.objectContaining({ key: 'signus', amount: 500, lines: 2, priced: 2 })])
    expect(c.hospital).toBe('CLV')
  })

  it('shows our commission only where the rules give a rate', () => {
    const c = priceCase(record, BOOK, { rows: DEFAULT_RULES.rows })
    expect(c.commission).toBe(150) // Signus 30% of $500
    expect(commissionRateFor({ distributorKey: 'kt', description: 'Lonestar cage' }, { rows: DEFAULT_RULES.rows })).toBeNull()
    expect(commissionRateFor({ distributorKey: 'device', description: 'Mariner screw' }, { rows: DEFAULT_RULES.rows }).rate).toBe(0.25)
    expect(commissionRateFor({ distributorKey: 'dtbv' }, { surgeon: 'Peters-Willke', rows: DEFAULT_RULES.rows })).toBeNull()
  })

  it('totals a month by distributor and by hospital, from the current items', () => {
    const other = { ...record, id: 'u2', hospital: 'RHH', patientSurname: 'Sampleford', amendments: [{ at: 'x' }], items: [item('ZZ200-02', { quantity: 2 })] }
    const outside = { ...record, id: 'u3', date: '2026-10-30' }
    const removed = { ...record, id: 'u4', removed: true }
    const m = monthBilling([record, other, outside, removed], BOOK, { month: '2026-11', rows: DEFAULT_RULES.rows })
    expect(m.cases.map(c => c.id)).toEqual(['u1', 'u2'])
    expect(m.totals.amount).toBe(1000)
    expect(m.byHospital.map(h => [h.name, h.amount])).toEqual([['Calvary', 500], ['RHH', 500]])
    expect(m.byDistributor).toEqual([expect.objectContaining({ key: 'signus', amount: 1000, cases: 2 })])
    expect(m.cases[1].amended).toBe(true)
    const { caseRows, lineRows } = spreadsheetRows(m)
    expect(caseRows).toHaveLength(2)
    expect(lineRows).toHaveLength(3)
  })
})
