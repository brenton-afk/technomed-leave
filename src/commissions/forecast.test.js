import { describe, it, expect } from 'vitest'
import { operationClass, levelCount, rowForItem, rowsForKit, learnModel, estimateRow, forecastCases, forecastTotals, peopleShare, pricedUsage } from './forecast.js'
import { indexPriceBook } from '../usagePriceCheck.js'

// Invented prices and cases only — never real figures.
const book = {
  meta: { readAt: 'x' },
  lists: {
    signus: [{ code: 'SCR-1', price: 100 }, { code: 'ROD-1', price: 50 }, { code: 'CAGE-1', price: 400 }],
    e4: [{ code: 'E4-CAGE', price: 300 }],
    device: [{ code: 'MAR-1', price: 80 }]
  }
}
const index = indexPriceBook(book)
const sig = (code, quantity) => ({ distributorKey: 'signus', referenceCode: code, quantity, productName: 'Diplomat' })

function plif(levels, surname, date) {
  const range = { 2: 'L4-5', 3: 'L3-5', 4: 'L2-5' }[levels]
  return {
    patientSurname: surname, date, procedure: `${range} PLIF`, hospital: 'CLV',
    items: [sig('SCR-1', levels * 2), sig('ROD-1', 2), sig('CAGE-1', levels - 1)]
  }
}

describe('commission forecast', () => {
  it('reads the operation and its levels', () => {
    expect(operationClass('L3-5 PLIF')).toBe('plif')
    expect(operationClass('C5/6 ACDF')).toBe('acdf')
    expect(operationClass('T10-L2 posterior fixation')).toBe('fixation')
    expect(operationClass('Craniotomy')).toBe('other')
    expect(levelCount('L3-5 PLIF')).toBe(3)
  })

  it('maps usage lines and kit lines to commission rows', () => {
    expect(rowForItem({ distributorKey: 'device', productName: 'Shoreline cage' })).toBe('device_shoreline')
    expect(rowForItem({ distributorKey: 'device_boost', productName: 'Boost' })).toBe('boost')
    expect(rowForItem({ distributorKey: 'globus' })).toBe('nuvasive')
    expect(rowsForKit('Diplomat (Consignment)')).toEqual(['signus'])
    expect(rowsForKit('Mariner MIS, Mariner Outrigger (DNO)')).toEqual(['device_mariner'])
  })

  it('prices a usage at the lists', () => {
    expect(pricedUsage(plif(3, 'Aaa', '2026-11-02'), book, index).byRow).toEqual({ signus: 6 * 100 + 2 * 50 + 2 * 400 })
  })

  it('estimates a multi-level PLIF from similar cases, more levels billing more', () => {
    const records = [plif(2, 'A', '2026-10-01'), plif(2, 'B', '2026-10-02'), plif(2, 'C', '2026-10-03'), plif(3, 'D', '2026-10-04')]
    const samples = learnModel(records, book, index)
    const two = estimateRow(samples, 'signus', 'plif', 2)
    expect(two.sales).toBe(4 * 100 + 100 + 400)
    expect(two.basis).toMatch(/3 similar/)
    const four = estimateRow(samples, 'signus', 'plif', 4)
    expect(four.sales).toBeGreaterThan(two.sales)
    expect(estimateRow(samples, 'e4', 'alif', 1).sales).toBe(0)
  })

  it('prices a done case from its own usage, a booked one from the model, and drops cancelled', () => {
    const records = [plif(2, 'A', '2026-10-01'), plif(2, 'B', '2026-10-02'), plif(2, 'C', '2026-10-03'), plif(3, 'Done', '2026-12-15')]
    const samples = learnModel(records, book, index)
    const cases = [
      { id: '1', date: '2026-12-15', patient: 'Done', surgeon: 'Thani', procedure: 'L3-5 PLIF', hospital: 'Calvary', kit: 'Diplomat' },
      { id: '2', date: '2026-12-22', patient: 'Next', surgeon: 'Gupta', procedure: 'L4-5 PLIF', hospital: 'Calvary', kit: 'Diplomat' },
      { id: '3', date: '2026-12-23', patient: 'Off', procedure: 'L4-5 PLIF', kit: 'Diplomat', cancelled: true }
    ]
    const out = forecastCases(cases, { samples, records, book, index, rates: { signus: 0.3 }, today: '2026-12-18' })
    expect(out).toHaveLength(2)
    expect(out[0].source).toBe('usage')
    expect(out[0].sales).toBe(1500)
    expect(out[0].tm).toBe(450)
    expect(out[1].source).toBe('estimate')
    expect(out[1].tm).toBe(270)
    expect(JSON.stringify(out)).not.toMatch(/Done|Next/)

    const { months, weeks } = forecastTotals(out)
    expect(months).toHaveLength(1)
    expect(months[0].tm).toBe(720)
    expect(weeks.map(w => w.key)).toEqual(['2026-12-14', '2026-12-21'])
    expect(peopleShare(months[0], [{ name: 'Rep', rates: [{ row: 'signus', rate: 0.015, base: 'tm' }, { row: 'signus', rate: 0.5, base: 'sales' }] }]))
      .toEqual([{ name: 'Rep', amount: 10.8 }])
  })
})
