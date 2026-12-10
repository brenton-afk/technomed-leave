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

export const EXTRA_LABELS = [printerReminderLabel]
