// ─── The commission sums (Brent, 15 Nov 2026) ─────────────────────────────────
// From the invoices already in Xero: each commission invoice line says which
// month and how much was sold ("Commission on SEPTEMBER 2026 Sales of
// $177,678.00 @ 30%"); its amount is TechnoMed's commission. Lateral Medical
// is TechnoMed's own sales of those kits to Calvary Lenah Valley that month.
// Pure, so the September 2026 workbook can be reproduced in a test.

import { calcDateFor, monthPlus } from './schedule.js'
import { splitBoost, rateActive } from './boost.js'
import { MOVES } from './rules.js'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const r2 = n => Math.round(n * 100) / 100

/** The month a line or reference speaks of, "YYYY-MM", or ''. */
export function monthIn(text) {
  const m = String(text || '').toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4}|\d{2})\b/)
  if (!m) return ''
  const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])
  return `${year}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}`
}

/** The sales figure a commission line states, or null. */
export function salesIn(text) {
  const m = String(text || '').match(/sales[^$\d]{0,25}\$\s?([\d,]+(?:\.\d{1,2})?)/i)
  return m ? Number(m[1].replace(/,/g, '')) : null
}

const re = s => (s ? new RegExp(s, 'i') : null)

/** The commission row an invoice line belongs to, or null. */
export function rowFor(rows, invoice, line) {
  const contact = invoice.contact || ''
  const words = `${invoice.reference || ''} ${line.description || ''}`
  for (const row of rows) {
    if (row.ownSales || row.split) continue
    if (!re(row.contact).test(contact)) continue
    if (row.words && !re(row.words).test(words)) continue
    return row
  }
  return null
}

const live = inv => !['VOIDED', 'DELETED', 'DRAFT'].includes(String(inv.status || '').toUpperCase())

/**
 * The month's commission.
 *
 * @param invoices [{ id, number, contact, date, reference, status, lines: [{ description, amount, itemName }] }]
 * @param counted  Set of "invoiceId:lineIndex" already paid in an earlier month
 * @returns {{ sources, people, missing }}
 */
export function commissionsFor({ salesMonth, invoices, rules, counted = new Set(), moves = MOVES, ...extras }) {
  const { rows, people } = rules
  const sources = []
  for (const inv of invoices.filter(live)) {
    (inv.lines || []).forEach((line, i) => {
      const key = `${inv.id}:${i}`
      // Lateral Medical: the kits themselves, on invoices dated in the month.
      const own = rows.find(r => r.ownSales && re(r.contact).test(inv.contact || '') && re(r.items).test(line.itemName || line.description || ''))
      if (own) {
        if (String(inv.date || '').slice(0, 7) === salesMonth) {
          sources.push({ key, row: own.id, invoice: inv.number, sales: r2(Number(line.amount) || 0), tm: r2((Number(line.amount) || 0) * own.tmRate), month: salesMonth })
        }
        return
      }
      const row = rowFor(rows, inv, line)
      if (!row) return
      const month = monthIn(line.description) || monthIn(inv.reference)
      if (!month) return
      // A line for an earlier month is a late correction only if it was not
      // there when that earlier month's run was worked out — raised after the
      // previous run's date and by this run's. September's own commission
      // invoices are raised in October; they are September's, never October's
      // (Brent, 15 Nov 2026: October showed Signus sales of $372k, which was
      // September's $177,678 added to October's $195,303.60).
      const date = String(inv.date || '').slice(0, 10)
      const late = date > calcDateFor(monthPlus(salesMonth, -1)) && date <= calcDateFor(salesMonth)
      const adjustment = month < salesMonth && late && !counted.has(key)
      if (month !== salesMonth && !adjustment) return
      sources.push({
        key, row: row.id, invoice: inv.number, month, adjustment: adjustment || undefined,
        tm: r2(Number(line.amount) || 0), sales: salesIn(line.description)
      })
    })
  }

  const missing = rows.filter(r => r.expected && !sources.some(s => s.row === r.id && !s.adjustment) && people.some(p => p.rates.some(x => x.row === r.id && rateActive(x, salesMonth))))
    .map(r => r.label)
  return { sources, missing, ...peopleFor({ salesMonth, sources, rules, moves, counted, ...extras }) }
}

