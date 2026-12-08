import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { normaliseCase, fillFromBooking } from './_usageCase.js'

// Brent, 2 Dec 2026: a usage filed as "…_UnknownSurgeon_Procedure_RHH" when
// the calendar had the case under Dubey. Invented patient.

const blank = () => normaliseCase({
  patientSurname: 'Testa', surgeonName: '', hospital: 'Royal Hobart', procedure: '',
  items: [{ productName: 'Diplomat screw', referenceCode: 'AB1', quantity: 1 }]
}, { repName: 'Mat', repEmail: 'mat@example.com', scanDate: '2026-12-02' })

// The scan date only counts within a day of now, so the clock is pinned to it.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-02T01:00:00Z')) })
afterAll(() => { vi.useRealTimers() })

describe('a usage takes what the form left out from its booking', () => {
  it('files under the booked surgeon and procedure', () => {
    const out = fillFromBooking(blank(), { surgeon: 'Dubey', procedure: 'L3/4 PLIF', hospital: 'RHH' })
    expect(out.surgeonSurname).toBe('Dubey')
    expect(out.procedure).toBe('L3/4 PLIF')
    expect(out.folderName).toBe('Testa_02122026_Dubey_PLIF_RHH')
    expect(out.fromBooking).toEqual(['surgeon', 'procedure'])
    expect(out.missingFields).not.toContain('surgeon')
    expect(out.surgeonUnknown).toBe(false)
  })

  it('replaces a surgeon the portal does not know, keeps one it does', () => {
    const odd = normaliseCase({ patientSurname: 'Testa', surgeonName: 'Dr Xqzt', hospital: 'RHH', procedure: 'PLIF', items: [] },
      { scanDate: '2026-12-02' })
    expect(fillFromBooking(odd, { surgeon: 'Dubey' }).surgeonSurname).toBe('Dubey')
    const ours = normaliseCase({ patientSurname: 'Testa', surgeonName: 'Thani', hospital: 'RHH', procedure: 'PLIF', items: [] },
      { scanDate: '2026-12-02' })
    expect(fillFromBooking(ours, { surgeon: 'Dubey' })).toBe(ours)
  })

  it('fills a missing hospital, and does nothing with no booking', () => {
    const noHosp = normaliseCase({ patientSurname: 'Testa', surgeonName: 'Dubey', hospital: '', procedure: 'PLIF', items: [] },
      { scanDate: '2026-12-02' })
    expect(fillFromBooking(noHosp, { surgeon: 'Dubey', hospital: 'CLV' }).hospital).toBe('CLV')
    expect(fillFromBooking(noHosp, null)).toBe(noHosp)
  })
})
