import { describe, it, expect } from 'vitest'
import { attendanceTitle } from './_googleCalendar.js'
import { staffOnForm, attendeesFor } from './_usageCase.js'

// Brent, 9 Dec 2026: "Aimee had written Aimee and Ben on the bottom of the
// usage … it dropped Ben's name." Invented patient.
describe('everyone written on the usage form attended', () => {
  it('reads every staff name in the rep line, in roster spelling', () => {
    expect(staffOnForm('Aimee and Ben')).toEqual(['Aimee', 'Ben'])
    expect(staffOnForm('Matthew / aimee')).toEqual(['Mat', 'Aimee'])
    expect(staffOnForm('Benjamin? no — Bens')).toEqual([])
    expect(staffOnForm('')).toEqual([])
  })
  it('adds them all to the booking, without repeating anyone', () => {
    expect(attendanceTitle('Testa DIPLOMAT - Thani', ['Aimee', 'Ben'])).toBe('Testa DIPLOMAT - Thani (Aimee/Ben)')
    expect(attendanceTitle('Testa DIPLOMAT - Thani (Aimee)', ['Aimee', 'Ben'])).toBe('Testa DIPLOMAT - Thani (Aimee/Ben)')
    expect(attendanceTitle('Testa DIPLOMAT - Thani (Ben/Aimee)', ['Aimee', 'Ben'])).toBe(null)
    expect(attendanceTitle('Testa DIPLOMAT - Thani', ['Aimee'])).toBe('Testa DIPLOMAT - Thani (Aimee)')
  })
})

describe('a bracket that is not our people', () => {
  it('is left alone and the names added after it', () => {
    expect(attendanceTitle('Testa DIPLOMAT - Thani (Consignment)', ['Aimee', 'Ben'])).toBe('Testa DIPLOMAT - Thani (Consignment) (Aimee/Ben)')
  })
})

describe('no name written on the form', () => {
  it('falls back to whoever scanned it', () => {
    expect(attendeesFor('', 'Mat')).toEqual(['Mat'])
    expect(attendeesFor('illegible', 'Mat')).toEqual(['Mat'])
  })
  it('uses the names written, not the scanner, when there are some', () => {
    expect(attendeesFor('Aimee and Ben', 'Toni')).toEqual(['Aimee', 'Ben'])
  })
})
