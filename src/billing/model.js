// ─── Case billing, priced from the usages (Brent, 10 Dec 2026) ───────────────
// "For the case billing for a usage, you have every price already listed in
// the price lists so you should be able to know every individual usage price
// from every single usage."
//
// Pure: the server (api/_billingRoute.js) and the tests share it. Every line
// that went to a distributor on a saved usage record (its current items, so an
// amendment counts) is matched by code to that distributor's list in the price
// book the portal keeps (api/_priceStore.js):
//   - the code as the list writes it, or put right from the list
//     (withListedCode, src/usagePriceCheck.js);
//   - the hospital's list (KT: the RHH list at the RHH, the private list
//     everywhere else) and, where a list carries one code more than once, the
//     row whose Price setting is that hospital's ("Public (RHH)" / "Private
//     (PL)"; "All" or blank fits both);
//   - unit price × quantity.
// A line with no price is flagged with the reason, never guessed: not listed,
// on another list, only another hospital's price, blank / "-" / $0 / "no
// charge", two prices for one setting, or priced by loan v consignment
// (the price is the same either way — if the list says otherwise, it is said).
//
// Our commission is shown only where the commission rules give TechnoMed's own
// rate for that kind of line clearly (src/commissions/rules.js `tmRate`) — an
// estimate, rate × list price. Elsewhere it is left out, never invented.
//
// INTERNAL ONLY: prices. Served to Brent alone; never in an email.

import { DISTRIBUTOR_LISTS, codeKey, indexPriceBook, withListedCode } from '../usagePriceCheck.js'
import { siteCode } from '../clinicalPlan/inventory.js'

export const BILLING_DISTRIBUTORS = {
  signus: 'Signus',
  e4: 'E4 Surgical',
  globus: 'Globus Medical',
  device: 'Device Technologies',
  device_boost: 'Device (Boost)',
  kt: 'KT Medical',
  dtbv: 'DTBV'
}
export const distributorName = k => BILLING_DISTRIBUTORS[k] || k || 'No distributor'

export const LIST_LABELS = {
  signus: 'Signus', e4: 'E4 Surgical', globus: 'Globus Medical', 'kt-rhh': 'KT Medical (RHH)', 'kt-private': 'KT Medical (Private)', device: 'Device Technologies'
}
const HOSPITAL_NAMES = { RHH: 'RHH', CLV: 'Calvary', STJ: 'St John’s', STL: 'St Luke’s' }
export const hospitalName = h => HOSPITAL_NAMES[h] || h || 'Hospital unknown'

const round2 = n => Math.round(n * 100) / 100

/** The hospital's code (RHH, CLV …) from whatever the record says. */
export const hospitalOf = record => siteCode(record?.hospital) || ''

/** RHH is the public hospital; every other site is private. Unknown → ''. */
export const priceClass = hospital => (hospital === 'RHH' ? 'RHH' : hospital ? 'private' : '')

/** What a list row's Price setting says it is for. */
export function settingClass(setting) {
  const s = String(setting || '').toLowerCase()
  if (/\brhh\b|royal hobart|public/.test(s)) return 'RHH'
  if (/calvary|\bclv\b|lenah|private|st\.? ?john|st\.? ?luke/.test(s)) return 'private'
  return 'all'
}

/** The lists a distributor's lines are priced from at this hospital. */
export function listsFor(dist, hospital) {
  const d = dist === 'device_boost' ? 'device' : dist
  if (d === 'kt') return hospital === 'RHH' ? ['kt-rhh'] : hospital ? ['kt-private'] : []
  return DISTRIBUTOR_LISTS[d] || []
}

