import { describe, it, expect } from 'vitest'
import { kitTitle, staleTitle } from './EditBooking.jsx'

// "Issue with portal not changing/updating the KIT/system in the TITLE / event
// heading in the google calendar" — Toni, 3 Nov 2026, on the Diplomat to
// Mariner cases. Titles as the team writes them; invented patients.

describe('the kit in the title follows the kit field', () => {
  it('swaps the system the way the team writes it', () => {
    expect(kitTitle('Testa DIPLOMAT - Dubey', 'Diplomat (Consignment)', 'Mariner MIS (TM Loan)').proposed)
      .toBe('Testa MARINER MIS - Dubey')
  })

  it('swaps one system on a line of several and leaves the rest as typed', () => {
    expect(kitTitle('Testa DIPLOMAT / E4 GLOBAL BMD PLIF CAGE / SPINAL - Thani (Mat)',
      'Diplomat (Consignment) / E4 Global BMD PLIF cage (Consignment)',
      'Mariner MIS (Distributor Loan) / E4 Global BMD PLIF cage (Consignment)').proposed)
      .toBe('Testa MARINER MIS / E4 GLOBAL BMD PLIF CAGE / SPINAL - Thani (Mat)')
  })

  it('takes a system off cleanly', () => {
    expect(kitTitle('Testa DIPLOMAT + E4 BMD - Gupta', 'Diplomat + Global BMD PLIF', 'Global BMD PLIF').proposed)
      .toBe('Testa E4 BMD - Gupta')
  })

  it('leaves a title that never named the kit', () => {
    expect(kitTitle('Booking', 'Diplomat', 'Mariner')).toBeNull()
  })

  it('leaves the title alone when the systems did not change', () => {
    expect(kitTitle('Testa DIPLOMAT - Dubey', 'Diplomat', 'Diplomat (Consignment)')).toBeNull()
  })

  it('goes with a surgeon change in one save', () => {
    const stale = staleTitle('Testa DIPLOMAT - Dubey', { kit: 'Diplomat', surgeon: 'Dubey' }, { kit: 'Mariner', surgeon: 'Gupta' })
    expect(stale.proposed).toBe('Testa MARINER - Gupta')
  })

  // Toni, 7 Dec 2026: "the changes come across to the description field, but
  // the title of the event remains incorrect."
  it('adds a system put beside the one the title names', () => {
    expect(kitTitle('Testa DIPLOMAT - Dubey (Brent)', 'Diplomat (Consignment)',
      'Diplomat (Consignment) / Mariner MIS (Consignment)').proposed)
      .toBe('Testa DIPLOMAT / MARINER MIS - Dubey (Brent)')
  })

  it('never writes the Outrigger on standby into the title', () => {
    expect(kitTitle('Testa DIPLOMAT - Dubey', 'Diplomat', 'Diplomat / Mariner Outrigger (DNO) (Consignment)')).toBeNull()
  })

  it('replaces an old kit line the title carried as typed', () => {
    expect(kitTitle('Testa WILL LIAISE C TECHNOMED; SPINAL - Thani', 'Will liaise c Technomed; Spinal', 'Diplomat (Consignment)').proposed)
      .toBe('Testa DIPLOMAT - Thani')
  })

  it('puts the kit into a title that had none', () => {
    expect(kitTitle('Testa - Gupta (Mat)', '', 'Mariner MIS (Consignment)').proposed)
      .toBe('Testa MARINER MIS - Gupta (Mat)')
    expect(staleTitle('Testa - Gupta', { kit: '' }, { kit: 'Cylox (Consignment)' }).proposed)
      .toBe('Testa CYLOX - Gupta')
  })

  it('leaves a title with words it cannot place', () => {
    expect(kitTitle('Testa ACDF - Ibbett', '', 'Dakota (Consignment)')).toBeNull()
  })
})

