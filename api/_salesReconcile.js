// ─── A sales report against everything owed (Brent, 14 Dec 2026) ─────────────
// "Build it in": Toni's cross check of Device's November report found what a
// one-month check could not — a case billed again a month after it was paid
// (Davy), a part billed twice on two invoices (Cloherty), a line with no
// patient (94042937) and four cases from August–October on no report at all.
// So a report is checked against every case still owed a bill, carried from
// month to month, not only the month it covers.
//
// What "billed" means is the Case tracker's own record — the distributor's
// "Comms INVOICED in month" column, which Toni fills as each case appears on a
// report. A case with that cell blank is owed; one with it filled was paid.
// Marking a report's matched cases as invoiced (the store, on a tap) fills it.
//
// Pure: rows, usage records and report lines are handed in. Server-only (it
// borrows the report reader's name matching), never logged — surnames.

import { detectDistributor } from './_distributors.js'
import { samePatient, sameSurgeon } from './_salesCheck.js'
import { priceLine } from '../src/billing/model.js'
import { indexPriceBook } from '../src/usagePriceCheck.js'
import {
  COLUMNS, DIST, fieldFor, ledgerDistFor, shown, distributorsOn, commissionsOwing, clean, isNA,
  surnameKey, daysBetween, normaliseHospital, monthOf, monthLabel
} from '../src/ledger/model.js'

