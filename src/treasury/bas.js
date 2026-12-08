// ─── BAS and IAS, worked out from the Xero general ledger ────────────────────
// Pure functions shared by the server (which aggregates journals and decides)
// and the BAS screen (which shows the same numbers). Nothing here fetches or
// stores, and nothing here can lodge: lodging is done by a person, on the
// ATO's Online services for business or in Xero, from the worksheet this
// produces.
//
// Where the numbers come from: Xero's Journals endpoint, which is the general
// ledger line by line, each line with its account, tax type and tax amount.
// The server folds those lines into one bucket per month (`addJournal`) and
// keeps only the buckets, never the lines. A statement is then a sum of
// buckets (`statementsFor`). The ledger is append-only — editing or voiding an
// invoice writes a reversing journal dated like the original — so folding
// journals in as they arrive keeps every month right without ever re-reading
// it, and a change to a month already lodged shows up as a difference against
// what was lodged.
//
// Signs: Xero journal amounts are debit-positive. Sales are credits, so every
// sales figure here is the negated ledger amount; purchases are debits and are
// taken as they come. A credit note therefore reduces G1 or 1B by itself.
//
// Days are "YYYY-MM-DD" strings, months "YYYY-MM". Every figure in tests is
// invented.

export const BAS_DEFAULTS = {
  basis: 'auto',              // 'auto' (what Xero says) | 'accrual' | 'cash'
  paygwMonthly: true,         // a medium withholder: W1/W2 monthly on an IAS
  gstAccount: '820',
  paygwAccount: '825',
  superPayableAccount: '826',
  wagesPayableAccount: '804',
  wagesAccounts: ['477'],
  // Accounts where GST should never be claimed or charged. A tax amount on any
  // of them is flagged, because each of these has been a real error somewhere:
  // bank fees, interest, payroll tax, wages, super, income tax, dividends,
  // fines.
  noGstAccounts: ['404', '424', '437', '439', '477', '478', '505', '506', '980'],
  instalments: {}             // { 'YYYY-MM' (quarter start): { method, amount, rate } }
}

const REVENUE_TYPES = new Set(['REVENUE', 'SALES', 'OTHERINCOME'])
const EXPENSE_TYPES = new Set(['EXPENSE', 'DIRECTCOSTS', 'OVERHEADS', 'DEPRECIATN'])
const SALES_TAX = new Set(['OUTPUT', 'EXEMPTOUTPUT', 'EXEMPTEXPORT'])
const PURCHASE_TAX = new Set(['INPUT', 'CAPEXINPUT', 'EXEMPTEXPENSES', 'EXEMPTCAPITAL', 'GSTONIMPORTS', 'GSTONCAPIMPORTS'])
const CAPITAL_TAX = new Set(['CAPEXINPUT', 'EXEMPTCAPITAL', 'GSTONCAPIMPORTS'])
const OUT_OF_SCOPE = new Set(['BASEXCLUDED', 'NONE', ''])

export const FLAG_CAP = 40

const num = v => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const cents = n => Math.round(n * 100) / 100

/** ATO whole dollars: the cents are dropped, not rounded. */
export function whole(n) {
  return Math.trunc(cents(num(n)))
}

export function emptyBucket() {
  return {
    journals: 0,
    tax: {},              // 'sales:OUTPUT' → { net, tax, gross }
    revenueNet: 0,        // ex-GST income, for a PAYG instalment by rate
    w1: 0, w2: 0, w2Other: 0,
    gstAccount: 0,        // movement on the GST account from trading (credit +)
    gstSettled: 0,        // payments to / refunds from the ATO on it (debit +)
    paygwSettled: 0,
    superAccrued: 0, superPaid: 0,
    flags: []
  }
}

function flag(bucket, f) {
  if (bucket.flags.length < FLAG_CAP) bucket.flags.push(f)
  else bucket.flagsDropped = (bucket.flagsDropped || 0) + 1
}

