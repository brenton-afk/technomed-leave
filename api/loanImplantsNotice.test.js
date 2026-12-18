import { describe, it, expect } from 'vitest'
import { describeBooking, IMPLANTS_ONLY, loanExtrasFor } from './_bookingNotices.js'

const ev = kit => ({
  summary: 'Tester PLIF - Thani',
  description: `Surgeon: Thani\nPatient: Tester\nDate: 21/01/2027\nHospital: CLV\nProcedure: L4/5 PLIF\nKit: ${kit}`,
  start: { dateTime: '2027-01-21T08:00:00+11:00' }, location: 'CLV'
})

describe('loan implants ask the distributor for the implants only', () => {
  it('names them as implants only, never the set', () => {
    const b = describeBooking(ev('Diplomat (Consignment) / Global BMD PLIF (Consignment + loan implants)'))
    expect(b.loans.e4).toEqual([`Global BMD PLIF ${IMPLANTS_ONLY}`])
    expect(b.loans.signus).toBeUndefined()
  })
  it('a Mariner implant bank does not ask for the navigation instruments', () => {
    expect(loanExtrasFor('device', [`Mariner MIS ${IMPLANTS_ONLY}`])).toEqual([])
    expect(loanExtrasFor('device', ['Mariner MIS']).length).toBe(1)
  })
})
