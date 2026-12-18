// ─── Commission forecast from the bookings (Brent, 18 Dec 2026) ──────────────
// "Build in a forecasting option into the case billing so it can forecast what
// the likely comms are based on the cases that are still yet to be done or
// billed — for example the cases booked for next week which are decent
// billing cases with lots of multi level PLIFs."
//
// Pure. Admin → Commissions → Forecast (Brent only, via mayUseCommissions).
// What a case is likely to bill is learned from the portal's own filed usage,
// priced at the distributor price lists (the price store): for each source of
// commission (a commission-rules ROW — Signus, E4, Device Mariner …), the kind
// of operation and how many vertebrae it spans. A case already done whose
// usage is in the portal is priced from that usage; anything else is
// estimated from similar cases. TechnoMed's commission is the row's own
// `tmRate` from the stored commission rules — no rate lives in this file.

import { codeKey, DISTRIBUTOR_LISTS } from '../usagePriceCheck.js'
import { levelsFrom } from '../usageText.js'
import { inventoryFor } from '../clinicalPlan/inventory.js'
import { systemsInKit } from '../clinicalPlan/systems.js'

const r2 = n => Math.round(n * 100) / 100
const median = xs => {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** The kind of operation — what decides how much goes in. */
export function operationClass(procedure) {
  const t = String(procedure || '').toLowerCase()
  if (/\b(p\/?tlif|plif|tlif)\b|posterior lumbar interbody|transforaminal/.test(t)) return 'plif'
  if (/\balif\b|anterior lumbar interbody/.test(t)) return 'alif'
  if (/\bacdf\b|anterior cervical/.test(t)) return 'acdf'
  if (/corpectomy|\bvbr\b/.test(t)) return 'corpectomy'
  if (/fixation|fusion|pedicle|lateral mass|\bpsf\b|screws?|extension|s2ai/.test(t)) return 'fixation'
  return 'other'
}

/** Vertebrae spanned (T12-L2 → 3). 0 when the booking does not say. */
export const levelCount = procedure => levelsFrom(procedure).length

/** Which commission row a usage line pays into. */
export function rowForItem(item) {
  const d = String(item?.distributorKey || '')
  const text = [item?.productName, item?.description, item?.distributor].join(' ').toLowerCase()
  if (d === 'device_boost' || (d === 'device' && /boost/.test(text))) return /ultra ?fib/.test(text) ? 'boost_ultrafibres' : 'boost'
  if (d === 'device') return /shoreline|icotec/.test(text) ? 'device_shoreline' : 'device_mariner'
  if (d === 'signus') return 'signus'
  if (d === 'e4') return 'e4'
  if (d === 'globus' || d === 'nuvasive') return 'nuvasive'
  if (d === 'dtbv') return 'kt_dtbv_all'
  if (d === 'kt') return /cross ?link|connector/.test(text) ? 'kt_crosslinks' : 'kt_support'
  return null
}

/** Which commission rows a booking's kit line will bill. */
export function rowsForKit(kit) {
  const rows = new Set()
  const text = String(kit || '')
  for (const name of systemsInKit(text)) {
    const inv = inventoryFor(name)
    const d = inv?.distributor
    if (d === 'signus') rows.add('signus')
    else if (d === 'e4') rows.add('e4')
    else if (d === 'globus') rows.add('nuvasive')
    else if (d === 'kt') rows.add('kt_support')
    else if (d === 'device') {
      if (/outrigger/i.test(name)) continue
      rows.add(/shoreline/i.test(name) ? 'device_shoreline' : 'device_mariner')
    }
  }
  if (/boost/i.test(text)) rows.add(/ultra ?fib/i.test(text) ? 'boost_ultrafibres' : 'boost')
  if (/\bdtbv\b|\bcbm\b|\bdbm\b/i.test(text)) rows.add('kt_dtbv_all')
  return [...rows]
}

/** A line's list price from the price store (the hospital's KT list at the RHH). */
export function linePrice(item, book, index, hospital = '') {
  const k = codeKey(item?.referenceCode)
  if (!k) return null
  const d = String(item?.distributorKey || '').replace('device_boost', 'device').replace('nuvasive', 'globus')
  const lists = DISTRIBUTOR_LISTS[d] || []
  const rank = h => ((/rhh/i.test(hospital)) === (h.list === 'kt-rhh') ? 0 : 1)
  const hit = (index.get(k) || []).filter(h => lists.includes(h.list)).sort((a, b) => rank(a) - rank(b))[0]
  const price = Number(hit?.row?.price)
  return Number.isFinite(price) && price > 0 ? price : null
}

/** One usage record's sales per commission row, priced at the lists. */
export function pricedUsage(record, book, index) {
  const by = {}
  let unpriced = 0
  for (const item of record?.items || []) {
    if (item.excluded) continue
    const row = rowForItem(item)
    if (!row) continue
    const price = linePrice(item, book, index, record.hospital)
    if (price == null) { unpriced++; continue }
    by[row] = (by[row] || 0) + price * (Number(item.quantity) || 1)
  }
  for (const k of Object.keys(by)) by[k] = r2(by[k])
  return { byRow: by, unpriced }
}

/**
 * What similar cases have billed, from the filed usage: per row, per kind of
 * operation, per vertebrae spanned. Only usage that priced is counted.
 */
export function learnModel(records, book, index) {
  const samples = {}
  for (const rec of records || []) {
    if (rec?.removed || !rec?.items?.length) continue
    const { byRow } = pricedUsage(rec, book, index)
    const op = operationClass(rec.procedure)
    const levels = levelCount(rec.procedure)
    for (const [row, sales] of Object.entries(byRow)) {
      if (!(sales > 0)) continue
      ;(samples[row] ||= []).push({ op, levels, sales })
    }
  }
  return samples
}

/** A row's likely sales for one case, and what it rests on. */
export function estimateRow(samples, row, op, levels) {
  const all = samples?.[row] || []
  if (!all.length) return { sales: 0, basis: 'no priced usage yet', n: 0 }
  const sameOp = all.filter(s => s.op === op)
  const exact = sameOp.filter(s => levels && s.levels === levels)
  if (exact.length >= 3) return { sales: r2(median(exact.map(s => s.sales))), basis: `${exact.length} similar cases`, n: exact.length }
  const withLevels = sameOp.filter(s => s.levels > 0)
  if (levels && withLevels.length >= 3) {
    const perLevel = median(withLevels.map(s => s.sales / s.levels))
    return { sales: r2(perLevel * levels), basis: `${withLevels.length} cases of this kind, by levels`, n: withLevels.length }
  }
  if (sameOp.length >= 2) return { sales: r2(median(sameOp.map(s => s.sales))), basis: `${sameOp.length} cases of this kind`, n: sameOp.length }
  return { sales: r2(median(all.map(s => s.sales))), basis: `${all.length} cases on this system`, n: all.length }
}

const surnameKey = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '')
const daysApart = (a, b) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5)

