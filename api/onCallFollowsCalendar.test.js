import { describe, it, expect, vi } from 'vitest'
vi.mock('./_redis.js', async (orig) => ({ ...(await orig()), redis: vi.fn() }))
import { withRosterOnCall, ownDays } from './timesheet/agent.js'
import { STAFF } from '../src/staffConfig.js'

const who = n => STAFF.find(s => s.firstName === n)
const days = (from, to) => {
  const out = []
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10))
  return out
}
const period = { start: '2027-01-11', end: '2027-01-24', days: days('2027-01-11', '2027-01-24') }
const roster = title => async () => ({ onCallEntries: [{ title, date: '2027-01-15', endDate: '2027-01-19' }] })

describe('on call follows the calendar, and staff may change it (Brent, 21 Dec 2026)', () => {
  it('days the person did not change are the roster as it is now', async () => {
    const out = await withRosterOnCall({ on_call: { '2027-01-16': 5 } }, who('Ben'), period, roster('Ben on Call 5:00pm Fri - 7:30am Mon'), { own: [] })
    expect(out.entries.on_call).toEqual({ '2027-01-15': 7, '2027-01-16': 24, '2027-01-17': 24, '2027-01-18': 7 })
    expect(out.changed).toEqual([])
  })
  it('a day the person changed stands, blank included, and Erin is told', async () => {
    const out = await withRosterOnCall({ on_call: { '2027-01-16': 10 } }, who('Ben'), period, roster('Ben on Call 5:00pm Fri - 7:30am Mon'), { own: ['2027-01-16', '2027-01-17'] })
    expect(out.entries.on_call).toEqual({ '2027-01-15': 7, '2027-01-16': 10, '2027-01-18': 7 })
    expect(out.changed).toEqual([{ day: '2027-01-16', hours: 10, roster: 24 }, { day: '2027-01-17', hours: 0, roster: 24 }])
    expect(out.own).toEqual(['2027-01-16', '2027-01-17'])
  })
  it('a weekend swapped in the calendar moves with it', async () => {
    const out = await withRosterOnCall({ on_call: { '2027-01-16': 24 } }, who('Ben'), period, roster('Mat on Call 5:00pm Fri - 7:30am Mon'), { own: [] })
    expect(out.entries.on_call).toBeUndefined()
  })
  it('a day off the roster can be added', async () => {
    const out = await withRosterOnCall({ on_call: { '2027-01-20': 7 } }, who('Ben'), period, async () => ({ onCallEntries: [] }), { own: ['2027-01-20'] })
    expect(out.entries.on_call).toEqual({ '2027-01-20': 7 })
    expect(out.changed).toEqual([{ day: '2027-01-20', hours: 7, roster: 0 }])
  })
  it('ownDays keeps only dates', () => {
    expect(ownDays(['2027-01-16', 'x', '2027-01-16'])).toEqual(['2027-01-16'])
    expect(ownDays(undefined)).toBe(null)
  })
})
