import { describe, it, expect } from 'vitest'
import { withCallInsAdded, withCallInsTakenBack } from './timesheet/agent.js'

const record = {
  email: 'someone@example.com', periodStart: '2026-12-14', status: 'submitted',
  days: Array.from({ length: 14 }, (_, i) => `2026-12-${String(14 + i).padStart(2, '0')}`),
  entries: { ordinary: { '2026-12-14': 8 } },
  totals: { totalHours: 8, callouts: 0, byCategory: { ordinary: 8 } }
}
const call = { id: 'case-1', day: '2026-12-23', title: 'Example DIPLOMAT - Thani (Aimee)' }

describe('a call-in found after the timesheet went in', () => {
  it('is added to the submitted record, counted and noted', () => {
    const { record: r } = withCallInsAdded(record, [call], '2026-12-24T00:00:00Z')
    expect(r.entries.call_in).toEqual({ '2026-12-23': 1 })
    expect(r.totals.callouts).toBe(1)
    expect(r.totals.totalHours).toBe(8)
    expect(r.autoCallIns).toEqual(['case-1'])
    expect(r.warnings.at(-1)).toMatch(/Call-in added after submitting \(23\/12\)/)
  })

  it('never twice, and never one taken off', () => {
    const once = withCallInsAdded(record, [call]).record
    expect(withCallInsAdded(once, [call])).toBeNull()
    expect(withCallInsAdded({ ...record, offCallIns: ['case-1'] }, [call])).toBeNull()
  })

  it('not for a day outside the fortnight', () => {
    expect(withCallInsAdded(record, [{ ...call, day: '2026-12-29' }])).toBeNull()
  })
})

describe('withCallInsTakenBack', () => {
  const rec = {
    days: ['2026-12-21'], entries: { call_in: { '2026-12-21': 2 } },
    totals: { byCategory: { call_in: 2 }, callouts: 2 },
    autoCallIns: ['bad', 'tapped'], callInsTappedBy: { tapped: 'Ben' }
  }
  it('takes off a call-in the portal logged', () => {
    const out = withCallInsTakenBack(rec, [{ id: 'bad', day: '2026-12-21' }])
    expect(out.record.entries.call_in['2026-12-21']).toBe(1)
    expect(out.record.autoCallIns).toEqual(['tapped'])
    expect(out.record.totals.callouts).toBe(1)
    expect(out.record.warnings[0]).toMatch(/taken off \(21\/12\)/)
  })
  it('never one tapped on the case', () => {
    expect(withCallInsTakenBack(rec, [{ id: 'tapped', day: '2026-12-21' }])).toBeNull()
  })
})
