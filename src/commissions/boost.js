// ─── Boost commission by surgeon (Brent, 28 Dec 2026) ────────────────────────
// Device's commission invoice in Xero has one Boost line for the month and no
// surgeon, so the whole of it used to go into Mat's spine commission. Device's
// monthly report (Technomed Agent.xlsx) has a line per case with the surgeon;
// its ABT- lines are Boost. Each line's TechnoMed commission is its sales at
// Device's Boost rate, and the surgeon's specialty decides whose it is:
//   ortho → Jeremy (Commissions Boost Ortho), never Mat;
//   CMF   → Mat (Commissions Boost CMF) from 1 Jan 2027, before that spine;
//   spine → stays in Mat's spine commission.
// A line with no surgeon, or one the list does not know, is never guessed: it
// waits for Brent to assign it, and the month cannot be approved until then.
// The split is taken out of the Xero Boost figure, so it always adds up to it;
// the report's own total is shown beside Xero's.
// Pure. No patient names: a report line keeps only what the split needs.

const r2 = n => Math.round(n * 100) / 100

export const SPECIALTIES = ['spine', 'cmf', 'ortho']
export const SPECIALTY_LABEL = { spine: 'Spine', cmf: 'CMF', ortho: 'Orthopaedic' }

/** The surgeons Boost is split by, each with the other ways a report writes them. Edited on the screen. */
export const DEFAULT_SURGEONS = [
  { name: 'Peters-Willke', specialty: 'spine', aliases: ['JPW', 'Peters-Wilke', 'Peters Willke', 'Peters Wilke', 'Willke', 'Wilke'] },
  { name: 'Thani', specialty: 'spine', aliases: ['Thanni'] },
  { name: 'Ibbett', specialty: 'spine', aliases: ['Ibbet', 'Ibett'] },
  { name: 'Dubey', specialty: 'spine', aliases: ['Dubay'] },
  { name: 'Fowler', specialty: 'spine', aliases: [] },
  { name: 'Gupta', specialty: 'spine', aliases: ['Ankush'] },
  { name: 'Atallah', specialty: 'spine', aliases: ['Attalah', 'Atalah'] },
  { name: 'Hannan', specialty: 'spine', aliases: [] },
  { name: 'Carter', specialty: 'cmf', aliases: [] },
  { name: 'Garg', specialty: 'cmf', aliases: [] },
  { name: 'Sillifant', specialty: 'cmf', aliases: ['Silifent', 'Sillifent', 'Silifant'] },
  { name: 'Varidel', specialty: 'cmf', aliases: [] },
  { name: 'Ong', specialty: 'cmf', aliases: [] },
  { name: 'Jamieson', specialty: 'ortho', aliases: ['Jameson'] },
  { name: 'Wilkinson', specialty: 'ortho', aliases: [] },
  { name: 'Harvie', specialty: 'ortho', aliases: [] },
  { name: 'Sadiq', specialty: 'ortho', aliases: [] },
  { name: 'Mackie', specialty: 'ortho', aliases: [] },
  { name: 'Eionoder', specialty: 'ortho', aliases: [] },
  { name: 'Hutchinson', specialty: 'ortho', aliases: [] },
  { name: 'Pritchard', specialty: 'ortho', aliases: [] }
]

/** Device's Boost commission to TechnoMed. */
export const DEVICE_BOOST_RATE = 0.12

const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'professor', 'a/prof', 'assoc', 'a', 'dr.', 'mr.'])
const key = s => String(s || '').toLowerCase().replace(/[^a-z-]/g, '')

/** A report's surgeon, as words: titles off, "MR JENS PETERS-WILKE" → ['jens', 'peters-wilke']. */
export function surgeonWords(raw) {
  return String(raw || '').toLowerCase().split(/[\s,]+/).map(w => w.replace(/[^a-z/-]/g, '')).filter(w => w && !TITLES.has(w))
}

/**
 * The surgeon a report line names, from the list, or null. A name or alias
 * must be the whole name, its last word, or one of its words exactly —
 * spelling variations are aliases, never guessed.
 */
export function surgeonFor(raw, surgeons = DEFAULT_SURGEONS) {
  const words = surgeonWords(raw)
  if (!words.length) return null
  const whole = key(words.join(' '))
  const found = []
  for (const s of surgeons) {
    const names = [s.name, ...(s.aliases || [])].map(n => key(n)).filter(Boolean)
    if (names.some(n => n === whole || words.map(key).includes(n))) found.push(s)
  }
  // Two surgeons matching one name is a guess, so it is neither.
  return found.length === 1 ? found[0] : null
}

/** A line's key: stable across re-reading the same report. */
export const lineKey = l => `${l.billingDoc}|${l.code}|${l.row}`