// A report's company → the Case tracker's distributors it bills. Device's
// report carries Boost too.
export const FAMILY_DISTS = {
  signus: ['signus'], device: ['device', 'boost'], e4: ['e4'], kt: ['kt'],
  globus: ['globus'], dtbv: ['dtbv']
}
const family = k => (k === 'device_boost' ? 'device' : k)
const codeKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9-]/g, '')
const flat = s => codeKey(s).replace(/-/g, '')
/** A part's family: the code without its last (size) part — SEA-99-1015-14 → SEA-99-1015. */
export function partFamily(code) {
  const c = codeKey(code)
  const bits = c.split('-').filter(Boolean)
  return bits.length >= 3 ? bits.slice(0, -1).join('-') : c.replace(/-/g, '')
}
const SEED_FIELDS = ['patient', 'procedure', 'system', 'supply', 'hospital', 'surgeon']
const money = n => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const civil = s => new Date(`${s}T00:00:00Z`)
const addDays = (s, n) => new Date(civil(s).getTime() + n * 86400000).toISOString().slice(0, 10)
const short = iso => (iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(2, 4)}` : '')

// What goes back to the distributor: a repeat, a double, a wrong price, the
// wrong hospital, a cancelled booking. "Used but not billed" is owed, not raised.
const RAISE = new Set(['repeat', 'double', 'price', 'hospital', 'cancelled'])

/** Is a register entry's case this case? The id, else the booking, else the day and surname. */
export function sameCase(ref, c) {
  if (!ref || !c) return false
  if (ref.key && ref.key === c.key) return true
  if (ref.eventId && c.eventId && ref.eventId === c.eventId) return true
  return Boolean(ref.date && ref.surname && ref.date === c.date && ref.surname === surnameKey(c.patient))
}

/** Which distributor a report line is: the usage key (signus, device, device_boost …). */
export function lineKey(l) {
  return detectDistributor(l.type, l.product) || detectDistributor(l.product, l.code)
    || (/^(2?SEA-|ABT-)/i.test(l.code || '') ? (/boost|ABT-/i.test(`${l.product} ${l.code}`) ? 'device_boost' : 'device') : null)
}

/** The report's company: the family most of its lines belong to. */
export function reportFamily(lines) {
  const votes = {}
  for (const l of lines) { const k = family(lineKey(l)); if (k && FAMILY_DISTS[k]) votes[k] = (votes[k] || 0) + 1 }
  return Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || null
}

/** The month a report is for: most of its invoice dates. "2026-11". */
export function reportMonth(lines) {
  const votes = {}
  for (const l of lines) if (l.invoiceDate) votes[l.invoiceDate.slice(0, 7)] = (votes[l.invoiceDate.slice(0, 7)] || 0) + 1
  return Object.entries(votes).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0] || ''
}

/** What goes in a "Comms INVOICED in month" cell for a report's month: "Nov 26". */
export const invoicedWords = month => (/^\d{4}-\d{2}$/.test(month || '') ? `${monthLabel(month).slice(0, 3)} ${month.slice(2, 4)}` : '')

/** The usage records of a case: same surname, within two days, same hospital where both say. */
function usageFor(row, usage) {
  const key = surnameKey(shown(row, 'patient'))
  if (!key || !row.date) return []
  const hosp = normaliseHospital(shown(row, 'hospital')).code
  return usage.filter(r => r && !r.removed && surnameKey(r.patientSurname) === key && r.date
    && Math.abs(daysBetween(r.date, row.date)) <= 2
    && (!hosp || !r.hospital || normaliseHospital(r.hospital).code === hosp))
}

/** A row cut down to what a check needs and says. */
function caseOf(row, usage, today) {
  const records = usageFor(row, usage)
  const items = records.flatMap(r => (r.items || []).filter(it => it && !it.excluded).map(it => ({
    code: it.referenceCode || '', quantity: Number(it.quantity) || 1,
    key: it.distributorKey || detectDistributor(it.productName, it.referenceCode) || '',
    dist: ledgerDistFor(it.distributorKey || detectDistributor(it.productName, it.referenceCode))
  })))
  const sent = new Set()
  for (const r of records) for (const e of r.emailsSent || []) {
    if (e?.ok && !e.test && !e.testOnly) { const d = ledgerDistFor(e.key); if (d) sent.add(d) }
  }
  const comms = {}
  for (const c of COLUMNS) if (c.dist && (c.role === 'comms' || c.role === 'comms2') && clean(row.f?.[c.key])) comms[c.dist] = clean(row.f[c.key])
  return {
    key: `${monthOf(row.date)}|${row.id}`, month: monthOf(row.date), id: row.id, eventId: row.eventId || null,
    virtual: Boolean(row.virtual),
    seed: row.virtual ? { eventId: row.eventId, date: row.date, ...Object.fromEntries(SEED_FIELDS.map(k => [k, shown(row, k)])) } : null,
    date: row.date || '', patient: shown(row, 'patient'), surgeon: shown(row, 'surgeon'),
    hospital: normaliseHospital(shown(row, 'hospital')).code || shown(row, 'hospital'),
    system: shown(row, 'system'), dists: distributorsOn(row), cancelled: Boolean(row.calendar?.cancelled),
    items, sent: [...sent], comms, today, row
  }
}

function score(inv, c, codes) {
  let s = 0
  if (inv.hospital && c.hospital === inv.hospital) s += 3
  if (inv.surgeon && sameSurgeon(inv.surgeon, c.surgeon)) s += 2
  const used = new Set(c.items.map(i => partFamily(i.code)))
  const overlap = codes.filter(k => used.has(k)).length
  if (overlap) s += 5 + overlap
  if (inv.procedureDate) s -= Math.abs(daysBetween(c.date, inv.procedureDate)) / 2
  else if (inv.invoiceDate) s -= Math.max(0, daysBetween(c.date, inv.invoiceDate)) / 100
  return s
}

function findCase(inv, cases, codes) {
  if (!inv.patient) return null
  const from = inv.procedureDate ? addDays(inv.procedureDate, -7) : addDays(inv.invoiceDate || '2000-01-01', -150)
  const to = inv.procedureDate ? addDays(inv.procedureDate, 7) : addDays(inv.invoiceDate || '2999-01-01', 3)
  return cases
    .filter(c => c.date && c.date >= from && c.date <= to && samePatient(inv.patient, c.patient))
    .map(c => ({ c, s: score(inv, c, codes) }))
    .sort((a, b) => b.s - a.s)[0]?.c || null
}

/**
 * The whole check. `rows` are Case tracker rows (every month held), `usage`
 * the usage records, `lines` the report's (readReport in _salesCheck.js).
 * Returns the invoices with their case and what to raise, the lines with no
 * patient, and every case still owed a bill by this company up to the
 * report's last invoice.
 */
export function reconcile({ lines, rows = [], usage = [], today = '', book = null, register = null }) {
  const fam = reportFamily(lines)
  const dists = FAMILY_DISTS[fam] || []
  const month = reportMonth(lines)
  const cases = rows.filter(r => r.date).map(r => caseOf(r, usage, today))
  const live = cases.filter(c => !c.cancelled)
  const index = book ? indexPriceBook(book) : null
  const earlier = Object.entries(register?.invoices || {})
  const byInvoice = new Map()
  for (const l of lines) { if (!byInvoice.has(l.invoice)) byInvoice.set(l.invoice, []); byInvoice.get(l.invoice).push(l) }

  const invoices = []
  const unidentified = []
  for (const [invoice, group] of byInvoice) {
    const first = group[0]
    const inv = {
      invoice, invoiceDate: first.invoiceDate, procedureDate: group.map(l => l.procedureDate).find(Boolean) || '',
      patient: group.map(l => l.patient).find(Boolean) || '', surgeon: group.map(l => l.surgeon).find(Boolean) || '',
      hospital: first.hospital || '', customer: first.customer || ''
    }
    const sales = Math.round(group.reduce((s, l) => s + (l.sales || 0), 0) * 100) / 100
    const parts = group.map(l => ({ code: l.code, product: l.product, qty: l.qty || 0, sales: l.sales || 0, key: lineKey(l) || null, dist: ledgerDistFor(lineKey(l)) || dists[0] || null }))
    if (!inv.patient && !inv.surgeon && !inv.procedureDate) {
      unidentified.push({ ...inv, sales, parts })
      continue
    }
    const fams = parts.map(p => partFamily(p.code))
    const c = findCase(inv, live, fams) || findCase(inv, cases, fams)
    invoices.push({ ...inv, sales, parts, caseKey: c?.key || null, case: c, flags: [] })
  }

  // Repeats: the case already marked invoiced for that distributor in an earlier month.
  for (const i of invoices) {
    if (!i.case) { i.flags.push({ kind: 'nocase', text: 'No case in the portal for this patient — check the name and date' }); continue }
    const seen = new Set()
    for (const p of i.parts) {
      if (!p.dist || seen.has(p.dist)) continue
      seen.add(p.dist)
      const cell = i.case.comms[p.dist]
      if (!cell || isNA(cell)) continue
      const said = cellMonth(cell)
      if (said && month && said >= month) continue
      i.flags.push({
        kind: 'repeat', dist: p.dist,
        text: `Already marked ${DIST[p.dist]?.name || p.dist} invoiced (${cell}) — billed again on ${i.invoice}. A repeat, or a late item?`
      })
    }
  }


  // Checks Toni does by eye, and some she cannot (Brent, 14 Dec 2026: "It
  // needs to be better"): the price against our list, the hospital, a
  // cancelled booking, and an invoice seen on an earlier report.
  for (const i of invoices) {
    if (!i.case) continue
    const c = i.case
    if (c.cancelled) i.flags.push({ kind: 'cancelled', text: `The booking for ${short(c.date)} was cancelled — why is it billed?` })
    if (i.hospital && c.hospital && /^(RHH|CLV)$/.test(i.hospital) && /^(RHH|CLV)$/.test(c.hospital) && i.hospital !== c.hospital) {
      i.flags.push({ kind: 'hospital', text: `Billed to ${i.hospital === 'RHH' ? 'the RHH' : 'Calvary'} but the case was at ${c.hospital === 'RHH' ? 'the RHH' : 'Calvary'} — the other hospital's prices apply` })
    }
    if (!index) continue
    for (const p of i.parts) {
      if (!(p.qty > 0) || !(p.sales > 0) || !p.code) continue
      const priced = priceLine({ distributorKey: p.key || fam, referenceCode: p.code, productName: p.product, quantity: p.qty }, book, index, { hospital: c.hospital || i.hospital })
      p.listed = priced.status === 'priced' ? priced.unit : null
      if (priced.status !== 'priced') { p.unpriced = priced.why; continue }
      const each = Math.round((p.sales / p.qty) * 100) / 100
      if (priced.unit === 0) {
        i.flags.push({ kind: 'price', text: `${p.code} billed ${money(each)} each — the list says ${priced.why ? priced.why.replace(/\.$/, '') : 'no charge'}` })
        continue
      }
      const diff = each - priced.unit
      if (Math.abs(diff) > Math.max(1, priced.unit * 0.005)) {
        i.flags.push({
          kind: 'price', over: diff > 0,
          text: `${p.code}: billed ${money(each)} each, our ${priced.listLabel || 'price list'} says ${money(priced.unit)} at ${c.hospital === 'RHH' ? 'the RHH' : 'Calvary'} (${diff > 0 ? 'over' : 'under'} by ${money(Math.abs(diff) * p.qty)})`
        })
      }
    }
  }

  // Seen before: this case already billed for these parts on an earlier report's
  // invoice (Davy — Boost on October's 94015809, again on November's 94030142).
  for (const i of invoices) {
    if (!i.case) continue
    const before = earlier.filter(([no, e]) => no !== i.invoice && sameCase(e.ref, i.case))
    const again = earlier.find(([no, e]) => no === i.invoice && e.month && month && e.month !== month)
    if (again) i.flags.push({ kind: 'repeat', text: `Invoice ${i.invoice} was already on the ${monthLabel(again[1].month)} report` })
    if (!before.length) continue
    const used = {}
    for (const it of i.case.items) { const f = partFamily(it.code); if (f) used[f] = (used[f] || 0) + it.quantity }
    for (const p of i.parts) {
      const f = partFamily(p.code)
      if (!f || !(p.qty > 0)) continue
      const prior = before.flatMap(([no, e]) => (e.lines || []).filter(l => partFamily(l.code) === f && l.qty > 0).map(l => ({ no, month: e.month, ...l })))
      if (!prior.length) continue
      const priorQty = prior.reduce((n, l) => n + l.qty, 0)
      if (used[f] && priorQty + p.qty <= used[f]) continue // the rest of what was used, billed late
      if (i.flags.some(x => x.kind === 'repeat' && x.family === f)) continue
      i.flags.push({
        kind: 'repeat', family: f,
        text: `${p.code} was already billed for this case on ${prior.map(l => `${l.no} (${monthLabel(l.month)} report, ${l.qty} × ${l.code})`).join(', ')}${used[f] ? ` — the usage has ${used[f]}` : ''}. A repeat?`
      })
    }
  }

  // Doubles: one part billed more often across the case's invoices than it was used.
  const byCase = new Map()
  for (const i of invoices) if (i.case) { if (!byCase.has(i.case.key)) byCase.set(i.case.key, []); byCase.get(i.case.key).push(i) }
  for (const group of byCase.values()) {
    const c = group[0].case
    const used = {}
    for (const it of c.items) { const f = partFamily(it.code); if (f) used[f] = (used[f] || 0) + it.quantity }
    const billed = {}
    for (const i of group) for (const p of i.parts) {
      const f = partFamily(p.code)
      if (!f) continue
      const b = billed[f] = billed[f] || { qty: 0, lines: [] }
      b.qty += p.qty
      b.lines.push({ invoice: i.invoice, code: p.code, qty: p.qty, sales: p.sales })
    }
    for (const [f, b] of Object.entries(billed)) {
      const invs = new Set(b.lines.map(l => l.invoice))
      const codes = new Set(b.lines.map(l => flat(l.code)))
      const u = used[f]
      const twice = invs.size > 1 && (u ? b.qty > u : codes.size > 1)
      if (!twice) continue
      const said = b.lines.map(l => `${l.qty} × ${l.code} on ${l.invoice}`).join(' and ')
      const text = `Billed twice: ${said}${u ? ` — the usage has ${u}` : ''}`
      for (const i of group) if (b.lines.some(l => l.invoice === i.invoice)) i.flags.push({ kind: 'double', family: f, text })
    }
    // A code billed that the usage never had (only when there is a usage).
    if (c.items.length) {
      for (const i of group) for (const p of i.parts) {
        const f = partFamily(p.code)
        if (f && !used[f] && !c.items.some(it => flat(it.code) === flat(p.code))) {
          i.flags.push({ kind: 'notused', text: `${p.code} billed but not on the usage` })
        }
      }
    }
  }


  // Used but not billed: what the usage had that no invoice — this report's or
  // an earlier one's — has billed yet. Items the list puts in another's price
  // (a cage's screws, the Fathom clip) are not owed.
  const partly = []
  for (const group of byCase.values()) {
    const c = group[0].case
    if (!c.items.length || c.cancelled) continue
    const billed = {}
    const add = (code, qty) => { const f = partFamily(code); if (f && qty > 0) billed[f] = (billed[f] || 0) + qty }
    for (const i of group) for (const p of i.parts) add(p.code, p.qty)
    for (const [, e] of earlier) if (sameCase(e.ref, c)) for (const l of e.lines || []) add(l.code, l.qty)
    const want = {}
    for (const it of c.items) {
      if (!it.dist || !dists.includes(it.dist)) continue
      if (index) {
        const pr = priceLine({ distributorKey: it.key, referenceCode: it.code, quantity: it.quantity }, book, index, { hospital: c.hospital })
        if (pr.status === 'priced' && pr.unit === 0) continue
      }
      const f = partFamily(it.code)
      if (!f) continue
      const w = want[f] = want[f] || { qty: 0, code: it.code }
      w.qty += it.quantity
    }
    const short = Object.entries(want).filter(([f, w]) => w.qty > (billed[f] || 0)).map(([f, w]) => ({ code: w.code, qty: w.qty - (billed[f] || 0) }))
    if (!short.length) continue
    const text = `Used but not billed yet: ${short.map(x => `${x.qty} × ${x.code}`).join(', ')}`
    for (const i of group) i.flags.push({ kind: 'missing', text })
    partly.push({ key: c.key, date: c.date, patient: c.patient, surgeon: c.surgeon, hospital: c.hospital, invoices: group.map(i => i.invoice), short })
  }

  // Still owed: every case on this company's distributors with the month blank,
  // up to the report's last invoice, not matched by this report.
  const matched = new Set(invoices.filter(i => i.case).flatMap(i => i.parts.map(p => `${i.case.key}|${p.dist}`)))
  const lastInvoice = lines.map(l => l.invoiceDate).filter(Boolean).sort().pop() || today
  const caseByKey = new Map(cases.map(c => [c.key, c]))
  const owed = commissionsOwing(rows, { today: lastInvoice || today })
    .filter(o => dists.includes(o.dist))
    .map(o => ({ o, c: caseByKey.get(`${monthOf(o.row.date)}|${o.row.id}`) }))
    .filter(({ o, c }) => c && !matched.has(`${c.key}|${o.dist}`)
      && !earlier.some(([, e]) => sameCase(e.ref, c) && (e.lines || []).some(l => l.dist === o.dist && l.qty > 0)))
    .map(({ o, c }) => ({
      key: c.key, month: c.month, id: c.id, date: c.date, patient: c.patient, surgeon: c.surgeon,
      hospital: c.hospital, system: c.system, dist: o.dist, distName: DIST[o.dist]?.name || o.dist,
      usageSent: c.sent.includes(o.dist), days: daysBetween(c.date, today || lastInvoice),
      earlier: Boolean(month && c.date.slice(0, 7) < month),
      // A no-patient line on this report could be this case.
      maybe: unidentified.filter(u => (!u.hospital || u.hospital === c.hospital)
        && u.parts.some(p => p.dist === o.dist)).map(u => u.invoice)
    }))
    .sort((a, b) => (a.date < b.date ? -1 : 1))

  for (const u of unidentified) u.maybe = owed.filter(o => o.maybe.includes(u.invoice)).map(o => ({ date: o.date, patient: o.patient, surgeon: o.surgeon, hospital: o.hospital }))

  // Cases this report pays that can be marked invoiced: matched, nothing to raise, cell blank.
  const markable = []
  for (const i of invoices) {
    if (!i.case || i.flags.some(f => RAISE.has(f.kind))) continue
    for (const d of new Set(i.parts.map(p => p.dist).filter(Boolean))) {
      const field = fieldFor(d, 'comms')
      if (!field || i.case.comms[d]) continue
      if (markable.some(m => m.key === i.case.key && m.field === field)) continue
      markable.push({ key: i.case.key, month: i.case.month, id: i.case.id, seed: i.case.seed, field, dist: d, patient: i.case.patient, date: i.case.date, invoice: i.invoice })
    }
  }

  const strip = i => { const { case: c, ...rest } = i; return { ...rest, case: c ? { date: c.date, patient: c.patient, surgeon: c.surgeon, hospital: c.hospital, month: c.month, id: c.id } : null } }
  const raise = invoices.filter(i => i.flags.some(f => RAISE.has(f.kind)))
  // What this report adds to the register of invoices seen, for next month.
  const registerUpdate = {}
  for (const i of invoices) {
    if (!i.case) continue
    registerUpdate[i.invoice] = {
      month, date: i.invoiceDate || '',
      ref: { key: i.case.key, eventId: i.case.eventId || null, date: i.case.date, surname: surnameKey(i.case.patient) },
      lines: i.parts.map(p => ({ code: p.code, qty: p.qty, sales: p.sales, dist: p.dist }))
    }
  }
  const seenMonths = [...new Set(earlier.map(([, e]) => e.month).filter(m => m && m !== month))].sort()
  return {
    family: fam, dists, month, monthLabel: month ? monthLabel(month) : '', invoicedAs: invoicedWords(month), lastInvoice,
    invoices: invoices.map(strip), raise: raise.map(strip), unidentified, owed, markable, partly, registerUpdate,
    earlierReports: seenMonths, priced: Boolean(index),
    totals: {
      invoices: byInvoice.size, matched: invoices.filter(i => i.case).length, raise: raise.length,
      unidentified: unidentified.length, owed: owed.length, earlier: owed.filter(o => o.earlier).length,
      sales: Math.round(lines.reduce((s, l) => s + (l.sales || 0), 0) * 100) / 100,
      partly: partly.length,
      priceFlags: invoices.reduce((n, i) => n + i.flags.filter(f => f.kind === 'price').length, 0),
      unpriced: invoices.reduce((n, i) => n + i.parts.filter(p => p.unpriced).length, 0),
      raiseValue: Math.round(raise.reduce((s, i) => s + i.sales, 0) * 100) / 100
    }
  }
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
/** "Oct 26", "Oct-26", "October 2026", "10/26" → "2026-10"; else ''. */
export function cellMonth(cell) {
  const s = String(cell || '').toLowerCase()
  let m = /([a-z]{3})[a-z]*[\s\-/']*(\d{2,4})/.exec(s)
  if (m && MON[m[1]]) { const y = m[2].length === 2 ? `20${m[2]}` : m[2]; return `${y}-${String(MON[m[1]]).padStart(2, '0')}` }
  m = /\b(\d{1,2})[/.-](\d{2,4})\b/.exec(s)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) { const y = m[2].length === 2 ? `20${m[2]}` : m[2]; return `${y}-${m[1].padStart(2, '0')}` }
  return ''
}
