// ─── The distributor price lists, kept in the portal (Brent, 18 Nov 2026) ────
// "This is important information to add to the portal back end. We need this
// data saved somewhere in the portal as a resource to cross check when usages
// are sent and also for future reference for all of the stock control
// processes in the business."
//
// The workbook is Toni's "TechnoMed_Distributor_Price_Lists.xlsx" in Dropbox
// /Admin/Accounts — one tab per distributor in one layout (Product range,
// Product type, Description, Product code, Rebate (PL) code, Price (AUD),
// Price setting, UDI, ARTG, Supply, Notes), KT on two tabs (Private and RHH).
// Dropbox was the master — Toni edits the spreadsheet there — and the portal
// keeps every line of it in Redis, one key per list, held until the next read
// (no expiry), so a usage check never waits on Dropbox and still works if
// Dropbox is down. Read again by the nightly cron when the file has changed,
// and by Admin → Price lists → Read it again.
//
// INTERNAL ONLY: partner pricing is commercially confidential. Prices are
// served to admins only (guides.js?prices=); the usage check tells a rep only
// whether a code is on the list, its rebate code and range — never a price.
// Nothing here is ever put in an email.
//
// Since 13 Dec 2026 (Brent: "upload a file that we might get from a new
// distributor or from a distributor with price updates directly to the portal")
// a list can be updated from the distributor's own file — Admin → Price lists →
// Upload a price file (uploadPriceList). That list is then the portal's
// (meta.portalLists): reading the workbook again leaves it alone. A new
// distributor's file starts a list of its own (meta.extraLists).

import ExcelJS from 'exceljs'
import { redis, redisSetBody } from './_redis.js'
import { listFolder, downloadFile, dropboxConfigured } from './_dropbox.js'
import { deliverInbox } from './_dropboxInbox.js'
import { mergeList, cleanLines, newListKey } from '../src/prices/upload.js'

export const PRICE_FOLDER = process.env.PRICE_LIST_FOLDER || '/Admin/Accounts'
const NAME = /distributor[_\s-]*price[_\s-]*list/i
const META = 'prices:meta'
const LIST = key => `prices:list:${key}`

/** The tabs, by what their names say. KT is split: private hospitals and the RHH. */
export const LISTS = [
  { key: 'signus', test: /signus/i, distributor: 'signus', label: 'Signus' },
  { key: 'e4', test: /\be4\b/i, distributor: 'e4', label: 'E4 Surgical' },
  { key: 'globus', test: /globus|nuvasive/i, distributor: 'globus', label: 'Globus Medical' },
  { key: 'kt-rhh', test: /\bkt\b.*\brhh\b|\brhh\b.*\bkt\b/i, distributor: 'kt', label: 'KT Medical (RHH)', hospital: 'RHH' },
  { key: 'kt-private', test: /\bkt\b/i, distributor: 'kt', label: 'KT Medical (Private)', hospital: 'private' },
  { key: 'device', test: /device/i, distributor: 'device', label: 'Device Technologies' }
]
export const listForSheet = name => LISTS.find(l => l.test.test(String(name || ''))) || null

/** Every list the portal holds: the workbook's, then any a distributor's file started. */
export const allLists = meta => [...LISTS, ...((meta?.extraLists) || []).filter(l => l?.key && !LISTS.some(x => x.key === l.key))]

const text = v => {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') return String(v.text ?? v.result ?? (v.richText ? v.richText.map(r => r.text).join('') : ''))
  return String(v).trim()
}
/** A price as a number, or null for blank / "-" / no charge. $0 is kept as 0. */
const priceOf = v => {
  const s = text(v).replace(/[$,\s]/g, '')
  if (s === '' || s === '-') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}

// Stored as arrays to keep each list well under Redis's value limit.
const FIELDS = ['code', 'description', 'range', 'type', 'rebate', 'price', 'setting', 'udi', 'artg', 'supply', 'notes']
const pack = r => FIELDS.map(f => (r[f] ?? ''))
const unpack = a => Object.fromEntries(FIELDS.map((f, i) => [f, f === 'price' ? (a[i] === '' || a[i] == null ? null : Number(a[i])) : a[i] || '']))

/**
 * Every line of every distributor tab. Pure apart from parsing.
 * @returns {{ lists: {[key]: object[]}, notes: {[key]: string} }}
 */
