import { describe, it, expect } from 'vitest'
import { noImplantsUsed, notesWithNoImplants, NO_IMPLANTS_LINE } from './systems.js'
import { readBooking } from './parse.js'
import { suppliesFor } from '../pages/CaseWeek.jsx'
import { brainlabService } from './brainlabBilling.js'

// Brent, 1 Dec 2026: "When you click No usage; it should appear on the case
// tab … instead of still listing the system" — and the AIRO spin is still billed.
describe('no implants used', () => {
  it('reads its own line only', () => {
    expect(noImplantsUsed('Pt in ICU\nNo implants used')).toBe(true)
    expect(noImplantsUsed('No usage')).toBe(true)
    expect(noImplantsUsed('No usage form found in the car')).toBe(false)
    expect(notesWithNoImplants('Pt in ICU', true)).toBe(`Pt in ICU\n${NO_IMPLANTS_LINE}`)
    expect(notesWithNoImplants(`Pt in ICU\n${NO_IMPLANTS_LINE}`, false)).toBe('Pt in ICU')
  })
  it('the card says No implants used instead of the booked system', () => {
    const c = readBooking('Testone MARINER - Atallah', 'Hospital: RHH\nProcedure: L3-5 PSF\nKit: Mariner (Consignment)\nNotes: No implants used')
    expect(c.noImplantsUsed).toBe(true)
    expect(suppliesFor(c).map(s => s.system)).toEqual(['No implants used', 'AIRO'])
  })
  it('reaches the week plan, so the card can say it (Switala, 1 Dec 2026)', async () => {
    const { buildWeekPlan } = await import('./buildWeekPlan.js')
    const { weekWindowFor } = await import('./week.js')
    const event = { id: 'e1', colorId: '10', location: 'RHH', summary: 'Testone MARINER OPEN - Gupta (Brent)',
      start: { dateTime: '2026-12-01T11:00:00+11:00' }, end: { dateTime: '2026-12-01T12:00:00+11:00' },
      description: 'Surgeon: Gupta\nPatient: Testone\nProcedure: T10-T12 laminectomy +/- pedicle screw fixation\nKit: Mariner Open (Consignment)\n\nAiro requested.\nNo implants used\nHospital: RHH' }
    const plan = buildWeekPlan([event], weekWindowFor('2026-11-30'))
    const c = plan.days.flatMap(d => (d.casesByHospital || []).flatMap(g => g.cases)).find(x => x.id === 'e1')
    expect(c.noImplantsUsed).toBe(true)
    expect(suppliesFor(c).map(s => s.system)).toEqual(['No implants used', 'AIRO'])
  })
  it('offers Signus and KT a "no implants used" email, nobody else', async () => {
    const { noImplantsNoticesFor } = await import('../../api/_bookingNotices.js')
    const settings = { contacts: [{ id: 'signus', name: 'Signus', to: ['s@example.com'] }, { id: 'kt', name: 'KT Medical', to: ['k@example.com'] }, { id: 'device', name: 'Device', to: ['d@example.com'] }] }
    const booking = { patient: 'Testone', surgeon: 'Fowler', date: '2026-12-01', hospital: 'RHH', procedure: 'L4/5 PSF', kit: 'Diplomat', distributors: ['signus', 'device', 'kt'] }
    const out = noImplantsNoticesFor({ booking, eventId: 'e1', settings })
    expect(out.map(n => n.contactId)).toEqual(['signus', 'kt'])
    expect(out[0].subject).toMatch(/^No implants used — Testone 1\/12\/2026 RHH/)
    expect(out[0].text).toMatch(/nothing to resupply/)
    expect(out[0].autoSend).toBe(false)
  })
  it('still bills the AIRO spin', () => {
    expect(brainlabService({ hospital: 'RHH', procedure: 'L3-5 PSF', kit: 'Mariner', notes: 'No implants used' }).kind).toBe('airo')
  })
})
