import { describe, it, expect } from 'vitest'
import {
  codeKey, parseSize, parFromLists, buildRows, planUsage, planResupply, byCode, bySystem, sizeGrid,
  trayLoc, placeLoc, fieldOf, stateOf, DEFAULT_PLACES, takeDifferences
} from './model.js'

// Invented kits, codes and counts — never real stock.
const KITS = [
  { id: 'zeta-clv', name: 'Zeta', system: 'Zeta', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Zeta Screws', 'Zeta Tools'], trayAt: {} },
  { id: 'zeta-rhh', name: 'Zeta', system: 'Zeta', home: 'RHH', at: 'RHH', kind: 'consignment', trays: ['Zeta Screws'], trayAt: { 'Zeta Screws': { at: 'CLV' } } },
  { id: 'zeta-loan', name: 'Zeta loan', system: 'Zeta', home: 'CLV', at: 'CLV', kind: 'loan', trays: ['Loan Screws'], trayAt: {} }
]
const LISTS = {
  'zeta-clv': { trays: [
    { name: 'Zeta Screws', lines: [
      { code: 'ZT-55040', description: 'Zeta screw 5.5 x 40', qty: 4, kind: 'implant' },
      { code: 'ZT-65045', description: 'Zeta screw 6.5x45mm', qty: 2, kind: 'implant' },
      { code: 'ZT-INS', description: 'Inserter', qty: 1, kind: 'instrument' }
    ] },
    { name: 'Zeta Tools', lines: [{ code: 'ZT-T1', description: 'Driver', qty: 1, kind: 'instrument' }] }
  ] },
  'zeta-rhh': { trays: [{ name: 'Zeta Screws', lines: [{ code: 'ZT-55040', description: 'Zeta screw 5.5 x 40', qty: 3, kind: 'implant' }] }] },
  'zeta-loan': { trays: [{ name: 'Loan Screws', lines: [{ code: 'ZT-55040', description: 'Zeta screw', qty: 9, kind: 'implant' }] }] }
}

const p = parFromLists(KITS, LISTS)
const CLV = trayLoc('zeta-clv', 'Zeta Screws')
const RHHSET = trayLoc('zeta-rhh', 'Zeta Screws')
const K = codeKey('ZT-55040')

describe('starting numbers: the tray lists, full', () => {
  it('counts implant lines only, never a distributor loan set', () => {
    expect(p.trays.map(t => t.loc)).toEqual([CLV, RHHSET])
    expect(p.par[fieldOf(CLV, K)]).toBe(4)
    expect(Object.keys(p.par).some(f => f.includes('ZTINS') || f.includes('zeta-loan'))).toBe(false)
  })
  it('never a mainland loan system, whatever kind the kit room gave it (14 Dec 2026)', () => {
    const nuva = { id: 'nuvasive-1', name: 'Nuvasive', system: 'Nuvasive', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Implants'], trayAt: {} }
    const q = parFromLists([nuva], { 'nuvasive-1': { trays: [{ name: 'Implants', lines: [{ code: 'NV-123', description: 'screw', qty: 4, kind: 'implant' }] }] } })
    expect(q.trays).toEqual([])
    expect(Object.keys(q.items)).toEqual([])
  })
  it('a tray moved on its own counts where it is now', () => {
    expect(p.trays.find(t => t.loc === RHHSET).at).toBe('CLV')
  })
  it('reads sizes from the words', () => {
    expect(parseSize('Zeta screw 6.5x45mm')).toEqual({ diameter: 6.5, length: 45 })
    expect(parseSize('', 'Ø5.5 × 40 mm')).toEqual({ diameter: 5.5, length: 40 })
    expect(parseSize('Rod 120mm').length).toBe(120)
    expect(p.items[K]).toMatchObject({ system: 'Zeta', part: 'screw', diameter: 5.5, length: 40 })
  })
  it('a counted field overrides par; a place starts at nothing', () => {
    const rows = buildRows(p, { [fieldOf(CLV, K)]: { qty: 1, v: 3 }, [fieldOf(placeLoc('clv-restock'), K)]: { qty: 2, v: 1 } })
    expect(rows.find(r => r.loc === CLV && r.key === K)).toMatchObject({ qty: 1, par: 4, v: 3 })
    expect(rows.find(r => r.loc === placeLoc('clv-restock'))).toMatchObject({ qty: 2, par: 0 })
    const c = byCode(rows)[K]
    expect(c.total).toBe(1 + 3 + 2)
    expect(c.par).toBe(7)
    expect(bySystem(rows, p.items)[0]).toMatchObject({ system: 'Zeta', low: 1, out: 0 })
  })
})

describe('a usage comes off that hospital, pooled', () => {
  const ctx = () => ({ rows: buildRows(p, { [fieldOf(placeLoc('rhh-restock'), K)]: { qty: 1, v: 1 } }), trays: p.trays, places: DEFAULT_PLACES })
  it('takes from the trays at the hospital first, the fullest first', () => {
    const plan = planUsage([{ referenceCode: 'zt-55040', quantity: 5 }], 'CLV', ctx())
    expect(plan.changes).toEqual([
      { loc: CLV, key: K, from: 4, to: 0 },
      { loc: RHHSET, key: K, from: 3, to: 2 }
    ])
    expect(plan.unmatched).toEqual([])
  })
  it('then a restock box there, then says what it could not find', () => {
    const plan = planUsage([{ referenceCode: 'ZT-55040', quantity: 3 }, { referenceCode: 'NOPE-1', quantity: 1, description: 'Something' }], 'RHH', ctx())
    expect(plan.changes).toEqual([{ loc: placeLoc('rhh-restock'), key: K, from: 1, to: 0 }])
    expect(plan.unmatched).toEqual([
      { key: K, code: 'ZT-55040', description: '', qty: 2 },
      { key: 'NOPE1', code: 'NOPE-1', description: 'Something', qty: 1 }
    ])
  })
  it('leaves excluded lines and lines with no code alone', () => {
    const plan = planUsage([{ referenceCode: 'ZT-55040', quantity: 1, excluded: true }, { description: 'no code' }], 'CLV', ctx())
    expect(plan).toEqual({ changes: [], unmatched: [] })
  })
})

describe('a resupply goes back to that hospital', () => {
  it('into the tray below par first, the rest to the restock box', () => {
    const rows = buildRows(p, { [fieldOf(CLV, K)]: { qty: 1, v: 1 } })
    const plan = planResupply([{ referenceCode: 'ZT-55040', quantity: 6, backordered: 1 }], 'CLV', { rows, trays: p.trays, places: DEFAULT_PLACES })
    expect(plan.changes).toEqual([
      { loc: CLV, key: K, from: 1, to: 4 },
      { loc: placeLoc('clv-restock'), key: K, from: 0, to: 2 }
    ])
  })
  it('with no hospital known it is left to be placed', () => {
    const rows = buildRows(p, {})
    expect(planResupply([{ referenceCode: 'ZT-55040', quantity: 2 }], '', { rows, trays: p.trays }).unmatched[0].qty).toBe(2)
  })
})

describe('states and the size grid', () => {
  it('ok, low and out against par', () => {
    expect(stateOf(0, 4)).toBe('out')
    expect(stateOf(2, 4)).toBe('low')
    expect(stateOf(4, 4)).toBe('ok')
    expect(stateOf(3, 0)).toBe('ok')
  })
  it('groups screws by diameter and length', () => {
    const codes = Object.values(byCode(buildRows(p, {})))
    const g = sizeGrid(codes, p.items)
    expect(g.diameters).toEqual([5.5, 6.5])
    expect(g.lengths).toEqual([40, 45])
    expect(g.cells['5.5x40']).toMatchObject({ total: 7, par: 7, state: 'ok' })
  })
  it('a stocktake keeps only the differences', () => {
    expect(takeDifferences([{ key: 'A', qty: 2, expected: 2 }, { key: 'B', qty: '1', expected: 3 }])).toEqual([{ key: 'B', qty: 1, expected: 3 }])
  })
})
