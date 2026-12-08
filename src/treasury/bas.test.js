import { describe, it, expect } from 'vitest'
import {
  BAS_DEFAULTS, emptyBucket, addJournal, mergeBuckets, gstFields, statementsFor, checksFor,
  whole, quarterOf, lastFinishedQuarter, quarterLabel, dueDates, iasDue, monthAdd, lastDayOf
} from './bas.js'

// ─── BAS from the ledger ─────────────────────────────────────────────────────
// Every figure below is invented. The journals are shaped like Xero's
// Journals endpoint: debit-positive, a GST line on the GST account.

const line = (AccountCode, AccountType, NetAmount, TaxAmount = 0, TaxType = 'BASEXCLUDED') =>
  ({ AccountCode, AccountType, NetAmount, TaxAmount, GrossAmount: NetAmount + TaxAmount, TaxType })
let n = 1
const j = (date, lines, SourceType = 'ACCREC') => ({ JournalNumber: n++, JournalDate: `${date}T00:00:00`, SourceType, JournalLines: lines })

const sale = (date, exGst) => j(date, [
  line('610', 'CURRENT', exGst * 1.1),
  line('200', 'REVENUE', -exGst, -exGst * 0.1, 'OUTPUT'),
  line('820', 'CURRLIAB', -exGst * 0.1)
])
const freeSale = (date, amount) => j(date, [line('610', 'CURRENT', amount), line('225', 'REVENUE', -amount, 0, 'EXEMPTOUTPUT')])
const bill = (date, exGst, code = '453', tt = 'INPUT') => j(date, [
  line('800', 'CURRLIAB', -exGst * 1.1),
  line(code, code.startsWith('7') ? 'FIXED' : 'EXPENSE', exGst, exGst * 0.1, tt),
  line('820', 'CURRLIAB', exGst * 0.1)
], 'ACCPAY')
const payRun = (date, gross, tax, sup) => j(date, [
  line('477', 'EXPENSE', gross), line('478', 'EXPENSE', sup),
  line('804', 'CURRLIAB', -(gross - tax)), line('825', 'CURRLIAB', -tax), line('826', 'CURRLIAB', -sup)
], 'PAYSLIP')
const payAto = (date, code, amount) => j(date, [line(code, 'CURRLIAB', amount), line('601', 'BANK', -amount)], 'CASHPAID')

function fold(journals) {
  const months = {}
  for (const x of journals) {
    const m = x.JournalDate.slice(0, 7)
    addJournal(months[m] || (months[m] = emptyBucket()), x, BAS_DEFAULTS)
  }
  return months
}

describe('periods', () => {
  it('names quarters by their first month and the financial year', () => {
    expect(quarterOf('2026-11-15')).toBe('2026-10')
    expect(lastFinishedQuarter('2026-12-08')).toBe('2026-07')
    expect(lastFinishedQuarter('2027-01-02')).toBe('2026-10')
    expect(quarterLabel('2026-10')).toBe('Oct–Dec 2026 · Q2 FY27')
    expect(quarterLabel('2026-07')).toBe('Jul–Sep 2026 · Q1 FY27')
    expect(quarterLabel('2027-01')).toBe('Jan–Mar 2027 · Q3 FY27')
    expect(monthAdd('2026-11', 3)).toBe('2027-02')
    expect(lastDayOf('2028-02')).toBe('2028-02-29')
  })

  it('knows the self-lodged and agent due dates', () => {
    expect(dueDates('2026-07')).toEqual({ self: '2026-10-28', agent: '2026-11-25' })
    expect(dueDates('2026-10')).toEqual({ self: '2027-02-28', agent: '2027-02-28' })
    expect(dueDates('2027-01')).toEqual({ self: '2027-04-28', agent: '2027-05-26' })
    expect(dueDates('2027-04')).toEqual({ self: '2027-07-28', agent: '2027-08-25' })
    expect(iasDue('2026-12')).toBe('2027-01-21')
  })

  it('drops cents rather than rounding them', () => {
    expect(whole(1234.99)).toBe(1234)
    expect(whole(-10.5)).toBe(-10)
  })
})

describe('folding journals', () => {
  it('puts sales and purchases on the right labels, to the cent', () => {
    const m = fold([sale('2026-10-03', 1000), freeSale('2026-10-04', 300), bill('2026-10-05', 200), bill('2026-10-06', 2000, '720', 'CAPEXINPUT')])
    const g = gstFields(m['2026-10'])
    expect(g.G1).toBe(1400)
    expect(g.G3).toBe(300)
    expect(g['1A']).toBe(100)
    expect(g['1B']).toBe(220)
    expect(g.G10).toBe(2200)
    expect(g.G11).toBe(220)
  })

  it('lets a credit note take a sale back off', () => {
    const credit = j('2026-10-09', [line('610', 'CURRENT', -110), line('200', 'REVENUE', 100, 10, 'OUTPUT'), line('820', 'CURRLIAB', 10)], 'ACCRECCREDIT')
    const g = gstFields(fold([sale('2026-10-03', 1000), credit])['2026-10'])
    expect(g.G1).toBe(990)
    expect(g['1A']).toBe(90)
  })

  it('reads W1 and W2 from pay runs, and keeps ATO payments out of them', () => {
    const b = fold([payRun('2026-10-15', 5000, 1200, 600), payAto('2026-10-21', '825', 1100), payAto('2026-10-28', '826', 600)])['2026-10']
    expect(b.w1).toBe(5000)
    expect(b.w2).toBe(1200)
    expect(b.paygwSettled).toBe(1100)
    expect(b.superAccrued).toBe(600)
    expect(b.superPaid).toBe(600)
  })

  it('does not count a GST payment to the ATO as trading', () => {
    const b = fold([sale('2026-10-03', 1000), payAto('2026-10-28', '820', 5000)])['2026-10']
    expect(b.gstAccount).toBe(100)
    expect(b.gstSettled).toBe(5000)
  })

  it('flags GST on an account that never carries it', () => {
    const b = fold([bill('2026-10-05', 50, '404')])['2026-10']
    expect(b.flags.map(f => f.kind)).toContain('gst-on-no-gst-account')
  })

  it('flags income left off the BAS', () => {
    const excluded = j('2026-10-07', [line('610', 'CURRENT', 400), line('261', 'OTHERINCOME', -400, 0, 'BASEXCLUDED')])
    const b = fold([excluded])['2026-10']
    expect(b.flags[0]).toMatchObject({ kind: 'sales-excluded', account: '261', amount: 400 })
  })

  it('caps the flags it keeps', () => {
    const b = fold(Array.from({ length: 60 }, (_, i) => bill('2026-10-05', 10 + i, '404')))['2026-10']
    expect(b.flags.length).toBe(40)
    expect(b.flagsDropped).toBe(20)
  })
})

