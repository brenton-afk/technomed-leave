import { describe, it, expect } from 'vitest'
import { kitScrewSystemFirst, screwSystemsFirst, isScrewSystem } from './systems.js'

describe('the pedicle screw system is listed first', () => {
  it('moves Diplomat ahead of the cage', () => {
    expect(kitScrewSystemFirst('Global BMD PLIF (Consignment) + Diplomat (Consignment)'))
      .toBe('Diplomat (Consignment) + Global BMD PLIF (Consignment)')
  })
  it('keeps the line as written when a screw system already leads or there is none', () => {
    expect(kitScrewSystemFirst('Diplomat (Consignment) / Global BMD PLIF (Consignment)'))
      .toBe('Diplomat (Consignment) / Global BMD PLIF (Consignment)')
    expect(kitScrewSystemFirst('Lonestar (Consignment)')).toBe('Lonestar (Consignment)')
    expect(kitScrewSystemFirst('Dakota / TM Locking Distractor')).toBe('Dakota / TM Locking Distractor')
    expect(kitScrewSystemFirst('')).toBe('')
  })
  it('never splits inside a bracket and leaves the Outrigger after', () => {
    expect(kitScrewSystemFirst('Forza XP (Consignment + loan implants) / Mariner MIS (Consignment) / Mariner Outrigger (DNO) (Consignment)'))
      .toBe('Mariner MIS (Consignment) / Forza XP (Consignment + loan implants) / Mariner Outrigger (DNO) (Consignment)')
  })
  it('knows the screw systems', () => {
    for (const s of ['Diplomat', 'Mariner Open', 'Orthofix Firebird', 'Northstar', 'REline', 'Reform Cervical']) expect(isScrewSystem(s)).toBe(true)
    for (const s of ['Global BMD PLIF', 'Mariner Outrigger', 'Forza XP', 'Catenary ALIF']) expect(isScrewSystem(s)).toBe(false)
  })
  it('orders card entries the same way', () => {
    const out = screwSystemsFirst([{ system: 'Global BMD PLIF' }, { system: 'Diplomat' }])
    expect(out.map(e => e.system)).toEqual(['Diplomat', 'Global BMD PLIF'])
  })
})
