import { describe, it, expect } from 'vitest'
import {
  ROSTER_2027, seedRoster, checkChange, applyChange, changedWeekends, suggest, cannotTake,
  benHasBoys, isFriday, weekendOf, onCallTitle, personByFirst
} from './onCallRoster.js'
import { onCallOn } from './buildWeekPlan.js'
import { whoIsOnCall } from './onCall.js'

const email = n => personByFirst(n).email
const TODAY = '2026-12-05'

describe('the 2027 on-call roster (Brent, 5 Dec 2026)', () => {
  it('is every Friday from 8 Jan to 25 Jun 2027, one person each, in the adopted order', () => {
    const fridays = Object.keys(ROSTER_2027)
    expect(fridays).toHaveLength(25)
    expect(fridays.every(isFriday)).toBe(true)
    expect(fridays[0]).toBe('2027-01-08')
    expect(fridays.at(-1)).toBe('2027-06-25')
    expect(ROSTER_2027['2027-01-08']).toBe('Aimee')
    expect(ROSTER_2027['2027-02-05']).toBe('Brent')
    expect(ROSTER_2027['2027-02-19']).toBe('Mat')
    expect(ROSTER_2027['2027-03-12']).toBe('Ben')
  })

  it('never has Ben on call on a weekend he has the boys', () => {
    for (const [friday, who] of Object.entries(ROSTER_2027)) {
      if (who === 'Ben') expect(benHasBoys(friday)).toBe(false)
    }
    expect(benHasBoys('2027-01-08')).toBe(true)
    expect(benHasBoys('2027-01-22')).toBe(true)
    expect(benHasBoys('2027-01-15')).toBe(false)
  })

  it('titles a weekend the way the team writes it, and the portal reads it back', () => {
    expect(onCallTitle('Aimee')).toBe('Aimee on Call 5:00pm Fri - 7:30am Mon')
    expect(whoIsOnCall(onCallTitle('Mat'))?.firstName).toBe('Mat')
  })

  it('reads the weekend a day falls in', () => {
    expect(weekendOf('2027-01-09')).toBe('2027-01-08')
    expect(weekendOf('2027-01-10')).toBe('2027-01-08')
    expect(weekendOf('2027-01-11')).toBe(null)
  })
})

describe('a swap or a cover', () => {
  const roster = seedRoster()
  const swap = { kind: 'swap', from: email('Ben'), to: email('Aimee'), give: '2027-01-15', take: '2027-03-19' }

  it('trades two weekends, and only those', () => {
    expect(checkChange(roster, swap, TODAY)).toBe(null)
    const next = applyChange(roster, swap)
    expect(next.weekends['2027-01-15']).toBe(email('Aimee'))
    expect(next.weekends['2027-03-19']).toBe(email('Ben'))
    expect(next.weekends['2027-01-22']).toBe(email('Aimee'))
    expect(next.version).toBe(2)
    expect(roster.weekends['2027-01-15']).toBe(email('Ben'))
    expect(changedWeekends(swap)).toEqual([
      { friday: '2027-01-15', from: email('Ben'), to: email('Aimee') },
      { friday: '2027-03-19', from: email('Aimee'), to: email('Ben') }
    ])
  })

  it('a cover gives the weekend away, nothing back', () => {
    const cover = { kind: 'cover', from: email('Mat'), to: email('Ben'), give: '2027-02-19' }
    expect(checkChange(roster, cover, TODAY)).toBe(null)
    const next = applyChange(roster, cover)
    expect(next.weekends['2027-02-19']).toBe(email('Ben'))
    expect(changedWeekends(cover)).toHaveLength(1)
  })

  it('refuses a weekend that is not yours, or not theirs, or already started', () => {
    expect(checkChange(roster, { ...swap, give: '2027-01-08' }, TODAY)).toMatch(/not yours/)
    expect(checkChange(roster, { ...swap, take: '2027-01-29' }, TODAY)).toMatch(/not Aimee's/)
    expect(checkChange(roster, swap, '2027-02-01')).toMatch(/started/)
    expect(checkChange(roster, { ...swap, to: 'someone@example.com' }, TODAY)).toMatch(/roster/)
    expect(checkChange(roster, { ...swap, to: swap.from }, TODAY)).toMatch(/someone else/)
  })
})

describe('suggestions', () => {
  const roster = seedRoster()

  it('never offers a weekend to someone on leave — Brent until 11 Jan 2027', () => {
    const away = { [email('Brent')]: [{ from: '2026-12-20', to: '2027-01-11' }] }
    expect(cannotTake(email('Brent'), '2027-01-08', roster.weekends, away)).toBe('on leave')
    const cover = suggest(roster, { kind: 'cover', from: email('Aimee'), give: '2027-01-08', away })
    expect(cover.map(s => s.firstName)).not.toContain('Brent')
  })

  it('never puts Ben on a boys weekend, or anyone on three in a row', () => {
    const forBen = suggest(roster, { kind: 'swap', from: email('Ben'), give: '2027-03-12', today: TODAY, limit: 30 })
    expect(forBen.every(s => !benHasBoys(s.friday))).toBe(true)
    // Brent already has 5 and 12 Feb: 29 Jan or 19 Feb would make three in a row.
    expect(cannotTake(email('Brent'), '2027-01-29', roster.weekends)).toBe('three weekends in a row')
    expect(cannotTake(email('Brent'), '2027-02-19', roster.weekends)).toBe('three weekends in a row')
  })

  it('offers the nearest weekends first, both people able to do them', () => {
    const list = suggest(roster, { kind: 'swap', from: email('Mat'), give: '2027-02-19', to: email('Aimee'), today: TODAY })
    expect(list.length).toBeGreaterThan(0)
    expect(list.every(s => s.email === email('Aimee'))).toBe(true)
    const gaps = list.map(s => Math.abs(s.weeksAway))
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b))
  })
})

describe('the Cases page shows who is on call', () => {
  const entry = { title: 'Aimee on Call 5:00pm Fri - 7:30am Mon', allDay: true, startDate: '2027-01-08', endDate: '2027-01-12' }

  it('on Friday to Sunday, not the Monday the entry ends on', () => {
    expect(onCallOn([entry], '2027-01-08')).toBe('Aimee')
    expect(onCallOn([entry], '2027-01-10')).toBe('Aimee')
    expect(onCallOn([entry], '2027-01-11')).toBe(null)
  })

  it('the team\'s older entries end on the Sunday, and Sunday shows (Brent, 5 Dec 2026)', () => {
    const old = { title: 'Mat on Call 5:00pm Fri - 7:30 Mon', allDay: true, startDate: '2026-12-18', endDate: '2026-12-21' }
    expect(onCallOn([old], '2026-12-19')).toBe('Mat')
    expect(onCallOn([old], '2026-12-20')).toBe('Mat')
  })

  it('reads the Christmas cover entries too', () => {
    const xmas = { title: 'Ben ON-CALL (0700 Sunday - 0700 Thursday)', allDay: true, startDate: '2026-12-27', endDate: '2026-12-31' }
    expect(onCallOn([xmas], '2026-12-28')).toBe('Ben')
    expect(onCallOn([{ title: 'Invented booking - Gupta', allDay: false }], '2026-12-28')).toBe(null)
  })
})
