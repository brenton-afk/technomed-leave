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
  it('not due to 45 days, expect next report to 75, overdue after (Toni\'s sheet)', () => {
    const rows = [c('2026-09-25'), c('2026-10-05'), c('2026-10-25'), c('2026-11-05'), c('2026-12-05')]
    const st = Object.fromEntries(commissionsOwing(rows, { today }).map(o => [o.row.date, o.status]))
    expect(st).toEqual({ '2026-09-25': 'overdue', '2026-10-05': 'expect', '2026-10-25': 'expect', '2026-11-05': 'notdue', '2026-12-05': 'notdue' })
  })
  it('only cases from 1 January 2026', () => {
    expect(commissionsOwing([c('2025-12-20'), c('2026-01-02')], { today }).map(o => o.row.date)).toEqual(['2026-01-02'])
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

describe('commission not owed (16 Dec 2026)', () => {
  const today2 = '2026-12-16'
  const owed = rows => commissionsOwing(rows, { today: today2 }).map(o => `${o.row.f.patient}:${o.dist}`)
  it('leaves out a system swapped on the day, n/a resupply and a removal', () => {
    const left = []
    const rows = [
      c('2026-10-06', { patient: 'Aa', system: 'Diplomat + E4 BMD (Dip changed to Mariner)' }),
      c('2026-10-08', { patient: 'Bb', system: 'Diplomat + E4 BMD - changed to Mariner' }),
      c('2026-11-06', { patient: 'Cc', system: 'Diplomat removal' }),
      c('2026-12-01', { patient: 'Dd', system: 'Diplomat', signusResupply: 'NA - no signus usage' }),
      c('2026-12-09', { patient: 'Ee', system: 'Diplomat' })
    ]
    const list = commissionsOwing(rows, { today: today2, leftOut: left })
    const keys = list.map(o => `${o.row.f.patient}:${o.dist}`)
    expect(keys).toContain('Ee:signus')
    expect(keys).toContain('Aa:e4')
    expect(keys).toContain('Bb:e4')
    expect(keys).not.toContain('Aa:signus')
    expect(keys).not.toContain('Bb:signus')
    expect(keys).not.toContain('Cc:signus')
    expect(keys).not.toContain('Dd:signus')
    expect(left.map(l => l.why)).toEqual(expect.arrayContaining(['System changed on the day', 'Removal — no implants used']))
    expect(owed([c('2026-11-01', { system: 'Diplomat removal' }, { scans: { signus: { sent: '2026-11-02' } } })])).toEqual(['Testcase:signus'])
  })
})
