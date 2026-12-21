// Toni, 21 Dec 2026: two cases in one week with the same surname — add the first name.
import { describe, it, expect } from 'vitest'
import { sameSurnameInWeek, patientLabel, applyEdit, exportTable } from './model.js'

const row = (id, date, patient, extra = {}) => ({ id, date, f: { patient, ...extra.f }, ...extra })

describe('same surname in a week', () => {
  it('flags two live cases with one surname in the same Monday-to-Sunday week', () => {
    const rows = [row('a', '2027-01-04', 'Example'), row('b', '2027-01-08', 'EXAMPLE'), row('c', '2027-01-05', 'Other')]
    expect([...sameSurnameInWeek(rows)].sort()).toEqual(['a', 'b'])
  })
  it('not across weeks, and not a cancelled case', () => {
    expect(sameSurnameInWeek([row('a', '2027-01-08', 'Example'), row('b', '2027-01-11', 'Example')]).size).toBe(0)
    expect(sameSurnameInWeek([row('a', '2027-01-04', 'Example'), row('b', '2027-01-05', 'Example', { calendar: { cancelled: true } })]).size).toBe(0)
  })
  it('writes "Surname, First" once typed, and the first name can be saved and exported', () => {
    const r = row('a', '2027-01-04', 'Example')
    expect(patientLabel(r)).toBe('Example')
    const out = applyEdit(r, { field: 'firstName', value: 'Sam', expect: '', by: 'Toni', at: 'x' })
    expect(out.error).toBeFalsy()
    expect(patientLabel(out.row)).toBe('Example, Sam')
    const { header, body } = exportTable([out.row], { isAdmin: false })
    expect(body[0][header.indexOf('Patient')]).toBe('Example, Sam')
  })
})
