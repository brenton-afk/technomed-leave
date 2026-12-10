/**
 * Labels added once to Label Studio after the Vistaprint import — each
 * written only if no label of its id exists, marked done in
 * `labels:extra:{id}` (read in the same MGET as `labels:seeded`).
 */
import { MM_PER_PT, LINE_HEIGHT } from '../src/labels/model.js'

const NAVY = '#042746'
const TEAL = '#189a85'
const W = 199.6
const H = 143.5
const CX = W / 2

/** "Place paper label side up into printer" — a sign for the label printer, on L7168 shipping labels (2 an A4 sheet). */
export function printerReminderLabel() {
  const logoW = 80
  const logoH = logoW / 4.362 // the trimmed TechnoMed logo's shape
  const pt = 38
  const lineMm = pt * MM_PER_PT * LINE_HEIGHT
  const textTop = 36
  const shaftW = 12
  const tipY = 90
  const arm = 36
  const s = Math.SQRT1_2
  // Each arm of the arrow head is a bar turned 45°, its top corner at the tip.
  const armCentre = side => ({
    x: CX + side * ((arm / 2) * s - (shaftW / 2) * s) - arm / 2,
    y: tipY + (arm / 2) * s + (shaftW / 2) * s - shaftW / 2
  })
  const left = armCentre(-1)
  const right = armCentre(1)
  return {
    id: 'printer-reminder',
    name: 'Printer sign — place paper label side up',
    w: W, h: H, trim: { w: W, h: H },
    items: [
      { id: 'logo', t: 'img', k: 'technomed', x: CX - logoW / 2, y: 7, w: logoW, h: logoH, rot: 0,
        crop: { l: 0.024, r: 0.026, t: 0.062, b: 0.067 } },
      { id: 'rule', t: 'rect', x: CX - 60, y: 29.5, w: 120, h: 0.6, rot: 0, fill: TEAL, stroke: null },
      { id: 'message', t: 'txt', x: 10, y: textTop, w: W - 20, h: 3 * lineMm, rot: 0, ha: 'center', va: 'top', lh: LINE_HEIGHT, ls: 0,
        runs: [{ text: 'PLACE PAPER\nLABEL SIDE UP\nINTO PRINTER', font: 'Mulish', size: pt, color: NAVY, bold: true, italic: false, underline: false }] },
      { id: 'shaft', t: 'rect', x: CX - shaftW / 2, y: tipY + 8, w: shaftW, h: 137 - (tipY + 8), rot: 0, fill: TEAL, stroke: null },
      { id: 'arm-l', t: 'rect', x: left.x, y: left.y, w: arm, h: shaftW, rot: -45, fill: TEAL, stroke: null },
      { id: 'arm-r', t: 'rect', x: right.x, y: right.y, w: arm, h: shaftW, rot: 45, fill: TEAL, stroke: null }
    ]
  }
}

/**
 * The 2.8 mm drill-tip K-wire (MAC Surgical MACTM28500), laid out as the
 * Single Pin Fixator labels are (Brent, 10 Dec 2026): Avery J8162,
 * 99.1 × 33.9 mm — the product, Ref, size, GMDN and ARTG on the left in
 * Arial, the TechnoMed logo top right and a drawing of the wire under it.
 * GMDN and ARTG from the TGA certificate (ARTG 398845, GMDN 35685).
 */
export function kwire28Label() {
  const W = 99.1
  const H = 33.9
  const ink = '#000000'
  const run = (text, size, bold = false) => ({ text, font: 'Arial', size, color: ink, bold, italic: false, underline: false })
  const line = (id, y, text, size, bold) => ({
    id, t: 'txt', x: 5, y, w: 46, h: size * MM_PER_PT * LINE_HEIGHT, rot: 0, ha: 'left', va: 'top', lh: LINE_HEIGHT, ls: 0,
    runs: [run(text, size, bold)]
  })
  const logoW = 44
  const wireW = 42
  return {
    id: 'kwire-28-mactm28500',
    name: 'K-Wire 2.8 x 500mm Drill Tip (MACTM28500)',
    w: W, h: H, trim: { w: W, h: H },
    logos: [{ k: 'kwire-28', name: 'K-wire 2.8mm drill tip (drawing)', w: 1373, h: 66 }],
    items: [
      line('name', 3.6, 'K-WIRE DRILL TIP', 12, true),
      line('ref', 8.9, 'Ref: MACTM28500', 10),
      line('size', 13.1, '2.8mm x 500mm', 10),
      line('gmdn', 21.3, 'GMDN: 35685', 8),
      line('artg', 24.7, 'ARTG: 398845', 8),
      { id: 'logo', t: 'img', k: 'technomed', x: 52, y: 2.2, w: logoW, h: logoW / 4.362, rot: 0,
        crop: { l: 0.024, r: 0.026, t: 0.062, b: 0.067 } },
      { id: 'wire', t: 'img', k: 'kwire-28', x: 52 + (logoW - wireW) / 2, y: 18.5, w: wireW, h: wireW * 66 / 1373, rot: 0 }
    ]
  }
}

export const EXTRA_LABELS = [printerReminderLabel, kwire28Label]
