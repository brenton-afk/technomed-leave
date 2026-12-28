// The 2027 contracts (Brent, 28 Dec 2026): $450 call-outs and TOIL at two for
// one from each contract's start, Mat's overtime, and Mat's commission rates by
// sales month.
import { describe, it, expect } from 'vitest'
import { splitCallOuts, callOutFrom } from './callOuts.js'
import { toilOverflow, toilRateOn, undoToilOverflow, toilSplit, contractFor } from './timesheetRules.js'
import { payItemsFor } from './payOptions.js'
import { MAT_RATES_2027, DEFAULT_RULES, rateApplies } from './commissions/rules.js'
import { commissionsFor } from './commissions/calc.js'
import { withRuleUpdates } from '../api/_commissions.js'
import { categoriesForStaff } from '../api/_payItems.js'

const days = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 11, 28 + i))
  return d.toISOString().slice(0, 10)
})

describe('call-outs at $450 from each contract start', () => {
  it('starts on 1 Jan for Mat and 8 Jan for Ben and Aimee; April keeps $250', () => {
    expect(callOutFrom('mat@technomed.com.au')).toBe('2027-01-01')
    expect(callOutFrom('ben@technomed.com.au')).toBe('2027-01-08')
    expect(callOutFrom('aimee@technomed.com.au')).toBe('2027-01-08')
    expect(callOutFrom('april@technomed.com.au')).toBe(null)
  })

  it('moves only the days from the start onto the call-out line', () => {
    const entries = { ordinary: { '2027-01-04': 7.6 }, call_in: { '2026-12-30': 1, '2027-01-08': 2, '2027-01-09': 1 } }
    const out = splitCallOuts(entries, { from: '2027-01-08' })
    expect(out.entries.call_in).toEqual({ '2026-12-30': 1 })
    expect(out.entries.call_out).toEqual({ '2027-01-08': 2, '2027-01-09': 1 })
    expect(out.entries.ordinary).toEqual(entries.ordinary)
  })

  it('leaves them at $250 and says which days when Xero has no call-out rate', () => {
    const out = splitCallOuts({ call_in: { '2027-01-02': 1 } }, { from: '2027-01-01', hasCallOut: false })
    expect(out.entries.call_in).toEqual({ '2027-01-02': 1 })
    expect(out.missing).toEqual([{ day: '2027-01-02', count: 1 }])
  })

  it('offers the call-out pay item, hidden, only to people with a start date', () => {
    const rates = [
      { EarningsRateID: 'a', Name: 'Ordinary Hours', TypeOfUnits: 'Hours' },
      { EarningsRateID: 'b', Name: 'Call in', TypeOfUnits: 'Call ins' },
      { EarningsRateID: 'c', Name: 'Call-out ($450)', TypeOfUnits: 'Call-outs', RatePerUnit: 450 }
    ]
    const mat = categoriesForStaff(rates, 'mat@technomed.com.au')
    const out = mat.find(c => c.key === 'call_out')
    expect(out).toMatchObject({ earningsRateID: 'c', hidden: true, from: '2027-01-01' })
    expect(mat.find(c => c.key === 'call_in').earningsRateID).toBe('b')
    expect(categoriesForStaff(rates, 'april@technomed.com.au').some(c => c.key === 'call_out')).toBe(false)
  })
})

describe('Mat has overtime from his 2027 contract', () => {
  it('offers double time', () => {
    expect(payItemsFor('mat@technomed.com.au')).toContain('overtime_double')
  })
})

