import { describe, it, expect } from 'vitest'
import {
  suggestSupply, suggestSupplyOnDay, loanNeed, dayShortfall, askBeforeBorrowing, BORROW_QUESTION
} from './inventory.js'
import { kitWithDaySupplies } from './kitSupply.js'
import { tmLoanDispatches } from './dispatch.js'
import { afterCase } from './turnAround.js'
import {
  rhhKitUndecided, rhhKitQuestions, rhhKitConfirmed, notesWithRhhKitConfirmed, kitWithSupplyFor
} from './traumaKits.js'

// RHH trauma kits are asked for, never taken (Brent, 10 Dec 2026): two L4/5
// PLIFs at Calvary on one day, the first on Calvary's Mariner MIS set, the
// second given RHH's Mariner by itself. Patients here are invented.

describe('RHH trauma kits — the automatic supply', () => {
  it('the second Mariner at Calvary that day gets no supply and asks', () => {
    expect(suggestSupplyOnDay('Mariner', 'CLV', 1)).toBe('Consignment')
    expect(suggestSupplyOnDay('Mariner', 'CLV', 2)).toBeNull()
    expect(suggestSupplyOnDay('Mariner MIS', 'Calvary Lenah Valley', 2)).toBeNull()
    const ask = askBeforeBorrowing('Mariner MIS', 'CLV', 2)
    expect(ask).toMatchObject({ system: 'Mariner', from: 'RHH', question: BORROW_QUESTION,
      choices: ['Distributor Loan', 'RHH Loan'] })
    expect(BORROW_QUESTION).toBe('Do you want to book a Distributor loan kit, or borrow the RHH kit?')
  })

  it('kitWithDaySupplies leaves the second Mariner blank', () => {
    const sameDay = [{ hospital: 'CLV', supplies: [{ system: 'Mariner', supply: 'Consignment' }] }]
    expect(kitWithDaySupplies({ kit: 'Mariner MIS', hospital: 'CLV', sameDay })).toBe('Mariner MIS')
    expect(kitWithDaySupplies({ kit: 'Mariner MIS', hospital: 'CLV', sameDay: [] })).toBe('Mariner MIS (Consignment)')
  })

  it('the day shortfall asks instead of saying borrow', () => {
    const short = dayShortfall('Mariner', 'CLV', 2)
    expect(short).toMatchObject({ ask: true, from: null, question: BORROW_QUESTION,
      choices: ['Distributor Loan', 'RHH Loan'] })
  })

  it('Reform at Calvary, with no Calvary set, asks', () => {
    expect(suggestSupply('Reform', 'CLV')).toBeNull()
    expect(suggestSupplyOnDay('Reform Cervical', 'Calvary', 1)).toBeNull()
    const verdict = loanNeed('Reform', 'Calvary')
    expect(verdict).toMatchObject({ need: 'ask', question: BORROW_QUESTION, choices: ['Distributor Loan', 'RHH Loan'] })
    expect(kitWithDaySupplies({ kit: 'Reform', hospital: 'CLV' })).toBe('Reform')
  })

  it('the Mariner Open add-on question is the same question', () => {
    const verdict = loanNeed('Mariner Open', 'CLV')
    expect(verdict.need).toBe('ask')
    expect(verdict.choices).toEqual(['Distributor Loan', 'RHH Loan'])
  })

  it('an RHH Mariner case is unaffected', () => {
    expect(suggestSupply('Mariner', 'RHH')).toBe('Consignment')
    expect(loanNeed('Mariner', 'RHH').need).toBe('none')
    // A second at RHH still borrows Calvary's — that one is not a trauma kit.
    expect(suggestSupplyOnDay('Mariner MIS', 'RHH', 2)).toBe('Calvary Loan')
    expect(askBeforeBorrowing('Mariner', 'RHH', 2)).toBeNull()
    expect(loanNeed('Reform', 'RHH').need).toBe('none')
  })

  it('a supply a person picked is kept', () => {
    const sameDay = [{ hospital: 'CLV', supplies: [{ system: 'Mariner', supply: 'Consignment' }] }]
    expect(kitWithDaySupplies({ kit: 'Mariner MIS (RHH Loan)', hospital: 'CLV', sameDay })).toBe('Mariner MIS (RHH Loan)')
    expect(kitWithDaySupplies({ kit: 'Reform (Distributor Loan)', hospital: 'CLV' })).toBe('Reform (Distributor Loan)')
  })

  it('no transfer task is made for an unanswered second Mariner', () => {
    const cases = [
      { id: 'a', date: '2027-01-08', start: '2027-01-08T08:00', hospital: 'CLV', surgeon: 'Gupta', supplies: [{ system: 'Mariner MIS' }] },
      { id: 'b', date: '2027-01-08', start: '2027-01-08T11:00', hospital: 'CLV', surgeon: 'Gupta', supplies: [{ system: 'Mariner MIS' }] }
    ]
    expect(tmLoanDispatches(cases)).toEqual([])
    // A person who chose the RHH kit still gets the transfer.
    const chosen = [cases[0], { ...cases[1], supplies: [{ system: 'Mariner MIS', supply: 'RHH Loan' }] }]
    expect(tmLoanDispatches(chosen).map(d => d.kind)).toEqual(['transfer'])
  })

  it('turn-around asks nothing about a Reform with no supply at Calvary', () => {
    expect(afterCase({ id: 'x', date: '2027-01-08', hospital: 'CLV', supplies: [{ system: 'Reform' }] }, [])).toEqual([])
  })
})

