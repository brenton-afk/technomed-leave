import { describe, it, expect } from 'vitest'
import { tidyLabel, relaidForSlot, layoutFor } from './tidy.js'
import { SEED_LABELS } from '../../api/_labelSeed.js'

const diplomat = SEED_LABELS.find(l => /Diplomat 6\.5mm Pedicle Screw/.test(l.name))
const tidied = { ...tidyLabel(diplomat).label, tidied: { by: 'Brent' } }
const L7157 = { w: 64, h: 24.3 }
const size = l => l.items.filter(i => i.t === 'txt').find(i => /mm/.test(i.runs.map(r => r.text).join(''))).runs[0].size

describe('a tidied label on a sheet place of another shape (Brent, 10 Dec 2026)', () => {
  it('is laid out for the place at actual size, the extra height in bigger write-in type', () => {
    const r = relaidForSlot(tidied, L7157)
    expect(r).toMatchObject({ w: 64, h: 24.3, trim: { w: 64, h: 24.3 } })
    expect(size(r)).toBeGreaterThan(size(tidied) + 2)
    for (const it of r.items.filter(i => i.t !== 'rect')) {
      expect(it.y).toBeGreaterThanOrEqual(0.8)
      expect(it.y + it.h).toBeLessThanOrEqual(24.3 - 0.8)
      expect(it.x + it.w).toBeLessThanOrEqual(64 - 1.7)
    }
    const band = r.items.find(i => i.t === 'rect' && i.x === 0)
    expect(band).toMatchObject({ y: 0, h: 24.3 })
    expect(r.items.filter(i => i.t === 'txt').map(i => i.runs.map(x => x.text).join('')).join(' '))
      .toEqual(tidied.items.filter(i => i.t === 'txt').map(i => i.runs.map(x => x.text).join('')).join(' '))
  })

  it('leaves the label alone on its own size, when untidied, or for a sheet label', () => {
    expect(relaidForSlot(tidied, { w: 68, h: 21 })).toBeNull()
    expect(relaidForSlot(diplomat, L7157)).toBeNull()
    expect(relaidForSlot({ ...tidied, trim: { w: 199.6, h: 143.5 } }, L7157)).toBeNull()
  })

  it('a 21 mm label keeps the Epson layout', () => {
    expect(layoutFor(21)).toMatchObject({ size: 9.5, ref: 8.5, body: 7.5, name: 8.5 })
    expect(tidyLabel(tidied).changed).toBe(false)
  })
})