const NO_CHARGE = /no charge|n\/c\b|free of charge|not charged/i
// A $0 the list explains: the item comes in another's price (a standalone
// cage's screws — Dakota, BMD ALIF). Priced at $0, not flagged.
const INCLUDED = /included (?:in|with)|in the price of/i
// Known without the list saying so (Brent, 10 Dec 2026: "the screws for ALIF
// are not billed"): E4 bills these screws at $0 with their standalone cage —
// Dakota self-drilling (71-DV) and BMD lumbar (BMDSLT).
const CAGE_SCREWS = [
  { code: /^71DV/, why: 'Included in the Dakota interbody price — E4 bills the screw at $0' },
  { code: /^BMDSLT/, why: 'Included in the BMD ALIF standalone cage price — E4 bills the screw at $0' },
  // Lonestar bone screws: KT's private list has no charge for them ("-"); the
  // RHH list charges them, and there the list's own price is used.
  { code: /^833[4589]\d\d$/, why: 'Included in the Lonestar interbody price — no charge on KT\'s private list' },
  // Lonestar cover plate (83-7110 / 83-7120): no price on KT's private list.
  // Worked back from KT's own monthly reports (Brent, 13 Dec 2026): every
  // Calvary Lonestar case Feb 2025 – Apr 2026 was billed at exactly the cage
  // price times the cages, so the cover plate is charged nothing privately. The RHH list's
  // price still applies at the RHH.
  { code: /^837[12]\d\d$/, why: 'Included in the Lonestar interbody price — KT bills private cases at the cage price alone', anyList: true },
  // Pillar SA (Brent, 11 Dec 2026): its bone screws are "-" on KT's private
  // list ("no charge on the private list (integrated cage screw)" on the RHH
  // tab), and its cover plate has no price or rebate code on either list.
  { code: /^495[015]\d\d$/, why: 'Included in the Pillar SA cage price — no charge on KT\'s private list' },
  { code: /^4900\d\d$/, why: 'Included in the Pillar SA cage price — the cover plate has no price or rebate code', anyList: true },
]

// No charge, whether or not a list carries them (Brent, 11 Dec 2026: "Fathom
// clip is no charge") — priced at $0, never flagged.
const FREE_ITEMS = [
  { dist: 'device', code: /^SEAMR21020\d\d$/, words: /fathom.*clip/i, why: 'No charge — single-use Fathom alignment clip' },
]

/**
 * One usage line, priced.
 * @returns {{ status: 'priced'|'unpriced', reason?, why?, unit?, amount?, list?, ... }}
 */
