import { describe, it, expect } from 'vitest'
import { actionsOf, openMeetingActions, savedAgendaFor, agendaPreview, dateBadge, fromMeetingWords, projectsOnAgenda } from './model.js'

const items = [
  { id: 'a', task: 'Chase the technique', sourceMeetingId: 'm1', status: 'open', due_date: '2026-11-28', assignee: 'Mat Usher' },
  { id: 'b', task: 'PL draft', sourceMeetingId: 'm1', status: 'open', due_date: '2026-12-15' },
  { id: 'c', task: 'Book lunch', sourceMeetingId: 'm1', status: 'done', doneAt: '2026-11-26T01:00:00Z' },
  { id: 'd', task: 'Put away', sourceMeetingId: 'm1', status: 'open', archived: true },
  { id: 'e', task: 'Other meeting', sourceMeetingId: 'm2', status: 'open' },
  { id: 'f', task: 'Not from a meeting', status: 'open' }
]

describe('a meeting\'s actions', () => {
  it('open (overdue first) and done, leaving out what was put away undone', () => {
    const a = actionsOf(items, 'm1', '2026-12-07')
    expect(a.open.map(t => t.id)).toEqual(['a', 'b'])
    expect(a.done.map(t => t.id)).toEqual(['c'])
    expect(a.total).toBe(3)
    expect(a.overdue).toBe(1)
  })
  it('counts every meeting\'s still-open actions', () => {
    expect(openMeetingActions(items)).toBe(3)
  })
})

describe('the rest', () => {
  it('finds the saved agenda for the meeting\'s day', () => {
    expect(savedAgendaFor([{ id: 'x', date: '2026-11-24' }], '2026-11-24')?.id).toBe('x')
    expect(savedAgendaFor([{ id: 'x', date: '2026-11-24' }], '2026-11-10')).toBeNull()
  })
  it('a date badge and a chip', () => {
    expect(dateBadge('2026-12-08')).toEqual({ weekday: 'TUE', day: '8', month: 'DEC' })
    expect(fromMeetingWords({ sourceMeetingId: 'm1', sourceMeetingDate: '2026-11-24' })).toBe('From the 24 Nov meeting')
    expect(fromMeetingWords({})).toBe('')
  })
  it('the agenda preview counts the outstanding actions', () => {
    const agenda = { items: [{ id: '1', title: 'Welcome and apologies' }, { id: '2', title: 'General business' }, { id: '3', title: 'Instruments', projectId: 'p1', live: [{ id: 't', text: 'x' }] }, { id: '4', title: 'Next meeting' }] }
    const p = agendaPreview(agenda, { notDone: [{ task: 'x', overdue: true }, { task: 'y' }] })
    expect(p.count).toBe(5)
    expect(p.rows.map(r => r.title)).toEqual(['Welcome and apologies', 'Actions not yet completed', 'Instruments'])
    expect(p.rows[1].note).toBe('2 open · 1 overdue')
    expect(p.more).toBe(2)
    expect([...projectsOnAgenda(agenda)]).toEqual(['p1'])
  })
})
