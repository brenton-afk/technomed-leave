import { describe, it, expect } from 'vitest'
import { planDiplomatMis, runDiplomatMis, DIPLOMAT_MIS_KIT } from './_kitSeedDiplomatMis.js'
import { isOnLoan } from '../src/kit/loanSets.js'

// Brent, 13 Dec 2026: Diplomat MIS and its tulips are a long-term TM loan set
// at RHH, in the CSSD cooling room.
const tray = (name, photo = null) => ({ name, photo, lines: [{ code: 'X1', description: 'Thing', qty: 1, kind: 'instrument' }] })

describe('Diplomat MIS at RHH', () => {
  it('takes the two MIS trays from wherever they sit, once each', () => {
    const defs = [{ id: 'sp', system: 'Diplomat' }, { id: 'ib', system: 'Diplomat' }, { id: 'dk', system: 'Dakota' }]
    const lists = { sp: { trays: [tray('Diplomat MIS Instruments'), tray('Diplomat Power')] }, ib: { trays: [tray('Diplomat MIS Tulips (2)'), tray('Diplomat MIS Tulips')] } }
    expect(planDiplomatMis(defs, lists).map(m => [m.from, m.name])).toEqual([['sp', 'Diplomat MIS Instruments'], ['ib', 'Diplomat MIS Tulips']])
  })

  it('makes the set, moving the trays with their photos, and is never a loan set to send back', async () => {
    const store = new Map()
    const redisMod = {
      redis: async (cmd, ...a) => (cmd === 'get' ? store.get(a[0]) ?? null : 1),
      redisSetBody: async (k, v) => { store.set(k, v) }
    }
    const defs = [{ id: 'sp', name: 'Diplomat spare trays', system: 'Diplomat', home: 'CLV', trays: ['Diplomat MIS Instruments', 'Diplomat MIS Tulips', 'Power'] }]
    const lists = { sp: { trays: [tray('Diplomat MIS Instruments', '/Tray Lists/Tray Photos/D/mis.jpg'), tray('Diplomat MIS Tulips'), tray('Power')] } }
    store.set('kits:loc:sp', JSON.stringify({ at: 'CLV', trayAt: { 'Diplomat MIS Tulips': { at: 'RHH' } } }))
    const kits = { getDefs: async () => defs, getTrayList: async id => lists[id] || null, addHistory: async () => {} }
    const out = await runDiplomatMis({ redisMod, kits })
    expect(out).toMatchObject({ done: true, trays: 2, moved: 2 })
    const saved = JSON.parse(store.get('kits:defs'))
    expect(saved[0].trays).toEqual(['Power'])
    const mis = saved.find(k => k.id === DIPLOMAT_MIS_KIT.id)
    expect(mis).toMatchObject({ kind: 'floating', home: 'RHH', longTerm: true, trays: ['Diplomat MIS Instruments', 'Diplomat MIS Tulips'] })
    expect(mis.kitNote).toMatch(/cooling room upstairs in CSSD/)
    expect(JSON.parse(store.get(`kits:list:${mis.id}`)).trays[0].photo).toBe('/Tray Lists/Tray Photos/D/mis.jpg')
    expect(JSON.parse(store.get('kits:list:sp')).trays.map(t => t.name)).toEqual(['Power'])
    expect(JSON.parse(store.get('kits:loc:sp')).trayAt).toEqual({})
    expect(isOnLoan({ ...mis, at: 'RHH' })).toBe(false)
  })
})
