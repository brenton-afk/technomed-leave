import { describe, it, expect } from 'vitest'
import { kitWithDaySupplies } from './kitSupply.js'
import { loanReasonLines, loanReasonsIn, notesWithLoanReasons, notesWithoutLoanReason, freedShelfOffers, kitOnShelf } from './loanReason.js'

// Toni, 17 Dec 2026: two Mariner cases at Calvary on one day — why the second
// is on a loan, and moving it back when the first is called off.
const first = { id: 'a', patient: 'Testa', surgeon: 'Gupta', hospital: 'Calvary', cancelled: false,
  supplies: [{ system: 'Mariner MIS', supply: 'Consignment' }] }

describe('why a case is on a loan', () => {
  it('names the case holding the consignment set', () => {
    // The second Mariner at Calvary is asked about, not set (trauma kit rule).
    expect(kitWithDaySupplies({ kit: 'Mariner MIS', hospital: 'Calvary', sameDay: [first] })).toBe('Mariner MIS')
    const after = 'Mariner MIS (Distributor Loan)'
    const lines = loanReasonLines({ before: 'Mariner MIS', after, hospital: 'Calvary', sameDay: [first] })
    expect(lines).toEqual(["Why a loan: Mariner MIS — Calvary's consignment set is in use for pt Testa that day"])
  })

  it('says nothing for the shelf set, a loan already there, or a loan chosen with the shelf set free', () => {
    expect(loanReasonLines({ before: 'Mariner MIS', after: 'Mariner MIS (Consignment)', hospital: 'Calvary' })).toEqual([])
    expect(loanReasonLines({ before: 'Mariner MIS (Distributor Loan)', after: 'Mariner MIS (Distributor Loan)', hospital: 'Calvary', sameDay: [first] })).toEqual([])
    expect(loanReasonLines({ before: '', after: 'Mariner MIS (Distributor Loan)', hospital: 'Calvary', sameDay: [] })).toEqual([])
  })

  it('says when the hospital has no set of its own', () => {
    const lines = loanReasonLines({ before: 'Mariner Open', after: 'Mariner Open (Distributor Loan)', hospital: 'Calvary' })
    expect(lines).toEqual(['Why a loan: Mariner Open — Calvary has no Mariner Open set of its own'])
  })

  it('keeps one line per system in the notes', () => {
    const once = notesWithLoanReasons('Bring bed', ['Why a loan: Mariner MIS — x'])
    const twice = notesWithLoanReasons(once, ['Why a loan: Mariner MIS — y'])
    expect(twice).toBe('Bring bed\nWhy a loan: Mariner MIS — y')
    expect(loanReasonsIn(twice)).toEqual({ 'mariner mis': 'y' })
    expect(notesWithoutLoanReason(twice, 'Mariner MIS')).toBe('Bring bed')
  })
})

describe('the shelf set came free', () => {
  const second = { id: 'b', patient: 'Bianchi', surgeon: 'Thani', hospital: 'Calvary', cancelled: false,
    supplies: [{ system: 'Mariner MIS', supply: 'Distributor Loan' }],
    notes: "Why a loan: Mariner MIS — Calvary's consignment set is in use for pt Testa that day" }

  it('offers the loan case once the shelf case is called off', () => {
    const offers = freedShelfOffers([{ ...first, cancelled: true }, second], 'Calvary')
    expect(offers).toEqual([expect.objectContaining({ eventId: 'b', patient: 'Bianchi', system: 'Mariner MIS',
      supply: 'Distributor Loan', place: 'Calvary', reason: expect.stringMatching(/in use for pt Testa/) })])
  })

  it('offers nothing while the shelf set is still taken', () => {
    expect(freedShelfOffers([first, second], 'Calvary')).toEqual([])
  })

  it('offers one case per free set, and never a variant the hospital does not hold', () => {
    const third = { ...second, id: 'c', patient: 'Rossi' }
    expect(freedShelfOffers([second, third], 'Calvary')).toHaveLength(1)
    const open = { ...second, id: 'd', supplies: [{ system: 'Mariner Open', supply: 'Distributor Loan' }] }
    expect(freedShelfOffers([open], 'Calvary')).toEqual([])
  })

  it('puts the system on consignment', () => {
    expect(kitOnShelf('Mariner MIS (Distributor Loan)', 'Mariner MIS')).toBe('Mariner MIS (Consignment)')
  })
})
