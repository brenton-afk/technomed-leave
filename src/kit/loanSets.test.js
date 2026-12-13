import { describe, it, expect } from 'vitest'
import { isOnLoan, loanSetFor, suppliesWithLoanSets, looseLoanSets } from './loanSets.js'

// Brent, 13 Dec 2026: a loan set left in the kit room after it went back.
// Invented names.
const e4 = { id: 'r1', name: 'Reform E4 loan set', system: 'Reform Cervical', kind: 'loan', home: 'CLV', at: 'CLV',
  heldFor: { surname: 'Firstpt', caseDate: '2026-11-25', then: { surname: 'Secondpt', caseDate: '2026-12-04' } } }
const tm = { id: 'd1', name: 'Dakota TM loan', system: 'Dakota', kind: 'floating', home: 'office', at: 'CLV', away: { surname: 'Otherpt', caseDate: '2026-12-20' } }
const own = { id: 'c1', name: 'Dakota', system: 'Dakota', kind: 'consignment', home: 'CLV', at: 'CLV' }

describe('loan sets and the kit question', () => {
  it('knows which sets are on loan', () => {
    expect([e4, tm, own].map(isOnLoan)).toEqual([true, true, false])
    expect(isOnLoan({ ...tm, at: 'office' })).toBe(false)
  })
  it('finds the set held for the patient, else the one of that system at the hospital', () => {
    expect(loanSetFor([e4], { site: 'RHH', system: 'Reform', surname: 'Secondpt' })?.id).toBe('r1')
    expect(loanSetFor([e4], { site: 'CLV', system: 'Reform', surname: 'Nobody' })?.id).toBe('r1')
    expect(loanSetFor([e4, { ...e4, id: 'r2', heldFor: null }], { site: 'CLV', system: 'Reform', surname: 'Nobody' })).toBeNull()
    expect(loanSetFor([e4], { site: 'RHH', system: 'Reform', surname: 'Nobody' })).toBeNull()
  })
  it('a booked system with no supply is on the loan set; a written supply is kept', () => {
    const c = { patient: 'Nobody', supplies: [{ system: 'Reform', supply: '' }, { system: 'Dakota', supply: 'Consignment' }] }
    expect(suppliesWithLoanSets(c, [e4, tm], 'CLV')).toEqual([{ system: 'Reform', supply: 'Distributor Loan' }, { system: 'Dakota', supply: 'Consignment' }])
  })
  it('a set held for this patient is added when the booking does not name it', () => {
    expect(suppliesWithLoanSets({ patient: 'Secondpt', supplies: [] }, [e4], 'CLV')).toEqual([{ system: 'Reform Cervical', supply: 'Distributor Loan' }])
  })
  it('lists loan sets out, marking those whose last case has passed', () => {
    const out = looseLoanSets([e4, tm, own], '2026-12-13')
    expect(out.map(l => [l.id, l.lastCase, l.stale])).toEqual([['r1', '2026-12-04', true], ['d1', '2026-12-20', false]])
  })
})
