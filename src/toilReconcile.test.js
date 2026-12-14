import { describe, it, expect } from 'vitest'
import { undoToilOverflow, toilReconcile, toilOverflow } from './timesheetRules.js'

// Brent, 14 Dec 2026: 71h typed, 7.6h of TOIL applied for at submit (2.6h
// banked), then 6.6h more TOIL approved afterwards. Start balance 10.96h.
const categories = [{ key: 'ordinary', kind: 'ordinary' }, { key: 'toil_accrued', kind: 'toil' }]
const contract = { fortnightHours: 76, overflowToToil: true }
const days = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10))
const typed = {}
;['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].forEach((d, i) => { typed[d] = i < 7 ? 9 : 8 })

describe('TOIL banked when leave changes after submitting', () => {
  const atSubmit = toilOverflow({ entries: { ordinary: typed }, categories, days, contract, leaveHours: 7.6 })
  it('banked 2.6h at submit', () => expect(atSubmit.excess).toBe(2.6))
  it('puts the moved hours back exactly', () => {
    expect(undoToilOverflow(atSubmit.entries, atSubmit.moved, categories)).toEqual({ ordinary: typed })
  })
  it('reconciles to 5.96h after the pay run, banking 9.2h', () => {
    const sum = toilReconcile({ entries: atSubmit.entries, moved: atSubmit.moved, categories, contract, leaveTotal: 14.2, typed: 0, advance: 14.2, balance: 10.96 })
    expect(sum).toMatchObject({ worked: 71, banked: 9.2, taken: 14.2, start: 10.96, end: 5.96 })
  })
  it('goes below zero when more is taken than banked and held', () => {
    expect(toilReconcile({ entries: { ordinary: { '2026-11-30': 7.6 } }, categories, contract, leaveTotal: 0, typed: 10, balance: 2 }).end).toBe(-8)
  })
})
