// ─── Stock on hand: the store (Brent, 10 Dec 2026) ───────────────────────────
// Quantities in one hash, `stock:qty`, field `{loc}|{codeKey}` → {qty, v, at,
// by}. loc is `tray:{kitId}:{tray}` or `place:{placeId}`. A tray field never
// written is at par (its tray list); a place field never written is 0.
// Everything else in one hash, `stock:meta`: `item|{key}` (a code only a place
// holds), `place|{id}` (a place an admin added), `counted|{loc}` (last count),
// `unmatched|{id}` (a usage line the stock did not hold, or a resupply line
// with nowhere to go). So a read is two HGETALLs plus the kit room's own read
// (cached 60s per instance). The log is `stock:log` (last 2000); a stocktake
// `stock:take:{id}`. Every write takes `stock:lock` (SET NX PX 5000), re-reads,
// compares `v` and writes, so two editors never lose an update.
//
// Rules are in src/stock/model.js. Patient surnames go in log entries staff
// read, never in a server log.

import { redis as defaultRedis } from './_redis.js'
import {
  DEFAULT_PLACES, PLACE_KINDS, codeKey, fieldOf, placeLoc, parFromLists, buildRows,
  itemMeta, planUsage, planResupply, locName, hospitalOf
} from '../src/stock/model.js'

const QTY = 'stock:qty'
const META = 'stock:meta'
const LOG = 'stock:log'
const LOCK = 'stock:lock'
const APPLIED = id => `stock:applied:${id}`
const TAKE = id => `stock:take:${id}`
const PAR_MS = 60 * 1000

let parMemo = null // { at, value }

/** Upstash with the command in the body — for HSETs and log pushes that can be long. */
async function redisBody(...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) throw new Error('UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN not configured')
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(args.map(String)) })
  const data = await res.json()
  if (data.error) throw new Error(`Redis ${args[0]} failed: ${data.error}`)
  return data.result
}

async function loadKitsDefault(r) {
  const { listKits } = await import('./_kits.js')
  const kits = await listKits()
  const raw = kits.length ? await r('mget', ...kits.map(k => `kits:list:${k.id}`)) : []
  const lists = {}
  kits.forEach((k, i) => { try { if (raw?.[i]) lists[k.id] = JSON.parse(raw[i]) } catch { /* a broken list counts as none */ } })
  return { kits, lists }
}

