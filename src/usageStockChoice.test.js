import { describe, it, expect } from 'vitest'
import { stockGroups, withStockChoice, withStock, stockConflicts, loanStampFlags } from './usageLoanCheck.js'

// Brent, 16 Dec 2026: consignment instruments, a loan bank of Global BMD cages
// from E4 — the usage said consignment because the booking did.
const kit = 'Diplomat (Consignment) / Global BMD PLIF (Consignment)'
const items = [
  { id: 'a', productName: 'Diplomat pedicle screw', distributorKey: 'signus', distributor: 'Signus', stockMarking: '' },
  { id: 'b', productName: 'Global BMD PLIF cage', distributorKey: 'e4', distributor: 'E4 Surgical', stockMarking: '' },
  { id: 'c', productName: 'Global BMD PLIF cage', distributorKey: 'e4', distributor: 'E4 Surgical', stockMarking: '' }
]

describe('Loan or consignment, said by the rep', () => {
  it('lists each system with what the usage will say', () => {
    const rows = stockGroups(items, kit)
    expect(rows.map(r => [r.label, r.count, r.stock])).toEqual([['Diplomat', 1, 'Consignment'], ['Global BMD PLIF', 2, 'Consignment']])
  })
  it('a loan chosen for the cages goes out as loan, with no question asked again', () => {
    const bmd = stockGroups(items, kit)[1]
    const chosen = withStockChoice(items, bmd.itemIds, 'loan')
    expect(withStock(chosen, kit).map(i => i.stock)).toEqual(['Consignment', 'Loan', 'Loan'])
    expect(stockConflicts(chosen, kit)).toEqual([])
    expect(stockGroups(chosen, kit)[1].stock).toBe('Loan')
  })
  it('consignment chosen on a loan booking is not flagged for a stamp', () => {
    const loanKit = 'Global BMD PLIF (Distributor Loan)'
    const chosen = withStockChoice(items, ['b', 'c'], 'consignment')
    expect(loanStampFlags(chosen, loanKit)).toEqual([])
    expect(withStock(chosen, loanKit).map(i => i.stock).slice(1)).toEqual(['Consignment', 'Consignment'])
  })
  it('a LOAN read off the stickers still follows the stickers', () => {
    const read = items.map(i => (i.id === 'b' ? { ...i, stockMarking: 'loan' } : i))
    expect(withStock(read, kit).map(i => i.stock)).toEqual(['Consignment', 'Loan', 'Consignment'])
    expect(stockGroups(read, kit)[1].stock).toBe('mixed')
  })
})
