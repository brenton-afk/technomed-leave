import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import Meetings from './Meetings.jsx'

const USER = { email: 'erin@technomed.com.au', name: 'Erin', token: 't' }
let calls
function stub() {
  calls = []
  global.fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url: String(url), opts })
    const ok = b => ({ ok: true, json: async () => b })
    const u = String(url)
    if (u.includes('action=board')) return ok({ items: [
      { id: 'a', task: 'Chase the technique', sourceMeetingId: 'm1', status: 'open', due_date: '2026-11-28', assignee: 'Mat Usher', projectId: 'p1' },
      { id: 'c', task: 'Book lunch', sourceMeetingId: 'm1', status: 'done' }
    ], projects: [{ id: 'p1', name: 'Resources' }] })
    if (u.includes('action=agendas')) return ok({ agendas: [] })
    if (u.includes('action=agenda')) return ok({ agenda: { date: '2026-12-08', time: '9:00am', location: 'Office', chair: 'Erin', items: [{ id: '1', title: 'Welcome and apologies' }] }, actions: { notDone: [] }, canEdit: true })
    if (u.includes('action=meetings')) return ok({ meetings: [{ id: 'm1', title: 'Staff meeting', date: '2026-11-24', items: 2 }] })
    if (u.includes('action=meeting&')) return ok({ meeting: { id: 'm1', summary: 'We agreed things.', transcript: '' } })
    if (u.includes('action=task')) return ok({ item: { id: 'a', task: 'Chase the technique', sourceMeetingId: 'm1', status: 'done' } })
    return ok({})
  })
}

describe('Meetings', () => {
  beforeEach(stub)

  it('shows the next meeting and the past meetings with their actions', async () => {
    render(<Meetings user={USER} onBack={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-held-meeting="m1"]')).toBeTruthy())
    expect(document.querySelector('[data-next-meeting]').textContent).toMatch(/Staff meeting/)
    expect(document.querySelector('[data-held-meeting="m1"]').textContent).toMatch(/1 of 2 actions done/)
  })

  it('opens a meeting on its actions, and ticking one ticks the task', async () => {
    render(<Meetings user={USER} onBack={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-held-meeting="m1"]')).toBeTruthy())
    fireEvent.click(document.querySelector('[data-held-meeting="m1"]'))
    const page = await waitFor(() => { const p = document.querySelector('[data-meeting-page="m1"]'); expect(p).toBeTruthy(); return p })
    expect(within(page).getByText('Resources')).toBeTruthy()
    fireEvent.click(within(page).getByRole('button', { name: 'Done: Chase the technique' }))
    await waitFor(() => expect(calls.some(c => c.url.includes('action=task') && c.opts.method === 'PATCH')).toBe(true))
    const patch = calls.find(c => c.url.includes('action=task'))
    expect(JSON.parse(patch.opts.body)).toEqual({ id: 'a', done: true })
  })

  it('reads the minutes on their tab, and an action added belongs to the meeting', async () => {
    render(<Meetings user={USER} onBack={() => {}} openMeeting="m1" />)
    const page = await waitFor(() => { const p = document.querySelector('[data-meeting-page="m1"]'); expect(p).toBeTruthy(); return p })
    fireEvent.click(page.querySelector('[data-meeting-tab="minutes"]'))
    await waitFor(() => expect(within(page).getByText('We agreed things.')).toBeTruthy())
    fireEvent.click(page.querySelector('[data-meeting-tab="actions"]'))
    fireEvent.change(within(page).getByLabelText('Action'), { target: { value: 'Ring Signus' } })
    fireEvent.click(within(page).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(calls.some(c => c.url.includes('action=add-task'))).toBe(true))
    expect(JSON.parse(calls.find(c => c.url.includes('action=add-task')).opts.body)).toMatchObject({ task: 'Ring Signus', meetingId: 'm1' })
  })
})
