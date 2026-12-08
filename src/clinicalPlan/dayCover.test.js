import { describe, it, expect } from 'vitest'
import { holidayLeader, DAY_COVERS } from './teamLeader.js'

// Brent, 8 Dec 2026: "Brent covering Team leader this Friday" — that day only.
describe('one-day team leader cover', () => {
  it('Brent leads Fri 11 Dec 2026 and only that day', () => {
    expect(DAY_COVERS['2026-12-11']).toBe('brenton@technomed.com.au')
    expect(holidayLeader('2026-12-11')).toMatchObject({ firstName: 'Brent', setBy: 'day cover, 8 Dec 2026' })
    expect(holidayLeader('2026-12-12')).toBeNull()
  })
  it('the Christmas on-call leaders are unchanged', () => {
    expect(holidayLeader('2026-12-24')).toMatchObject({ firstName: 'Aimee' })
  })
})
