import { describe, it, expect } from 'vitest'
import { noticesFor, DEFAULT_CONTACTS, DEFAULT_RULES } from './_bookingNotices.js'

// Brent, 15 Dec 2026: an RHH ACDF changed to Lonestar offered KT nothing.
const settings = { contacts: DEFAULT_CONTACTS, rules: DEFAULT_RULES }
const base = { patient: 'Testperson', date: '2026-12-15', hospital: 'RHH', surgeon: 'Atallah', procedure: 'C5/6 ACDF' }

describe('a supplier the edit brings onto the case', () => {
  it('is offered a new booking email when the case changes to their system', () => {
    const before = { ...base, kit: 'Dakota (Consignment)', distributors: ['e4'] }
    const after = { ...base, kit: 'Lonestar (Consignment)', distributors: ['kt'] }
    const out = noticesFor({ kind: 'changed', before, after, eventId: 'e1', settings })
    expect(out.map(n => n.ruleId)).toEqual(['kt-rhh'])
    expect(out[0].badge).toBe('New booking')
    expect(out[0].text).toContain('A new case has been booked.')
    expect(out[0].text).not.toContain('→')
  })
  it('is not offered when the case was already theirs and stays on the day', () => {
    const before = { ...base, kit: 'Lonestar (Consignment)', distributors: ['kt'], procedure: 'C5/6 ACDF' }
    const after = { ...before, kit: 'Lonestar (RHH Loan)' }
    expect(noticesFor({ kind: 'changed', before, after, eventId: 'e1', settings })).toEqual([])
  })
  it('respects the rule hospital (KT notices are RHH only)', () => {
    const before = { ...base, hospital: 'CLV', kit: 'Dakota', distributors: ['e4'] }
    const after = { ...before, kit: 'Lonestar', distributors: ['kt'] }
    expect(noticesFor({ kind: 'changed', before, after, eventId: 'e1', settings })).toEqual([])
  })
  it('a moved case newly theirs is still a new booking to them', () => {
    const before = { ...base, kit: 'Dakota', distributors: ['e4'] }
    const after = { ...base, date: '2026-12-16', kit: 'Lonestar', distributors: ['kt'] }
    const out = noticesFor({ kind: 'moved', before, after, eventId: 'e1', settings })
    expect(out.find(n => n.ruleId === 'kt-rhh').badge).toBe('New booking')
  })
})
