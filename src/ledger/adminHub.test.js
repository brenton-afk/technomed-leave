import { describe, it, expect } from 'vitest'
import { isComplete, resupplyOwed, commissionsOwing, RESUPPLY_OVERDUE_DAYS } from './model.js'
import { isOfficeAdmin } from '../officeAccess.js'

// Invented cases only.
const c = (date, f = {}, extra = {}) => ({ id: `${date}-${f.patient || 'x'}`, date, f: { patient: 'Testcase', hospital: 'Calvary', surgeon: 'Thani', system: 'Diplomat', ...f }, ...extra })
const today = '2026-12-15'

describe('a complete case (Brent, 15 Dec 2026)', () => {
  it('is every resupply in, or marked all resupplied', () => {
    expect(isComplete(c('2026-12-01', { signusResupply: '5.12.26' }), { today })).toBe(true)
    expect(isComplete(c('2026-12-01', { allResupplied: 'Complete' }), { today })).toBe(true)
    expect(isComplete(c('2026-12-01', { signusResupply: 'NA - loan' }), { today })).toBe(true)
  })
  it('is not complete while anything is partial, owed or still to come', () => {
    expect(isComplete(c('2026-12-01', { signusResupply: 'partial 5.12.26' }), { today })).toBe(false)
    expect(isComplete(c('2026-12-01'), { today })).toBe(false)
    expect(isComplete(c('2026-12-20', { signusResupply: '5.12.26' }), { today })).toBe(false)
    expect(isComplete(c('2026-12-01', { signusResupply: '5.12.26' }, { calendar: { cancelled: true } }), { today })).toBe(false)
    expect(isComplete(c('2026-12-01', { system: 'AIRO only' }), { today })).toBe(false)
  })
  it('counts a resupply the scanner recorded', () => {
    const row = c('2026-12-01', {}, { auto: { signusResupply: { value: '5.12.26', from: 'resupply' } } })
    expect(isComplete(row, { today })).toBe(true)
  })
})

describe('resupply owed', () => {
  it('lists past cases still waiting, partial or on back order, oldest first, overdue after the limit', () => {
    const rows = [
      c('2026-12-10'),
      c('2026-11-01', { signusResupply: 'partial 5.11.26' }),
      c('2026-12-01', { signusResupply: '5.12.26' }),
      c('2026-12-20'),
      c('2026-11-20', { allResupplied: 'Yes' })
    ]
    const out = resupplyOwed(rows, { today })
    expect(out.map(o => [o.row.date, o.state])).toEqual([['2026-11-01', 'partial'], ['2026-12-10', 'owed']])
    expect(out[0].overdue).toBe(true)
    expect(out[1].overdue).toBe(5 > RESUPPLY_OVERDUE_DAYS)
    expect(out[1].text).toMatch(/Nothing recorded/)
  })
})

describe("commission owed, in Toni's words", () => {
  it('overdue past 30 days, expect next report for an earlier month, not due this month', () => {
    const rows = [c('2026-10-20'), c('2026-11-25'), c('2026-12-05')]
    const st = Object.fromEntries(commissionsOwing(rows, { today }).map(o => [o.row.date, o.status]))
    expect(st).toEqual({ '2026-10-20': 'overdue', '2026-11-25': 'expect', '2026-12-05': 'notdue' })
  })
})

describe('office admin (Toni)', () => {
  it('Toni and the admins, nobody else', () => {
    expect(isOfficeAdmin('toni@technomed.com.au')).toBe(true)
    expect(isOfficeAdmin('brenton@technomed.com.au')).toBe(true)
    expect(isOfficeAdmin('mat@technomed.com.au')).toBe(false)
    expect(isOfficeAdmin('')).toBe(false)
  })
})
