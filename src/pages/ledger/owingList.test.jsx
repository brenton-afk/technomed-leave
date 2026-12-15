// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react'
import CaseTracker from './CaseTracker.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Invented cases only.
const row = (id, date, patient) => ({ id, date, f: { patient, surgeon: 'Thani', hospital: 'Calvary', system: 'Diplomat' } })
const OWING = {
  today: '2026-12-16',
  items: [
    { row: row('a', '2026-10-01', 'Alpha'), dist: 'signus', field: 'signusComms', days: 76, overdue: true, status: 'overdue' },
    { row: row('b', '2026-11-20', 'Bravo'), dist: 'signus', field: 'signusComms', days: 26, overdue: false, status: 'expect' }
  ],
  leftOut: [{ row: row('c', '2025-10-06', 'Charlie'), dist: 'signus', field: 'signusComms', why: 'System changed on the day' }]
}

describe('commission owed list (16 Dec 2026)', () => {
  it('opens on Overdue, and marking a month saves the commission cell and takes the case off', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      calls.push([url, opts?.body])
      if (String(url).includes('ledger=owing')) return { ok: true, json: async () => OWING }
      if (String(url).includes('ledger=save')) return { ok: true, json: async () => ({ row: {}, month: '2026-10' }) }
      if (String(url).includes('ledger=list')) return { ok: true, json: async () => ({ month: '2026-12', rows: [], isAdmin: true, today: '2026-12-16' }) }
      return { ok: true, json: async () => ({ items: [], today: '2026-12-16' }) }
    }))
    const { container } = render(<CaseTracker user={{ token: 't' }} onBack={() => {}} startTab="owing" />)
    await waitFor(() => expect(container.querySelector('[data-owing-tab="overdue"]')).not.toBeNull())
    expect(container.querySelector('[data-owing-tab="overdue"]').textContent).toMatch('1')
    expect(container.querySelectorAll('[data-owing-row]').length).toBe(1)
    fireEvent.click(container.querySelector('[data-owing-mark]'))
    fireEvent.click(container.querySelector('[data-owing-month-pick="DEC-26"]'))
    await waitFor(() => expect(calls.some(([u]) => String(u).includes('ledger=save'))).toBe(true))
    const body = JSON.parse(calls.find(([u]) => String(u).includes('ledger=save'))[1])
    expect(body).toMatchObject({ id: 'a', field: 'signusComms', value: 'DEC-26', month: '2026-10' })
    expect(container.querySelectorAll('[data-owing-row]').length).toBe(0)
    expect(container.querySelector('[data-owing-left]').textContent).toMatch('Left out')
  })
})