export function priceLine(item, book, index = indexPriceBook(book), { hospital = '' } = {}) {
  const dist = item?.distributorKey || ''
  const qtyRaw = Number(item?.quantity)
  const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 0
  const base = {
    distributorKey: dist,
    code: String(item?.referenceCode || '').trim(),
    description: [item?.productName, item?.description].filter(Boolean).join(' — ') || '',
    size: item?.size || '',
    qty
  }
  const unpriced = (reason, why, more = {}) => ({ ...base, ...more, status: 'unpriced', reason, why })

  const d = dist === 'device_boost' ? 'device' : dist
  if (!DISTRIBUTOR_LISTS[d]) return unpriced('no-list', `${distributorName(dist)} has no price list in the portal`)
  if (!book) return unpriced('no-book', 'The price lists have not been read into the portal')
  const fixed = withListedCode(item, book, index, { hospital })
  const code = String(fixed.referenceCode || '').trim()
  const fixedFrom = codeKey(code) !== codeKey(item.referenceCode) ? String(item.referenceCode || '') : (item.codeAsRead || '')
  const lineBase = { code, ...(fixedFrom ? { codeAsRead: fixedFrom } : {}) }
  if (!codeKey(code)) return unpriced('no-code', 'No product code on the line', lineBase)
  const free = FREE_ITEMS.find(f => f.dist === d && (f.code.test(codeKey(code)) || f.words.test(base.description)))
  if (free) return { ...base, ...lineBase, status: 'priced', unit: 0, amount: 0, noCharge: true, why: free.why }

  const lists = listsFor(dist, hospital).filter(l => (book.lists?.[l] || []).length)
  if (!lists.length) {
    if (d === 'kt' && !hospital) return unpriced('no-hospital', 'Hospital unknown — KT prices differ at the RHH and private hospitals', lineBase)
    return unpriced('no-list', `${distributorName(dist)} has no price list in the portal${d === 'kt' ? ` for ${hospitalName(hospital)}` : ''}`, lineBase)
  }
  const hits = index.get(codeKey(code)) || []
  const ours = hits.filter(h => lists.includes(h.list))
  if (!ours.length) {
    const sameDist = hits.find(h => (DISTRIBUTOR_LISTS[d] || []).includes(h.list))
    const inCage = sameDist && CAGE_SCREWS.find(c => c.anyList && c.code.test(codeKey(code)))
    if (inCage) return { ...base, ...lineBase, status: 'priced', unit: 0, amount: 0, included: true, why: inCage.why }
    if (sameDist) return unpriced('other-hospital', `Only on ${LIST_LABELS[sameDist.list]} — no ${priceClass(hospital) === 'RHH' ? 'RHH' : 'private hospital'} price`, lineBase)
    if (hits.length) return unpriced('other-distributor', `This code is on ${LIST_LABELS[hits[0].list] || hits[0].list}'s list, not ${distributorName(dist)}'s`, lineBase)
    // A Reform straight rod not on the list costs what a prelordosed one does
    // (Brent, 11 Dec 2026).
    if (d === 'e4' && /^55S[TC]/.test(codeKey(code))) {
      const bent = lists.flatMap(l => book.lists[l] || []).find(r => /^55LT/.test(codeKey(r.code)) && r.price > 0)
      if (bent && qty) return { ...base, ...lineBase, list: 'e4', listLabel: LIST_LABELS.e4 || 'E4 Surgical', status: 'priced', unit: bent.price, amount: round2(bent.price * qty), why: 'Not on the list — priced as a prelordosed Reform rod' }
    }
    return unpriced('not-listed', `Not on ${distributorName(dist)}'s price list`, lineBase)
  }

  const cls = priceClass(hospital)
  const fits = ours.filter(h => cls && settingClass(h.row.setting) === cls)
  const general = ours.filter(h => settingClass(h.row.setting) === 'all')
  // DTBV bills the RHH the same as a private hospital (Brent, 10 Dec 2026: Ben
  // Reynolds's DTBV sales reports Mar–Nov 2026 bill RHH cases at the PL price),
  // so a "Private (PL)" price stands at the RHH too.
  const dtbvAtRhh = !fits.length && !general.length && d === 'dtbv' && cls === 'RHH'
    ? ours.filter(h => settingClass(h.row.setting) === 'private') : []
  const chosen = fits.length ? fits : general.length ? general : dtbvAtRhh
  if (!chosen.length) {
    const only = settingClass(ours[0].row.setting) === 'RHH' ? 'an RHH' : 'a private hospital'
    return unpriced(cls ? 'other-hospital' : 'no-hospital', cls ? `The list has only ${only} price for this code` : 'Hospital unknown — the list prices this code by hospital', lineBase)
  }
  const first = chosen[0]
  const listed = {
    ...lineBase,
    list: first.list,
    listLabel: LIST_LABELS[first.list] || first.list,
    setting: first.row.setting || '',
    range: first.row.range || '',
    ...(first.row.description ? { listDescription: first.row.description } : {})
  }
  const prices = [...new Set(chosen.map(h => h.row.price).filter(p => p != null))]
  if (prices.length > 1) {
    const supplies = new Set(chosen.map(h => String(h.row.supply || '').toLowerCase().trim()))
    if (supplies.size > 1) return unpriced('by-supply', 'The list prices this code differently for loan and consignment — the price should not change; check the list', listed)
    return unpriced('two-prices', `The list has ${prices.length} prices for this code at ${hospitalName(hospital)}`, listed)
  }
  const unit = prices.length ? prices[0] : null
  const screw = (unit === 0 || unit === null) && CAGE_SCREWS.find(c => chosen.some(h => c.code.test(codeKey(h.row.code))))
  if (screw) return { ...base, ...listed, status: 'priced', unit: 0, amount: 0, included: true, why: screw.why }
  if (!prices.length) return unpriced('no-price', 'No price on the list (blank or "-")', listed)
  if (unit === 0 && chosen.some(h => INCLUDED.test(h.row.notes || ''))) {
    return { ...base, ...listed, status: 'priced', unit: 0, amount: 0, included: true, why: chosen.find(h => INCLUDED.test(h.row.notes || '')).row.notes }
  }
  // "Charged at RHH; no charge on the private list" is a charge here, not none.
  if (chosen.some(h => NO_CHARGE.test(`${h.row.notes} ${h.row.setting}`.replace(/no charge on the \w+ list/gi, '')))) return unpriced('no-charge', 'The list says no charge', { ...listed, unit })
  if (unit === 0) return unpriced('zero', '$0 on the list', { ...listed, unit })
  if (!qty) return unpriced('no-qty', 'No quantity on the line', { ...listed, unit })
  return { ...base, ...listed, status: 'priced', unit, amount: round2(unit * qty) }
}

