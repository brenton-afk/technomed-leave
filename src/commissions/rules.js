// ─── Commission rules (Brent, 15 Nov 2026) ────────────────────────────────────
// Seeded from the monthly workbooks in Dropbox (/Admin/Accounts/Finances/
// Commissions — Mat, Jeremy and Toni, September 2026 "rates as per August 2026
// table"). Brent edits the rates in the portal; these are only the defaults.
//
// A ROW is one source of commission: which Xero invoice lines it is (by the
// contact and the line's words), TechnoMed's own rate (shown, not used), and
// what a person's rate is applied to — `tm`, TechnoMed's commission (the
// invoice line's amount), or `sales`, the sales figure the line states.
// Rows are tried in order, so the specific come before the general.
// `expected` rows are invoiced every month; one with nothing is said.

import { DEFAULT_SURGEONS } from './boost.js'

export const ROWS = [
  { id: 'signus', expected: true, label: 'Signus Australia', contact: 'signus australia', tmRate: 0.30 },
  { id: 'device_mariner', expected: true, label: 'Device Technologies Implants (Mariner, Northstar, Reef TO)', contact: 'device technologies', words: 'mariner|northstar|reef', tmRate: 0.25 },
  { id: 'device_shoreline', expected: true, label: 'Device Technologies Implants (Shoreline, Icotec)', contact: 'device technologies', words: 'shoreline|icotec', tmRate: 0.225 },
  { id: 'boost_ultrafibres', label: 'Boost Ultrafibres', contact: 'device technologies', words: 'ultra ?fib', tmRate: 0.12 },
  { id: 'boost', expected: true, label: 'Boost Allograft (Spine)', contact: 'device technologies', words: 'boost', tmRate: 0.12 },
  // Not invoice lines: the Boost above, split by surgeon from Device's sales
  // report (src/commissions/boost.js, Brent 28 Dec 2026). `split` keeps them
  // from matching an invoice line themselves.
  { id: 'boost_ortho', split: true, label: 'Boost Allograft (Orthopaedic surgeons)', contact: '^$', tmRate: 0.12 },
  { id: 'boost_cmf', split: true, label: 'Boost Allograft (CMF surgeons)', contact: '^$', tmRate: 0.12 },
  { id: 'nuvasive', expected: true, label: 'Nuvasive', contact: 'globus|nuvasive', tmRate: 0.27 },
  { id: 'e4', expected: true, label: 'E4 Surgical', contact: 'e4 surgical', tmRate: 0.30 },
  { id: 'evomed_capital', label: 'Evomed Capital', contact: 'evomed', words: 'capital', tmRate: 0.07 },
  { id: 'evomed', expected: true, label: 'Evomed', contact: 'evomed', tmRate: 0.154 },
  { id: 'kt_dtbv_jpw', label: 'KT Medical (DTBV Sales) JPW Our implants', contact: 'kt medical', words: 'dtbv.*jpw|jpw.*dtbv', tmRate: 0.10 },
  { id: 'kt_dtbv_all', expected: true, label: 'KT Medical (DTBV Sales) All Surgeons', contact: 'kt medical', words: 'dtbv', tmRate: 0.20 },
  { id: 'kt_crosslinks', label: 'KT Medical Implants (Cross Links/Connectors)', contact: 'kt medical', words: 'cross ?link|connector', tmRate: 0.25 },
  { id: 'kt_support', expected: true, label: 'KT Medical (Clinical Support)', contact: 'kt medical', tmRate: 0.25 },
  // KLS Martin commission invoices (agreement from 1 Feb 2027; ad hoc case
  // support in January — Brent, 28 Dec 2026). TechnoMed's own rate is 7.5% on
  // Dr Garg's business and 30% on the rest; Mat is paid 35% of either.
  { id: 'kls', label: 'KLS Martin', contact: 'kls martin', tmRate: 0.30 },
  { id: 'novus', expected: true, label: 'Novus Surgical (Xperience)', contact: 'novus', tmRate: 0.20 },
  { id: 'jj_capital', label: 'Johnson and Johnson (Capital)', contact: 'depuy|johnson', words: 'capital|power tool|consumable', tmRate: 0.10 },
  { id: 'matortho', label: 'Mat Ortho (RECERF)', contact: 'mat ?ortho', tmRate: 0.20 },
  // Not a commission invoice: TechnoMed's own sales of these Lateral Medical
  // products to Calvary Lenah Valley, on invoices dated in the sales month.
  { id: 'lateral', expected: true, label: 'Lateral Medical', contact: 'calvary lenah valley', items: 'jackson spinal kit|shoulder stabilisation kit|beach chair', tmRate: 0.20, ownSales: true }
]

