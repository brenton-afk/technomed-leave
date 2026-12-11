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
 * A MAC Surgical instrument label laid out as the Single Pin Fixator labels
 * are (Brent, 10 Dec 2026): Avery J8162, 99.1 × 33.9 mm — the product, Ref,
 * size, GMDN and ARTG on the left in Arial, the TechnoMed logo top right and a
 * drawing of the instrument under it (`picture`: its library key, name and
 * pixel size). `lines` are [id, y, text, pt, bold].
 */
function instrumentLabel({ id, name, picture, lines }) {
  const W = 99.1
  const H = 33.9
  const ink = '#000000'
  const run = (text, size, bold = false) => ({ text, font: 'Arial', size, color: ink, bold, italic: false, underline: false })
  const line = ([lid, y, text, size, bold]) => ({
    id: lid, t: 'txt', x: 5, y, w: 46, h: size * MM_PER_PT * LINE_HEIGHT, rot: 0, ha: 'left', va: 'top', lh: LINE_HEIGHT, ls: 0,
    runs: [run(text, size, bold)]
  })
  const logoW = 44
  const picW = 42
  return {
    id, name,
    w: W, h: H, trim: { w: W, h: H },
    logos: [{ k: picture.k, name: picture.name, w: picture.w, h: picture.h }],
    items: [
      ...lines.map(line),
      { id: 'logo', t: 'img', k: 'technomed', x: 52, y: 2.2, w: logoW, h: logoW / 4.362, rot: 0,
        crop: { l: 0.024, r: 0.026, t: 0.062, b: 0.067 } },
      { id: picture.item, t: 'img', k: picture.k, x: 52 + (logoW - picW) / 2, y: 18.5, w: picW, h: picW * picture.h / picture.w, rot: 0 }
    ]
  }
}

/**
 * The 2.8 mm drill-tip K-wire (MAC Surgical MACTM28500). GMDN and ARTG from
 * the TGA certificate (ARTG 398845, GMDN 35685).
 */
export function kwire28Label() {
  return instrumentLabel({
    id: 'kwire-28-mactm28500',
    name: 'K-Wire 2.8 x 500mm Drill Tip (MACTM28500)',
    picture: { k: 'kwire-28', item: 'wire', name: 'K-wire 2.8mm drill tip (drawing)', w: 1373, h: 66 },
    lines: [
      ['name', 3.6, 'K-WIRE DRILL TIP', 12, true],
      ['ref', 8.9, 'Ref: MACTM28500', 10],
      ['size', 13.1, '2.8mm x 500mm', 10],
      ['gmdn', 21.3, 'GMDN: 35685', 8],
      ['artg', 24.7, 'ARTG: 398845', 8]
    ]
  })
}

/**
 * The CIRQ 3.2 × 35 mm fixed length drill (TM32035-CQ, made by MAC Surgical
 * to drawing T07-204-000; Brent, 11 Dec 2026). ARTG 185996 and GMDN 32390
 * from MAC Surgical's "Drill bit, surgical" certificate in
 * /Distributors/MAC Surgical/CIRQ 3.2 x 35mm Drill (TM32035-CQ)/.
 */
export function cirqDrillLabel() {
  return instrumentLabel({
    id: 'cirq-drill-tm32035-cq',
    name: 'CIRQ Fixed Length Drill 3.2 x 35mm (TM32035-CQ)',
    picture: { k: 'cirq-drill', item: 'drill', name: 'CIRQ 3.2 x 35mm fixed length drill (drawing)', w: 1373, h: 84 },
    lines: [
      ['name', 3.6, 'CIRQ DRILL', 12, true],
      ['ref', 8.9, 'Ref: TM32035-CQ', 10],
      ['size', 13.1, '3.2mm x 35mm', 10],
      ['kind', 17.3, 'Fixed length', 8],
      ['gmdn', 21.3, 'GMDN: 32390', 8],
      ['artg', 24.7, 'ARTG: 185996', 8]
    ]
  })
}

export const EXTRA_LABELS = [printerReminderLabel, kwire28Label, cirqDrillLabel]
