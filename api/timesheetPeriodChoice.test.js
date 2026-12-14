import { describe, it, expect } from 'vitest'
import { periodChoices } from './_fortnight.js'

// Toni, 14 Dec 2026: on the Monday her timesheet was due, the screen opened on
// the fortnight that started that day, with no way back to the one she owed.
const at = s => Date.parse(s)

describe('which fortnight the timesheet screen opens on', () => {
  it('on the Monday it is due, opens on the fortnight just ended and offers both', () => {
    const r = periodChoices(at('2026-12-13T22:00:00Z')) // Mon 14 Dec, 9am Hobart
    expect(r.open.start).toBe('2026-11-30')
    expect(r.choices.map(c => c.start)).toEqual(['2026-11-30', '2026-12-14'])
  })
  it('after noon Monday too, still offering last fortnight', () => {
    const r = periodChoices(at('2026-12-14T03:00:00Z')) // 2pm Hobart
    expect(r.open.start).toBe('2026-11-30')
  })
  it('once last fortnight is filed, opens on this one but keeps the switch', () => {
    const r = periodChoices(at('2026-12-13T22:00:00Z'), ['2026-11-30'])
    expect(r.open.start).toBe('2026-12-14')
    expect(r.choices).toHaveLength(2)
  })
  it('from Thursday only this fortnight', () => {
    const r = periodChoices(at('2026-12-16T22:00:00Z')) // Thu 17 Dec
    expect(r.open.start).toBe('2026-12-14')
    expect(r.choices).toHaveLength(1)
  })
  it('during the fortnight, before Monday, only this fortnight', () => {
    const r = periodChoices(at('2026-12-12T22:00:00Z')) // Sun 13 Dec
    expect(r.open.start).toBe('2026-11-30')
    expect(r.choices).toHaveLength(1)
  })
})
