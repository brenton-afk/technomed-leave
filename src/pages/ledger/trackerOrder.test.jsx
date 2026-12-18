import { describe, it, expect } from 'vitest'
import { byDate } from './CaseTracker.jsx'

const rows = [
  { id: 'a', date: '2026-12-03' },
  { id: 'b', date: '2026-12-15' },
  { id: 'n', date: '' },
  { id: 'c', date: '2026-12-09' },
  { id: 'd', date: '2026-12-15' },
]

describe('case tracker date order', () => {
  it('puts the most recent cases at the top by default, undated last', () => {
    expect(byDate(rows).map(r => r.id)).toEqual(['b', 'd', 'c', 'a', 'n'])
  })
  it('oldest first on request, undated still last', () => {
    expect(byDate(rows, 'oldest').map(r => r.id)).toEqual(['a', 'c', 'b', 'd', 'n'])
  })
  it('leaves the list it was given alone', () => {
    byDate(rows)
    expect(rows[0].id).toBe('a')
  })
})