// ─── Our commission, where the rules say it clearly ──────────────────────────
const ruleRow = (rows, id) => (rows || []).find(r => r.id === id && Number.isFinite(Number(r.tmRate)))
const isJpw = s => /peters|willke|\bjpw\b/i.test(String(s || ''))

/** TechnoMed's own rate for this line, or null when the rules do not say it plainly. */
export function commissionRateFor(line, { surgeon = '', rows = [] } = {}) {
  const words = `${line.description || ''} ${line.listDescription || ''} ${line.range || ''}`
  const byWords = id => {
    const r = ruleRow(rows, id)
    return r && r.words && new RegExp(r.words, 'i').test(words) ? r : null
  }
  let row = null
  switch (line.distributorKey) {
    case 'signus': row = ruleRow(rows, 'signus'); break
    case 'e4': row = ruleRow(rows, 'e4'); break
    case 'globus': row = ruleRow(rows, 'nuvasive'); break
    case 'device': row = byWords('device_mariner') || byWords('device_shoreline') || byWords('boost_ultrafibres') || byWords('boost'); break
    case 'device_boost': row = byWords('boost_ultrafibres') || ruleRow(rows, 'boost'); break
    // KT's implants are only clear for cross links and connectors; its
    // "Clinical Support" line is not a rate on sales.
    case 'kt': row = byWords('kt_crosslinks'); break
    // DTBV is 20% for all surgeons but 10% for JPW "our implants" — two rates, so not said for JPW.
    case 'dtbv': row = isJpw(surgeon) ? null : ruleRow(rows, 'kt_dtbv_all'); break
    default: row = null
  }
  return row ? { rate: Number(row.tmRate), rule: row.label || row.id } : null
}

/** The distributors a record really sent the usage to (not tests). */
export function sentKeys(record) {
  return new Set((record?.emailsSent || []).filter(e => e && e.ok && !e.test && !e.testOnly).map(e => e.key).filter(Boolean))
}

/** A line that goes to a distributor at all (as groupByDistributor decides). */
const goesOut = it => it && !it.excluded && !(it.manualReview && it.resolved !== true) && it.distributorKey && BILLING_DISTRIBUTORS[it.distributorKey]

const sum = (list, f) => round2(list.reduce((t, x) => t + (Number(f(x)) || 0), 0))

/** One usage record, priced line by line. */
export function priceCase(record, book, { index = indexPriceBook(book), rows = [] } = {}) {
  const hospital = hospitalOf(record)
  const sent = sentKeys(record)
  const out = (record.items || []).filter(goesOut)
  const lines = []
  let notSent = 0
  for (const it of out) {
    if (!sent.has(it.distributorKey)) { notSent++; continue }
    const line = priceLine(it, book, index, { hospital })
    if (line.status === 'priced') {
      const c = commissionRateFor(line, { surgeon: record.surgeonSurname, rows })
      if (c) Object.assign(line, { commissionRate: c.rate, commission: round2(line.amount * c.rate), commissionRule: c.rule })
    }
    lines.push(line)
  }
  const keys = [...new Set(lines.map(l => l.distributorKey))]
  const byDistributor = keys.map(key => {
    const ls = lines.filter(l => l.distributorKey === key)
    const priced = ls.filter(l => l.status === 'priced')
    const withC = priced.filter(l => l.commission != null)
    return {
      key, name: distributorName(key), amount: sum(priced, l => l.amount), lines: ls.length, priced: priced.length,
      commission: withC.length ? sum(withC, l => l.commission) : null, commissionLines: withC.length
    }
  })
  const priced = lines.filter(l => l.status === 'priced')
  const withC = priced.filter(l => l.commission != null)
  const systems = [...new Set(lines.map(l => l.range).filter(Boolean))]
  return {
    id: record.id,
    date: record.date || '',
    patient: record.patientSurname || '',
    surgeon: record.surgeonSurname || '',
    hospital,
    hospitalName: hospitalName(hospital),
    procedure: record.procedure || '',
    systems,
    amended: Array.isArray(record.amendments) && record.amendments.length > 0,
    lines,
    byDistributor,
    total: sum(priced, l => l.amount),
    used: lines.length,
    priced: priced.length,
    unpriced: lines.length - priced.length,
    notSent,
    commission: withC.length ? sum(withC, l => l.commission) : null,
    commissionLines: withC.length
  }
}

