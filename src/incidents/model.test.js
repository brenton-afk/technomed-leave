import { describe, it, expect } from 'vitest'
import { draftReport, cleanIncident, distributorFromItems, stepOneDone, itemLine, STORY, KINDS } from './model.js'

const items = [
  { description: 'Mariner uniaxial screw', size: '6.5 x 50 mm', referenceCode: 'SEA-MD1-126550', quantity: 2, distributorKey: 'device' },
  { description: 'Mariner uniaxial screw', size: '6.5 x 45 mm', referenceCode: 'SEA-MD1-126545', quantity: 2, distributorKey: 'device' }
]

describe('incident report written from the taps', () => {
  it('says what happened, what was not seen, and our view', () => {
    const r = draftReport({
      kind: 'implant', system: 'Mariner',
      case: { patientSurname: 'Testpatient', surgeonSurname: 'Atallah', hospital: 'RHH', date: '2026-11-19' },
      items,
      story: { 'Screw broke at the neck': 1, 'Rod slid through': 2, 'Tulip came off': 2, '5–6 days': 1, 'High load, not the implant': 1 },
      notes: 'Anterior column reconstruction planned in one week.'
    })
    expect(r.title).toBe('Mariner – implant broke or failed')
    expect(r.text).toContain('Hospital: Royal Hobart Hospital')
    expect(r.text).toContain('Date of surgery: 19 November 2026')
    expect(r.text).toContain('- Mariner uniaxial screw 6.5 x 50 mm, SEA-MD1-126550 – x2')
    expect(r.text).toContain('- Screw broke at the neck')
    expect(r.text).toContain('- No evidence of: rod slid through, tulip came off')
    expect(r.text).toContain('Anterior column reconstruction planned in one week.')
    expect(r.text).toContain('not by implant failure')
  })

  it('a report with no case leaves the case lines out', () => {
    const r = draftReport({ kind: 'courier', story: { Late: 1 } })
    expect(r.text).not.toContain('Patient:')
    expect(r.text).toContain('- Late')
  })
})

describe('cleanIncident', () => {
  it('keeps only chips of the kind, in their shapes', () => {
    const c = cleanIncident({ kind: 'implant', story: { 'Rod broke': 1, 'Wet pack': 1, 'Tulip came off': 7 }, distributor: 'nobody', items: [{ quantity: 500 }] })
    expect(c.story).toEqual({ 'Rod broke': 1 })
    expect(c.distributor).toBe('')
    expect(c.items[0].quantity).toBe(99)
  })
  it('refuses an unknown kind', () => {
    expect(cleanIncident({ kind: 'nonsense' }).kind).toBe('')
  })
})

describe('the rest', () => {
  it('distributor from the items, Boost and DTBV by company', () => {
    expect(distributorFromItems(items)).toBe('device')
    expect(distributorFromItems([{ distributorKey: 'device_boost' }])).toBe('device')
    expect(distributorFromItems([{ distributorKey: 'dtbv' }])).toBe('kt')
  })
  it('step one needs a kind and a case or "not about a case"', () => {
    expect(stepOneDone({ kind: 'implant' })).toBe(false)
    expect(stepOneDone({ kind: 'implant', caseId: 'x' })).toBe(true)
    expect(stepOneDone({ kind: 'courier', noCase: true })).toBe(true)
  })
  it('every kind has a story', () => {
    for (const k of KINDS) expect(STORY[k.id]?.length).toBeGreaterThan(0)
    expect(itemLine({ description: 'Rod', quantity: 1 })).toBe('Rod – x1')
  })
})
