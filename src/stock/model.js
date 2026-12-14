// ─── Stock on hand: the rules (Brent, 10 Dec 2026) ───────────────────────────
// "Tray lists as full, then count." Each implant tray starts at what its saved
// tray list says it holds, and that is also its par. Restock boxes, erectors
// and the office start empty. A usage takes stock off at its hospital, a
// resupply puts it back; a stocktake makes the count the truth.
//
// Only our stock is counted: consignment trays, TM sets, restock boxes,
// erectors and the office. A distributor's loan set (kit kind `loan`) is theirs
// and never counted (Brent, 10 Dec 2026).
//
// Pure — shared by api/_stock.js and the Stock on hand screens. No prices.

import { trayPlace } from '../kit/trayPlaces.js'
import { systemOf } from '../kit/systems.js'
import { partOf } from '../usageParts.js'
import { inventoryFor } from '../clinicalPlan/inventory.js'

/** A product code as compared everywhere here: capitals and digits only. */
export function codeKey(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export const HOSPITALS = { CLV: 'Calvary', RHH: 'RHH', office: 'TM office' }

// The places that are not trays (Brent, 10 Dec 2026 — exactly these; admins
// add more in the portal, kept in Redis).
export const DEFAULT_PLACES = [
  { id: 'clv-restock', name: 'Calvary restock', hospital: 'CLV', kind: 'restock' },
  { id: 'rhh-restock', name: 'RHH restock', hospital: 'RHH', kind: 'restock' },
  { id: 'clv-lumbar', name: 'Calvary lumbar erector', hospital: 'CLV', kind: 'erector' },
  { id: 'clv-cervical', name: 'Calvary cervical erector', hospital: 'CLV', kind: 'erector' },
  { id: 'rhh-loans', name: 'RHH loans corner', hospital: 'RHH', kind: 'erector' },
  { id: 'office', name: 'TM office', hospital: 'office', kind: 'office' }
]
export const PLACE_KINDS = { restock: 'Restock box', erector: 'Erector / shelf', office: 'Office' }

/** Why a count differs from what was expected — the stocktake's reason chips. */
export const REASONS = ['Used, not scanned', 'Resupplied, not scanned', 'Miscounted before', 'Moved', 'Other']

export const trayLoc = (kitId, tray) => `tray:${kitId}:${tray}`
export const placeLoc = id => `place:${id}`
export const fieldOf = (loc, key) => `${loc}|${key}`
/** { loc, key } from a stored field name; the key is after the last `|`. */
export function splitField(field) {
  const i = String(field).lastIndexOf('|')
  return i < 0 ? null : { loc: field.slice(0, i), key: field.slice(i + 1) }
}

/** A screw's diameter and length from its words: "6.5 x 45", "Ø5.5×40mm", "4.5mm x 30mm". */
export function parseSize(...texts) {
  for (const t of texts) {
    const m = /(?:Ø\s*)?(\d{1,2}(?:\.\d{1,2})?)\s*(?:mm)?\s*[x×X*]\s*(\d{1,3}(?:\.\d)?)\s*(?:mm)?/.exec(String(t || ''))
    if (m) return { diameter: Number(m[1]), length: Number(m[2]) }
  }
  for (const t of texts) {
    const m = /(\d{2,3}(?:\.\d)?)\s*mm\b/i.exec(String(t || ''))
    if (m) return { diameter: null, length: Number(m[1]) }
  }
  return { diameter: null, length: null }
}

/** Is this kit's stock ours to count? A distributor's loan set is not — nor
 *  any set of a system that only ever comes as a mainland loan (Nuvasive,
 *  Globus, X-Core, REline, Northstar …; Brent, 14 Dec 2026: "nuvasive is a
 *  loan kit so it should not exist there"), whatever kind the kit room gave it. */
export function counted(kit) {
  if ((kit?.kind || 'consignment') === 'loan') return false
  const item = inventoryFor(systemOf(kit) || kit?.system || kit?.name)
  return !item?.mainlandOnly
}

/**
 * Every counted implant tray and what it should hold.
 * `kits` as listKits gives them (with `trayAt`), `lists` { kitId: tray list }.
 * → { trays: [{loc, kitId, kitName, system, tray, at, home, kind}], par: { field: qty }, items: { key: meta } }
 */
export function parFromLists(kits = [], lists = {}) {
  const trays = []
  const par = {}
  const items = {}
  for (const kit of kits) {
    if (!counted(kit)) continue
    const system = systemOf(kit) || kit.system || kit.name || ''
    for (const t of lists[kit.id]?.trays || []) {
      const lines = (t.lines || []).filter(l => l.kind === 'implant' && codeKey(l.code) && Number(l.qty) > 0)
      if (!lines.length) continue
      const loc = trayLoc(kit.id, t.name)
      trays.push({ loc, kitId: kit.id, kitName: kit.name, system, tray: t.name, at: trayPlace(kit, t.name), home: kit.home, kind: kit.kind || 'consignment' })
      for (const l of lines) {
        const key = codeKey(l.code)
        const f = fieldOf(loc, key)
        par[f] = (par[f] || 0) + Math.round(Number(l.qty))
        if (!items[key]) items[key] = itemMeta({ code: l.code, description: l.description, system })
      }
    }
  }
  return { trays, par, items }
}

/** What the screens need to know about a code. */
export function itemMeta({ code, description = '', system = '', size = '' }) {
  const { diameter, length } = parseSize(size, description)
  return {
    code: String(code || '').trim(), description: String(description || '').trim(), system: String(system || '').trim(),
    size: String(size || '').trim(), part: partOf({ description }) || '', diameter, length
  }
}

/**
 * One row per place a code is (or should be): trays at par unless counted
 * otherwise, places only where something was stored.
 * `stored` { field: {qty, v, at, by} }.
 */
export function buildRows({ trays = [], par = {} }, stored = {}, places = DEFAULT_PLACES) {
  const trayLocs = new Set(trays.map(t => t.loc))
  const placeLocs = new Set(places.map(p => placeLoc(p.id)))
  const rows = []
  const seen = new Set()
  for (const [f, p] of Object.entries(par)) {
    const s = stored[f]
    const { loc, key } = splitField(f)
    rows.push({ loc, key, par: p, qty: s ? s.qty : p, v: s?.v || 0, at: s?.at || null, by: s?.by || null })
    seen.add(f)
  }
  for (const [f, s] of Object.entries(stored)) {
    if (seen.has(f)) continue
    const sp = splitField(f)
    if (!sp || !(trayLocs.has(sp.loc) || placeLocs.has(sp.loc))) continue
    rows.push({ loc: sp.loc, key: sp.key, par: 0, qty: s.qty, v: s.v || 0, at: s.at || null, by: s.by || null })
  }
  return rows
}

/** Which hospital (CLV / RHH / office) a tray or place is at now. */
export function hospitalOf(loc, trays = [], places = DEFAULT_PLACES) {
  if (loc.startsWith('tray:')) return trays.find(t => t.loc === loc)?.at || ''
  const id = loc.slice('place:'.length)
  return places.find(p => p.id === id)?.hospital || ''
}

/** The place's own words: "RHH · Diplomat Screws 1" or "Calvary restock". */
export function locName(loc, trays = [], places = DEFAULT_PLACES) {
  if (loc.startsWith('tray:')) {
    const t = trays.find(x => x.loc === loc)
    return t ? `${HOSPITALS[t.at] || t.at} · ${t.tray}` : loc.split(':').slice(2).join(':')
  }
  const id = loc.slice('place:'.length)
  return places.find(p => p.id === id)?.name || id
}

/** ok / low / out against par; a code with no par is ok while any is on hand. */
export function stateOf(total, par) {
  if (total <= 0) return 'out'
  if (par > 0 && total < par) return 'low'
  return 'ok'
}

/** Per code: { key, total, par, state, rows }, for the rows given (filtered or not). */
export function byCode(rows = []) {
  const out = {}
  for (const r of rows) {
    const c = out[r.key] || (out[r.key] = { key: r.key, total: 0, par: 0, rows: [] })
    c.total += r.qty
    c.par += r.par
    c.rows.push(r)
  }
  for (const c of Object.values(out)) c.state = stateOf(c.total, c.par)
  return out
}

/** Per system: { system, total, par, low, out, lines }. */
export function bySystem(rows = [], items = {}) {
  const out = {}
  for (const c of Object.values(byCode(rows))) {
    const system = items[c.key]?.system || 'Other'
    const s = out[system] || (out[system] = { system, total: 0, par: 0, low: 0, out: 0, lines: 0 })
    s.total += c.total
    s.par += c.par
    s.lines += 1
    if (c.par > 0 && c.state === 'low') s.low += 1
    if (c.state === 'out') s.out += 1
  }
  return Object.values(out).sort((a, b) => a.system.localeCompare(b.system))
}

/** A screw size grid for one system's codes: diameters × lengths with each cell's codes. */
export function sizeGrid(codes = [], items = {}) {
  const cells = {}
  const ds = new Set()
  const ls = new Set()
  for (const c of codes) {
    const m = items[c.key]
    if (!m || m.part !== 'screw' || m.diameter == null || m.length == null) continue
    ds.add(m.diameter); ls.add(m.length)
    const id = `${m.diameter}x${m.length}`
    const cell = cells[id] || (cells[id] = { diameter: m.diameter, length: m.length, total: 0, par: 0, codes: [] })
    cell.total += c.total
    cell.par += c.par
    cell.codes.push(c)
  }
  for (const cell of Object.values(cells)) cell.state = stateOf(cell.total, cell.par)
  return { diameters: [...ds].sort((a, b) => a - b), lengths: [...ls].sort((a, b) => a - b), cells }
}

/** Every word in the code, description, system, size or place. */
export function matchesStock(words, meta = {}, extra = '') {
  const hay = `${meta.code} ${codeKey(meta.code)} ${meta.description} ${meta.system} ${meta.size} ${meta.diameter ?? ''}x${meta.length ?? ''} ${extra}`.toLowerCase()
  return words.every(w => hay.includes(w.toLowerCase()))
}

// ─── Automatic changes, pooled per hospital ─────────────────────────────────

const placeById = (places, loc) => places.find(p => placeLoc(p.id) === loc)

/**
 * Where to take `qty` of `key` from at `hospital`: the trays there holding it
 * (most first), then a restock box there, then any other place there.
 * Changes `rows` in place. → { changes, missing }
 */
export function planTake(rows, { key, qty, hospital }, { trays = [], places = DEFAULT_PLACES } = {}) {
  const changes = []
  let left = qty
  const here = rows.filter(r => r.key === key && r.qty > 0 && hospitalOf(r.loc, trays, places) === hospital)
  const rank = r => (r.loc.startsWith('tray:') ? 0 : placeById(places, r.loc)?.kind === 'restock' ? 1 : 2)
  here.sort((a, b) => rank(a) - rank(b) || b.qty - a.qty || a.loc.localeCompare(b.loc))
  for (const r of here) {
    if (left <= 0) break
    const n = Math.min(left, r.qty)
    changes.push({ loc: r.loc, key, from: r.qty, to: r.qty - n })
    r.qty -= n
    left -= n
  }
  return { changes, missing: left }
}

/**
 * Where `qty` of `key` goes back at `hospital`: the trays there below par for
 * it (shortest first), up to par; the rest to that hospital's restock box.
 */
export function planPut(rows, { key, qty, hospital }, { trays = [], places = DEFAULT_PLACES } = {}) {
  const changes = []
  let left = qty
  const short = rows.filter(r => r.key === key && r.loc.startsWith('tray:') && r.qty < r.par && hospitalOf(r.loc, trays, places) === hospital)
  short.sort((a, b) => (b.par - b.qty) - (a.par - a.qty) || a.loc.localeCompare(b.loc))
  for (const r of short) {
    if (left <= 0) break
    const n = Math.min(left, r.par - r.qty)
    changes.push({ loc: r.loc, key, from: r.qty, to: r.qty + n })
    r.qty += n
    left -= n
  }
  if (left > 0) {
    const box = places.find(p => p.kind === 'restock' && p.hospital === hospital)
    if (!box) return { changes, missing: left }
    const loc = placeLoc(box.id)
    let r = rows.find(x => x.loc === loc && x.key === key)
    if (!r) { r = { loc, key, par: 0, qty: 0, v: 0 }; rows.push(r) }
    changes.push({ loc, key, from: r.qty, to: r.qty + left })
    r.qty += left
    left = 0
  }
  return { changes, missing: left }
}

const usedQty = it => { const n = Math.round(Number(it?.quantity)); return Number.isFinite(n) && n > 0 ? n : 1 }

/**
 * A filed usage's items off its hospital's stock. Excluded lines and lines
 * with no code are left alone. → { changes, unmatched: [{key, code, description, qty}] }
 */
export function planUsage(items = [], hospital, ctx = {}) {
  const rows = ctx.rows.map(r => ({ ...r }))
  const changes = []
  const unmatched = []
  for (const it of items) {
    if (it?.excluded) continue
    const key = codeKey(it.referenceCode || it.code)
    if (!key) continue
    const qty = usedQty(it)
    const got = planTake(rows, { key, qty, hospital }, ctx)
    changes.push(...got.changes)
    if (got.missing > 0) unmatched.push({ key, code: String(it.referenceCode || it.code), description: String(it.description || it.productName || ''), qty: got.missing })
  }
  return { changes: merge(changes), unmatched }
}

/** A resupply's lines back to the hospital. A back-ordered quantity has not arrived. */
export function planResupply(lines = [], hospital, ctx = {}) {
  const rows = ctx.rows.map(r => ({ ...r }))
  const changes = []
  const unmatched = []
  for (const l of lines) {
    const key = codeKey(l.referenceCode || l.code)
    if (!key) continue
    const qty = Math.max(0, Math.round(Number(l.quantity) || 0) - Math.round(Number(l.backordered) || 0))
    if (!qty) continue
    const got = hospital ? planPut(rows, { key, qty, hospital }, ctx) : { changes: [], missing: qty }
    changes.push(...got.changes)
    if (got.missing > 0) unmatched.push({ key, code: String(l.referenceCode || l.code), description: String(l.description || ''), qty: got.missing })
  }
  return { changes: merge(changes), unmatched }
}

/** Two changes to the same field become one, first `from` to last `to`. */
function merge(changes) {
  const out = new Map()
  for (const c of changes) {
    const f = fieldOf(c.loc, c.key)
    const was = out.get(f)
    out.set(f, was ? { ...was, to: c.to } : { ...c })
  }
  return [...out.values()].filter(c => c.from !== c.to)
}

/** A stocktake's differences: counts given against what was expected. */
export function takeDifferences(counts = []) {
  return counts
    .map(c => ({ ...c, qty: Math.max(0, Math.round(Number(c.qty) || 0)), expected: Math.max(0, Math.round(Number(c.expected) || 0)) }))
    .filter(c => c.qty !== c.expected)
}
