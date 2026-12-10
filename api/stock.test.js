import { describe, it, expect, vi, beforeEach } from 'vitest'
import { stockStore } from './_stock.js'
import { stockAfterUsage } from './_stockHooks.js'
import { trayLoc, placeLoc } from '../src/stock/model.js'

// Stock on hand (Brent, 10 Dec 2026) on an in-memory Redis. Invented data only.

function fakeRedis() {
  const kv = new Map()
  const hashes = new Map()
  const lists = new Map()
  const h = k => hashes.get(k) || (hashes.set(k, new Map()), hashes.get(k))
  const fn = async (cmd, ...a) => {
    switch (cmd) {
      case 'hgetall': return [...(hashes.get(a[0]) || new Map())].flat()
      case 'hget': return h(a[0]).get(a[1]) ?? null
      case 'hset': for (let i = 1; i + 1 < a.length; i += 2) h(a[0]).set(a[i], a[i + 1]); return 1
      case 'hdel': return h(a[0]).delete(a[1]) ? 1 : 0
      case 'set':
        if (a.includes('NX') && kv.has(a[0])) return null
        kv.set(a[0], a[1]); return 'OK'
      case 'get': return kv.get(a[0]) ?? null
      case 'del': kv.delete(a[0]); return 1
      case 'lpush': { const l = lists.get(a[0]) || []; lists.set(a[0], [...a.slice(1).reverse(), ...l]); return 1 }
      case 'ltrim': { const l = lists.get(a[0]) || []; lists.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return 'OK' }
      case 'lrange': return (lists.get(a[0]) || []).slice(Number(a[1]), Number(a[2]) + 1)
      default: throw new Error(`fake redis: ${cmd}`)
    }
  }
  return { fn, kv, hashes, lists }
}

const KITS = [
  { id: 'ze-clv', name: 'Zeta', system: 'Zeta', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Zeta Screws'], trayAt: {} },
  { id: 'ze-loan', name: 'Zeta E4 loan', system: 'Zeta', home: 'CLV', at: 'CLV', kind: 'loan', trays: ['Loan'], trayAt: {} }
]
const LISTS = {
  'ze-clv': { trays: [{ name: 'Zeta Screws', lines: [{ code: 'ZT-1', description: 'Zeta screw 5.5 x 40', qty: 4, kind: 'implant' }] }] },
  'ze-loan': { trays: [{ name: 'Loan', lines: [{ code: 'ZT-1', description: 'Zeta screw', qty: 9, kind: 'implant' }] }] }
}
const TRAY = trayLoc('ze-clv', 'Zeta Screws')

let db
let store
beforeEach(() => {
  db = fakeRedis()
  store = stockStore({ redis: db.fn, loadKits: async () => ({ kits: KITS, lists: LISTS }), now: () => '2026-12-10T00:00:00.000Z' })
})

describe('reading', () => {
  it('starts every implant tray at its list, never a loan set', async () => {
    const o = await store.overview()
    expect(o.rows).toEqual([expect.objectContaining({ loc: TRAY, key: 'ZT1', qty: 4, par: 4, v: 0 })])
    expect(o.places.map(p => p.name)).toEqual(['Calvary restock', 'RHH restock', 'Calvary lumbar erector', 'Calvary cervical erector', 'RHH loans corner', 'TM office'])
  })
})

describe('editing', () => {
  it('sets a quantity, logs it, and refuses an out-of-date edit', async () => {
    const one = await store.setQty({ loc: TRAY, key: 'ZT-1', qty: 3, v: 0, why: 'counted' }, 'Mat')
    expect(one.row).toMatchObject({ qty: 3, v: 1 })
    const stale = await store.setQty({ loc: TRAY, key: 'ZT-1', qty: 2, v: 0 }, 'Toni')
    expect(stale).toMatchObject({ conflict: true, current: { qty: 3, v: 1 } })
    const log = await store.movements()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ kind: 'set', by: 'Mat', from: 4, to: 3, system: 'Zeta', place: 'Calvary · Zeta Screws' })
  })
  it('adds stock to a place, with the item described', async () => {
    const out = await store.addStock({ loc: placeLoc('clv-lumbar'), code: 'NEW-9', description: 'Rod 120mm', system: 'Zeta', qty: 2 }, 'Erin')
    expect(out.row.qty).toBe(2)
    const o = await store.overview()
    expect(o.items.NEW9).toMatchObject({ code: 'NEW-9', system: 'Zeta', length: 120 })
    expect((await store.addStock({ loc: 'place:nowhere', code: 'X', qty: 1 }, 'Erin')).missing).toBe(true)
  })
  it('a stocktake applies the counts and marks the tray counted', async () => {
    const { take } = await store.stocktake({ loc: TRAY, counts: [{ key: 'ZT1', qty: 1, reason: 'Used, not scanned' }] }, 'Ben')
    expect(take.differences).toBe(1)
    const o = await store.overview()
    expect(o.rows[0].qty).toBe(1)
    expect(o.trays[0].counted).toMatchObject({ by: 'Ben', differences: 1 })
    expect((await store.movements())[0].why).toBe('Used, not scanned')
  })
})

