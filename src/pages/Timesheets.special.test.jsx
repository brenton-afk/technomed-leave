import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import Timesheets from './Timesheets.jsx'
import { LeaveBlock } from './admin/TimesheetApprovals.jsx'

// Brent, 28 Dec 2026: Erin takes a special leave day on her timesheet.
const days = Array.from({ length: 14 }, (_, i) => { const d = new Date('2026-09-21T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10) })
const posted = []
let draft
beforeEach(() => {
  posted.length = 0
  draft = { ordinary: { [days[1]]: 8, [days[2]]: 8 }, special_taken: { [days[3]]: 7.67 } }
  window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  global.fetch = vi.fn(async (url, opts) => {
    const u = String(url)
    if (u.includes('action=payitems')) return { ok: true, json: async () => ({ categories: [{ key: 'ordinary', kind: 'ordinary', label: 'Ordinary Hours', unit: 'hours', colour: 'navy', earningsRateID: 'r1' }], period: { start: days[0], end: days[13], days }, periods: [] }) }
    if (u.includes('action=draft') && !opts?.method) return { ok: true, json: async () => ({ draft: { periodStart: days[0], entries: draft } }) }
    if (u.includes('action=leavedays')) return { ok: true, json: async () => ({ leave: { rows: [], pending: [], total: 0, byDay: {} }, toil: { available: 10, balance: 10, claimed: 0 }, special: { available: 46, balance: 46, claimed: 0 } }) }
    if (u.includes('action=submit')) { posted.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ record: { periodStart: days[0], periodEnd: days[13], totals: { totalHours: 0, weekHours: [0, 0] } } }) } }
    return { ok: true, json: async () => ({ records: [], suggestions: [], me: null }) }
  })
})
afterEach(() => vi.restoreAllMocks())
const open = email => render(<Timesheets user={{ name: 'Test', email, token: 't', staff: { hasTimesheets: true } }} onBack={() => {}} />)

describe('the Special leave row', () => {
  it('Erin has it, with her balance; it counts in the total and is submitted', async () => {
    open('erin@technomed.com.au')
    await waitFor(() => expect(document.querySelector('[data-special-taken-row]')?.textContent).toMatch(/46h available/))
    expect(document.querySelector('[data-fortnight-total]').textContent).toBe('23.67h')
    fireEvent.click(screen.getByText('Submit'))
    expect(document.querySelector('[data-review-leave="Special leave"]').textContent).toMatch(/7.67h/)
    // Under her fortnight, so the screen asks first, as for anyone.
    fireEvent.click(document.querySelector('[data-leave-short]'))
    fireEvent.click(screen.getByText('Confirm and submit'))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].entries.special_taken).toEqual({ [days[3]]: 7.67 })
  })
  it('nobody else does', async () => {
    open('ben@technomed.com.au')
    await waitFor(() => expect(document.querySelector('[data-toil-taken-row]')).not.toBeNull())
    expect(document.querySelector('[data-special-taken-row]')).toBeNull()
  })
  it('the approval card shows it and its Xero status', () => {
    const record = { status: 'submitted', entries: {}, specialTaken: { [days[3]]: 7.67 } }
    const { container, rerender } = render(<LeaveBlock record={record} />)
    expect(container.querySelector('[data-special-taken-block]').textContent).toMatch(/Special leave7.67h.*when you approve/)
    rerender(<LeaveBlock record={{ ...record, status: 'approved', specialLeave: { ok: false, error: 'Xero said no' } }} onRetry={() => {}} />)
    expect(container.textContent).toMatch(/Xero said no/)
    expect(screen.getByText('Try again')).toBeInTheDocument()
  })
})