describe('RHH trauma kits — bookings already made', () => {
  const base = { hospital: 'CLV', kit: 'Mariner MIS (RHH Loan)', notes: '' }

  it('a Calvary booking on the RHH Mariner with no confirmation is undecided', () => {
    expect(rhhKitUndecided(base).map(x => x.name)).toEqual(['Mariner'])
    expect(rhhKitUndecided({ ...base, kit: 'Reform (RHH Loan)' }).map(x => x.name)).toEqual(['Reform Cervical'])
  })

  it('confirmed, cancelled, past, RHH or another supply is not', () => {
    const notes = notesWithRhhKitConfirmed('Moved from Tuesday', 'Mariner MIS')
    expect(notes).toBe('Moved from Tuesday\nMariner: RHH kit confirmed')
    expect(rhhKitConfirmed(notes, 'Mariner')).toBe(true)
    expect(rhhKitUndecided({ ...base, notes })).toEqual([])
    expect(rhhKitUndecided({ ...base, cancelled: true })).toEqual([])
    expect(rhhKitUndecided({ ...base, date: '2026-12-01', today: '2026-12-10' })).toEqual([])
    expect(rhhKitUndecided({ ...base, hospital: 'RHH' })).toEqual([])
    expect(rhhKitUndecided({ ...base, kit: 'Mariner MIS (Distributor Loan)' })).toEqual([])
    expect(rhhKitUndecided({ ...base, kit: 'Diplomat (RHH Loan)' })).toEqual([])
    // Taken back out again.
    expect(notesWithRhhKitConfirmed(notes, 'Mariner', false)).toBe('Moved from Tuesday')
  })

  it('Edit booking asks for an unanswered second case too', () => {
    const sameDay = [{ hospital: 'CLV', kit: 'Mariner MIS (Consignment)' }]
    const asks = rhhKitQuestions({ hospital: 'CLV', kit: 'Mariner MIS', sameDay })
    expect(asks).toMatchObject([{ name: 'Mariner', unanswered: true }])
    expect(rhhKitQuestions({ hospital: 'CLV', kit: 'Mariner MIS', sameDay: [] })).toEqual([])
  })

  it('Book a Distributor loan changes only that system', () => {
    expect(kitWithSupplyFor('Mariner MIS (RHH Loan) / Global BMD PLIF (Consignment)', 'Mariner', 'Distributor Loan'))
      .toBe('Mariner MIS (Distributor Loan) / Global BMD PLIF (Consignment)')
  })
})