export async function parsePriceBook(buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const lists = {}
  const notes = {}
  wb.eachSheet(ws => {
    const list = listForSheet(ws.name)
    if (!list) return
    let cols = null
    const above = []
    const rows = []
    ws.eachRow(row => {
      const cells = row.values.map(text)
      if (!cols) {
        const at = name => cells.findIndex(c => c && c.toLowerCase().startsWith(name))
        const code = at('product code')
        if (code > 0) {
          cols = { code, price: at('price ('), desc: at('description'), range: at('product range'), type: at('product type'),
            rebate: at('rebate'), setting: at('price setting'), udi: at('udi'), artg: at('artg'), supply: at('supply'), notes: at('notes') }
          if (cols.price < 0) cols.price = at('price')
        } else {
          const said = cells.filter(Boolean).join(' ')
          if (said) above.push(said)
        }
        return
      }
      const get = i => (i > 0 ? cells[i] || '' : '')
      const code = get(cols.code)
      if (!code) return
      rows.push({
        code, description: get(cols.desc), range: get(cols.range), type: get(cols.type),
        rebate: get(cols.rebate), price: cols.price > 0 ? priceOf(row.values[cols.price]) : null,
        setting: get(cols.setting), udi: get(cols.udi), artg: get(cols.artg), supply: get(cols.supply), notes: get(cols.notes)
      })
    })
    if (rows.length) {
      lists[list.key] = [...(lists[list.key] || []), ...rows]
      notes[list.key] = above.slice(1).join(' ').slice(0, 600) // the title row dropped
    }
  })
  return { lists, notes }
}

/** The newest price list workbook in the folder. */
export async function newestPriceFile() {
  const { entries } = await listFolder(PRICE_FOLDER)
  return entries.filter(e => e.kind === 'file' && NAME.test(e.name) && /\.xlsx$/i.test(e.name))
    .sort((a, b) => String(b.modified).localeCompare(String(a.modified)))[0] || null
}

let memo = null
const MEMO_MS = 10 * 60 * 1000

/** What the portal holds: { meta, lists } or null. One MGET, then kept for ten minutes. */
export async function loadPriceBook({ fresh = false } = {}) {
  if (!fresh && memo && Date.now() - memo.at < MEMO_MS) return memo.book
  const keys = [META, ...LISTS.map(l => LIST(l.key))]
  const raws = await redis('mget', ...keys)
  let meta = null
  try { meta = raws?.[0] ? JSON.parse(raws[0]) : null } catch { meta = null }
  if (!meta) return null
  const lists = {}
  const take = (key, raw) => {
    try { const a = raw ? JSON.parse(raw) : null; if (a) lists[key] = a.map(unpack) } catch { /* that list unreadable */ }
  }
  LISTS.forEach((l, i) => take(l.key, raws[i + 1]))
  // Lists started from a distributor's own file (13 Dec 2026): a second MGET, only when there are any.
  const extra = allLists(meta).slice(LISTS.length)
  if (extra.length) {
    const more = await redis('mget', ...extra.map(l => LIST(l.key)))
    extra.forEach((l, i) => take(l.key, more?.[i]))
  }
  const book = { meta, lists }
  memo = { at: Date.now(), book }
  return book
}

/**
 * Lists Brent has confirmed as accurate. The workbook's own note on the KT RHH
 * tab still says its currency is being checked with KT; Brent, 10 Dec 2026:
 * "The KT medical pricing that Toni already supplied is accurate". A note that
 * still names that file is shown as confirmed; a newer file's note stands.
 */
export const CONFIRMED_LISTS = {
  'kt-rhh': { file: /2024_JULY_RHH/i, note: 'Source: 2024_JULY_RHH.xlsx, supplied by Ben Reynolds, KT Medical — Royal Hobart Hospital (public) pricing. Confirmed accurate by Brent, 10 Dec 2026.' }
}

export function confirmNotes(notes = {}) {
  const out = { ...notes }
  for (const [key, c] of Object.entries(CONFIRMED_LISTS)) {
    if (out[key] && c.file.test(out[key]) && /caution|being checked|until confirmed/i.test(out[key])) out[key] = c.note
  }
  return out
}

/**
 * Saves a parsed workbook as what the portal holds. A list uploaded to the
 * portal from a distributor's own file (meta.portalLists) is the portal's now:
 * the workbook no longer changes it.
 */