// Ultrafibres is Boost too: split by surgeon with it (ortho to Jeremy, spine to
// Mat — Brent, 28 Dec 2026).
const SPINE = ['signus', 'device_mariner', 'device_shoreline', 'boost', 'boost_ultrafibres', 'nuvasive', 'e4', 'kt_support', 'kt_crosslinks', 'kt_dtbv_all', 'kt_dtbv_jpw']

// Mat's rates under his 2027 contract (from 1 Jan 2027; Brent, 28 Dec 2026),
// dated by sales month (`from` / `until`, read by rateActive in boost.js), so
// December 2026 is paid at the 2026 rates and January 2027 at the new ones:
//   spine 1.5% of TechnoMed's commission to 31 Dec 2026, then the Transition
//   Support Payment 3.25% of the same for 2027 sales (2028 1.25% and 2029 0.5%
//   are provisional — add them once confirmed in writing);
//   Evomed (Stryker) ends with December 2026 sales;
//   KLS Martin 35% of TechnoMed's KLS commission from January 2027;
//   Boost for CMF surgeons 30% from 2027, Novus 15% and Lateral 1% of sales.
// Worked out by hand on the run until the invoices can say: the 45% KLS
// step-up past $88,500 a year, bipolar forceps (35% of margin), Novus new
// business (50%), Lateral new business (2% of sales) and headlights (25%),
// and the 2026 Stryker bonus.
export const MAT_RATES_2027 = [
  ...SPINE.map(row => ({ row, rate: 0.015, base: 'tm', payItem: 'Commissions Spine', until: '2026-12-31' })),
  ...SPINE.map(row => ({ row, rate: 0.0325, base: 'tm', payItem: 'Transition Support Payment', from: '2027-01-01', until: '2027-12-31' })),
  { row: 'evomed', rate: 0.10, base: 'sales', payItem: 'Commissions Evomed', until: '2026-12-31' },
  { row: 'evomed_capital', rate: 0.03, base: 'sales', payItem: 'Commissions Evomed', until: '2026-12-31' },
  { row: 'kls', rate: 0.35, base: 'tm', payItem: 'KLS Commission', from: '2027-01-01' },
  { row: 'novus', rate: 0.15, base: 'tm', payItem: 'Commission Novus Surgical' },
  { row: 'lateral', rate: 0.01, base: 'sales', payItem: 'Commissions Lateral Medical' },
  // Boost for CMF surgeons, 30% of TechnoMed's, from 1 Jan 2027; before
  // that CMF Boost stays in spine (Brent, 28 Dec 2026).
  { row: 'boost_cmf', rate: 0.30, base: 'tm', payItem: 'Commissions Boost CMF', from: '2027-01-01' }
]

/** Each person: which rows pay them, at what rate, on what, into which Xero pay item. */
export const PEOPLE = [
  {
    email: 'mat@technomed.com.au', name: 'Mat Usher', folder: 'Mat Commissions', file: 'Mat Commissions',
    rates: MAT_RATES_2027
  },
  {
    email: 'jeremy@technomed.com.au', name: 'Jeremy Sharpen', folder: 'Jeremy Commissions', file: 'Jeremy Commissions',
    // J&J trauma (and its target) is not here: that agency is ending
    // (Brent, 15 Nov 2026).
    rates: [
      { row: 'jj_capital', rate: 0.30, base: 'tm', payItem: 'Commissions J&J Capital' },
      // Boost for orthopaedic surgeons, Ultrafibres included, split from
      // Device's report (Brent, 28 Dec 2026). Set `until` to end it.
      { row: 'boost_ortho', rate: 0.20, base: 'tm', payItem: 'Commissions Boost Ortho', until: '' },
      { row: 'matortho', rate: 0.30, base: 'tm', payItem: 'Commissions Mat Ortho' }
    ]
  },
  {
    email: 'toni@technomed.com.au', name: 'Toni Hoppitt', folder: 'Toni Commissions', file: 'Toni Commissions',
    rates: [{ row: 'novus', rate: 0.15, base: 'tm', payItem: 'Commission Novus Surgical' }]
  }
]

