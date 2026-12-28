import { describe, it, expect } from 'vitest'
import { kitNamesOnly, resolveKit, systemsInKit } from './systems.js'
import { kitWithAutoCage, cageFor } from './autoCage.js'

// Brent, 28 Dec 2026: "Tasmin" is an obsolete Signus PLIF cage. Dubey writes it
// when he means E4's Global BMD PLIF cages.
describe('Tasmin is read as Global BMD PLIF', () => {
  it('on a Calvary booking email ("Mariner + Tasmin / Neurophysiologist")', () => {
    const named = kitNamesOnly('Mariner + Tasmin / Neurophysiologist')
    const kit = resolveKit(named.kit, 'L5/S1 PLIF/TLIF + posterolateral graft')
    expect(systemsInKit(kit)).toEqual(expect.arrayContaining(['Mariner', 'Global BMD PLIF']))
    expect(kit).not.toMatch(/tasmin/i)
    expect(named.note).not.toMatch(/tasmin/i)
  })
  it('with "cage" after it, and in any case', () => {
    expect(resolveKit('Diplomat / TASMIN cages')).toBe('Diplomat / Global BMD PLIF')
    expect(kitNamesOnly('Tasmin PLIF cage').kit).toBe('Global BMD PLIF')
  })
  it('so the automatic cage is not added a second time', () => {
    const kit = resolveKit(kitNamesOnly('Mariner + Tasmin').kit)
    const out = kitWithAutoCage({ procedure: 'L5/S1 PLIF', kit, surgeon: 'Dubey', hospital: 'CLV' })
    expect(out.match(/Global BMD PLIF/g)).toHaveLength(1)
  })
  it('and a Dubey PLIF / TLIF with no cage gets Global BMD PLIF', () => {
    expect(cageFor('Dubey', 'CLV')).toBe('Global BMD PLIF')
    expect(kitWithAutoCage({ procedure: 'L4/5 TLIF', kit: 'Mariner', surgeon: 'Dubey', hospital: 'CLV' })).toBe('Mariner / Global BMD PLIF')
  })
  it('leaves other words alone', () => {
    expect(resolveKit('Mariner / Tasman retractor')).toBe('Mariner / Tasman retractor')
  })
})