/** The usage filed for this booking: same surname, within a day. */
export function usageFor(c, records) {
  const s = surnameKey(c.patient)
  if (!s) return null
  return (records || []).find(r => !r.removed && r.date && daysApart(r.date, c.date) <= 1
    && (surnameKey(r.patientSurname) === s || surnameKey(r.patientSurname).startsWith(s) || s.startsWith(surnameKey(r.patientSurname) || '~'))) || null
}

/**
 * Every case in the window, with its likely sales and TechnoMed commission.
 * `rates`: row id → TechnoMed's rate (the rules' tmRate). No patient comes out.
 */
export function forecastCases(cases, { samples, records = [], book, index, rates = {}, today }) {
  const out = []
  for (const c of cases || []) {
    if (c.cancelled) continue
    const op = operationClass(c.procedure)
    const levels = levelCount(c.procedure)
    const usage = c.date <= today ? usageFor(c, records) : null
    let rows = []
    let source = 'estimate'
    if (usage) {
      const { byRow } = pricedUsage(usage, book, index)
      rows = Object.entries(byRow).map(([row, sales]) => ({ row, sales, basis: 'the filed usage' }))
      source = 'usage'
    }
    if (!rows.length) {
      source = c.date <= today ? 'done-no-usage' : 'estimate'
      rows = rowsForKit(c.kit).map(row => ({ row, ...estimateRow(samples, row, op, levels) }))
    }
    rows = rows.map(r => ({ ...r, tm: r2(r.sales * (Number(rates[r.row]) || 0)) }))
    out.push({
      id: c.id, date: c.date, surgeon: c.surgeon, procedure: c.procedure, hospital: c.hospital, kit: c.kit,
      op, levels, source, rows,
      sales: r2(rows.reduce((n, r) => n + r.sales, 0)),
      tm: r2(rows.reduce((n, r) => n + r.tm, 0))
    })
  }
  return out
}

/** Totals per sales month and per week (Monday), per row. */
export function forecastTotals(cases) {
  const add = (map, key, c) => {
    const t = map[key] ||= { key, cases: 0, sales: 0, tm: 0, byRow: {} }
    t.cases++; t.sales = r2(t.sales + c.sales); t.tm = r2(t.tm + c.tm)
    for (const r of c.rows) {
      const b = t.byRow[r.row] ||= { sales: 0, tm: 0 }
      b.sales = r2(b.sales + r.sales); b.tm = r2(b.tm + r.tm)
    }
  }
  const months = {}, weeks = {}
  for (const c of cases) {
    add(months, c.date.slice(0, 7), c)
    const d = new Date(`${c.date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    add(weeks, d.toISOString().slice(0, 10), c)
  }
  const sort = o => Object.values(o).sort((a, b) => a.key.localeCompare(b.key))
  return { months: sort(months), weeks: sort(weeks) }
}

/** Each person's share of the forecast TechnoMed commission (rates on `tm` only). */
export function peopleShare(total, people = []) {
  return people.map(p => {
    let amount = 0
    for (const x of p.rates || []) {
      if (x.base !== 'tm') continue
      amount += (total.byRow[x.row]?.tm || 0) * (Number(x.rate) || 0)
    }
    return { name: p.name, amount: r2(amount) }
  }).filter(p => p.amount > 0)
}