function day(v) {
  if (!v) return null
  const ms = /\/Date\((-?\d+)/.exec(String(v))
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10)
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(String(v))
  return iso ? iso[1] : null
}
export { day as journalDay }

/**
 * Folds one Xero journal into a month's bucket. Mutates and returns it.
 *
 * Three kinds of journal are told apart by what they touch, not by Xero's
 * SourceType, whose payroll values have changed over the years:
 *   settlement — moves the GST, PAYGW or super account against the bank or a
 *                clearing account, with no income, expense or tax: paying the
 *                ATO, a super fund, or clearing a BAS. Not trading.
 *   payroll    — touches wages payable or PAYGW and a wages expense: a pay run.
 *   trading    — everything else.
 */
export function addJournal(bucket, journal, cfg = BAS_DEFAULTS) {
  const lines = Array.isArray(journal?.JournalLines) ? journal.JournalLines : []
  const touchesPL = lines.some(l => REVENUE_TYPES.has(l.AccountType) || EXPENSE_TYPES.has(l.AccountType))
  const hasTax = lines.some(l => num(l.TaxAmount) !== 0)
  const settlement = !touchesPL && !hasTax
  const codes = new Set(lines.map(l => String(l.AccountCode || '')))
  const payroll = !settlement
    && (codes.has(cfg.wagesPayableAccount) || codes.has(cfg.paygwAccount))
    && cfg.wagesAccounts.some(c => codes.has(c))
  const ref = {
    journal: journal?.JournalNumber ?? null, date: day(journal?.JournalDate),
    source: journal?.SourceType || null
  }
  bucket.journals++

  for (const l of lines) {
    const code = String(l.AccountCode || '')
    const type = l.AccountType || ''
    const net = num(l.NetAmount)
    const tax = num(l.TaxAmount)
    const gross = l.GrossAmount != null ? num(l.GrossAmount) : net + tax
    const tt = String(l.TaxType || '').toUpperCase()
    const isRevenue = REVENUE_TYPES.has(type)
    const isExpense = EXPENSE_TYPES.has(type)

    if (code === cfg.gstAccount) {
      if (settlement) bucket.gstSettled = cents(bucket.gstSettled + net)
      else bucket.gstAccount = cents(bucket.gstAccount - net)
      continue
    }
    if (code === cfg.paygwAccount) {
      if (settlement) bucket.paygwSettled = cents(bucket.paygwSettled + net)
      else if (payroll) bucket.w2 = cents(bucket.w2 - net)
      else {
        bucket.w2Other = cents(bucket.w2Other - net)
        flag(bucket, { ...ref, kind: 'paygw-other', account: code, amount: cents(-net) })
      }
      continue
    }
    if (code === cfg.superPayableAccount) {
      if (settlement) bucket.superPaid = cents(bucket.superPaid + net)
      else bucket.superAccrued = cents(bucket.superAccrued - net)
      continue
    }
    if (payroll && cfg.wagesAccounts.includes(code)) bucket.w1 = cents(bucket.w1 + net)
    if (isRevenue) bucket.revenueNet = cents(bucket.revenueNet - net)

    let side = null
    if (SALES_TAX.has(tt)) side = 'sales'
    else if (PURCHASE_TAX.has(tt)) side = 'purchases'
    else if (tt === 'INPUTTAXED') side = isRevenue ? 'sales' : 'purchases'
    else if (!OUT_OF_SCOPE.has(tt)) flag(bucket, { ...ref, kind: 'unknown-tax', account: code, taxType: tt.slice(0, 20), amount: cents(gross) })

    if (side) {
      const s = side === 'sales' ? -1 : 1
      const k = `${side}:${tt}`
      const t = bucket.tax[k] || (bucket.tax[k] = { net: 0, tax: 0, gross: 0 })
      t.net = cents(t.net + s * net)
      t.tax = cents(t.tax + s * tax)
      t.gross = cents(t.gross + s * gross)
    }

    if (isRevenue && !side && net !== 0) flag(bucket, { ...ref, kind: 'sales-excluded', account: code, amount: cents(-net) })
    if (isRevenue && side === 'purchases') flag(bucket, { ...ref, kind: 'purchase-code-on-income', account: code, taxType: tt, amount: cents(-gross) })
    if (isExpense && side === 'sales') flag(bucket, { ...ref, kind: 'sales-code-on-expense', account: code, taxType: tt, amount: cents(gross) })
    if (tax !== 0 && cfg.noGstAccounts.includes(code)) flag(bucket, { ...ref, kind: 'gst-on-no-gst-account', account: code, amount: cents(tax) })
  }
  return bucket
}