describe('TOIL banks two for one from the contract start', () => {
  const categories = [{ key: 'ordinary', kind: 'ordinary' }, { key: 'toil_accrued', kind: 'toil' }]
  const contract = contractFor('ben@technomed.com.au')

  it('is 1 before 8 Jan and 2 from it for Ben', () => {
    expect(toilRateOn(contract, '2027-01-07')).toBe(1)
    expect(toilRateOn(contract, '2027-01-08')).toBe(2)
  })

  it('banks 2h for each hour over the fortnight on a day from the start, and undoes cleanly', () => {
    const entries = { ordinary: Object.fromEntries(days.filter((_, i) => i % 7 < 5).map(d => [d, 8])) } // 80h
    const out = toilOverflow({ entries, categories, days, contract })
    expect(out.excess).toBe(4)
    // Taken from the last working day, 8 Jan — after Ben's start.
    expect(out.entries.toil_accrued).toEqual({ '2027-01-08': 8 })
    expect(out.banked).toBe(8)
    expect(undoToilOverflow(out.entries, out.moved, categories)).toEqual(entries)
    expect(toilSplit({ entries: out.entries, moved: out.moved, categories, days, contract }).banked).toBe(8)
  })

  it('stays one for one before the start, and for overtime claimed at double time', () => {
    const entries = { ordinary: { '2026-12-28': 80 } }
    expect(toilOverflow({ entries, categories, days, contract }).entries.toil_accrued).toEqual({ '2026-12-28': 4 })
    const cats = [...categories, { key: 'overtime_double', kind: 'overtime' }]
    const late = { ordinary: { '2027-01-08': 80 } }
    expect(toilOverflow({ entries: late, categories: cats, days, contract, into: 'overtime_double' }).entries.overtime_double).toEqual({ '2027-01-08': 4 })
  })
})

describe("Mat's commission by sales month", () => {
  const rules = { ...DEFAULT_RULES }
  const inv = (contact, text, amount, date) => ({ id: contact + date, number: 'INV', contact, date, status: 'AUTHORISED', lines: [{ description: text, amount }] })

  it('pays December 2026 at the old rates and January 2027 at the new ones', () => {
    const dec = commissionsFor({ salesMonth: '2026-12', rules, invoices: [inv('Signus Australia', 'Commission on DECEMBER 2026 Sales of $100,000.00', 30000, '2027-01-10')] })
    const matDec = dec.people.find(p => p.name === 'Mat Usher')
    expect(matDec.byPayItem['Commissions Spine']).toBe(450)
    expect(matDec.byPayItem['Transition Support Payment']).toBeUndefined()

    const jan = commissionsFor({ salesMonth: '2027-01', rules, invoices: [
      inv('Signus Australia', 'Commission on JANUARY 2027 Sales of $100,000.00', 30000, '2027-02-10'),
      inv('KLS Martin Australia', 'Commission on JANUARY 2027 Sales of $20,000.00', 6000, '2027-02-10')
    ] })
    const matJan = jan.people.find(p => p.name === 'Mat Usher')
    expect(matJan.byPayItem['Transition Support Payment']).toBe(975)
    expect(matJan.byPayItem['KLS Commission']).toBe(2100)
    expect(matJan.byPayItem['Commissions Spine']).toBeUndefined()
    expect(jan.missing).not.toContain('Evomed')
  })

  it('reads a rate as applying between its months', () => {
    expect(rateApplies({ until: '2026-12' }, '2026-12')).toBe(true)
    expect(rateApplies({ until: '2026-12' }, '2027-01')).toBe(false)
    expect(rateApplies({ from: '2027-01' }, '2026-12')).toBe(false)
  })

  it('updates saved rules once, leaving other people alone', () => {
    const saved = { version: 4, rows: DEFAULT_RULES.rows.filter(r => r.id !== 'kls'),
      people: [{ email: 'mat@technomed.com.au', name: 'Mat Usher', rates: [{ row: 'signus', rate: 0.015, base: 'tm', payItem: 'Commissions Spine' }] },
        { email: 'toni@technomed.com.au', name: 'Toni Hoppitt', rates: [{ row: 'novus', rate: 0.2, base: 'tm', payItem: 'X' }] }] }
    const next = withRuleUpdates(saved)
    expect(next.people[0].rates).toEqual(MAT_RATES_2027)
    expect(next.people[1]).toBe(saved.people[1])
    expect(next.rows.some(r => r.id === 'kls')).toBe(true)
    expect(withRuleUpdates(next)).toBe(next)
  })
})