export async function savePriceBook({ file, modified, by = '' }, { lists, notes }) {
  let before = null
  try { const raw = await redis('mget', META); before = raw?.[0] ? JSON.parse(raw[0]) : null } catch { before = null }
  const owned = before?.portalLists || {}
  for (const l of LISTS) {
    if (owned[l.key]) continue
    if (lists[l.key]) await redisSetBody(LIST(l.key), JSON.stringify(lists[l.key].map(pack)))
    else await redis('del', LIST(l.key)).catch(() => {})
  }
  const meta = {
    ...(before || {}),
    file, modified, readAt: new Date().toISOString(), by,
    counts: {
      ...(before?.counts || {}),
      ...Object.fromEntries(LISTS.filter(l => !owned[l.key]).map(l => [l.key, (lists[l.key] || []).length]))
    },
    notes: { ...confirmNotes(notes || {}), ...Object.fromEntries(Object.keys(owned).filter(k => before?.notes?.[k]).map(k => [k, before.notes[k]])) }
  }
  await redisSetBody(META, JSON.stringify(meta))
  memo = null
  return meta
}

const LOCK = 'prices:lock'
const PREV = key => `prices:prev:${key}`

/**
 * A distributor's file, uploaded (Brent, 13 Dec 2026). preview: what it would
 * change. Otherwise the list is saved (the one before kept for Undo), and from
 * then on it is the portal's — the workbook no longer changes it.
 * @param list     an existing list key, or '' with newList {label, distributor}
 * @param version  the list's version the preview was made against (409 if moved on)
 */
export async function uploadPriceList({ list, newList, lines, replace = false, file = '', preview = true, version, by = '' }) {
  const incoming = cleanLines(lines)
  if (!incoming.length) return { status: 400, error: 'No product codes in that file' }
  const book = await loadPriceBook({ fresh: true })
  const meta = book?.meta || { counts: {}, notes: {} }
  const known = allLists(meta)
  let def = known.find(l => l.key === list)
  if (!def) {
    const label = String(newList?.label || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!label) return { status: 400, error: 'Choose a list, or name the new distributor' }
    if (known.some(l => l.label.toLowerCase() === label.toLowerCase())) return { status: 409, error: `There is already a list called ${label}` }
    def = { key: newListKey(label, known.map(l => l.key)), label, distributor: String(newList?.distributor || '').slice(0, 30), isNew: true }
  }
  const current = book?.lists?.[def.key] || []
  const merged = mergeList(current, incoming, { replace })
  const now = (meta.versions || {})[def.key] || 0
  const summary = {
    list: def.key, label: def.label, isNew: Boolean(def.isNew), version: now,
    before: current.length, after: merged.lines.length, inFile: incoming.length,
    added: merged.added.length, changed: merged.changed.length, unchanged: merged.unchanged, removed: merged.removed.length,
    changes: merged.changed.slice(0, 300), addedLines: merged.added.slice(0, 100).map(r => ({ code: r.code, description: r.description, price: r.price })),
    removedLines: merged.removed.slice(0, 100).map(r => ({ code: r.code, description: r.description }))
  }
  if (preview) return { status: 200, ...summary }
  if (Number(version ?? -1) !== now) return { status: 409, error: 'Someone changed this list since you checked — check the file again' }
  if (!merged.added.length && !merged.changed.length && !merged.removed.length) return { status: 200, ...summary, nothing: true }

  const got = await redis('set', LOCK, by || '1', 'NX', 'PX', 20000)
  if (!got) return { status: 409, error: 'Another price list is being saved — try again in a moment' }
  try {
    await redisSetBody(PREV(def.key), JSON.stringify({ at: new Date().toISOString(), lines: current.map(pack), version: now, owned: Boolean(meta.portalLists?.[def.key]), isNew: Boolean(def.isNew) }))
    await redisSetBody(LIST(def.key), JSON.stringify(merged.lines.map(pack)))
    const at = new Date().toISOString()
    const entry = { list: def.key, label: def.label, file: String(file).slice(0, 120), at, by, added: summary.added, changed: summary.changed, removed: summary.removed, replace: Boolean(replace) }
    const next = {
      ...meta,
      counts: { ...(meta.counts || {}), [def.key]: merged.lines.length },
      versions: { ...(meta.versions || {}), [def.key]: now + 1 },
      portalLists: { ...(meta.portalLists || {}), [def.key]: { file: entry.file, at, by } },
      extraLists: def.isNew ? [...(meta.extraLists || []), { key: def.key, label: def.label, distributor: def.distributor }] : (meta.extraLists || []),
      uploads: [entry, ...(meta.uploads || [])].slice(0, 30)
    }
    await redisSetBody(META, JSON.stringify(next))
    memo = null
    return { status: 200, ...summary, saved: true, version: now + 1 }
  } finally {
    await redis('del', LOCK).catch(() => {})
  }
}

