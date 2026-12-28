// Toni, 21 Dec 2026: two cases in one week with the same surname show the first
// name; Brent: "Just display the first name, don't give the option to add it."
import { describe, it, expect } from 'vitest'
import { sameSurnameInWeek, patientLabel, firstNameFrom, exportTable, applyEdit } from './model.js'

const row = (id, date, patient, extra = {}) => ({ id, date, f: { patient }, ...extra })

describe('same surname in a week', () => {
  it('flags two live cases with one surname in the same Monday-to-Sunday week', () => {
    const rows = [row('a', '2027-01-04', 'Example'), row('b', '2027-01-08', 'EXAMPLE'), row('c', '2027-01-05', 'Other')]
    expect([...sameSurnameInWeek(rows)].sort()).toEqual(['a', 'b'])
  })
  it('not across weeks, and not a cancelled case', () => {
    expect(sameSurnameInWeek([row('a', '2027-01-08', 'Example'), row('b', '2027-01-11', 'Example')]).size).toBe(0)
    expect(sameSurnameInWeek([row('a', '2027-01-04', 'Example'), row('b', '2027-01-05', 'Example', { calendar: { cancelled: true } })]).size).toBe(0)
  })
})

describe('the first name comes from the booking', () => {
  const desc = 'Surgeon: Thani\nPatient: Example\nDate: 4/1/2027\n\nEntered by Brent\n\nPatient: Sam Example'
  it('reads "Patient: Sam Example" and "Patient: Example, Sam"', () => {
    expect(firstNameFrom(desc, 'Example')).toBe('Sam')
    expect(firstNameFrom('Patient: EXAMPLE, SAM', 'Example')).toBe('Sam')
    expect(firstNameFrom('Pt: Mary-Jo Example (UR 12345)', 'Example')).toBe('Mary-Jo')
  })
  it('nothing when only the surname is written', () => {
    expect(firstNameFrom('Patient: Example\nNotes: none', 'Example')).toBe('')
  })
  it('is shown only where asked, and cannot be typed', () => {
    const r = row('a', '2027-01-04', 'Example', { calendar: { firstName: 'Sam' } })
    expect(patientLabel(r)).toBe('Example')
    expect(patientLabel(r, true)).toBe('Example, Sam')
    expect(applyEdit(r, { field: 'firstName', value: 'X', expect: '' }).error).toBeTruthy()
  })
  it('the download names both twins', () => {
    const rows = [row('a', '2027-01-04', 'Example', { calendar: { firstName: 'Sam' } }), row('b', '2027-01-06', 'Example', { calendar: { firstName: 'Jo' } })]
    const { header, body } = exportTable(rows, { isAdmin: false })
    expect(body.map(b => b[header.indexOf('Patient')])).toEqual(['Example, Sam', 'Example, Jo'])
  })
})