describe('the statements', () => {
  const journals = [
    sale('2026-10-03', 10000), sale('2026-11-03', 20000), sale('2026-12-03', 30000.55),
    bill('2026-10-05', 1000), bill('2026-12-05', 2000),
    payRun('2026-10-15', 5000, 1200, 600), payRun('2026-11-15', 5000, 1200, 600), payRun('2026-12-15', 8000, 2500, 960)
  ]
  const months = fold(journals)
  const settings = { instalments: { '2026-10': { method: 'amount', amount: 7000 } } }

  it('gives two IAS and a BAS for a monthly withholder', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings })
    expect(st.map(s => s.id)).toEqual(['IAS-2026-10', 'IAS-2026-11', 'BAS-2026-10'])
    expect(st[0].total).toBe(1200)
    expect(st[0].due).toBe('2026-11-21')
    const bas = Object.fromEntries(st[2].fields.map(f => [f.code, f.value]))
    expect(bas.G1).toBe(66000)
    expect(bas['1A']).toBe(6000)
    expect(bas['1B']).toBe(300)
    expect(bas.W1).toBe(8000)
    expect(bas.W2).toBe(2500)
    expect(bas['5A']).toBe(7000)
    expect(bas['8A']).toBe(6000 + 2500 + 7000)
    expect(bas['9']).toBe(6000 + 2500 + 7000 - 300)
    expect(st[2].total).toBe(15200)
  })

  it('puts all three months of withholding on the BAS for a quarterly withholder', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings: { ...settings, paygwMonthly: false } })
    expect(st).toHaveLength(1)
    expect(st[0].fields.find(f => f.code === 'W2').value).toBe(4900)
  })

  it('works an instalment out from a rate', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings: { instalments: { '2026-10': { method: 'rate', rate: 10 } } } })
    const bas = st.at(-1)
    expect(bas.fields.find(f => f.code === 'T1').value).toBe(60000)
    expect(bas.fields.find(f => f.code === '5A').value).toBe(6000)
  })

  it('says what to fix first', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings: {} })
    const checks = checksFor({ quarter: '2026-10', gst: months, acc: months, settings: {}, statements: st, basis: 'accrual' })
    expect(checks.some(c => c.severity === 'stop' && /instalment is not set/.test(c.text))).toBe(true)
    expect(checks.some(c => /GST account moved/.test(c.text))).toBe(false)
  })

  it('notices a month that has not been read', () => {
    const partial = { '2026-10': months['2026-10'] }
    const st = statementsFor({ quarter: '2026-10', gst: partial, acc: partial, settings })
    expect(st.at(-1).synced).toBe(false)
    const checks = checksFor({ quarter: '2026-10', gst: partial, acc: partial, settings, statements: st, basis: 'accrual' })
    expect(checks[0]).toMatchObject({ severity: 'stop' })
    expect(checks[0].text).toMatch(/Nov 2026, Dec 2026/)
  })

  it('notices a manual journal straight to the GST account', () => {
    const manual = j('2026-11-30', [line('820', 'CURRLIAB', 500), line('453', 'EXPENSE', -500)], 'MANJOURNAL')
    const m = fold([...journals, manual])
    const st = statementsFor({ quarter: '2026-10', gst: m, acc: m, settings })
    const checks = checksFor({ quarter: '2026-10', gst: m, acc: m, settings, statements: st, basis: 'accrual' })
    expect(checks.some(c => /GST account moved down by \$500\.00/.test(c.text))).toBe(true)
  })

  it('notices Xero changing after a statement was lodged', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings })
    const lodged = [{ id: 'BAS-2026-10', figures: { G1: 60000, '1A': 6000 } }]
    const checks = checksFor({ quarter: '2026-10', gst: months, acc: months, settings, statements: st, lodged, basis: 'accrual' })
    expect(checks.find(c => /changed in Xero since it was lodged/.test(c.text)).text).toMatch(/G1 60,000 → 66,000/)
  })

  it('mentions drafts that are not on the BAS', () => {
    const st = statementsFor({ quarter: '2026-10', gst: months, acc: months, settings })
    const checks = checksFor({ quarter: '2026-10', gst: months, acc: months, settings, statements: st, drafts: { count: 2, total: 330 }, basis: 'accrual' })
    expect(checks.some(c => /2 draft or awaiting-approval invoices/.test(c.text))).toBe(true)
  })

  it('merges buckets without losing flags', () => {
    const a = fold([bill('2026-10-05', 50, '404')])['2026-10']
    const merged = mergeBuckets([a, a])
    expect(merged.flags).toHaveLength(2)
    expect(merged.tax['purchases:INPUT'].tax).toBe(10)
  })
})
