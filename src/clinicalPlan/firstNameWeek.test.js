import { describe, it, expect } from 'vitest'
import { buildWeekPlan } from './buildWeekPlan.js'
import { weekWindowFor } from './week.js'
import { firstNameFrom } from './firstName.js'

// Brent, 21 Dec 2026: two patients with one surname in a week — the Cases page
// shows the first name, as the Case tracker does. Invented names only.
const ev = (id, day, desc, start = '09:00') => ({
  id, summary: 'Example DIPLOMAT - Thani', colorId: '2', location: 'CLV',
  description: `Surgeon: Thani\nPatient: Example\nHospital: CLV\n${desc}`,
  start: { dateTime: `${day}T${start}:00+11:00` }, end: { dateTime: `${day}T10:00:00+11:00` }
})
const cases = plan => plan.days.flatMap(d => d.casesByHospital.flatMap(g => g.cases))

describe('first names on the Cases page', () => {
  it('a surname twice in a week carries each first name', () => {
    const plan = buildWeekPlan([
      ev('a', '2026-12-21', 'Patient: Sam Example'),
      ev('b', '2026-12-24', 'Patient: Example, Jo')
    ], weekWindowFor('2026-12-21'), { generatedAt: '2026-12-21T08:00:00+11:00' })
    expect(cases(plan).map(c => c.firstName).sort()).toEqual(['Jo', 'Sam'])
  })

  it('a surname once that week shows no first name', () => {
    const plan = buildWeekPlan([ev('a', '2026-12-21', 'Patient: Sam Example')],
      weekWindowFor('2026-12-21'), { generatedAt: '2026-12-21T08:00:00+11:00' })
    expect(cases(plan)[0].firstName).toBeUndefined()
  })

  it('reads the line however it is written', () => {
    expect(firstNameFrom('Patient: Example\n\nPatient: Sam Example', 'Example')).toBe('Sam')
    expect(firstNameFrom('Patient: Example', 'Example')).toBe('')
  })
})
