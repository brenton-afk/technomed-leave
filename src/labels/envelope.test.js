import { describe, it, expect } from 'vitest'
import { envelopeOf, ENVELOPES } from './sheetStocks.js'
import { templateToLabel } from './averyImport.js'
import { fontName, FONTS, FONT_FILES } from './model.js'

describe('envelopes (Brent, 21 Dec 2026)', () => {
  it('knows a DL envelope design either way round, and nothing else', () => {
    expect(envelopeOf({ trim: { w: 220, h: 110 } })?.id).toBe('DL')
    expect(envelopeOf({ trim: { w: 110, h: 220 } })?.id).toBe('DL')
    expect(envelopeOf({ trim: { w: 68, h: 21 } })).toBeNull()
    expect(envelopeOf({ w: 220, h: 110 })).toBeNull()
    expect(ENVELOPES.find(e => e.id === 'DL')).toMatchObject({ w: 220, h: 110 })
  })
  it('Cutive is a label font', () => {
    expect(FONTS).toContain('Cutive')
    expect(fontName('Cutive')).toBe('Cutive')
    expect(FONT_FILES.Cutive.file).toBe('cutive')
  })
  it('an imported template keeps its letter spacing and can opt out of fit-to-box', () => {
    const tpl = { schema: 'technomed-label-template/1.0', name: 'Envelope', label: { width: 220, height: 110 },
      elements: [{ type: 'text', x: 40, y: 50, w: 160, h: 30, valign: 'top', fit: false, letterSpacing: 35, lineSpacing: 1.6,
        paragraphs: [{ align: 'left', runs: [{ text: 'Sam Example', font: 'Cutive', sizePt: 17 }] }] }] }
    const { label } = templateToLabel(tpl, t => t.length * 3, {})
    expect(label.trim).toEqual({ w: 220, h: 110 })
    expect(label.items[0]).toMatchObject({ ls: 35, fit: false, lh: 1.6 })
    expect(label.items[0].runs[0].font).toBe('Cutive')
  })
})
