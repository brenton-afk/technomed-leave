// The blank A4 label sheets the portal prints onto.
import { describe, it, expect } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { STOCKS, stockById, stockLayout, fitInSlot, stocksFor } from './sheetStocks.js'
import { buildLabelPdf } from './pdf.js'

describe('label sheets', () => {
  it('every place on every sheet is on the A4 page, none overlapping', () => {
    for (const s of STOCKS) {
      const { slots, slot, page } = stockLayout(s)
      expect(slots).toHaveLength(s.across * s.down)
      for (const p of slots) {
        expect(p.x).toBeGreaterThanOrEqual(0)
        expect(p.y).toBeGreaterThanOrEqual(0)
        expect(p.x + slot.w).toBeLessThanOrEqual(page.w + 0.01)
        expect(p.y + slot.h).toBeLessThanOrEqual(page.h + 0.01)
      }
      if (s.across > 1) expect(s.pitchX).toBeGreaterThanOrEqual(s.label.w)
      if (s.down > 1) expect(s.pitchY).toBeGreaterThanOrEqual(s.label.h - 0.01)
    }
  })
  it('the gloss 8-up is Avery L7765 (the courier label size)', () => {
    const s = stockById('L7765')
    expect(s.gloss).toBe(true)
    expect(stockLayout(s).slots[7]).toEqual({ x: 106.25, y: 216.19 })
  })
  it('the office box: Avery L7157, 64 × 24.3, 33 a sheet, centred on A4', () => {
    const s = stockById('L7157')
    const { slots, slot } = stockLayout(s)
    expect(slots).toHaveLength(33)
    expect(slot).toEqual({ w: 64, h: 24.3 })
    const last = slots[32]
    // The same margin on both sides and top and bottom.
    expect(+(210 - (last.x + slot.w)).toFixed(2)).toBe(slots[0].x)
    expect(+(297 - (last.y + slot.h)).toFixed(2)).toBe(slots[0].y)
  })
  it('a design that fits prints at actual size, centred', () => {
    expect(fitInSlot({ w: 68, h: 21 }, { w: 99.1, h: 38.1 })).toMatchObject({ scale: 1, w: 68, h: 21 })
    const f = fitInSlot({ w: 68, h: 21 }, { w: 99.1, h: 38.1 })
    expect(f.dx).toBeCloseTo(15.55, 3)
    expect(f.dy).toBeCloseTo(8.55, 3)
  })
  it('a design too big is shrunk, proportions kept; fill enlarges', () => {
    const shrunk = fitInSlot({ w: 99.1, h: 67.7 }, { w: 63.5, h: 38.1 })
    expect(shrunk.scale).toBeLessThan(1)
    expect(shrunk.w / shrunk.h).toBeCloseTo(99.1 / 67.7, 6)
    expect(fitInSlot({ w: 68, h: 21 }, { w: 99.1, h: 38.1 }, { fill: true }).w).toBeCloseTo(99.1, 6)
  })
  it('offers sheets the design fits first, closest size first', () => {
    expect(stocksFor({ w: 99.1, h: 67.7 })[0].label).toEqual({ w: 99.1, h: 67.7 })
    expect(stocksFor({ w: 99.1, h: 33.9 })[0].id).toBe('J8162')
  })
  it('names the laser L7162 beside the inkjet J8162 (one layout)', async () => {
    const { shortStock } = await import('./PrintSheet.jsx')
    expect(shortStock(stockById('J8162'))).toBe('J8162 / L7162 · 99.1 × 33.9 mm · 16')
  })
  it('places labels by the sheet, nudged by the line-up offset', async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='), c => c.charCodeAt(0))
    const sheet = stockLayout(stockById('L7163'))
    const job = { png, qty: 15, size: { w: 68, h: 21 }, sheet, fit: fitInSlot({ w: 68, h: 21 }, sheet.slot) }
    const doc = await PDFDocument.load(await buildLabelPdf([job], { layout: 'sheet', offset: { x: 1, y: -0.5 } }))
    // 14 a sheet: 15 labels take two sheets.
    expect(doc.getPageCount()).toBe(2)
  })
})

describe('printing into the bleed (Brent, 10 Dec 2026: screw band short top and bottom)', async () => {
  const { bleedToSlot, fitInSlot } = await import('./sheetStocks.js')
  const { stretchEdges } = await import('./model.js')
  it('a 68 × 21 label on a 64 × 24.3 place fills the place, reaching into the bleed', () => {
    const fit = fitInSlot({ w: 68, h: 21 }, { w: 64, h: 24.3 })
    expect(fit.dy).toBeGreaterThan(2)
    const { extend, fit: f } = bleedToSlot(fit)
    expect(f.w).toBeCloseTo(64); expect(f.h).toBeCloseTo(24.3); expect(f.dx).toBeCloseTo(0); expect(f.dy).toBeCloseTo(0)
    expect(extend.y).toBeCloseTo(fit.dy / fit.scale)
  })
  it('a design that already fills its place is printed as before', () => {
    expect(bleedToSlot({ w: 68, h: 21, dx: 0, dy: 0, scale: 1 }).extend).toBe(null)
  })
  it('the colour band is stretched to the new edges; text and logos stay put', () => {
    const label = { w: 70.7, h: 23, items: [
      { id: 'b', t: 'rect', x: 0, y: 0, w: 5.35, h: 23, rot: 0, fill: '#fddb31' },
      { id: 'r', t: 'rect', x: 10, y: 17, w: 40, h: 0.15, rot: 0, fill: '#000' },
      { id: 't', t: 'txt', x: 8, y: 0, w: 20, h: 3, rot: 0, runs: [] }
    ] }
    const [band, rule, txt] = stretchEdges(label, { x: 0, y: 2.4 })
    expect(band.y).toBeCloseTo(1.0 - 2.4); expect(band.y + band.h).toBeCloseTo(22 + 2.4)
    expect(rule).toEqual(label.items[1]); expect(txt).toEqual(label.items[2])
  })
})

describe('the sheet suggested for a label (Brent, 10 Dec 2026)', async () => {
  const { suggestedStock } = await import('./sheetStocks.js')
  it('implant labels go on L7157, a sign on the stock of its size, an Avery label on its own layout', () => {
    expect(suggestedStock({ w: 70.7, h: 23, items: [] })).toBe('L7157')
    expect(suggestedStock({ w: 199.6, h: 143.5, trim: { w: 199.6, h: 143.5 } })).toBe('L7168')
    expect(suggestedStock({ w: 99.1, h: 38.1, trim: { w: 99.1, h: 38.1 }, sheet: { name: 'L7163', across: 2, down: 7 } })).toBe('')
    expect(suggestedStock({ w: 150, h: 10, trim: { w: 150, h: 10 } })).toBe('')
  })
})