/** Several buckets added together. Flags are concatenated. */
export function mergeBuckets(list) {
  const out = emptyBucket()
  for (const b of list.filter(Boolean)) {
    out.journals += b.journals || 0
    for (const k of ['revenueNet', 'w1', 'w2', 'w2Other', 'gstAccount', 'gstSettled', 'paygwSettled', 'superAccrued', 'superPaid']) {
      out[k] = cents(out[k] + num(b[k]))
    }
    for (const [k, v] of Object.entries(b.tax || {})) {
      const t = out.tax[k] || (out.tax[k] = { net: 0, tax: 0, gross: 0 })
      t.net = cents(t.net + num(v.net)); t.tax = cents(t.tax + num(v.tax)); t.gross = cents(t.gross + num(v.gross))
    }
    out.flags.push(...(b.flags || []))
    out.flagsDropped = (out.flagsDropped || 0) + (b.flagsDropped || 0)
  }
  return out
}

/** The GST labels from a bucket, to the cent. */
export function gstFields(b) {
  const sum = (pred, field) => cents(Object.entries(b.tax || {}).filter(([k]) => pred(k)).reduce((s, [, v]) => s + num(v[field]), 0))
  const side = s => k => k.startsWith(`${s}:`)
  const is = (s, ...types) => k => types.some(t => k === `${s}:${t}`)
  return {
    G1: sum(side('sales'), 'gross'),
    G2: sum(is('sales', 'EXEMPTEXPORT'), 'gross'),
    G3: sum(is('sales', 'EXEMPTOUTPUT'), 'gross'),
    G4: sum(is('sales', 'INPUTTAXED'), 'gross'),
    G10: sum(k => k.startsWith('purchases:') && CAPITAL_TAX.has(k.split(':')[1]), 'gross'),
    G11: sum(k => k.startsWith('purchases:') && !CAPITAL_TAX.has(k.split(':')[1]), 'gross'),
    '1A': sum(side('sales'), 'tax'),
    '1B': sum(side('purchases'), 'tax')
  }
}

// ─── Periods ─────────────────────────────────────────────────────────────────

