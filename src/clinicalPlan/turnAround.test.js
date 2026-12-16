import { describe, it, expect } from 'vitest'
import { afterCase, kitAfterEmail, returnTo, swapCandidates, swapKitSupply, retitleSupply } from './turnAround.js'

// Brent, 21 Nov 2026: hold a loan kit for the next case, priority tags when
// it is wanted the next day, else where it goes back to. Invented names.
const caseAt = (over = {}) => ({ id: 'c1', patient: 'Testcase', surgeon: 'JPW', date: '2026-12-01', hour: 8, hospital: 'Calvary', supplies: [{ system: 'Reform Cervical', supply: 'Distributor Loan' }], ...over })
const booking = (over = {}) => ({ id: 'b2', patient: 'Laterone', surgeon: 'Ankush', date: '2026-12-04', hour: 8, hospital: 'Calvary', cancelled: false, supplies: [{ system: 'Reform', supply: 'Distributor Loan' }], ...over })

describe('what happens to a kit after the case', () => {
  it('finds the next case wanting the loan kit', () => {
    const [k] = afterCase(caseAt(), [booking()])
    expect(k).toMatchObject({ system: 'Reform Cervical', kind: 'distributor', distributorName: 'E4 Surgical', site: 'CLV', priority: false })
    expect(k.next).toMatchObject({ id: 'b2', patient: 'Laterone', surgeon: 'Ankush', site: 'CLV' })
  })
  it('looks at both Hobart hospitals for a loan set (Brent, 13 Dec 2026)', () => {
    const [k] = afterCase(caseAt(), [booking(), booking({ id: 'x', hospital: 'RHH', date: '2026-12-03' })])
    expect(k.next).toMatchObject({ id: 'x', site: 'RHH', siteName: 'RHH' })
    const m = kitAfterEmail({ greeting: 'Sharon', theCase: caseAt(), entry: k, outcome: 'hold' })
    expect(m.text).toMatch(/at RHH/)
    expect(m.text).toMatch(/goes on to RHH/)
  })
  it('a consignment set still looks only at its own hospital', () => {
    const c = caseAt({ supplies: [{ system: 'Diplomat', supply: 'Consignment' }] })
    expect(afterCase(c, [booking({ hospital: 'RHH', supplies: [{ system: 'Diplomat', supply: 'Consignment' }], date: '2026-12-02' })])).toEqual([])
  })
  it('wanted the next day is a priority', () => {
    expect(afterCase(caseAt(), [booking({ date: '2026-12-02' })])[0].priority).toBe(true)
  })
  it('no later case: asks where it goes — the distributor, or the office for a TM loan set', () => {
    const [k] = afterCase(caseAt(), [booking({ cancelled: true })])
    expect(k.next).toBeNull()
    expect(returnTo(k)).toBe('E4 Surgical')
    const [tm] = afterCase(caseAt({ supplies: [{ system: 'Dakota', supply: 'TM Loan' }] }), [])
    expect(returnTo(tm)).toBe('the TechnoMed office')
  })
  it('a consignment kit is asked about only when it is wanted again the next day', () => {
    const c = caseAt({ supplies: [{ system: 'Diplomat', supply: 'Consignment' }] })
    expect(afterCase(c, [booking({ supplies: [{ system: 'Diplomat', supply: 'Consignment' }], date: '2026-12-09' })])).toEqual([])
    const [k] = afterCase(c, [booking({ supplies: [{ system: 'Diplomat', supply: 'Consignment' }], date: '2026-12-02' })])
    expect(k).toMatchObject({ kind: 'consignment', priority: true })
  })
  it('the hospital email asks to hold it and turn it around, priority when next day', () => {
    const theCase = caseAt()
    const [k] = afterCase(theCase, [booking({ date: '2026-12-02' })])
    const m = kitAfterEmail({ greeting: 'Sharon and Loans team', theCase, entry: k, outcome: 'hold' })
    expect(m.subject).toMatch(/Hold the Reform Cervical kit/)
    expect(m.text).toMatch(/Hi Sharon and Loans team/)
    expect(m.text).toMatch(/turning it around for pt Laterone with Ankush/)
    expect(m.text).toMatch(/don't send it back to E4 Surgical/)
    expect(m.text).toMatch(/priority/)
    const back = kitAfterEmail({ theCase, entry: { ...k, next: null }, outcome: 'return' })
    expect(back.text).toMatch(/send it back to E4 Surgical/)
  })
})

describe('the Mariner Open tray borrowed from RHH (Brent, 4 Dec 2026)', () => {
  const theCase = caseAt({ supplies: [{ system: 'Mariner Open', supply: 'RHH Loan' }, { system: 'Mariner MIS', supply: 'Consignment' }] })
  it('a later Mariner MIS case at Calvary does not want the borrowed tray — it goes back to RHH', () => {
    const later = booking({ supplies: [{ system: 'Mariner MIS', supply: null }] })
    const out = afterCase(theCase, [later])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ kind: 'hospital', home: 'RHH', next: null })
    expect(returnTo(out[0])).toBe('RHH')
    expect(afterCase(theCase, [booking({ supplies: [{ system: 'Mariner', supply: null }] })])[0].next).toBeNull()
  })
  it('a later Mariner Open case at Calvary does', () => {
    const [k] = afterCase(theCase, [booking({ supplies: [{ system: 'Mariner Open', supply: 'RHH Loan' }] })])
    expect(k.next).toMatchObject({ id: 'b2' })
  })
})