describe('a usage and a resupply', () => {
  const usage = { id: 'case-1', hospital: 'CLV', patientSurname: 'Testcase', items: [
    { referenceCode: 'ZT-1', quantity: 5 }, { referenceCode: 'ZT-1', quantity: 1, excluded: true }
  ] }
  it('takes the items off once, and says what was not in stock', async () => {
    expect(await store.applyUsage(usage, 'Aimee')).toMatchObject({ applied: true, changes: 1, unmatched: 1 })
    expect(await store.applyUsage(usage, 'Aimee')).toEqual({ already: true })
    const o = await store.overview()
    expect(o.rows[0].qty).toBe(0)
    expect(o.unmatched).toEqual([expect.objectContaining({ kind: 'usage', key: 'ZT1', qty: 1, caseId: 'case-1' })])
  })
  it('a resupply fills the tray, then the restock box', async () => {
    await store.applyUsage({ ...usage, items: [{ referenceCode: 'ZT-1', quantity: 2 }] }, 'Aimee')
    await store.applyResupply({ id: 'rs-1', lines: [{ referenceCode: 'ZT-1', quantity: 3, backordered: 0 }] }, 'CLV', 'Toni')
    const o = await store.overview()
    expect(o.rows.find(r => r.loc === TRAY).qty).toBe(4)
    expect(o.rows.find(r => r.loc === placeLoc('clv-restock')).qty).toBe(1)
  })
  it('a "not found" line can be placed by hand', async () => {
    await store.setQty({ loc: TRAY, key: 'ZT1', qty: 0, v: 0 }, 'Mat')
    await store.applyUsage({ ...usage, items: [{ referenceCode: 'ZT-1', quantity: 1 }] }, 'Aimee')
    await store.addStock({ loc: placeLoc('clv-lumbar'), code: 'ZT-1', qty: 2 }, 'Mat')
    const [u] = (await store.overview()).unmatched
    await store.resolveUnmatched({ id: u.id, op: 'place', loc: placeLoc('clv-lumbar') }, 'Mat')
    const o = await store.overview()
    expect(o.unmatched).toEqual([])
    expect(o.rows.find(r => r.loc === placeLoc('clv-lumbar')).qty).toBe(1)
  })
  it('the hook skips a test send and never throws', async () => {
    process.env.STOCK = 'on'
    const broken = { applyUsage: vi.fn(async () => { throw new Error('down') }) }
    expect(await stockAfterUsage(usage, { email: 'aimee@technomed.com.au' }, { testOnly: true, store: broken })).toEqual({ skipped: true })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await stockAfterUsage(usage, { email: 'aimee@technomed.com.au' }, { store: broken })).toEqual({ error: true })
    expect(String(spy.mock.calls[0])).not.toMatch(/Testcase/)
    spy.mockRestore()
    delete process.env.STOCK
  })
})

describe('places', () => {
  it('an admin adds one', async () => {
    const { place } = await store.addPlace({ name: 'RHH theatre 7 shelf', hospital: 'RHH', kind: 'erector' }, 'Brent')
    expect((await store.overview()).places.at(-1)).toMatchObject({ id: place.id, name: 'RHH theatre 7 shelf' })
    expect((await store.addPlace({ name: '', hospital: 'RHH', kind: 'erector' }, 'Brent')).invalid).toBe(true)
  })
})