export function monthAdd(ym, n) {
  const [y, m] = ym.split('-').map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

export function lastDayOf(ym) {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/** The quarter a day or month falls in, as its first month: '2026-10'. */
export function quarterOf(dayOrMonth) {
  const [y, m] = dayOrMonth.split('-').map(Number)
  return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}`
}

/** The most recent quarter that has finished on `today`. */
export function lastFinishedQuarter(today) {
  return monthAdd(quarterOf(today), -3)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

/** "Oct–Dec 2026 · Q2 FY27" */
export function quarterLabel(q) {
  const [y, m] = q.split('-').map(Number)
  const fyEnd = m >= 7 ? y + 1 : y
  const fq = ((Math.floor((m - 1) / 3) + 2) % 4) + 1
  return `${MONTHS[m - 1]}–${MONTHS[m + 1]} ${y} · Q${fq} FY${String(fyEnd).slice(2)}`
}

/**
 * Due dates when you lodge yourself, and what a tax agent's lodgement program
 * would have given. Quarterly: 28 Oct, 28 Feb, 28 Apr, 28 Jul. Monthly: the
 * 21st of the next month. The ATO portal shows the account's actual due date
 * and that one wins — this is to plan cash, not to argue with it.
 */
export function dueDates(q) {
  const [y, m] = q.split('-').map(Number)
  const after = monthAdd(q, 3)
  const self = m === 10 ? `${y + 1}-02-28` : `${after}-28`
  const agent = { 7: `${y}-11-25`, 10: `${y + 1}-02-28`, 1: `${y}-05-26`, 4: `${y}-08-25` }[m]
  return { self, agent }
}

export function iasDue(ym) {
  return `${monthAdd(ym, 1)}-21`
}

// ─── The statements ──────────────────────────────────────────────────────────

function field(code, label, value, note) {
  return { code, label, value: whole(value), exact: cents(num(value)), ...(note ? { note } : {}) }
}

/**
 * Every statement a quarter needs, from monthly buckets.
 *
 *   gst:  { 'YYYY-MM': bucket } on the GST basis (cash or accrual)
 *   acc:  { 'YYYY-MM': bucket } accrual, for payroll — wages are reported
 *         when paid, and a pay run's journal is dated the day it is paid
 *
 * With monthly withholding the first two months are IAS and the third month's
 * W1/W2 go on the quarter's BAS with the GST. The PAYG instalment is what the
 * ATO sets (method 'amount') or a rate applied to the quarter's income
 * (method 'rate'); neither can be read from Xero.
 */
export function statementsFor({ quarter, gst = {}, acc = {}, settings = {} }) {
  const s = { ...BAS_DEFAULTS, ...settings }
  const months = [0, 1, 2].map(i => monthAdd(quarter, i))
  const out = []

  if (s.paygwMonthly) {
    for (const ym of months.slice(0, 2)) {
      const b = acc[ym] || emptyBucket()
      const w2 = whole(b.w2 + b.w2Other)
      out.push({
        id: `IAS-${ym}`, kind: 'IAS', title: `IAS ${monthLabel(ym)}`, from: `${ym}-01`, to: lastDayOf(ym), due: iasDue(ym),
        synced: Boolean(acc[ym]),
        fields: [
          field('W1', 'Total salary, wages and other payments', b.w1),
          field('W2', 'Amounts withheld from payments shown at W1', b.w2 + b.w2Other),
          field('4', 'PAYG tax withheld', b.w2 + b.w2Other)
        ],
        total: w2
      })
    }
  }

  const g = gstFields(mergeBuckets(months.map(m => gst[m])))
  const wMonths = s.paygwMonthly ? [months[2]] : months
  const wb = mergeBuckets(wMonths.map(m => acc[m]))
  const income = mergeBuckets(months.map(m => acc[m])).revenueNet
  const inst = { method: 'amount', amount: null, rate: null, ...(s.instalments?.[quarter] || {}) }
  let instalment = 0
  const instFields = []
  if (inst.method === 'rate' && num(inst.rate) > 0) {
    const t1 = whole(income)
    instalment = whole(t1 * num(inst.rate) / 100)
    instFields.push(field('T1', 'PAYG instalment income', income), { code: 'T2', label: 'Instalment rate', value: num(inst.rate), unit: '%' },
      field('T11', 'T1 × T2', instalment), field('5A', 'PAYG income tax instalment', instalment))
  } else if (inst.method === 'amount' && inst.amount != null && inst.amount !== '') {
    instalment = whole(inst.amount)
    instFields.push(field('5A', 'PAYG income tax instalment', instalment, 'The amount on the ATO\'s statement'))
  }

  const a1 = whole(g['1A'])
  const b1 = whole(g['1B'])
  const w2 = whole(wb.w2 + wb.w2Other)
  const a8 = a1 + w2 + instalment
  const b8 = b1
  const { self, agent } = dueDates(quarter)
  out.push({
    id: `BAS-${quarter}`, kind: 'BAS', title: `BAS ${quarterLabel(quarter)}`, from: `${quarter}-01`, to: lastDayOf(months[2]),
    due: self, agentDue: agent,
    synced: months.every(m => gst[m]) && months.every(m => acc[m]),
    fields: [
      field('G1', 'Total sales (including GST)', g.G1),
      ...(g.G2 ? [field('G2', 'Export sales', g.G2)] : []),
      ...(g.G3 ? [field('G3', 'Other GST-free sales', g.G3)] : []),
      ...(g.G4 ? [field('G4', 'Input taxed sales', g.G4)] : []),
      field('G10', 'Capital purchases (including GST)', g.G10, 'Full BAS only'),
      field('G11', 'Non-capital purchases (including GST)', g.G11, 'Full BAS only'),
      field('1A', 'GST on sales', g['1A']),
      field('1B', 'GST on purchases', g['1B']),
      field('W1', `Total salary, wages and other payments${s.paygwMonthly ? ` (${monthLabel(months[2])})` : ''}`, wb.w1),
      field('W2', 'Amounts withheld from payments shown at W1', wb.w2 + wb.w2Other),
      ...instFields,
      { code: '8A', label: 'Amount owed to the ATO (1A + W2 + 5A)', value: a8 },
      { code: '8B', label: 'Amount the ATO owes you (1B)', value: b8 },
      { code: '9', label: a8 >= b8 ? 'Payable to the ATO' : 'Refund from the ATO', value: Math.abs(a8 - b8) }
    ],
    total: a8 - b8,
    instalment: { ...inst, applied: instalment, set: instFields.length > 0 },
    income: cents(income)
  })
  return out
}

/**
 * What needs looking at before lodging. Each check is a sentence a person can
 * act on, not a code. Severity: 'stop' (the figure is wrong as it stands),
 * 'check' (probably fine, confirm it), 'info'.
 */
export function checksFor({ quarter, gst = {}, acc = {}, settings = {}, statements, drafts = null, lodged = [], basis }) {
  const s = { ...BAS_DEFAULTS, ...settings }
  const months = [0, 1, 2].map(i => monthAdd(quarter, i))
  const checks = []
  const add = (severity, text, items) => checks.push({ severity, text, ...(items?.length ? { items } : {}) })

  const missing = months.filter(m => !gst[m] || !acc[m])
  if (missing.length) add('stop', `Xero has not been read for ${missing.map(monthLabel).join(', ')} yet. Tap "Read Xero" until it says it is up to date.`)

  const gb = mergeBuckets(months.map(m => gst[m]))
  const ab = mergeBuckets(months.map(m => acc[m]))
  const g = gstFields(gb)

  const byKind = kind => ab.flags.filter(f => f.kind === kind).concat(basis === 'cash' ? gb.flags.filter(f => f.kind === kind) : [])
  const seen = new Set()
  const uniq = list => list.filter(f => { const k = `${f.kind}|${f.journal}|${f.account}|${f.amount}`; if (seen.has(k)) return false; seen.add(k); return true })

  const excluded = uniq(byKind('sales-excluded'))
  if (excluded.length) add('check', `${excluded.length} income line${excluded.length === 1 ? ' is' : 's are'} coded BAS Excluded, so ${excluded.length === 1 ? 'it is' : 'they are'} not in G1. Right for things like insurance recoveries; wrong for sales.`, excluded)
  const noGst = uniq(byKind('gst-on-no-gst-account'))
  if (noGst.length) add('stop', `GST has been charged or claimed on an account that never carries GST (bank fees, interest, wages, super, income tax, dividends, fines). Fix the tax code in Xero.`, noGst)
  const wrongSide = uniq([...byKind('purchase-code-on-income'), ...byKind('sales-code-on-expense')])
  if (wrongSide.length) add('stop', 'A sales tax code is on an expense, or a purchases code is on income. The GST lands on the wrong label.', wrongSide)
  const unknown = uniq(byKind('unknown-tax'))
  if (unknown.length) add('check', 'A custom tax rate is in use. It is left off the BAS until it is mapped — check what it is in Xero.', unknown)
  const paygwOther = uniq(byKind('paygw-other'))
  if (paygwOther.length) add('check', 'PAYG withholding was moved by something other than a pay run (a manual journal or a bill). It is included in W2; confirm it belongs there.', paygwOther)

  // The GST account should move by exactly 1A − 1B from trading. Anything else
  // is a manual journal straight to it, which no tax code puts on the BAS.
  if (basis !== 'cash') {
    const diff = cents(ab.gstAccount - (g['1A'] - g['1B']))
    if (Math.abs(diff) >= 1) add('check', `The GST account moved ${diff > 0 ? 'up' : 'down'} by $${Math.abs(diff).toFixed(2)} more than the tax codes explain — usually a manual journal posted straight to it. Find it in the GST account in Xero before lodging.`)
  }

  if (ab.superAccrued - ab.superPaid >= 1) {
    add('check', `Super of $${cents(ab.superAccrued).toLocaleString('en-AU')} was accrued this quarter and $${cents(ab.superPaid).toLocaleString('en-AU')} paid. Under Payday Super each payday's super is due within 7 days — check nothing is outstanding.`)
  }

  for (const st of statements.filter(x => x.kind === 'IAS' || x.kind === 'BAS')) {
    const w1 = st.fields.find(f => f.code === 'W1')?.value || 0
    const w2 = st.fields.find(f => f.code === 'W2')?.value || 0
    if (w1 > 0 && w2 === 0) add('check', `${st.title}: wages were paid but nothing withheld.`)
    if (w2 > w1 * 0.5 && w1 > 0) add('check', `${st.title}: more than half of wages withheld — check a pay run has not been posted twice.`)
  }

  const bas = statements.find(x => x.kind === 'BAS')
  if (bas && !bas.instalment.set) add('stop', 'The PAYG instalment is not set. Enter the amount from the ATO\'s statement (or your instalment rate) below.')
  if (!s.paygwMonthly && ab.w2 > 25000 * 3) add('info', 'PAYG withheld is at the level where the ATO usually moves you to monthly — check your withholder status.')

  if (drafts && drafts.count > 0) add('check', `${drafts.count} draft or awaiting-approval invoice${drafts.count === 1 ? '' : 's'} dated in this quarter ${drafts.count === 1 ? 'is' : 'are'} not on the BAS until approved ($${cents(drafts.total).toLocaleString('en-AU')} incl. GST).`)

  for (const st of statements) {
    const l = lodged.find(x => x.id === st.id)
    if (!l) continue
    const now = Object.fromEntries(st.fields.map(f => [f.code, f.value]))
    const changed = Object.entries(l.figures || {}).filter(([k, v]) => now[k] != null && now[k] !== v)
    if (changed.length) {
      add('stop', `${st.title} has changed in Xero since it was lodged: ${changed.map(([k, v]) => `${k} ${v.toLocaleString('en-AU')} → ${now[k].toLocaleString('en-AU')}`).join(', ')}. Revise it on the portal, or correct it on a later BAS if the ATO's rules allow.`)
    }
  }

  add('info', 'Not checked here: that every bank account is reconciled to the end of the quarter. Do that in Xero first — an unreconciled line is a missing sale or purchase.')
  return checks
}

export const FLAG_TEXT = {
  'sales-excluded': 'Income coded BAS Excluded',
  'gst-on-no-gst-account': 'GST on an account that never carries it',
  'purchase-code-on-income': 'Purchases tax code on income',
  'sales-code-on-expense': 'Sales tax code on an expense',
  'unknown-tax': 'Custom tax rate',
  'paygw-other': 'PAYGW moved outside a pay run'
}

/** The figures of a statement, by label code, for recording a lodgement. */
export function figuresOf(st) {
  return Object.fromEntries(st.fields.filter(f => typeof f.value === 'number').map(f => [f.code, f.value]))
}
