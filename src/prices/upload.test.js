import { describe, it, expect } from 'vitest'
import { detectColumns, linesFromRows, mergeList, cleanLines, priceOf, parseCsv, newListKey, fieldForHeading } from './upload.js'

// A distributor's own price file (Brent, 13 Dec 2026). Invented products and prices.

describe('reading a distributor file', () => {
  it('finds the heading row under a title and works out each column', () => {
    const rows = [
      ['Acme Spine price list 2027'], [],
      ['Item Code', 'Product Description', 'Category', 'Unit Price (ex GST)', 'PL Code', 'ARTG No'],
      ['AC-100-01', 'Test screw 5 x 40', 'Screw', '$1,250.00', 'ZZ001', '123456'],
      ['AC-100-02', 'Test rod', 'Rod', 300, '', ''],
      ['Total', '', '', '1550', '', '']
    ]
    const d = detectColumns(rows)
    expect(d.header).toBe(2)
    expect(d.columns).toEqual(['code', 'description', 'type', 'price', 'rebate', 'artg'])
    const lines = linesFromRows(rows, d)
    expect(lines).toEqual([
      { code: 'AC-100-01', description: 'Test screw 5 x 40', type: 'Screw', price: 1250, rebate: 'ZZ001', artg: '123456' },
      { code: 'AC-100-02', description: 'Test rod', type: 'Rod', price: 300, rebate: '', artg: '' }
    ]) // the Total row is not a product
  })

  it('reads the workbook\'s own headings the same way', () => {
    const head = ['Product range', 'Product type', 'Description', 'Product code', 'Rebate (PL) code', 'Price (AUD)', 'Price setting', 'UDI', 'ARTG', 'Supply', 'Notes']
    expect(head.map(fieldForHeading)).toEqual(['range', 'type', 'description', 'code', 'rebate', 'price', 'setting', 'udi', 'artg', 'supply', 'notes'])
    expect(fieldForHeading('Category')).toBe('type') // never a catalogue number
    expect(fieldForHeading('Catalogue Number')).toBe('code')
  })

  it('no code column, nothing found', () => {
    expect(detectColumns([['Name', 'Price'], ['x', 1]])).toBeNull()
  })

  it('a price is a number, blank or "-" or POA is none, $0 is kept', () => {
    expect(priceOf('$2,400.50')).toBe(2400.5)
    expect(priceOf('0')).toBe(0)
    expect(priceOf('-')).toBeNull()
    expect(priceOf('POA')).toBeNull()
    expect(priceOf('')).toBeNull()
  })

  it('reads CSV with quotes', () => {
    expect(parseCsv('code,desc\r\n"A-1","Screw, 5mm ""long"""\nB-2,Rod\n')).toEqual([['code', 'desc'], ['A-1', 'Screw, 5mm "long"'], ['B-2', 'Rod']])
  })

  it('keeps only the list\'s fields, and lines with a code', () => {
    expect(cleanLines([{ code: ' A-1 ', price: '12', evil: 'x' }, { description: 'no code' }])).toEqual([{ code: 'A-1', price: 12 }])
  })
})

describe('what the file changes', () => {
  const current = [
    { code: 'A-1', description: 'Screw', price: 100, setting: 'All hospitals', rebate: 'R1' },
    { code: 'B-2', description: 'Rod', price: 50, setting: 'Private (PL)' },
    { code: 'B-2', description: 'Rod', price: 45, setting: 'Public (RHH)' },
    { code: 'C-3', description: 'Cap', price: 10 }
  ]

  it('a price update changes prices, adds new codes and keeps the rest', () => {
    const m = mergeList(current, [
      { code: 'a1', price: 110 }, // the same code written differently
      { code: 'B-2', price: 47, setting: 'Public (RHH)' },
      { code: 'D-4', description: 'Plate', price: 200 },
      { code: 'C-3', price: 10 }
    ])
    expect(m.changed.map(c => [c.code, c.diffs.price])).toEqual([['A-1', { from: 100, to: 110 }], ['B-2', { from: 45, to: 47 }]])
    expect(m.added.map(r => r.code)).toEqual(['D-4'])
    expect(m.unchanged).toBe(1)
    expect(m.removed).toEqual([])
    expect(m.lines).toHaveLength(5)
    expect(m.lines[0]).toMatchObject({ code: 'A-1', price: 110, rebate: 'R1', description: 'Screw' }) // blanks leave fields alone
    expect(m.lines[1].price).toBe(50)
  })

  it('a whole list takes off what the file does not have', () => {
    const m = mergeList(current, [{ code: 'A-1', price: 100 }], { replace: true })
    expect(m.removed.map(r => r.code)).toEqual(['B-2', 'B-2', 'C-3'])
    expect(m.lines.map(r => r.code)).toEqual(['A-1'])
  })

  it('a new list is every line of the file', () => {
    const m = mergeList([], [{ code: 'X-1', price: 5 }])
    expect(m.added).toHaveLength(1)
    expect(m.lines[0]).toMatchObject({ code: 'X-1', price: 5, description: '' })
  })

  it('names a new list without clashing', () => {
    expect(newListKey('ATEC Spine', ['signus'])).toBe('atec-spine')
    expect(newListKey('ATEC Spine', ['atec-spine'])).toBe('atec-spine-2')
  })
})
