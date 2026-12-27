import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import TimesheetApprovals from './TimesheetApprovals.jsx'
import { adminCorrected } from '../../../api/timesheet/agent.js'

// Brent, 27 Dec 2026: "I need to be able to tap timesheet cells and edit them
// myself from within my timesheet page."
const DAYS = []
for (let d = new Date('2026-12-14T00:00:00Z'); DAYS.length < 14; d.setUTCDate(d.getUTCDate() + 1)) DAYS.push(d.toISOString().slice(0, 10))
const CATS = [{ key: 'ordinary', label: 'Ordinary Hours', kind: 'ordinary' }, { key: 'call_in', label: 'Call-in', kind: 'callin', unit: 'count' }]
const record = {
  email: 'alpha@technomed.com.au', staffName: 'Alpha Bravo', periodStart: DAYS[0], periodEnd: DAYS[13], status: 'submitted',
  days: DAYS, categories: CATS, entries: { ordinary: { [DAYS[0]]: 8 }, call_in: { [DAYS[7]]: 1 } },
  totals: { totalHours: 8, weekHours: [8, 0], byCategory: { ordinary: 8, call_in: 1 }, callouts: 1 }
}

afterEach(() => { vi.restoreAllMocks() })

describe('an admin edits a waiting timesheet', () => {
  it('taps a cell, clears the call-in and saves the corrected hours', async () => {
    const posted = []
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      if (String(url).includes('action=decide')) { posted.push(JSON.parse(opts.body)); return { json: async () => ({ record }) } }
      return { json: async () => ({ submitted: [record], approved: [], rejected: [], outstanding: [] }) }
    }))
    const { container } = render(<TimesheetApprovals user={{ token: 't' }} />)
    fireEvent.click(await screen.findByText('Alpha Bravo'))
    fireEvent.click(container.querySelector('[data-edit-hours]'))
    const cell = container.querySelector(`[data-edit-cell="call_in:${DAYS[7]}"]`)
    expect(cell.value).toBe('1')
    fireEvent.change(cell, { target: { value: '' } })
    fireEvent.click(container.querySelector('[data-save-hours]'))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].decision).toBe('save')
    expect(posted[0].entries.call_in[DAYS[7]]).toBe('')
    expect(posted[0].entries.ordinary[DAYS[0]]).toBe(8)
  })
})

describe('adminCorrected', () => {
  it('notes each changed cell and marks the record', () => {
    const out = adminCorrected(record, { ordinary: { [DAYS[0]]: 8 } }, { totalHours: 8 }, { email: 'b@x', name: 'Brent' })
    expect(out.editedByAdmin).toBe(true)
    expect(out.entries.call_in).toBeUndefined()
    expect(out.adminEdits[0].changes).toEqual([{ key: 'call_in', day: DAYS[7], was: 1, now: 0 }])
    expect(out.warnings.at(-1)).toBe('Changed by Brent: Call-in 21/12: 1 → 0')
  })
})
