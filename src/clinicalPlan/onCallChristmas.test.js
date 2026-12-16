import { describe, it, expect } from 'vitest'
import { onCallOpenOn, openOnCall } from './onCall.js'

describe('on-call hours typed over Christmas', () => {
  it('the window is Christmas only', () => {
    expect(onCallOpenOn('2026-12-22')).toBe(true)
    expect(onCallOpenOn('2027-01-10')).toBe(true)
    expect(onCallOpenOn('2026-12-13')).toBe(false)
    expect(onCallOpenOn('2027-01-11')).toBe(false)
  })
  it('what is typed stands, blank included, and differences are listed', () => {
    const days = ['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23']
    const roster = { '2026-12-19': 24, '2026-12-20': 24 }
    const typed = { '2026-12-19': 0, '2026-12-22': 7, '2026-12-23': 24 }
    const { byDay, changed } = openOnCall(typed, roster, days)
    expect(byDay).toEqual({ '2026-12-22': 7, '2026-12-23': 24 })
    expect(changed.map(c => c.day)).toEqual(['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23'])
  })
  it('the roster kept as it was is no change', () => {
    const { changed } = openOnCall({ '2026-12-19': 24 }, { '2026-12-19': 24 }, ['2026-12-19'])
    expect(changed).toEqual([])
  })
})