describe('which patient was the set actually used for (Ben, 24 Nov 2026)', () => {
  const hart = { id: 'h', date: '2026-11-24', hour: 11, hospital: 'CLV', patient: 'Pt A', supplies: [{ system: 'Dakota', supply: 'TM Loan' }] }
  const next = { id: 'c', date: '2026-11-24', hour: 13, hospital: 'CLV', patient: 'Pt B', surgeon: 'Ibbett', supplies: [{ system: 'Dakota', supply: 'Consignment' }] }
  const other = { id: 'x', date: '2026-11-24', hour: 9, hospital: 'RHH', patient: 'Pt C', supplies: [{ system: 'Dakota', supply: 'Consignment' }] }
  const later = { ...next, id: 'l', date: '2026-11-25' }

  it('offers only the same day, same hospital, same system on a different set', () => {
    const got = swapCandidates(hart, [hart, next, other, later], 'Dakota')
    expect(got.map(c => c.id)).toEqual(['c'])
    expect(got[0]).toMatchObject({ patient: 'Pt B', supply: 'Consignment' })
  })

  it('swaps that system only and keeps everything else on both kit lines', () => {
    const out = swapKitSupply('Dakota (TM Loan) / BRAINLAB AIRO & CURVE', 'Dakota (Consignment) / Lonestar (Consignment) (open screws)', 'Dakota')
    expect(out.a).toBe('Dakota (Consignment) / BRAINLAB AIRO & CURVE')
    expect(out.b).toBe('Dakota (TM Loan) / Lonestar (Consignment) (open screws)')
    expect(out.was).toEqual({ a: 'TM Loan', b: 'Consignment' })
  })

  it('refuses when a line lacks the system or both are on the same set', () => {
    expect(swapKitSupply('Lonestar (Consignment)', 'Dakota (TM Loan)', 'Dakota')).toBeNull()
    expect(swapKitSupply('Dakota (TM Loan)', 'Dakota (TM Loan)', 'Dakota')).toBeNull()
  })

  it('retitles only a title that names the old set', () => {
    expect(retitleSupply('Pt A Dakota (TM Loan) - Ibbett (Ben)', 'TM Loan', 'Consignment')).toBe('Pt A Dakota (Consignment) - Ibbett (Ben)')
    expect(retitleSupply('Pt B DAKOTA - Ibbett', 'Consignment', 'TM Loan')).toBe('Pt B DAKOTA - Ibbett')
  })
})

describe('never a case later the same day (Brent, 16 Dec 2026)', () => {
  it('looks to the next day or later', async () => {
    const { afterCase } = await import('./turnAround.js')
    const theCase = { id: 'a', date: '2027-01-08', hour: 8, hospital: 'Calvary', supplies: [{ system: 'Diplomat', supply: 'Consignment' }] }
    const later = { id: 'b', date: '2027-01-08', hour: 13, hospital: 'Calvary', supplies: [{ system: 'Diplomat', supply: 'Consignment' }] }
    expect(afterCase(theCase, [later])).toEqual([])
    const tomorrow = { ...later, id: 'c', date: '2027-01-09' }
    expect(afterCase(theCase, [later, tomorrow])[0].next.id).toBe('c')
  })
})