describe('RHH trauma kits — the week plan and the loan request', () => {
  const event = (id, hour, kit, notes = '') => ({
    id, colorId: '10', location: 'Calvary Lenah Valley', summary: `Testcase${id} MARINER - Gupta`,
    start: { dateTime: `2027-01-08T${hour}:00:00+11:00` }, end: { dateTime: `2027-01-08T${hour}:59:00+11:00` },
    description: `Surgeon: Gupta\nPatient: Testcase${id}\nProcedure: L4/5 PLIF\nKit: ${kit}\nHospital: CLV${notes ? `\nNotes: ${notes}` : ''}`
  })
  const casesOf = plan => plan.days.flatMap(d => (d.casesByHospital || []).flatMap(g => g.cases))

  it('flags the case put on the RHH kit, and the one waiting for an answer', async () => {
    const { buildWeekPlan } = await import('./buildWeekPlan.js')
    const { weekWindowFor } = await import('./week.js')
    const { planSignature } = await import('./provider.js')
    const plan = buildWeekPlan([event('a', '08', 'Mariner (Consignment)'), event('b', '11', 'Mariner (RHH Loan)')], weekWindowFor('2027-01-04'))
    const [a, b] = ['a', 'b'].map(id => casesOf(plan).find(c => c.id === id))
    expect(a.rhhKitAsk).toBeUndefined()
    expect(b.rhhKitAsk).toEqual(['Mariner'])
    // Kept — the question goes away, and the plan changes so the card does.
    const kept = buildWeekPlan([event('a', '08', 'Mariner (Consignment)'), event('b', '11', 'Mariner (RHH Loan)', 'Mariner: RHH kit confirmed')], weekWindowFor('2027-01-04'))
    expect(casesOf(kept).find(c => c.id === 'b').rhhKitAsk).toBeUndefined()
    expect(planSignature(kept)).not.toBe(planSignature(plan))
    // No supply on the second: asked, and no transfer task on the day before.
    const open = buildWeekPlan([event('a', '08', 'Mariner (Consignment)'), event('b', '11', 'Mariner')], weekWindowFor('2027-01-04'))
    expect(casesOf(open).find(c => c.id === 'b').rhhKitAsk).toEqual(['Mariner'])
    expect(open.days.flatMap(d => d.tasks || []).filter(t => /Transfer the Mariner/.test(t.what || ''))).toEqual([])
  })

  it('reads the confirmation however the notes were written into the description', async () => {
    const { readBooking } = await import('./parse.js')
    for (const description of [
      'Surgeon: Gupta\nPatient: Testcase\nKit: Mariner (RHH Loan)\nHospital: CLV\nSecond on the list\nMariner: RHH kit confirmed',
      'Surgeon: Gupta\nPatient: Testcase\nKit: Mariner (RHH Loan)\nHospital: CLV\nNotes: Second on the list\nMariner: RHH kit confirmed'
    ]) {
      const read = readBooking('Testcase MARINER - Gupta', description)
      expect(rhhKitConfirmed(read.notes || [], 'Mariner')).toBe(true)
    }
  })

  it('the Mariner loan request asks Device for the navigation instruments', async () => {
    const { loanRequestsFor, loanExtrasFor, DEFAULT_CONTACTS, DEFAULT_LOAN_REQUESTS } = await import('../../api/_bookingNotices.js')
    const settings = { contacts: DEFAULT_CONTACTS, loanRequests: DEFAULT_LOAN_REQUESTS }
    const after = { date: '2027-01-08', hospital: 'CLV', surgeon: 'Gupta', patient: 'Testcase', procedure: 'L4/5 PLIF',
      startIso: '2027-01-08T00:00:00Z', loans: { device: ['Mariner MIS'] } }
    const [req] = loanRequestsFor({ kind: 'new', after, eventId: 'e1', settings })
    expect(req.contactId).toBe('device')
    expect(req.text).toContain('Please include the Brainlab navigation instruments and navigation adapters with the set.')
    expect(req.text).toContain('Also needed: Brainlab navigation instruments and navigation adapters')
    expect(req.html).toContain('navigation adapters')
    // An update says it too; a call-off does not.
    const sent = { device: { date: '2027-01-07', hospital: 'CLV', systems: ['Mariner MIS'] } }
    const [upd] = loanRequestsFor({ kind: 'moved', before: { ...after, date: '2027-01-07' }, after, eventId: 'e1', settings, sent })
    expect(upd.loan.status).toBe('update')
    expect(upd.text).toContain('navigation adapters')
    const [off] = loanRequestsFor({ kind: 'cancelled', before: after, after: null, eventId: 'e1', settings, sent })
    expect(off.text).not.toContain('navigation adapters')
    // Only for Mariner.
    expect(loanExtrasFor('device', ['Mariner Open'])).toHaveLength(1)
    expect(loanExtrasFor('device', ['Northstar'])).toEqual([])
    expect(loanExtrasFor('device', ['Mariner Outrigger'])).toEqual([])
    expect(loanExtrasFor('e4', ['Reform'])).toEqual([])
  })
})
