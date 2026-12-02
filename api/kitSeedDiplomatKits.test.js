import { describe, it, expect, vi } from 'vitest'
import { plannedDiplomatKits, runDiplomatKits, slotOf } from './_kitSeedDiplomatKits.js'

// Brent, 2 Dec 2026: "consolidate the above useless list of 38 trays into kits".
// The three Calvary sets as the agreement filled them (names only; invented lines).
const T = (name, n = 1) => ({ name, lines: Array.from({ length: n }, (_, i) => ({ code: `X${i}`, qty: 1, kind: 'instrument' })) })
const SET1 = ['Diplomat Compressor/Distractor', 'Diplomat Thani Custom', 'Diplomat Torque & Reduction', 'Diplomat Insertion', 'Diplomat Power',
  'Diplomat Power Extras', 'Diplomat Probe Navigated', 'Diplomat Probe Navigated (Cannulated)', 'Diplomat Probe Navigated Short',
  'Diplomat Pedicle Screws', 'Diplomat Pedicle Screws DNO', 'Diplomat Iliac Screws', 'Diplomat Rods & Tulips', 'Diplomat MIS Instruments',
  'Diplomat MIS Tulips', 'Diplomat Reduction', 'Diplomat Brainlab Single Pin', 'Diplomat Dubey Instruments', 'Diplomat Connectors',
  'Diplomat Sterile Connectors', 'Diplomat Rod Cutter', 'Diplomat Ibbett Custom'].map(n => T(n))
const SET2 = ['Diplomat Compressor/Distractor', 'Diplomat Thani Custom', 'Diplomat Torque & Reduction', 'Diplomat Insertion', 'Diplomat Probe Navigated',
  'Diplomat Brainlab Single Pin', 'Diplomat Pedicle Screws', 'Diplomat Pedicle Screws DNO', 'Diplomat Rods & Tulips'].map(n => T(n))
const SET3 = ['Diplomat Compressor/Distractor', 'Diplomat Torque & Reduction', 'Diplomat Insertion', 'Diplomat Power', 'Diplomat Probe Navigated',
  'Diplomat Pedicle Screws', 'Diplomat Rods & Tulips'].map(n => T(n))
const SETS = [1, 2, 3].map(n => ({ id: `diplomat-clv-${n}`, name: `Diplomat ${n}`, system: 'Diplomat', home: 'CLV', kind: 'consignment' }))
const LISTS = { 'diplomat-clv-1': { trays: SET1 }, 'diplomat-clv-2': { trays: SET2 }, 'diplomat-clv-3': { trays: SET3 } }

describe('Calvary Diplomat as three kits and spare trays', () => {
  it('reads each tray for what it is', () => {
    expect(slotOf('Diplomat Rods & Tulips')).toBe('rods')
    expect(slotOf('Diplomat MIS Tulips')).toBe('other')
    expect(slotOf('Diplomat Pedicle Screws DNO')).toBe('other')
    expect(slotOf('Diplomat Probe Navigated Short')).toBe('other')
    expect(slotOf('Diplomat Torque & Reduction (2)')).toBe('torque')
  })
  it('makes the Ibbett kit and Thani kits 1 and 2 as Brent described', () => {
    const plan = plannedDiplomatKits(SETS, LISTS)
    const names = plan.kits.map(k => k.trays.map(t => t.name))
    expect(plan.kits.map(k => k.label)).toEqual(['Ibbett kit', 'Thani kit 1', 'Thani kit 2', 'Spare trays'])
    expect(names[0]).toEqual(['Diplomat Ibbett Custom', 'Diplomat Torque & Reduction', 'Diplomat Rods & Tulips', 'Diplomat Pedicle Screws',
      'Diplomat Power', 'Diplomat Probe Navigated', 'Diplomat Compressor/Distractor (DNO)'])
    expect(names[1]).toEqual(['Diplomat Thani Custom', 'Diplomat Torque & Reduction', 'Diplomat Rods & Tulips', 'Diplomat Pedicle Screws',
      'Diplomat Power', 'Diplomat Probe Navigated'])
    expect(names[2]).toEqual(['Diplomat Thani Custom', 'Diplomat Torque & Reduction', 'Diplomat Rods & Tulips', 'Diplomat Pedicle Screws',
      'Diplomat Probe Navigated', 'Diplomat Compressor/Distractor (DNO)'])
    expect(plan.kits[2].note).toMatch(/Linvatec/)
  })
  it('keeps two Insertion trays and two Compressor/Distractors, the rest as spares', () => {
    const plan = plannedDiplomatKits(SETS, LISTS)
    expect(plan.removed.map(p => p.tray.name)).toEqual(['Diplomat Insertion', 'Diplomat Compressor/Distractor'])
    const spares = plan.kits[3].trays.map(t => t.name)
    expect(spares.slice(0, 4)).toEqual(['Diplomat Insertion 1', 'Diplomat Insertion 2', 'Diplomat Dubey Custom', 'Diplomat Dubey Custom Implants'])
    expect(spares).toContain('Diplomat Pedicle Screws DNO 1')
    expect(spares).toContain('Diplomat Pedicle Screws DNO 2')
    expect(spares).toContain('Diplomat Brainlab Single Pin 2')
    // 38 trays: 19 in kits, 2 taken off, 17 spares plus the new Dubey implants tray.
    expect(plan.kits.slice(0, 3).reduce((n, k) => n + k.trays.length, 0)).toBe(19)
    expect(spares).toHaveLength(18)
  })
  it('writes the four sets, keeps a tray away where it is, leaves other sets alone', async () => {
    const store = new Map()
    store.set('kits:defs', JSON.stringify([...SETS.map(s => ({ ...s, trays: LISTS[s.id].trays.map(t => t.name) })), { id: 'diplomat-rhh', name: 'Diplomat', system: 'Diplomat', home: 'RHH', kind: 'consignment', trays: ['A'] }]))
    store.set('kits:loc:diplomat-clv-2', JSON.stringify({ at: 'CLV', trayAt: { 'Diplomat Thani Custom': { at: 'RHH', byName: 'Mat' } } }))
    const out = await runDiplomatKits({
      redisMod: { redis: vi.fn(async (cmd, k) => (cmd === 'get' ? store.get(k) || null : 1)), redisSetBody: async (k, v) => store.set(k, v) },
      kits: { getDefs: async () => JSON.parse(store.get('kits:defs')), getTrayList: async id => LISTS[id], addHistory: vi.fn() }
    })
    expect(out.kits.map(k => k.id)).toEqual(['diplomat-clv-1', 'diplomat-clv-2', 'diplomat-clv-3', 'diplomat-clv-spares'])
    const defs = JSON.parse(store.get('kits:defs'))
    expect(defs.find(d => d.id === 'diplomat-clv-spares')).toMatchObject({ spares: true, kitLabel: 'Spare trays', home: 'CLV' })
    expect(defs.find(d => d.id === 'diplomat-clv-3').kitNote).toMatch(/Linvatec/)
    expect(defs.find(d => d.id === 'diplomat-rhh').trays).toEqual(['A'])
    // Set 2's Thani Custom is Thani kit 2's now, and still at RHH.
    expect(JSON.parse(store.get('kits:loc:diplomat-clv-3')).trayAt).toEqual({ 'Diplomat Thani Custom': { at: 'RHH', byName: 'Mat' } })
    expect(JSON.parse(store.get('kits:list:diplomat-clv-1')).trays[0].name).toBe('Diplomat Ibbett Custom')
  })
})