/** Puts a list back as it was before its last upload. Once. */
export async function undoPriceUpload({ list, by = '' }) {
  const raw = await redis('mget', PREV(list), META)
  let prev = null
  let meta = null
  try { prev = raw?.[0] ? JSON.parse(raw[0]) : null; meta = raw?.[1] ? JSON.parse(raw[1]) : null } catch { /* unreadable */ }
  if (!prev || !meta) return { status: 404, error: 'Nothing to put back' }
  const got = await redis('set', LOCK, by || '1', 'NX', 'PX', 20000)
  if (!got) return { status: 409, error: 'Another price list is being saved — try again in a moment' }
  try {
    const label = allLists(meta).find(l => l.key === list)?.label || list
    if (prev.isNew) {
      // The list was started by that upload: it goes.
      await redis('del', LIST(list)).catch(() => {})
      meta.extraLists = (meta.extraLists || []).filter(l => l.key !== list)
      const { [list]: _gone, ...counts } = meta.counts || {}
      meta.counts = counts
    } else {
      await redisSetBody(LIST(list), JSON.stringify(prev.lines))
      meta.counts = { ...(meta.counts || {}), [list]: prev.lines.length }
    }
    await redis('del', PREV(list)).catch(() => {})
    // Back to the workbook's, if it was the workbook's before.
    if (!prev.owned && meta.portalLists?.[list]) { const { [list]: _o, ...rest } = meta.portalLists; meta.portalLists = rest }
    const at = new Date().toISOString()
    meta.versions = { ...(meta.versions || {}), [list]: ((meta.versions || {})[list] || 0) + 1 }
    meta.uploads = [{ list, label, at, by, undo: true }, ...(meta.uploads || [])].slice(0, 30)
    await redisSetBody(META, JSON.stringify(meta))
    memo = null
    return { status: 200, list, count: prev.lines.length }
  } finally {
    await redis('del', LOCK).catch(() => {})
  }
}

/** Whether a list has an upload to put back. */
export async function canUndo(keys) {
  if (!keys.length) return {}
  const raw = await redis('mget', ...keys.map(PREV)).catch(() => [])
  return Object.fromEntries(keys.map((k, i) => [k, Boolean(raw?.[i])]))
}

/**
 * Reads the newest workbook from Dropbox into the portal — only when it has
 * changed since the last read, unless `force`.
 */
export async function refreshPriceBook({ force = false, by = '' } = {}) {
  if (!dropboxConfigured()) return { skipped: 'Dropbox is not connected' }
  // A workbook Claude was asked to put in (api/_dropboxInbox.js) lands first.
  const delivered = await deliverInbox().catch(() => [])
  if (delivered.some(d => d.delivered)) force = true
  const file = await newestPriceFile()
  if (!file) return { skipped: `No price list workbook in ${PRICE_FOLDER}` }
  const now = await loadPriceBook({ fresh: true }).catch(() => null)
  if (!force && now?.meta?.file === file.name && now?.meta?.modified === file.modified) return { unchanged: true, meta: now.meta }
  const parsed = await parsePriceBook(await downloadFile(file.path))
  if (!Object.keys(parsed.lists).length) throw new Error(`${file.name} has no distributor tabs the portal recognises`)
  const meta = await savePriceBook({ file: file.name, modified: file.modified, by }, parsed)
  return { read: true, meta, delivered }
}

const codeKey = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Lines matching every word of the search, in code, description or range. Admins only. */
export function searchPriceBook(book, q, { limit = 60 } = {}) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!book || !words.length) return []
  const out = []
  for (const l of allLists(book.meta)) {
    for (const r of book.lists[l.key] || []) {
      const hay = `${r.code} ${codeKey(r.code)} ${r.description} ${r.range} ${r.rebate}`.toLowerCase()
      if (words.every(w => hay.includes(w))) out.push({ list: l.key, distributor: l.label, ...r })
      if (out.length >= limit) return out
    }
  }
  return out
}
