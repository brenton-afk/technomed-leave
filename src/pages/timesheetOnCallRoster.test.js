import { describe, it, expect } from 'vitest'
import { withRoster } from './Timesheets.jsx'

describe('the on-call row on screen (Brent, 21 Dec 2026)', () => {
  const roster = { '2027-01-15': 7, '2027-01-16': 24 }
  it('the roster fills days the person has not changed', () => {
    expect(withRoster({ on_call: { '2027-01-15': 3 } }, roster, [])).toEqual({ on_call: roster })
  })
  it('their own days stand, a cleared one as 0', () => {
    expect(withRoster({ on_call: { '2027-01-15': 3, '2027-01-16': 0 } }, roster, ['2027-01-15', '2027-01-16']))
      .toEqual({ on_call: { '2027-01-15': 3, '2027-01-16': 0 } })
  })
})
