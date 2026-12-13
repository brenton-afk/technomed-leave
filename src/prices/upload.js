// ─── A distributor's price file, uploaded to the portal (Brent, 13 Dec 2026) ─
// "We need to be able to just upload a file that we might get from a new
// distributor or from a distributor with price updates directly to the portal
// so that it will update the price list directly." The portal becomes the
// master of that list; Toni's workbook no longer changes it.
//
// Pure, shared by the screen (which reads the file on the phone) and the
// server (which checks and saves what the screen sends). No prices in tests.

export const FIELDS = ['code', 'description', 'range', 'type', 'rebate', 'price', 'setting', 'udi', 'artg', 'supply', 'notes']
export const FIELD_LABELS = {
  code: 'Product code', description: 'Description', range: 'Product range', type: 'Product type',
  rebate: 'Rebate (PL) code', price: 'Price', setting: 'Price setting', udi: 'UDI', artg: 'ARTG',
  supply: 'Supply', notes: 'Notes'
}
export const MAX_LINES = 20000

// A heading says which field it is. First match wins, so the specific ones
// come first ("rebate code" before "code", "list price" before "price").
const HEADINGS = [
  ['rebate', /rebate|prostheses? ?list|\bpl ?code|billing code|\bpl\b/i],
  ['udi', /\budi\b|\bgtin\b|barcode/i],
  ['artg', /\bartg\b/i],
  ['setting', /price setting|setting|hospital type|price type/i],
  ['description', /description|item name|product name|^item$|^name$|^product$|desc/i],
  ['code', /product code|item code|part ?(?:no|number|#)|\bcat(?:alogue|alog)?\b ?(?:no|number|#|code)?|article|\bsku\b|\bref(?:erence)?\b|material|\bcode\b/i],
  ['price', /price|cost|\brate\b|\$|aud|amount|value/i],
  ['range', /range|system|family|brand|group/i],
  ['type', /type|category/i],
  ['supply', /supply|consign|loan/i],
  ['notes', /note|comment|remark/i]
]

const cellOf = v => String(v ?? '').replace(/\s+/g, ' ').trim()

/** Which field a heading is, or ''. */
export function fieldForHeading(h) {
  const s = cellOf(h)
  if (!s || s.length > 60) return ''
  const hit = HEADINGS.find(([, re]) => re.test(s))
  return hit ? hit[0] : ''
}

/** A price as a number, or null for blank / "-" / POA. $0 is kept. */
export function priceOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null
  const s = cellOf(v).replace(/aud|inc\.? ?gst|ex\.? ?gst|[$,\s]/gi, '')
  if (!s || s === '-' || !/^\d+(\.\d+)?$/.test(s)) return null
  return Math.round(Number(s) * 100) / 100
}

/**
 * The heading row and what each column is: the row within the first 40 with
 * a code column and the most recognised headings. Columns hold field names.
 * @param rows array of rows, each an array of cell text
 * @returns {{ header: number, columns: string[] } | null}
 */
export function detectColumns(rows) {
  let best = null
  rows.slice(0, 40).forEach((row, i) => {
    const columns = []
    const used = new Set()
    ;(row || []).forEach((cell, c) => {
      const f = fieldForHeading(cell)
      columns[c] = f && !used.has(f) ? f : ''
      if (f) used.add(f)
    })
    if (!used.has('code')) return
    const score = used.size + (used.has('price') ? 2 : 0) + (used.has('description') ? 1 : 0)
    if (!best || score > best.score) best = { header: i, columns, score }
  })
  if (!best) return null
  const width = Math.max(0, ...rows.slice(best.header, best.header + 50).map(r => (r || []).length))
  const columns = Array.from({ length: width }, (_, c) => best.columns[c] || '')
  return { header: best.header, columns }
}

/** The lines under the heading row, read through the columns chosen. */
export function linesFromRows(rows, { header, columns }) {
  const out = []
  for (const row of rows.slice(header + 1)) {
    const line = {}
    columns.forEach((f, c) => {
      if (!f) return
      line[f] = f === 'price' ? priceOf(row?.[c]) : cellOf(row?.[c])
    })
    if (!line.code) continue
    // A totals or section row ("Total", "Cervical"), not a product: every product code has a digit.
    if (!/\d/.test(line.code)) continue
    out.push(line)
  }
  return out
}

/** Only these fields, in these shapes — what the server keeps. */
export function cleanLines(lines) {
  if (!Array.isArray(lines)) return []
  return lines.slice(0, MAX_LINES).map(l => {
    const out = {}
    for (const f of FIELDS) {
      if (f === 'price') {
        if (l?.price === null || l?.price === undefined || l?.price === '') continue
        const n = priceOf(l.price)
        if (n !== null) out.price = n
      } else if (l?.[f] !== undefined && l?.[f] !== null) {
        const s = cellOf(l[f]).slice(0, f === 'description' || f === 'notes' ? 400 : 120)
        if (s) out[f] = s
      }
    }
    return out
  }).filter(l => l.code)
}

export const codeKey = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const settingKey = s => cellOf(s).toLowerCase()

/**
 * What the file changes in the list.
 * A line is matched by its code and, where the list has the code more than
 * once, its price setting. A field the file leaves blank is left as it was.
 * replace: lines of the list the file does not have come off.
 * @returns {{ lines, added, changed: [{code, setting, from, to}], unchanged, removed }}
 */
export function mergeList(current = [], incoming = [], { replace = false } = {}) {
  const byCode = new Map()
  current.forEach((r, i) => {
    const k = codeKey(r.code)
    if (!byCode.has(k)) byCode.set(k, [])
    byCode.get(k).push(i)
  })
  const lines = current.map(r => ({ ...r }))
  const touched = new Set()
  const added = []
  const changed = []
  let unchanged = 0
  for (const inc of incoming) {
    const k = codeKey(inc.code)
    const at = (byCode.get(k) || []).filter(i => !touched.has(i))
    let i = at.find(j => settingKey(current[j].setting) === settingKey(inc.setting))
    if (i === undefined && !inc.setting && at.length === 1) i = at[0]
    if (i === undefined && at.length === 1 && (byCode.get(k) || []).length === 1) i = at[0]
    if (i === undefined) {
      const row = Object.fromEntries(FIELDS.map(f => [f, f === 'price' ? (inc.price ?? null) : (inc[f] || '')]))
      lines.push(row)
      added.push(row)
      continue
    }
    touched.add(i)
    const before = current[i]
    const after = { ...before }
    const diffs = {}
    for (const f of FIELDS) {
      if (f === 'code') continue
      const v = inc[f]
      if (v === undefined || v === '' || v === null) continue
      const was = f === 'price' ? (before.price ?? null) : (before[f] || '')
      if (f === 'price' ? Number(v) !== was : String(v) !== was) { diffs[f] = { from: was, to: v }; after[f] = v }
    }
    lines[i] = after
    if (Object.keys(diffs).length) changed.push({ code: before.code, setting: before.setting || '', description: after.description || '', diffs })
    else unchanged++
  }
  const removed = replace ? current.filter((_, i) => !touched.has(i)) : []
  const kept = replace ? lines.filter((r, i) => i >= current.length || touched.has(i)) : lines
  return { lines: kept, added, changed, unchanged, removed }
}

/** A list key for a new distributor's list, not one already used. */
export function newListKey(label, taken = []) {
  const base = String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'list'
  let key = base
  for (let n = 2; taken.includes(key); n++) key = `${base}-${n}`
  return key
}

/** A CSV file's rows (quoted fields, commas and new lines inside quotes). */
export function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const s = String(text || '').replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}