const asMap = flat => {
  if (!flat) return {}
  if (!Array.isArray(flat)) return flat
  const out = {}
  for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1]
  return out
}
const parse = s => { try { return JSON.parse(s) } catch { return null } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const clampQty = n => Math.max(0, Math.min(9999, Math.round(Number(n) || 0)))
const cut = (s, n) => String(s ?? '').trim().slice(0, n)

export function stockStore(deps = {}) {
  const r = deps.redis || defaultRedis
  const body = deps.redisBody || (deps.redis ? deps.redis : redisBody)
  const now = deps.now || (() => new Date().toISOString())
  const loadKits = deps.loadKits || (() => loadKitsDefault(r))

  async function par({ fresh = false } = {}) {
    if (!deps.loadKits && !fresh && parMemo && Date.now() - parMemo.at < PAR_MS) return parMemo.value
    const { kits, lists } = await loadKits()
    const value = parFromLists(kits, lists)
    if (!deps.loadKits) parMemo = { at: Date.now(), value }
    return value
  }

  async function readMeta() {
    const meta = asMap(await r('hgetall', META))
    const places = [...DEFAULT_PLACES]
    const items = {}
    const counted = {}
    const unmatched = []
    for (const [f, raw] of Object.entries(meta)) {
      const v = parse(raw)
      if (!v) continue
      if (f.startsWith('place|')) places.push(v)
      else if (f.startsWith('item|')) items[f.slice(5)] = v
      else if (f.startsWith('counted|')) counted[f.slice(8)] = v
      else if (f.startsWith('unmatched|')) unmatched.push(v)
    }
    unmatched.sort((a, b) => String(b.at).localeCompare(String(a.at)))
    return { places, items, counted, unmatched }
  }

  async function snapshot() {
    const [qtyRaw, meta, p] = await Promise.all([r('hgetall', QTY), readMeta(), par()])
    const stored = {}
    for (const [f, raw] of Object.entries(asMap(qtyRaw))) { const v = parse(raw); if (v) stored[f] = v }
    const rows = buildRows(p, stored, meta.places)
    return { ...p, ...meta, items: { ...meta.items, ...p.items }, rows, stored }
  }

  async function withLock(fn) {
    const token = `${Date.now()}-${Math.random()}`
    let got = false
    for (let i = 0; i < 30 && !got; i += 1) {
      got = (await r('set', LOCK, token, 'NX', 'PX', '5000')) === 'OK'
      if (!got) await sleep(150)
    }
    if (!got) throw Object.assign(new Error('Someone else is saving stock — try again in a moment'), { status: 409 })
    try { return await fn() } finally { await r('del', LOCK).catch(() => {}) }
  }

  async function log(entries) {
    if (!entries.length) return
    await body('lpush', LOG, ...entries.map(e => JSON.stringify({ at: now(), ...e })))
    await r('ltrim', LOG, '0', '1999')
  }

  async function writeQty(pairs) {
    if (pairs.length) await body('hset', QTY, ...pairs.flat())
  }

  function describe(snap, loc, key) {
    const m = snap.items[key] || {}
    return { loc, place: locName(loc, snap.trays, snap.places), hospital: hospitalOf(loc, snap.trays, snap.places), key, code: m.code || key, description: m.description || '', system: m.system || '' }
  }

  /** Everything the screens draw from: one read. */
  async function overview() {
    const s = await snapshot()
    return {
      places: s.places, trays: s.trays.map(t => ({ ...t, counted: s.counted[t.loc] || null })),
      items: s.items, rows: s.rows, counted: s.counted, unmatched: s.unmatched, placeKinds: PLACE_KINDS
    }
  }

  function knownLoc(s, loc) {
    return s.trays.some(t => t.loc === loc) || s.places.some(p => placeLoc(p.id) === loc)
  }

  /** One quantity, version-checked. → { row } | { conflict, current } */
  async function setQty({ loc, key, qty, v, why = '' }, by) {
    key = codeKey(key)
    return withLock(async () => {
      const s = await snapshot()
      if (!knownLoc(s, loc) || !key) return { missing: true }
      const row = s.rows.find(x => x.loc === loc && x.key === key) || { loc, key, par: 0, qty: 0, v: 0 }
      if (Number(v || 0) !== row.v) return { conflict: true, current: row }
      const next = { qty: clampQty(qty), v: row.v + 1, at: now(), by }
      if (next.qty === row.qty) return { row }
      await writeQty([[fieldOf(loc, key), JSON.stringify(next)]])
      await log([{ ...describe(s, loc, key), kind: 'set', by, from: row.qty, to: next.qty, why: cut(why, 200) }])
      return { row: { ...row, ...next } }
    })
  }

  /** Add stock to a place (or a tray): a code typed or chosen, the quantity added. */
  async function addStock({ loc, code, description, system, size, qty }, by) {
    const key = codeKey(code)
    const n = clampQty(qty)
    if (!key || !n) return { invalid: true }
    return withLock(async () => {
      const s = await snapshot()
      if (!knownLoc(s, loc)) return { missing: true }
      const row = s.rows.find(x => x.loc === loc && x.key === key) || { loc, key, par: 0, qty: 0, v: 0 }
      const next = { qty: clampQty(row.qty + n), v: row.v + 1, at: now(), by }
      await writeQty([[fieldOf(loc, key), JSON.stringify(next)]])
      if (!s.items[key]) {
        const meta = itemMeta({ code: cut(code, 40), description: cut(description, 120), system: cut(system, 60), size: cut(size, 40) })
        await body('hset', META, `item|${key}`, JSON.stringify(meta))
        s.items[key] = meta
      }
      await log([{ ...describe(s, loc, key), kind: 'add', by, from: row.qty, to: next.qty, why: 'Added' }])
      return { row: { ...row, ...next } }
    })
  }

  /** Apply planned changes; with `why` and links on every log line. */
  async function applyChanges(s, changes, by, extra) {
    const at = now()
    const stamp = new Map(s.rows.map(x => [fieldOf(x.loc, x.key), x.v]))
    await writeQty(changes.map(c => [fieldOf(c.loc, c.key), JSON.stringify({ qty: clampQty(c.to), v: (stamp.get(fieldOf(c.loc, c.key)) || 0) + 1, at, by })]))
    await log(changes.map(c => ({ ...describe(s, c.loc, c.key), by, from: c.from, to: c.to, ...extra })))
  }

  async function addUnmatched(list, base) {
    if (!list.length) return
    const pairs = list.map((u, i) => {
      const id = `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`
      return [`unmatched|${id}`, JSON.stringify({ id, at: now(), ...base, ...u })]
    })
    await body('hset', META, ...pairs.flat())
  }

  /**
   * A filed usage's items off its hospital, once. Never for a test or an
   * unknown hospital. → { applied, changes, unmatched } | { already }
   */
  async function applyUsage(record, by) {
    if (!record?.id || !['CLV', 'RHH'].includes(record.hospital)) return { skipped: true }
    if ((await r('set', APPLIED(`usage:${record.id}`), '1', 'NX', 'EX', '31536000')) !== 'OK') return { already: true }
    try {
      return await withLock(async () => {
        const s = await snapshot()
        const plan = planUsage(record.items || [], record.hospital, { rows: s.rows, trays: s.trays, places: s.places })
        const link = { kind: 'usage', caseId: record.id, surname: cut(record.patientSurname, 40), why: 'Used on a case' }
        await applyChanges(s, plan.changes, by, link)
        await addUnmatched(plan.unmatched.map(u => ({ ...u, hospital: record.hospital, system: s.items[u.key]?.system || '' })), { kind: 'usage', caseId: record.id, surname: link.surname, by })
        if (plan.unmatched.length) await log(plan.unmatched.map(u => ({ kind: 'unmatched', by, key: u.key, code: u.code, description: u.description, hospital: record.hospital, place: HOSPITAL_WORDS[record.hospital], from: null, to: null, qty: u.qty, caseId: record.id, surname: link.surname, why: 'Used, not found in stock' })))
        return { applied: true, changes: plan.changes.length, unmatched: plan.unmatched.length }
      })
    } catch (err) {
      await r('del', APPLIED(`usage:${record.id}`)).catch(() => {})
      throw err
    }
  }

  /** A saved resupply's lines back to its hospital, once. */
  async function applyResupply(entry, hospital, by) {
    if (!entry?.id) return { skipped: true }
    if ((await r('set', APPLIED(`resupply:${entry.id}`), '1', 'NX', 'EX', '31536000')) !== 'OK') return { already: true }
    const h = ['CLV', 'RHH'].includes(hospital) ? hospital : ''
    try {
      return await withLock(async () => {
        const s = await snapshot()
        const plan = planResupply(entry.lines || [], h, { rows: s.rows, trays: s.trays, places: s.places })
        await applyChanges(s, plan.changes, by, { kind: 'resupply', caseId: entry.usageId || null, resupplyId: entry.id, why: `Resupplied${entry.distributor ? ` by ${entry.distributor}` : ''}` })
        await addUnmatched(plan.unmatched.map(u => ({ ...u, hospital: h })), { kind: 'resupply', resupplyId: entry.id, caseId: entry.usageId || null, by })
        return { applied: true, changes: plan.changes.length, unmatched: plan.unmatched.length }
      })
    } catch (err) {
      await r('del', APPLIED(`resupply:${entry.id}`)).catch(() => {})
      throw err
    }
  }

  /**
   * A stocktake of one tray or place: every line counted. The count wins
   * (no version check — it is what is on the shelf now); each difference is
   * logged with its reason, and the place is marked counted.
   * counts: [{ key, qty, expected, reason, note }]
   */
  async function stocktake({ loc, counts = [], note = '' }, by) {
    return withLock(async () => {
      const s = await snapshot()
      if (!knownLoc(s, loc)) return { missing: true }
      const here = new Map(s.rows.filter(x => x.loc === loc).map(x => [x.key, x]))
      const changes = []
      const lines = []
      for (const c of counts.slice(0, 400)) {
        const key = codeKey(c.key)
        if (!key) continue
        const row = here.get(key) || { loc, key, par: 0, qty: 0, v: 0 }
        const qty = clampQty(c.qty)
        lines.push({ key, expected: row.qty, counted: qty, reason: cut(c.reason, 40), note: cut(c.note, 200) })
        if (qty !== row.qty) changes.push({ loc, key, from: row.qty, to: qty, reason: cut(c.reason, 40), note: cut(c.note, 200) })
      }
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const at = now()
      const take = { id, loc, place: locName(loc, s.trays, s.places), by, at, note: cut(note, 300), lines, differences: changes.length }
      await body('set', TAKE(id), JSON.stringify(take))
      const stamp = new Map(s.rows.map(x => [fieldOf(x.loc, x.key), x.v]))
      await writeQty(changes.map(c => [fieldOf(loc, c.key), JSON.stringify({ qty: c.to, v: (stamp.get(fieldOf(loc, c.key)) || 0) + 1, at, by })]))
      await body('hset', META, `counted|${loc}`, JSON.stringify({ at, by, takeId: id, differences: changes.length }))
      await log(changes.map(c => ({ ...describe(s, loc, c.key), kind: 'take', by, from: c.from, to: c.to, takeId: id, why: [c.reason || 'Counted', c.note].filter(Boolean).join(' — ') })))
      return { take }
    })
  }

  /** The log, newest first; filtered by system and/or place loc. */
  async function movements({ system = '', loc = '', limit = 200 } = {}) {
    const raw = (await r('lrange', LOG, '0', '1999')) || []
    return raw.map(parse).filter(Boolean)
      .filter(e => (!system || e.system === system) && (!loc || e.loc === loc))
      .slice(0, Math.min(500, limit))
  }

  /** Resolve a "used, not found" line: it came from `loc` (or, for a resupply, goes to it) — or ignore it. */
  async function resolveUnmatched({ id, op, loc }, by) {
    return withLock(async () => {
      const raw = await r('hget', META, `unmatched|${id}`)
      const u = parse(raw)
      if (!u) return { missing: true }
      if (op === 'place') {
        const s = await snapshot()
        if (!knownLoc(s, loc)) return { missing: true }
        const row = s.rows.find(x => x.loc === loc && x.key === u.key) || { loc, key: u.key, par: 0, qty: 0, v: 0 }
        const to = u.kind === 'resupply' ? row.qty + u.qty : Math.max(0, row.qty - u.qty)
        if (!s.items[u.key]) await body('hset', META, `item|${u.key}`, JSON.stringify(itemMeta({ code: u.code, description: u.description, system: u.system || '' })))
        await applyChanges({ ...s, items: { ...s.items, [u.key]: s.items[u.key] || { code: u.code, description: u.description } } },
          [{ loc, key: u.key, from: row.qty, to }], by,
          { kind: u.kind === 'resupply' ? 'resupply' : 'usage', caseId: u.caseId || null, surname: u.surname || '', why: u.kind === 'resupply' ? 'Resupply placed by hand' : 'Used — placed by hand' })
      } else {
        await log([{ kind: 'ignored', by, key: u.key, code: u.code, description: u.description, caseId: u.caseId || null, surname: u.surname || '', why: 'Not in stock — left alone' }])
      }
      await r('hdel', META, `unmatched|${id}`)
      return { ok: true }
    })
  }

  /** An admin adds a place: name, hospital, kind. */
  async function addPlace({ name, hospital, kind }, by) {
    const n = cut(name, 60)
    if (!n || !['CLV', 'RHH', 'office'].includes(hospital) || !PLACE_KINDS[kind]) return { invalid: true }
    const id = `p-${n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)}-${Date.now().toString(36).slice(-4)}`
    const place = { id, name: n, hospital, kind, addedBy: by, at: now() }
    await body('hset', META, `place|${id}`, JSON.stringify(place))
    parMemo = null
    return { place }
  }

  return { overview, setQty, addStock, applyUsage, applyResupply, stocktake, movements, resolveUnmatched, addPlace, snapshot, par }
}

const HOSPITAL_WORDS = { CLV: 'Calvary', RHH: 'RHH' }