function tally(cases, keyOf, nameOf) {
  const m = new Map()
  for (const c of cases) {
    for (const [key, part] of keyOf(c)) {
      const t = m.get(key) || { key, name: nameOf(key), amount: 0, cases: 0, lines: 0, priced: 0, commission: 0, commissionLines: 0 }
      t.amount = round2(t.amount + part.amount)
      t.cases += 1
      t.lines += part.lines
      t.priced += part.priced
      t.commission = round2(t.commission + (part.commission || 0))
      t.commissionLines += part.commissionLines || 0
      m.set(key, t)
    }
  }
  return [...m.values()].map(t => ({ ...t, commission: t.commissionLines ? t.commission : null })).sort((a, b) => b.amount - a.amount)
}

/** A month of usage records, priced, with totals by distributor and by hospital. */
export function monthBilling(records, book, { month, rows = [] } = {}) {
  const index = indexPriceBook(book)
  const cases = (records || [])
    .filter(r => r && !r.removed && String(r.date || '').startsWith(month))
    .map(r => priceCase(r, book, { index, rows }))
    .sort((a, b) => (a.date === b.date ? a.patient.localeCompare(b.patient) : a.date.localeCompare(b.date)))
  const byDistributor = tally(cases, c => c.byDistributor.map(d => [d.key, d]), distributorName)
  const byHospital = tally(cases, c => [[c.hospital || '?', { amount: c.total, lines: c.used, priced: c.priced, commission: c.commission, commissionLines: c.commissionLines }]], h => hospitalName(h === '?' ? '' : h))
  const withC = cases.filter(c => c.commission != null)
  return {
    month,
    cases,
    byDistributor,
    byHospital,
    totals: {
      amount: sum(cases, c => c.total),
      cases: cases.length,
      lines: cases.reduce((t, c) => t + c.used, 0),
      priced: cases.reduce((t, c) => t + c.priced, 0),
      unpriced: cases.reduce((t, c) => t + c.unpriced, 0),
      notSent: cases.reduce((t, c) => t + c.notSent, 0),
      commission: withC.length ? sum(withC, c => c.commission) : null,
      commissionLines: cases.reduce((t, c) => t + c.commissionLines, 0)
    },
    priceBook: book?.meta ? { file: book.meta.file || '', readAt: book.meta.readAt || '' } : null
  }
}

/** Dollars, two places. */
export const money = n => (n == null ? '—' : `$${Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

/** Rows for the spreadsheet: one per line, every case's line in full. */
export function spreadsheetRows(month) {
  const cases = month?.cases || []
  const caseRows = []
  const lineRows = []
  for (const c of cases) {
    for (const d of c.byDistributor) {
      caseRows.push({
        Date: c.date, Patient: c.patient, Surgeon: c.surgeon, Hospital: c.hospitalName, Procedure: c.procedure,
        Systems: c.systems.join(', '), Distributor: d.name, Amount: d.amount, 'Lines priced': `${d.priced} of ${d.lines}`,
        'Our commission (est.)': d.commission == null ? '' : d.commission
      })
    }
    if (!c.byDistributor.length) {
      caseRows.push({ Date: c.date, Patient: c.patient, Surgeon: c.surgeon, Hospital: c.hospitalName, Procedure: c.procedure, Systems: '', Distributor: c.notSent ? 'Not sent yet' : '', Amount: 0, 'Lines priced': '0 of 0', 'Our commission (est.)': '' })
    }
    for (const l of c.lines) {
      lineRows.push({
        Date: c.date, Patient: c.patient, Hospital: c.hospitalName, Distributor: distributorName(l.distributorKey),
        Code: l.code, 'Code as read': l.codeAsRead || '', Description: l.description, Size: l.size, Qty: l.qty,
        'Unit price': l.unit == null ? '' : l.unit, Amount: l.amount == null ? '' : l.amount,
        'Price list': l.listLabel || '', 'Price setting': l.setting || '',
        'Not priced because': l.status === 'priced' ? '' : l.why
      })
    }
  }
  return { caseRows, lineRows }
}
