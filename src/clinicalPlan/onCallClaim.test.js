import { describe, it, expect } from 'vitest'
import { claimedWeekends, weekendDaysOf } from './onCall.js'

// April, 13 Dec 2026: her on-call weekends are on no calendar the portal reads.
const DAYS = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 30 + i)); return d.toISOString().slice(0, 10)
})

describe('an on-call weekend claimed off the roster', () => {
  it('a tap on any day of it claims the whole weekend at 62 hours', () => {
    const out = claimedWeekends({ '2026-12-05': 24 }, {}, DAYS)
    expect(out.byDay).toEqual({ '2026-12-04': 7, '2026-12-05': 24, '2026-12-06': 24, '2026-12-07': 7 })
    expect(out.weekends).toEqual([{ from: '2026-12-04', to: '2026-12-07', hours: 62 }])
  })

  it('a typed number is never taken: the hours are the weekend’s', () => {
    expect(claimedWeekends({ '2026-12-04': 99 }, {}, DAYS).byDay['2026-12-04']).toBe(7)
  })

  it('a weekday is not a weekend', () => {
    expect(claimedWeekends({ '2026-12-02': 10 }, {}, DAYS).weekends).toEqual([])
    expect(weekendDaysOf('2026-12-02', DAYS)).toEqual({})
  })

  it('only the part inside the period counts', () => {
    const out = claimedWeekends({ '2026-12-11': 7 }, {}, DAYS)
    expect(out.byDay).toEqual({ '2026-12-11': 7, '2026-12-12': 24, '2026-12-13': 24 })
    expect(out.weekends[0].hours).toBe(55)
  })

  it('never on a weekend the roster already gives them', () => {
    const roster = { '2026-12-04': 7, '2026-12-05': 24, '2026-12-06': 24, '2026-12-07': 7 }
    expect(claimedWeekends({ '2026-12-05': 24 }, roster, DAYS).weekends).toEqual([])
  })
})
