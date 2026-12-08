import { describe, it, expect } from 'vitest'
import { sellPrice, instrumentLines, instrumentTotals } from './invoiceLines.js'

describe('instrument quotes (9 Dec 2026)', () => {
  it('adds the margin to the cost', () => {
    expect(sellPrice(595, 40)).toBe(833)
    expect(sellPrice('198', 50)).toBe(297)
    expect(sellPrice('', 40)).toBe('')
  })
  it('quotes the sell price and adds one freight line, never the cost', () => {
    const lines = instrumentLines([{ code: 'TM00002', description: 'Cold chisel', quantity: 2, cost: 595 }], { markup: 40, freight: 80 })
    expect(lines).toEqual([
      { code: 'TM00002', description: 'Cold chisel', quantity: 2, unitPrice: 833, discount: 0 },
      { code: '', description: 'Freight – Sydney to Hobart', quantity: 1, unitPrice: 80, discount: 0 }
    ])
    expect(JSON.stringify(lines)).not.toContain('595')
  })
  it('leaves freight off when it is nothing', () => {
    expect(instrumentLines([{ description: 'x', quantity: 1, cost: 10 }], { freight: 0 })).toHaveLength(1)
  })
  it('totals cost, sell and what is made', () => {
    expect(instrumentTotals([{ quantity: 2, cost: 595 }], 40)).toEqual({ cost: 1190, sell: 1666, made: 476 })
  })
})
