import { describe, it, expect } from 'vitest'
import { comparePerson, onTemplate } from './_payrollCheck.js'
import { STAFF } from '../src/staffConfig.js'

const rate = (id, Name, extra = {}) => ({ EarningsRateID: id, Name, RateType: 'RATEPERUNIT', TypeOfUnits: 'Hours', ...extra })
const RATES = [
  rate('ord', 'Ordinary Hours'), rate('dbl', 'Overtime Double Time'), rate('toil', 'TOIL Accrued'),
  rate('call', 'Call In Allowance', { TypeOfUnits: 'Callouts', RatePerUnit: 250 }), rate('oc', 'On Call Allowance', { RatePerUnit: 4.5 }),
  rate('ot15', 'Overtime 1.5'),
  rate('cout', 'Call-out ($450)', { TypeOfUnits: 'Call-outs', RatePerUnit: 450 })
]
const ben = STAFF.find(s => s.firstName === 'Ben')

describe('payroll check (read-only, 14 Nov 2026; tidy templates 15 Nov)', () => {
  it('is clear when the template carries ordinary hours, call-ins and on-call (29 Nov 2026)', () => {
    const out = comparePerson({ person: ben, rates: RATES, templateIds: ['ord', 'call', 'oc'] })
    expect(out.problems).toEqual([])
    expect(out.willSee).toEqual(expect.arrayContaining(['Ordinary Hours', 'Call-in', 'On-call (roster)']))
    expect(out.contract).toMatchObject({ fortnightHours: 76, paidOnCall: true, paidCallIns: true })
  })
  it('says when the $450 call-out rate of the 2027 contracts is missing in Xero (28 Dec 2026)', () => {
    const out = comparePerson({ person: ben, rates: RATES.filter(r => r.EarningsRateID !== 'cout'), templateIds: ['ord'] }).problems.join('\n')
    expect(out).toMatch(/Call-out \(\$450\) is in their contract but Xero has no earnings rate for it/)
  })
  it('does not require call-ins or on-call on the template — Xero took Ben\'s on-call without it (29 Nov 2026)', () => {
    const out = comparePerson({ person: ben, rates: RATES, templateIds: ['ord'] }).problems.join('\n')
    expect(out).not.toMatch(/Call-in is not on their Xero pay template/)
    expect(out).not.toMatch(/On-call.* is not on their Xero pay template/)
  })
  it('leaves a fixed-amount allowance on the template alone (Aimee\'s Motor Vehicle Allowance)', () => {
    const rates = [...RATES, rate('mva', 'Motor Vehicle Allowance', { RateType: 'FIXEDAMOUNT', EarningsType: 'ALLOWANCE', TypeOfUnits: undefined })]
    const out = comparePerson({ person: ben, rates, templateIds: ['ord', 'mva'] }).problems.join('\n')
    expect(out).not.toMatch(/Motor Vehicle Allowance/)
  })
  it('never for someone not paid them', () => {
    const brent = STAFF.find(s => s.firstName === 'Brent')
    expect(onTemplate('call_in', brent.email)).toBe(false)
    expect(onTemplate('on_call', brent.email)).toBe(false)
    expect(onTemplate('call_in', ben.email)).toBe(true)
  })
  it('says to take TOIL, overtime and commission off the template', () => {
    const rates = [...RATES, rate('comm', 'Commissions Spine', { TypeOfUnits: 'Sales Dollars' })]
    const out = comparePerson({ person: ben, rates, templateIds: ['ord', 'oc', 'call', 'toil', 'comm'] }).problems.join('\n')
    expect(out).toMatch(/TOIL Accrued" is on their pay template — remove it/)
    expect(out).not.toMatch(/Call In Allowance" is on their pay template/)
    expect(out).not.toMatch(/On Call Allowance" is on their pay template/)
    expect(out).toMatch(/Commissions Spine" is on their pay template — it belongs only in the monthly commission pay run/)
  })
  it('wants ordinary hours on the template', () => {
    expect(comparePerson({ person: ben, rates: RATES, templateIds: ['toil'] }).problems.join('\n')).toMatch(/Ordinary Hours is not on their Xero pay template/)
  })
  it('catches a call-in paid by the hour', () => {
    const rates = RATES.map(r => r.EarningsRateID === 'call' ? { ...r, TypeOfUnits: 'Hours' } : r)
    expect(comparePerson({ person: ben, rates, templateIds: ['ord'] }).problems.join('\n')).toMatch(/paid by the hour/)
  })
  it('says when there is no template', () => {
    expect(comparePerson({ person: ben, rates: RATES, templateIds: null }).problems[0]).toMatch(/No pay template/)
  })
})
