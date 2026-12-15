// ─── The screw card (Brent, 15 Dec 2026) ─────────────────────────────────────
// "We want to be able to track the positions of screws as we go during the
// case, so they can then be populated into the registrar text … The practice
// for staff is to write them down on a piece of card as they go … take a photo
// of their little table/card … upload that to the registrar text." RHH only;
// the photo is not kept.
//
// The card: a column of levels (C3, C4 … T1, T2), Left and Right, a size in
// each cell ("3.5 x 16") or an X where no screw went in. These rules are pure
// and shared: the server cleans what the reader returned with `cleanCard`, the
// screen fills the form with `cardScrews` / `cardLevelText`, and `cardVsUsage`
// compares the card with the screws on the usage.

const SPINE = [
  ...Array.from({ length: 7 }, (_, i) => `C${i + 1}`),
  ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `L${i + 1}`),
  'S1', 'S2'
]

/** "c 3", "C3", "t12" → "C3", "T12"; anything else → ''. */
export function cleanLevel(raw) {
  const m = /^\s*([CTLS])\s*(\d{1,2})\s*$/i.exec(String(raw || ''))
  if (!m) return ''
  const level = `${m[1].toUpperCase()}${Number(m[2])}`
  return SPINE.includes(level) ? level : ''
}

/**
 * A cell as the registrar reads it: "3.5x16" → "3.5 x 16mm". An X, a dash or
 * a blank is no screw (''). Anything else is kept as written.
 */
export function cleanSize(raw) {
  const s = String(raw ?? '').trim()
  if (!s || /^(x|×|-|–|—|none|nil|no|n\/a|0)$/i.test(s)) return ''
  const m = /^(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:mm)?$/i.exec(s)
  if (m) return `${m[1]} x ${m[2]}mm`
  return s.slice(0, 40)
}

/** What the reader returned, kept to levels the spine has, in spine order. */
export function cleanCard(raw) {
  const rows = Array.isArray(raw?.levels) ? raw.levels : []
  const byLevel = new Map()
  for (const row of rows) {
    const level = cleanLevel(row?.level)
    if (!level || byLevel.has(level)) continue
    byLevel.set(level, { level, left: cleanSize(row?.left), right: cleanSize(row?.right) })
  }
  const levels = [...byLevel.values()].sort((a, b) => SPINE.indexOf(a.level) - SPINE.indexOf(b.level))
  const unsure = String(raw?.unsure || '').trim().slice(0, 300)
  return { levels, ...(unsure ? { unsure } : {}) }
}

/** The form's screw boxes: { 'C3 Left': '3.5 x 16mm', … }. */
export function cardScrews(card) {
  const out = {}
  for (const { level, left, right } of card?.levels || []) {
    if (left) out[`${level} Left`] = left
    if (right) out[`${level} Right`] = right
  }
  return out
}

/** The Levels box: first to last level on the card, "C3-T2". */
export function cardLevelText(card) {
  const levels = (card?.levels || []).map(l => l.level)
  if (!levels.length) return ''
  return levels.length === 1 ? levels[0] : `${levels[0]}-${levels[levels.length - 1]}`
}

/** "3.5 x 16mm", "Ø3.5 x 16", "3.5mm x 16mm" → "3.5x16"; '' if no size. */
export function sizeKey(text) {
  const m = /(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(String(text || ''))
  return m ? `${Number(m[1])}x${Number(m[2])}` : ''
}

const SCREW = /\bscrews?\b/i
const NOT_A_BONE_SCREW = /\b(set\s*screw|locking\s*(cap|screw)|closure|cap|nut|plug|tulip)\b/i

/** The usage's bone screws by size: { '3.5x16': 4 }. Excluded lines left out. */
export function usageScrews(items = []) {
  const out = {}
  for (const it of items || []) {
    if (!it || it.excluded) continue
    const words = `${it.productName || ''} ${it.description || ''}`
    if (!SCREW.test(words) || NOT_A_BONE_SCREW.test(words)) continue
    const key = sizeKey(it.size) || sizeKey(words)
    if (!key) continue
    const n = Number(String(it.quantity ?? 1).replace(/^x/i, ''))
    out[key] = (out[key] || 0) + (Number.isFinite(n) && n > 0 ? n : 1)
  }
  return out
}

/**
 * Where the card and the usage disagree, size by size:
 * [{ size: '3.5x16', card: 6, usage: 4 }]. A size only on one side counts as 0
 * on the other. Nothing to compare (no screws on the usage) → [].
 */
export function cardVsUsage(card, items = []) {
  const used = usageScrews(items)
  if (!Object.keys(used).length) return []
  const onCard = {}
  for (const { left, right } of card?.levels || []) {
    for (const cell of [left, right]) {
      const key = sizeKey(cell)
      if (key) onCard[key] = (onCard[key] || 0) + 1
    }
  }
  const sizes = [...new Set([...Object.keys(onCard), ...Object.keys(used)])].sort()
  return sizes
    .map(size => ({ size, card: onCard[size] || 0, usage: used[size] || 0 }))
    .filter(r => r.card !== r.usage)
}

/** "3.5x16" → "3.5 x 16mm", for the warning. */
export function sizeWords(key) {
  const [d, l] = String(key).split('x')
  if (!l) return key
  const dia = Number.isInteger(Number(d)) ? Number(d).toFixed(1) : d
  return `${dia} x ${l}mm`
}
