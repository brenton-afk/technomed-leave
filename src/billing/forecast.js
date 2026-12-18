// ─── Case billing forecast (Brent, 18 Dec 2026) ──────────────────────────────
// "Build in a forecasting option into the case billing so it can forecast what
// the likely comms are based on the cases that are still yet to be done or
// billed — for example the cases booked for next week which are decent
// billing cases with lots of multi level PLIFs."
//
// Pure. Case billing → Forecast (api/guides.js?billing=forecast). Every live
// booking in the window: a case whose usage is already in the portal is
// priced exactly as Case billing prices it (priceCase in src/billing/model.js);
// anything else is estimated from what similar cases billed — the same priced
// usage, per distributor, kind of operation and vertebrae spanned. The
// commission is Case billing's (each row's tmRate in the commission rules).

import { levelsFrom } from '../usageText.js'
import { inventoryFor } from '../clinicalPlan/inventory.js'
import { systemsInKit } from '../clinicalPlan/systems.js'
import { priceCase, distributorName } from '../billing/model.js'
import { indexPriceBook } from '../usagePriceCheck.js'

const r2 = n => Math.round(n * 100) / 100

/** YYYY-MM-DD plus n days. */
export const plusDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** The Monday of a YYYY-MM-DD's week. */
export const mondayStr = day => plusDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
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

/** The distributors (Case billing's keys) a booking's kit line will bill. */
export function distributorsForKit(kit) {
  const keys = new Set()
  const text = String(kit || '')
  for (const name of systemsInKit(text)) {
    if (/outrigger/i.test(name)) continue
    const d = inventoryFor(name)?.distributor
    if (['signus', 'e4', 'globus', 'device', 'kt'].includes(d)) keys.add(d)
  }
  if (/boost/i.test(text)) keys.add('device_boost')
  if (/\bdtbv\b|\bcbm\b|\bdbm\b/i.test(text)) keys.add('dtbv')
  return [...keys]
}

/**
 * What similar cases billed, from the priced usage: per distributor, kind of
 * operation and vertebrae spanned — the amount, and the commission where
 * Case billing can say it.
 */
export function learnModel(pricedCases) {
  const samples = {}
  for (const c of pricedCases || []) {
    const op = operationClass(c.procedure)
    const levels = levelCount(c.procedure)
    for (const d of c.byDistributor || []) {
      if (!(d.amount > 0) || d.priced < d.lines) continue
      ;(samples[d.key] ||= []).push({ op, levels, amount: d.amount, commission: d.commission })
    }
  }
  return samples
}

/** One distributor's likely amount and commission for a case, and what it rests on. */
export function estimate(samples, key, op, levels) {
  const all = samples?.[key] || []
  if (!all.length) return { amount: 0, commission: null, basis: 'no priced usage yet', n: 0 }
  const pick = (list, scale = 1, basis) => {
    const amount = r2(median(list.map(s => s.amount)) * scale)
    const withC = list.filter(s => s.commission != null && s.amount > 0)
    const share = withC.length ? median(withC.map(s => s.commission / s.amount)) : null
    return { amount, commission: share == null ? null : r2(amount * share), basis, n: list.length }
  }
  const sameOp = all.filter(s => s.op === op)
  const exact = sameOp.filter(s => levels && s.levels === levels)
  if (exact.length >= 3) return pick(exact, 1, `${exact.length} similar cases`)
  const withLevels = sameOp.filter(s => s.levels > 0)
  if (levels && withLevels.length >= 3) {
    const perLevel = withLevels.map(s => ({ ...s, amount: s.amount / s.levels, commission: s.commission == null ? null : s.commission / s.levels }))
    return pick(perLevel, levels, `${withLevels.length} cases of this kind, by levels`)
  }
  if (sameOp.length >= 2) return pick(sameOp, 1, `${sameOp.length} cases of this kind`)
  return pick(all, 1, `${all.length} ${distributorName(key)} cases`)
}

const surnameKey = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '')
const daysApart = (a, b) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5)

/** The usage filed for this booking: same surname, within a day. */
export function usageFor(c, records) {
  const s = surnameKey(c.patient)
  if (!s) return null
  return (records || []).find(r => r && !r.removed && r.date && daysApart(r.date, c.date) <= 1 && surnameKey(r.patientSurname) === s) || null
}

/**
 * The bookings in the window, each with its likely billing and commission.
 * `cases` are bookings as casesBetween reads them; `records` the usage.
 */
export function forecastBilling(cases, records, book, { rows = [], today, from = '', to = '' } = {}) {
  const index = indexPriceBook(book)
  const live = (records || []).filter(r => r && !r.removed)
  const samples = learnModel(live.map(r => priceCase(r, book, { index, rows })))
  const out = []
  for (const c of cases || []) {
    if (c.cancelled) continue
    const op = operationClass(c.procedure)
    const levels = levelCount(c.procedure)
    const usage = c.date <= today ? usageFor(c, live) : null
    let parts = []
    let source = c.date <= today ? 'done-no-usage' : 'booked'
    if (usage) {
      const priced = priceCase(usage, book, { index, rows })
      parts = priced.byDistributor.map(d => ({ key: d.key, amount: d.amount, commission: d.commission, basis: 'the usage' }))
      if (parts.length) source = 'usage'
    }
    if (!parts.length) parts = distributorsForKit(c.kit).map(key => ({ key, ...estimate(samples, key, op, levels) }))
    parts = parts.map(p => ({ ...p, name: distributorName(p.key) }))
    const withC = parts.filter(p => p.commission != null)
    out.push({
      id: c.id, date: c.date, patient: c.patient, surgeon: c.surgeon, procedure: c.procedure, hospital: c.hospital,
      op, levels, source, parts,
      amount: r2(parts.reduce((n, p) => n + p.amount, 0)),
      commission: withC.length ? r2(withC.reduce((n, p) => n + p.commission, 0)) : null
    })
  }
  out.sort((a, b) => a.date.localeCompare(b.date))
  return { from, to, today, cases: out, ...forecastTotals(out), learned: Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.length])) }
}

/** Totals for the window, per distributor and per week (Monday). */
export function forecastTotals(cases) {
  const byDist = {}, weeks = {}
  let amount = 0, commission = 0
  for (const c of cases) {
    amount += c.amount; commission += c.commission || 0
    const wk = mondayStr(c.date)
    const w = weeks[wk] ||= { key: wk, cases: 0, amount: 0, commission: 0 }
    w.cases++; w.amount = r2(w.amount + c.amount); w.commission = r2(w.commission + (c.commission || 0))
    for (const p of c.parts) {
      const t = byDist[p.key] ||= { key: p.key, name: p.name, cases: 0, amount: 0, commission: 0 }
      t.cases++; t.amount = r2(t.amount + p.amount); t.commission = r2(t.commission + (p.commission || 0))
    }
  }
  return {
    totals: { cases: cases.length, amount: r2(amount), commission: r2(commission), estimated: cases.filter(c => c.source !== 'usage').length },
    byDistributor: Object.values(byDist).sort((a, b) => b.commission - a.commission || b.amount - a.amount),
    weeks: Object.values(weeks).sort((a, b) => a.key.localeCompare(b.key))
  }
}