/**
 * Boost used in orthopaedic cases (Brent, 28 Dec 2026). Device invoices all
 * Boost on one line, so it reads as spine; these say which part is Jeremy's.
 * Each is counted in the one sales month named, so it is paid once.
 *   `from`  the row it comes off — only where that row's invoice is in the
 *           month; without `from` nobody else's commission changes.
 *   `of`    the month the sale was in, when it is paid late.
 * No patient names here: the Device billing document identifies the case.
 */
export const MOVES = [
  // Both go to Jeremy's Boost Ortho (20%) since the surgeon split (Brent,
  // 28 Dec 2026). `doc` is the Device billing doc: a later report line with
  // it is not paid again.
  // RHH 20 Aug 2026, Device billing doc 93965466. Mat is not charged for it.
  { month: '2026-11', invoice: 'INV-2019', of: '2026-08', to: 'boost_ortho', sales: 3800, tm: 456, doc: '93965466', code: 'ABT-AB-DT402', why: 'Boost, orthopaedic, RHH 20 Aug 2026' },
  // Calvary 25 Nov 2026, Device billing doc 94043060: off Mat's spine, to
  // Jeremy. On Device's November report (Jamieson, orthopaedic), so once the
  // report is uploaded the surgeon split moves it and this stands aside.
  { month: '2026-11', invoice: 'INV-2077', from: 'boost', to: 'boost_ortho', sales: 2750, tm: 330, onlyWithoutReport: true }
]

/** Plain rules — the shape stored in Redis and edited on the screen. */
export const DEFAULT_RULES = { version: 1, rows: ROWS, people: PEOPLE, surgeons: DEFAULT_SURGEONS, boostSplit: true, applied: ['mat-2027'] }

/**
 * Rules saved before the Boost split (28 Dec 2026), brought up to it: the two
 * split rows, Ultrafibres into Mat's spine, Jeremy's Ultrafibres 10% replaced
 * by Boost Ortho at 20%, Mat's CMF Boost from 2027, and the surgeon list.
 * Everything Brent edited is kept. Pure; a no-op on rules already upgraded.
 */
export function upgradeRules(rules) {
  return withMat2027(upgradeBoostSplit(rules))
}

/**
 * Saved rules brought up to Mat's 2027 contract once: his rates become
 * MAT_RATES_2027 and the KLS Martin row is added. Other people's rates are
 * left as Brent saved them. Pure; the same object when already done.
 */
export function withMat2027(rules) {
  if (!rules || (rules.applied || []).includes('mat-2027')) return rules
  const rows = rules.rows.some(r => r.id === 'kls') ? rules.rows : (() => {
    const next = [...rules.rows]
    const at = next.findIndex(r => r.id === 'novus')
    next.splice(at < 0 ? next.length : at, 0, ROWS.find(r => r.id === 'kls'))
    return next
  })()
  const people = rules.people.map(p => p.email === 'mat@technomed.com.au' ? { ...p, rates: MAT_RATES_2027 } : p)
  return { ...rules, rows, people, applied: [...(rules.applied || []), 'mat-2027'] }
}

function upgradeBoostSplit(rules) {
  if (!rules || rules.boostSplit) return rules
  const rows = [...rules.rows]
  for (const id of ['boost_ortho', 'boost_cmf']) {
    if (!rows.some(r => r.id === id)) rows.splice(rows.findIndex(r => r.id === 'boost') + 1, 0, ROWS.find(r => r.id === id))
  }
  const people = rules.people.map(p => {
    const def = PEOPLE.find(d => d.email === p.email)
    let rates = [...p.rates]
    if (p.email === 'jeremy@technomed.com.au') {
      rates = rates.filter(r => r.row !== 'boost_ultrafibres')
      if (!rates.some(r => r.row === 'boost_ortho')) rates.push(def.rates.find(r => r.row === 'boost_ortho'))
    }
    if (p.email === 'mat@technomed.com.au') {
      const spine = rates.find(r => r.row === 'boost')
      if (spine && !rates.some(r => r.row === 'boost_ultrafibres')) rates.splice(rates.indexOf(spine) + 1, 0, { ...spine, row: 'boost_ultrafibres' })
      if (!rates.some(r => r.row === 'boost_cmf')) rates.push(def.rates.find(r => r.row === 'boost_cmf'))
    }
    return { ...p, rates }
  })
  return { ...rules, rows, people, surgeons: rules.surgeons || DEFAULT_SURGEONS, boostSplit: true }
}
