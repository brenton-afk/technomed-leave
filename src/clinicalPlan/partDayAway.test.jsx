import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import React from 'react'
import { buildWeekPlan } from './buildWeekPlan.js'
import { weekWindowFor } from './week.js'
import { whosWhere } from './whosWhere.js'
import TeamLeaderStrip from '../pages/cases/TeamLeaderStrip.jsx'

// Brent, 11 Dec 2026: "We have a meeting from 12-2.30pm but the away tag makes
// it look like we are away all day and put mat on leave."
const MAT = { email: 'mat@technomed.com.au', firstName: 'Mat' }
const timed = (id, who, start, end) => ({ id, summary: `${who} — Away · Unavailable for cases`, colorId: '3',
  start: { dateTime: start }, end: { dateTime: end } })
const planOf = events => buildWeekPlan(events, weekWindowFor('2026-12-14'), { generatedAt: '2026-12-14T08:00:00+11:00' })

describe('away for part of a day', () => {
  it('keeps the hours on the plan', () => {
    const plan = planOf([timed('a', 'Mat', '2026-12-14T11:30:00+11:00', '2026-12-14T14:30:00+11:00')])
    expect(plan.away.find(p => p.firstName === 'Mat').hours['2026-12-14']).toBe('11:30am–2:30pm')
  })

  it('an all-day entry the same day is the whole day', () => {
    const plan = planOf([
      timed('a', 'Mat', '2026-12-14T11:30:00+11:00', '2026-12-14T14:30:00+11:00'),
      { id: 'b', summary: 'Mat — Leave', colorId: '3', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }
    ])
    expect(plan.away.find(p => p.firstName === 'Mat').hours).toBeUndefined()
  })

  it('the leader chip is not "Away" — it gives the hours', () => {
    const plan = planOf([timed('a', 'Mat', '2026-12-14T11:30:00+11:00', '2026-12-14T14:30:00+11:00')])
    render(<TeamLeaderStrip leader={MAT} away={plan.away} onChange={vi.fn()} week="2026-12-14"
      today="2026-12-14" hour={10} day="2026-12-14" />)
    expect(screen.queryByText('Away')).toBeNull()
    expect(screen.getByText('· out 11:30am–2:30pm')).toBeInTheDocument()
  })

  it('an Office status saved in the portal is the answer on the strip', () => {
    const plan = planOf([timed('a', 'Mat', '2026-12-14T11:30:00+11:00', '2026-12-14T14:30:00+11:00')])
    const rows = whosWhere({ date: '2026-12-14', away: plan.away, people: [{ ...MAT, name: 'Mat' }],
      entries: [{ email: MAT.email, kind: 'office', from: '2026-12-14', to: '2026-12-14', at: '2026-12-11T04:30:00Z' }] })
    expect(rows[0].kind).toBe('office')
  })

  // Brent, 13 Dec 2026: "It says Brent and Mat are 'away' … but we're not actually away."
  it('with no status, the strip says busy for those hours — never away', () => {
    const plan = planOf([timed('a', 'Mat', '2026-12-14T11:30:00+11:00', '2026-12-14T14:30:00+11:00')])
    const rows = whosWhere({ date: '2026-12-14', away: plan.away, people: [{ ...MAT, name: 'Mat' }] })
    expect(rows[0]).toMatchObject({ kind: 'busy', short: 'BUSY', when: '11:30am–2:30pm', note: 'Not available for cases' })
  })

  it('a meeting keeps where they are and adds the hours', () => {
    const plan = planOf([{ ...timed('a', 'Mat', '2026-12-14T12:00:00+11:00', '2026-12-14T14:30:00+11:00'), summary: 'Mat — Away · Meeting' }])
    const rows = whosWhere({ date: '2026-12-14', away: plan.away, people: [{ ...MAT, name: 'Mat' }],
      entries: [{ email: MAT.email, kind: 'office', from: '2026-12-14', to: '2026-12-14', at: '2026-12-11T04:30:00Z' }] })
    expect(rows[0].kind).toBe('office')
    expect(rows[0].note).toBe('Meeting 12:00pm–2:30pm — not available for cases')
    const alone = whosWhere({ date: '2026-12-14', away: plan.away, people: [{ ...MAT, name: 'Mat' }] })
    expect(alone[0]).toMatchObject({ kind: 'busy', short: 'MEETING', where: 'Meeting' })
  })

  it('a timed Away saved in the portal is busy too; an all-day one is still away', () => {
    const timedEntry = { email: MAT.email, kind: 'away', reason: 'Meeting', allDay: false, start: '12:00', end: '14:30', from: '2026-12-14', to: '2026-12-14', at: '2026-12-13T01:00:00Z' }
    expect(whosWhere({ date: '2026-12-14', people: [{ ...MAT, name: 'Mat' }], entries: [timedEntry] })[0]).toMatchObject({ kind: 'busy', short: 'MEETING' })
    const allDay = { ...timedEntry, allDay: true, start: undefined, end: undefined, reason: 'Conference' }
    expect(whosWhere({ date: '2026-12-14', people: [{ ...MAT, name: 'Mat' }], entries: [allDay] })[0].kind).toBe('away')
  })
})