/** Only what the split needs from a sales report line — never the patient. */
export function boostLinesFrom(reportLines) {
  return (reportLines || [])
    .filter(l => /^ABT-/i.test(String(l.code || '').trim()))
    .map(l => ({
      row: l.row, billingDoc: String(l.invoice || ''), billingDate: l.invoiceDate || '', procedureDate: l.procedureDate || '',
      hospital: l.hospital || '', surgeon: String(l.surgeon || '').trim(), code: String(l.code || '').trim(),
      product: String(l.product || '').slice(0, 80), qty: Number(l.qty) || 0, sales: r2(Number(l.sales) || 0)
    }))
}

/** Whether a rate entry applies to a sales month ("YYYY-MM"); from / until are YYYY-MM-DD, either may be blank. */
export function rateActive(rate, salesMonth) {
  const first = `${salesMonth}-01`
  const last = `${salesMonth}-31`
  if (rate?.from && rate.from > last) return false
  if (rate?.until && rate.until < first) return false
  return true
}

/**
 * The month's Boost, split by surgeon.
 *
 * @param salesMonth "YYYY-MM"
 * @param report     { lines } from boostLinesFrom, or null when none was uploaded
 * @param assignments { [lineKey]: specialty } chosen by Brent for unknown lines
 * @param surgeons   the editable list
 * @param cmfOn      whether Mat's CMF Boost rate applies this month
 * @param paidAhead  [{ billingDoc, code?, month, reason }] lines already paid by an earlier adjustment
 * @param xero       { sales, tm } the Boost line(s) on Device's invoice this month
 */
export function splitBoost({ salesMonth, report, assignments = {}, surgeons = DEFAULT_SURGEONS, cmfOn = false, paidAhead = [], xero = { sales: 0, tm: 0 }, deviceRate = DEVICE_BOOST_RATE }) {
  if (!report) {
    return { uploaded: false, lines: [], spine: 0, ortho: 0, cmf: 0, excluded: 0, unassigned: [], otherMonth: 0, report: { sales: 0, tm: 0 }, xero, difference: null }
  }
  const lines = []
  let otherMonth = 0
  for (const l of report.lines || []) {
    if (l.billingDate && l.billingDate.slice(0, 7) !== salesMonth) { otherMonth++; continue }
    const k = lineKey(l)
    const known = surgeonFor(l.surgeon, surgeons)
    const assigned = SPECIALTIES.includes(assignments[k]) ? assignments[k] : null
    const specialty = assigned || known?.specialty || null
    const paid = paidAhead.find(p => p.billingDoc && String(p.billingDoc) === String(l.billingDoc) && (!p.code || String(p.code).toUpperCase() === l.code.toUpperCase()))
    const tm = r2(l.sales * deviceRate)
    let to = 'spine'
    if (paid) to = 'paid'
    else if (!specialty) to = 'unassigned'
    else if (specialty === 'ortho') to = 'ortho'
    else if (specialty === 'cmf' && cmfOn) to = 'cmf'
    lines.push({ key: k, billingDoc: l.billingDoc, billingDate: l.billingDate, procedureDate: l.procedureDate, hospital: l.hospital,
      surgeon: l.surgeon, surgeonName: known?.name || '', specialty, assigned: Boolean(assigned), code: l.code, product: l.product,
      qty: l.qty, sales: l.sales, tm, to, paidIn: paid ? { month: paid.month, reason: paid.reason } : undefined })
  }
  const sum = (to, f = 'tm') => r2(lines.filter(l => l.to === to).reduce((s, l) => s + l[f], 0))
  const reportSales = r2(lines.reduce((s, l) => s + l.sales, 0))
  const reportTm = r2(lines.reduce((s, l) => s + l.tm, 0))
  const ortho = sum('ortho')
  const cmf = sum('cmf')
  const excluded = sum('paid')
  // Spine is what is left of Xero's figure, so the split adds up to the invoice.
  const spine = r2((Number(xero.tm) || 0) - ortho - cmf - excluded)
  return {
    uploaded: true, lines, otherMonth,
    spine, ortho, cmf, excluded,
    orthoSales: sum('ortho', 'sales'), cmfSales: sum('cmf', 'sales'), spineSales: r2((Number(xero.sales) || 0) - sum('ortho', 'sales') - sum('cmf', 'sales') - sum('paid', 'sales')),
    unassigned: lines.filter(l => l.to === 'unassigned').map(l => l.key),
    report: { sales: reportSales, tm: reportTm },
    xero: { sales: r2(Number(xero.sales) || 0), tm: r2(Number(xero.tm) || 0) },
    difference: { sales: r2(reportSales - (Number(xero.sales) || 0)), tm: r2(reportTm - (Number(xero.tm) || 0)) }
  }
}
