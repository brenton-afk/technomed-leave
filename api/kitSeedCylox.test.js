import { describe, it, expect, vi } from 'vitest'
import { CYLOX_CLV_TRAYS, plannedCyloxSets, plannedCyloxList, runCyloxClv } from './_kitSeedCyloxClv.js'

// Brent, 2 Dec 2026: "two kits on shelf at Calvary … both with one tray each
// and the tray list and photo of the tray". Invented store, no prices.
const total = t => t.lines.reduce((s, l) => s + l.qty, 0)

describe('the Calvary CYLOX sets, one tray each', () => {
  it('has one tray per set, with the totals on CSSD\'s sheets (the caddy in, the tray tag out)', () => {
    expect(CYLOX_CLV_TRAYS.map(t => t.name)).toEqual(['CYLOX Instruments and Trials 1', 'CYLOX Instruments and Trials 2'])
    expect(CYLOX_CLV_TRAYS.map(total)).toEqual([57, 57])
    expect(CYLOX_CLV_TRAYS[1].lines.some(l => l.code === '22-40-0305')).toBe(true)
    expect(CYLOX_CLV_TRAYS[0].lines.find(l => l.code === 'CZ0007').qty).toBe(2)
    expect(JSON.stringify(CYLOX_CLV_TRAYS)).not.toMatch(/\$|\bprice\b|\bAUD\b/i)
  })
  it('keeps two sets, adds a missing one, and takes off a spare empty one', () => {
    const defs = [
      { id: 'cylox-clv', name: 'CYLOX', system: 'CYLOX', home: 'CLV', kind: 'consignment' },
      { id: 'cylox-set-2', name: 'CYLOX Set 2', system: 'CYLOX', home: 'CLV', kind: 'consignment' },
      { id: 'cylox-spare', name: 'CYLOX 3', system: 'CYLOX', home: 'CLV', kind: 'consignment' },
      { id: 'cylox-rhh', name: 'CYLOX', system: 'CYLOX', home: 'RHH', kind: 'consignment' }
    ]
    const plan = plannedCyloxSets(defs)
    expect(plan.sets.map(s => [s.kit.id, s.n])).toEqual([['cylox-clv', 1], ['cylox-set-2', 2]])
    expect(plan.remove).toEqual(['cylox-spare'])
    const one = plannedCyloxSets(defs.slice(0, 1))
    expect(one.sets.map(s => s.kit.id)).toEqual(['cylox-clv', 'cylox-clv-2'])
    expect(one.sets[1].isNew).toBe(true)
  })
  it('replaces the five split trays with one, keeping a repair mark', () => {
    const current = { trays: ['CYLOX ST Instruments', 'CYLOX ST Trials', 'CYLOX ST Instruments (2)', 'CYLOX ST Trials (2)', 'CYLOX ST Implants']
      .map((name, i) => ({ name, lines: i ? [] : [{ code: 'CZ0011', qty: 1, repair: { since: '2026-11-30' } }] })) }
    const plan = plannedCyloxList(current, 1)
    expect(plan.removed).toHaveLength(5)
    expect(plan.tray.lines.find(l => l.code === 'CZ0011').repair).toEqual({ since: '2026-11-30' })
  })
  it('writes both sets with the tray photo and clears trays moved on their own', async () => {
    const store = new Map()
    store.set('kits:defs', JSON.stringify([
      { id: 'cylox-clv', name: 'CYLOX', system: 'CYLOX', home: 'CLV', kind: 'consignment', trays: ['a', 'b', 'c', 'd', 'e'] },
      { id: 'other', name: 'Dakota', system: 'Dakota', home: 'CLV', kind: 'consignment', trays: ['x'] }
    ]))
    store.set('kits:loc:cylox-clv', JSON.stringify({ at: 'CLV', trayAt: { a: { at: 'RHH' } } }))
    const uploads = []
    const out = await runCyloxClv({
      redisMod: { redis: vi.fn(async (cmd, key) => (cmd === 'get' ? store.get(key) || null : 1)), redisSetBody: async (k, v) => store.set(k, v) },
      kits: { getDefs: async () => JSON.parse(store.get('kits:defs')), getTrayList: async () => ({ trays: [{ name: 'a', lines: [] }] }), addHistory: vi.fn() },
      upload: async path => { uploads.push(path) },
      photo: { CYLOX_TRAY_PHOTO: 'AA==' }
    })
    expect(out.sets.map(s => s.id)).toEqual(['cylox-clv', 'cylox-clv-2'])
    expect(uploads).toEqual(['/Tray Lists/Tray Photos/CYLOX Calvary/CYLOX Instruments and Trials 1.jpg', '/Tray Lists/Tray Photos/CYLOX Calvary/CYLOX Instruments and Trials 2.jpg'])
    const defs = JSON.parse(store.get('kits:defs'))
    expect(defs.filter(k => k.system === 'CYLOX').map(k => [k.name, k.trays])).toEqual([
      ['CYLOX 1', ['CYLOX Instruments and Trials 1']], ['CYLOX 2', ['CYLOX Instruments and Trials 2']]])
    const list = JSON.parse(store.get('kits:list:cylox-clv'))
    expect(list.trays).toHaveLength(1)
    expect(list.trays[0].photo).toMatch(/Trials 1\.jpg$/)
    expect(JSON.parse(store.get('kits:loc:cylox-clv'))).toEqual({ at: 'CLV' })
  })
})
