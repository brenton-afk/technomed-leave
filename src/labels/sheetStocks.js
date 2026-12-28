// ─── Blank label sheets the portal can print onto (Brent, 26 Nov 2026) ────
// "Print these labels onto multi-label glossy sheets … the label printer in
// the portal [should] generate the right number of labels onto the right
// sized sheet." Vistaprint only sells its sheets printed (its return-address
// sheet is 68 × 21 mm, 18 a sheet), so in-house printing uses blank A4 stock.
// These are the standard Avery A4 layouts (Avery's published templates, mm
// from the sheet's top-left). `gloss` marks stock sold in a gloss finish in
// Australia; `check` marks a layout not from Avery's template, to be
// confirmed with a test print on plain paper held against a sheet.

export const STOCKS = [
  { id: 'L7765', name: 'Avery L7765 gloss · 99.1 × 67.7 · 8 per sheet', note: 'Glossy Photo Quality, colour laser (Avery 959765). Same layout as L7165.', gloss: true,
    label: { w: 99.1, h: 67.7 }, across: 2, down: 4, left: 4.65, top: 13.09, pitchX: 101.6, pitchY: 67.7 },
  { id: 'L7123', name: 'Avery 980014 gloss · 80 × 35 · 14 per sheet', note: 'Gloss White, laser or inkjet (Avery 980014, Officeworks / JB Hi-Fi). Layout estimated — test print first.', gloss: true, check: true,
    label: { w: 80, h: 35 }, across: 2, down: 7, left: 20, top: 26, pitchX: 90, pitchY: 35 },
  { id: 'L7165', name: 'Avery L7165 · 99.1 × 67.7 · 8 per sheet', label: { w: 99.1, h: 67.7 }, across: 2, down: 4, left: 4.65, top: 13.09, pitchX: 101.6, pitchY: 67.7 },
  { id: 'L7163', name: 'Avery L7163 · 99.1 × 38.1 · 14 per sheet', note: 'Address labels.', label: { w: 99.1, h: 38.1 }, across: 2, down: 7, left: 4.65, top: 15.15, pitchX: 101.6, pitchY: 38.1 },
  { id: 'J8162', also: 'L7162', name: 'Avery J8162 / L7162 · 99.1 × 33.9 · 16 per sheet', note: 'J8162 is the inkjet sheet, L7162 the laser one — the same layout.', label: { w: 99.1, h: 33.9 }, across: 2, down: 8, left: 4.65, top: 12.9, pitchX: 101.6, pitchY: 33.9 },
  { id: 'L7160', name: 'Avery L7160 · 63.5 × 38.1 · 21 per sheet', note: 'Address labels.', label: { w: 63.5, h: 38.1 }, across: 3, down: 7, left: 7.21, top: 15.15, pitchX: 66.04, pitchY: 38.1 },
  // Brent, 30 Nov 2026: the box in the office — Avery Eco white address labels,
  // 936108, template L7157. 3 × 11, no gap between rows, 2 mm between columns,
  // centred on the A4 sheet (Avery's template).
  { id: 'L7157', name: 'Avery L7157 · 64 × 24.3 · 33 per sheet', note: 'White address labels, laser or inkjet (Avery 936108 — the box in the office).',
    label: { w: 64, h: 24.3 }, across: 3, down: 11, left: 7, top: 14.85, pitchX: 66, pitchY: 24.3 },
  { id: 'L7169', name: 'Avery L7169 · 99.1 × 139 · 4 per sheet', label: { w: 99.1, h: 139 }, across: 2, down: 2, left: 4.65, top: 9.5, pitchX: 101.6, pitchY: 139 },
  { id: 'L7168', name: 'Avery L7168 · 199.6 × 143.5 · 2 per sheet', label: { w: 199.6, h: 143.5 }, across: 1, down: 2, left: 5.2, top: 5, pitchX: 0, pitchY: 143.5 },
  { id: 'L7651', name: 'Avery L7651 · 38.1 × 21.2 · 65 per sheet', label: { w: 38.1, h: 21.2 }, across: 5, down: 13, left: 4.75, top: 10.7, pitchX: 40.64, pitchY: 21.2 }
]

export const stockById = id => STOCKS.find(s => s.id === id) || null

