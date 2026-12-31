import { describe, it, expect } from 'vitest'
import { onCallOn } from './buildWeekPlan.js'
import { blockHours } from './onCall.js'

// Brent, 31 Dec 2026: Ben's Christmas block ends 0700 Thursday and Mat's
// starts then; both all-day entries cover the Thursday.
const ben = { allDay: true, startDate: '2026-12-27', endDate: '2027-01-01', title: 'Ben ON-CALL (0700 Sunday - 0700 Thursday)' }
const mat = { allDay: true, startDate: '2026-12-31', endDate: '2027-01-05', title: 'Mat ON-CALL (0700 Thursday - 0700 Monday)' }

describe('on-call handover day', () => {
  it('shows the person who took over that morning', () => {
    expect(onCallOn([ben, mat], '2026-12-31')).toBe('Mat')
    expect(onCallOn([mat, ben], '2026-12-31')).toBe('Mat')
  })
  it('keeps each person on their own days', () => {
    expect(onCallOn([ben], '2026-12-30')).toBe('Ben')
    expect(onCallOn([mat], '2027-01-02')).toBe('Mat')
  })
  it('pays the handover day to both, split at 0700', () => {
    expect(blockHours({ title: ben.title, date: ben.startDate, endDate: ben.endDate })).toEqual({
      '2026-12-27': 17, '2026-12-28': 24, '2026-12-29': 24, '2026-12-30': 24, '2026-12-31': 7
    })
    expect(blockHours({ title: mat.title, date: mat.startDate, endDate: mat.endDate })).toEqual({
      '2026-12-31': 17, '2027-01-01': 24, '2027-01-02': 24, '2027-01-03': 24, '2027-01-04': 7
    })
  })
})
