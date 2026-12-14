import { describe, it, expect } from 'vitest'
import { toilOverflow, toilSplit, contractFor } from './timesheetRules.js'

// Mat Usher, 30 Nov – 13 Dec 2026 (Brent, 14 Dec 2026). He submitted 71h when
// only Fri 4 Dec's TOIL (7.6h) was approved; Fri 11 Dec's (6.6h) came after.
const CATS = [{ key: 'ordinary', kind: 'ordinary' }, { key: 'toil_accrued', kind: 'toil' }]
const DAYS = []
for (let d = new Date('2026-11-30T00:00:00Z'); DAYS.length < 14; d.setUTCDate(d.getUTCDate() + 1)) DAYS.push(d.toISOString().slice(0, 10))
const weekdays = DAYS.filter((_, i) => i % 7 < 5)
// 71h worked across the weekdays he was not off (not 4 or 11 Dec).
const worked = weekdays.filter(d => d !== '2026-12-04' && d !== '2026-12-11')
const typed = { ordinary: Object.fromEntries(worked.map((d, i) => [d, i < 7 ? 8.9 : 8.7])) }
const sum = o => Math.round(Object.values(o || {}).reduce((s, v) => s + v, 0) * 100) / 100

describe("Mat's TOIL when leave is added after he submitted", () => {
  const contract = contractFor('mat@technomed.com.au')
  it('has a 76h contract that banks the excess', () => {
    expect(contract).toMatchObject({ fortnightHours: 76, overflowToToil: true })
    expect(sum(typed.ordinary)).toBe(71)
  })
  it('at submit, with 7.6h of leave: 68.4 Ordinary + 2.6 TOIL Accrued', () => {
    const at = toilOverflow({ entries: typed, categories: CATS, days: DAYS, contract, leaveHours: 7.6 })
    expect(sum(at.entries.ordinary)).toBe(68.4)
    expect(sum(at.entries.toil_accrued)).toBe(2.6)
  })
  it('at approval, with 14.2h: 61.8 Ordinary + 9.2 TOIL Accrued', () => {
    const at = toilOverflow({ entries: typed, categories: CATS, days: DAYS, contract, leaveHours: 7.6 })
    const split = toilSplit({ entries: at.entries, moved: at.moved, categories: CATS, days: DAYS, contract, leaveHours: 14.2 })
    expect(split.was).toEqual({ ordinary: 68.4, toil: 2.6 })
    expect(split.now).toEqual({ ordinary: 61.8, toil: 9.2 })
    expect(split.banked).toBe(9.2)
    expect(split.limit).toBe(61.8)
  })
  it('Ordinary never goes over 76 less leave and TOIL taken', () => {
    for (const leave of [0, 7.6, 14.2, 22.8, 38]) {
      const split = toilSplit({ entries: typed, categories: CATS, days: DAYS, contract, leaveHours: leave })
      expect(split.now.ordinary).toBeLessThanOrEqual(Math.max(0, 76 - leave) + 0.001)
      expect(Math.round((split.now.ordinary + split.now.toil) * 100) / 100).toBe(71)
    }
  })
  it('working it out again changes nothing when the leave has not changed', () => {
    const at = toilOverflow({ entries: typed, categories: CATS, days: DAYS, contract, leaveHours: 7.6 })
    const split = toilSplit({ entries: at.entries, moved: at.moved, categories: CATS, days: DAYS, contract, leaveHours: 7.6 })
    expect(split.entries).toEqual(at.entries)
  })
  it('is nothing for someone with no contract that banks the excess', () => {
    expect(toilSplit({ entries: typed, categories: CATS, days: DAYS, contract: contractFor('april@technomed.com.au'), leaveHours: 0 })).toBeNull()
  })
})