/** Where each label of a stock sits on its sheet. */
export function stockLayout(stock) {
  const slots = []
  for (let r = 0; r < stock.down; r++) {
    for (let c = 0; c < stock.across; c++) slots.push({ x: +(stock.left + c * stock.pitchX).toFixed(3), y: +(stock.top + r * stock.pitchY).toFixed(3) })
  }
  return { page: { w: 210, h: 297 }, slots, slot: { ...stock.label }, name: stock.name, check: Boolean(stock.check), id: stock.id }
}

/**
 * How big a design of `size` mm is drawn in a label of `slot` mm: actual size
 * when it fits (within 0.5 mm), else shrunk to fit; `fill` scales it up or
 * down to fill the label. Proportions are always kept; it is centred.
 */
export function fitInSlot(size, slot, { fill = false } = {}) {
  const k = Math.min(slot.w / size.w, slot.h / size.h)
  const fits = size.w <= slot.w + 0.5 && size.h <= slot.h + 0.5
  const s = fill ? k : fits ? 1 : k
  const w = size.w * s
  const h = size.h * s
  return { w, h, dx: (slot.w - w) / 2, dy: (slot.h - h) / 2, scale: s }
}

/**
 * A design smaller than its place leaves white strips (a 68 × 21 label shrunk
 * onto a 64 × 24.3 L7157 is 2 mm short top and bottom). Printing reaches into
 * the label's bleed instead, so the place is filled: `extend` is how far past
 * the trim to draw (mm, in the design's own units) and `fit` covers the place.
 * (Brent, 10 Dec 2026: the screw colour band was short at top and bottom.)
 */
export function bleedToSlot(fit) {
  const s = fit.scale || 1
  const extend = { x: Math.max(0, fit.dx) / s, y: Math.max(0, fit.dy) / s }
  if (extend.x < 0.01 && extend.y < 0.01) return { extend: null, fit }
  return { extend, fit: { w: fit.w + 2 * extend.x * s, h: fit.h + 2 * extend.y * s, dx: fit.dx - extend.x * s, dy: fit.dy - extend.y * s, scale: s } }
}

/** Stocks to offer for a design of `size`, best first: the ones it fits at actual size, closest first. */
export function stocksFor(size) {
  const waste = s => (s.label.w * s.label.h) - size.w * size.h
  const fits = s => size.w <= s.label.w + 0.5 && size.h <= s.label.h + 0.5
  return [...STOCKS].sort((a, b) => (fits(b) - fits(a)) || (fits(a) ? waste(a) - waste(b) : 0) || (b.gloss - a.gloss))
}

/**
 * The sheet a label is printed on unless someone picks another (Brent, 10 Dec
 * 2026: "90% of the labels we print are the implant labels that go on the
 * L7157"): an implant label (68 × 21, no size of its own) → L7157; a label with
 * its own Avery layout → '' (that layout); one the size of a stock → that stock.
 */
export function suggestedStock(label) {
  const own = label?.trim && Number(label.trim.w) > 0 && Number(label.trim.h) > 0
  if (!own) return 'L7157'
  if (label.sheet) return ''
  const match = STOCKS.find(s => Math.abs(s.label.w - Number(label.trim.w)) < 0.6 && Math.abs(s.label.h - Number(label.trim.h)) < 0.6)
  return match ? match.id : ''
}

// ─── Envelopes (Brent, 21 Dec 2026) ───────────────────────────────────────
// "Built exactly for the specifications of this envelope so I can print it
// perfectly on our Lexmark printer": a design the size of an envelope prints
// one per page, the page the envelope itself (DL 220 × 110 mm, the linenbond
// 90gsm pack), at actual size. Office lasers cannot print to the paper's edge
// (about 4–5 mm), so envelope designs keep everything 5 mm in.
export const ENVELOPES = [
  { id: 'DL', name: 'DL envelope', w: 220, h: 110 },
  { id: 'C6', name: 'C6 envelope', w: 162, h: 114 },
  { id: 'C5', name: 'C5 envelope', w: 229, h: 162 }
]
export const ENVELOPE_MARGIN = 5

/** The envelope a design is the size of (either way round), else null. */
export function envelopeOf(label) {
  if (!(label?.trim && Number(label.trim.w) > 0 && Number(label.trim.h) > 0)) return null
  const w = Number(label.trim.w)
  const h = Number(label.trim.h)
  return ENVELOPES.find(e => (Math.abs(e.w - w) < 0.6 && Math.abs(e.h - h) < 0.6) || (Math.abs(e.w - h) < 0.6 && Math.abs(e.h - w) < 0.6)) || null
}