/** Boost rows on Device's invoice: the whole of the month's Boost, split by surgeon below. */
export const BOOST_ROWS = ['boost', 'boost_ultrafibres']

/**
 * Each person's commission from the month's sources: the Boost split by
 * surgeon (src/commissions/boost.js), the rates that apply to the month
 * (from / until), and the adjustments added on the run. Pure, and needs no
 * Xero — so uploading a report, assigning a line or adding an adjustment
 * works the run out again from what it already holds.
 */
export function peopleFor({ salesMonth, sources, rules, boost = null, assignments = {}, adjustments = [], paidAhead = [], moves = MOVES, counted = new Set() }) {
  const { rows, people } = rules
  const rowById = Object.fromEntries(rows.map(r => [r.id, r]))
  const rateOn = r => rateActive(r, salesMonth)
  const all = sources.filter(s => !s.split)
  const xeroBoost = all.filter(s => BOOST_ROWS.includes(s.row) && !s.adjustment)
  const cmfOn = people.some(p => p.rates.some(x => x.row === 'boost_cmf' && rateOn(x)))
  // A case a move already paid (MOVES in rules.js, with its Device billing
  // doc) is not paid again when it turns up on a later report.
  const ahead = [...paidAhead, ...moves.filter(m => m.doc && m.month < salesMonth).map(m => ({ billingDoc: m.doc, code: m.code || '', month: m.month, reason: m.why || 'paid by a move' }))]
  const split = splitBoost({
    salesMonth, report: boost, assignments, surgeons: rules.surgeons, cmfOn, paidAhead: ahead,
    deviceRate: Number(rowById.boost?.tmRate) || undefined,
    xero: { sales: r2(xeroBoost.reduce((t, x) => t + (x.sales || 0), 0)), tm: r2(xeroBoost.reduce((t, x) => t + x.tm, 0)) }
  })
  const used = all.map(x => ({ ...x }))
  // Boost that belongs to another row (MOVES in rules.js, from the other
  // session, 28 Dec 2026), applied here so a draft worked out again never
  // applies one twice. A move marked `onlyWithoutReport` is a case the
  // surgeon split covers, so it stands aside once the report is uploaded.
  const moved = []
  for (const m of moves.filter(x => x.month === salesMonth)) {
    const key = `move:${m.invoice}:${m.to}:${m.tm}`
    if (counted.has(key)) continue
    if (m.onlyWithoutReport && boost) continue
    if (m.from) {
      const src = used.find(x => x.row === m.from && x.invoice === m.invoice && !x.adjustment && x.tm >= m.tm)
      if (!src) continue
      src.tm = r2(src.tm - m.tm)
      if (src.sales != null) src.sales = r2(src.sales - m.sales)
    }
    used.push({ key, row: m.to, invoice: m.invoice, month: m.of || salesMonth, adjustment: m.of ? true : undefined, tm: m.tm, sales: m.sales })
    moved.push(key)
  }
  if (split.uploaded) {
    // The month's Boost from Xero is replaced by its split: spine stays on
    // the Boost row (Mat's spine base), ortho and CMF become rows of their own,
    // a line an earlier adjustment already paid goes to nobody.
    const boostSources = used.filter(s => BOOST_ROWS.includes(s.row) && !s.adjustment)
    for (const s of boostSources) used.splice(used.indexOf(s), 1)
    const invoices = [...new Set(boostSources.map(s => s.invoice))].join(', ')
    used.push({ key: 'split:spine', row: 'boost', invoice: invoices, month: salesMonth, tm: split.spine, sales: split.spineSales, split: true })
    if (split.ortho) used.push({ key: 'split:ortho', row: 'boost_ortho', invoice: invoices, month: salesMonth, tm: split.ortho, sales: split.orthoSales, split: true })
    if (split.cmf) used.push({ key: 'split:cmf', row: 'boost_cmf', invoice: invoices, month: salesMonth, tm: split.cmf, sales: split.cmfSales, split: true })
  }

  const out = people.map(person => {
    const lines = []
    const groups = new Map()
    for (const rate of person.rates.filter(rateOn)) {
      const found = used.filter(s => s.row === rate.row)
      const base = r2(found.reduce((sum, s) => sum + (rate.base === 'sales' ? (s.sales ?? 0) : s.tm), 0))
      const unknownSales = rate.base === 'sales' && found.some(s => s.sales == null)
      lines.push({
        row: rate.row, label: rowById[rate.row]?.label || rate.row, invoices: [...new Set(found.filter(s => !s.adjustment).map(s => s.invoice))],
        adjustments: found.filter(s => s.adjustment).map(s => `${s.invoice} (${s.month})`),
        sales: r2(found.reduce((sum, s) => sum + (s.sales ?? 0), 0)), tm: r2(found.reduce((sum, s) => sum + s.tm, 0)),
        base: rate.base, rate: rate.rate, payItem: rate.payItem, unknownSales: unknownSales || undefined,
        amount: r2(base * rate.rate)
      })
      // Worked out on each pay item's total base, as the workbooks do (spine:
      // 1.5% of TechnoMed's whole spine commission), so cents never drift.
      const g = `${rate.payItem}|${rate.rate}|${rate.base}`
      const prev = groups.get(g)
      groups.set(g, {
        payItem: rate.payItem, rate: rate.rate, baseKind: rate.base,
        base: r2((prev?.base || 0) + base),
        sections: [...(prev?.sections || []), { label: rowById[rate.row]?.label || rate.row, base }]
      })
    }
    // Adjustments added on the run (Brent, 28 Dec 2026): a TechnoMed
    // commission amount at a rate, into a pay item, with a reason and who.
    for (const a of adjustments.filter(x => x.email === person.email)) {
      const amount = r2((Number(a.tm) || 0) * (Number(a.rate) || 0))
      lines.push({ row: `adjustment:${a.id}`, label: `Adjustment — ${a.reason}`, adjustmentId: a.id, invoices: [], adjustments: [],
        sales: 0, tm: r2(Number(a.tm) || 0), base: 'tm', rate: Number(a.rate) || 0, payItem: a.payItem, amount,
        addedBy: a.byName || a.by, addedAt: a.at })
      const g = `${a.payItem}|${Number(a.rate) || 0}|tm`
      const prev = groups.get(g)
      groups.set(g, { payItem: a.payItem, rate: Number(a.rate) || 0, baseKind: 'tm', base: r2((prev?.base || 0) + (Number(a.tm) || 0)),
        sections: [...(prev?.sections || []), { label: `Adjustment — ${a.reason}`, base: r2(Number(a.tm) || 0) }] })
    }
    const byPayItem = {}
    for (const g of groups.values()) byPayItem[g.payItem] = r2((byPayItem[g.payItem] || 0) + r2(g.base * g.rate))
    const total = r2(Object.values(byPayItem).reduce((a, b) => a + b, 0))
    // What goes into Xero (Brent, 29 Nov 2026): per pay item the total the
    // rate applies to (sales, or TechnoMed's commission), the rate, and the
    // commission it makes — Xero multiplies the first by its own rate.
    const forXero = [...groups.values()]
      .map(g => ({ payItem: g.payItem, baseKind: g.baseKind, base: g.base, rate: g.rate, amount: r2(g.base * g.rate), sections: g.sections.filter(x => x.base) }))
      .filter(x => x.base || x.amount)
    return { email: person.email, name: person.name, lines, byPayItem, forXero, total }
  })

  // What stops approval: Boost that is not split by surgeon yet.
  const blockers = []
  if (xeroBoost.some(s => s.tm) && !split.uploaded) blockers.push('Upload Device\'s sales report so Boost can be split by surgeon.')
  if (split.unassigned.length) blockers.push(`${split.unassigned.length} Boost ${split.unassigned.length === 1 ? 'line has' : 'lines have'} no surgeon the portal knows — choose spine, CMF or orthopaedic for ${split.unassigned.length === 1 ? 'it' : 'each'}.`)
  return { people: out, boost: split, blockers, moved }
}
