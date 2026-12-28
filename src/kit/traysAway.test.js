import { describe, it, expect } from 'vitest'
import { traysAway } from './loanSets.js'

// Brent, 21 Dec 2026: trays moved on their own are flagged to come back. Invented.
describe('trays away from their set', () => {
  const kit = { id: 'd1', name: 'Diplomat 1', kitLabel: 'Ibbett kit', system: 'Diplomat', home: 'CLV', at: 'CLV',
    trayAt: { 'Torque & Reduction': { at: 'RHH', caseDate: '2026-12-18', surname: 'Example' }, 'Pedicle Screws': { at: 'RHH', caseDate: '2026-12-18', surname: 'Example' }, Power: { at: 'office' } } }
  it('one line per place and case, past cases marked', () => {
    const out = traysAway([kit, { id: 'x', home: 'CLV', at: 'CLV' }], '2026-12-21')
    expect(out.map(a => [a.at, a.trays, a.stale])).toEqual([['RHH', ['Torque & Reduction', 'Pedicle Screws'], true], ['office', ['Power'], true]])
    expect(traysAway([kit], '2026-12-10')[0].stale).toBe(false)
  })
})
