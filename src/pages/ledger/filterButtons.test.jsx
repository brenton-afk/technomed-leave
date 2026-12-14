import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import CaseTracker from './CaseTracker.jsx'

const row = (id, hospital, system, patient) => ({ id, date: '2026-12-02', f: { surgeon: 'Thani', patient, hospital, system }, auto: {}, edited: {} })

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function mock(isAdmin, extra = () => null) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
    const u = String(url)
    const body = extra(u, opts) || (u.includes('ledger=list')
      ? { month: '2026-12', today: '2026-12-13', isAdmin, rows: [row('a', 'Calvary', 'Diplomat', 'Alpha'), row('b', 'RHH', 'Mariner', 'Bravo'), row('c', 'RHH', 'Diplomat', 'Charlie')] }
      : { items: [] })
    return { ok: true, status: 200, json: async () => body }
  })
}

describe('Case tracker filter buttons (14 Dec 2026)', () => {
  it('hospital and distributor are buttons, not drop-downs, and tap again to clear', async () => {
    mock(false)
    const { container } = render(<CaseTracker user={{ token: 't' }} onBack={() => {}} />)
    await waitFor(() => expect(container.querySelector('[data-filter-hospital="RHH"]')).toBeTruthy())
    expect(container.querySelector('select')).toBeNull()
    fireEvent.click(container.querySelector('[data-filter-hospital="RHH"]'))
    expect(screen.queryByText('Alpha')).toBeNull()
    fireEvent.click(container.querySelector('[data-filter-dist="signus"]'))
    expect(screen.getByText('Charlie')).toBeTruthy()
    expect(screen.queryByText('Bravo')).toBeNull()
    fireEvent.click(container.querySelector('[data-filter-hospital="RHH"]'))
    fireEvent.click(container.querySelector('[data-filter-dist="signus"]'))
    expect(screen.getByText('Bravo')).toBeTruthy()
    expect(container.querySelector('[data-filter-dist="kt"]')).toBeNull()
  })

  it('admins get a Sales reports tab; others do not', async () => {
    mock(false)
    const { container, unmount } = render(<CaseTracker user={{ token: 't' }} onBack={() => {}} />)
    await waitFor(() => expect(container.querySelector('[data-ledger-tab="cases"]')).toBeTruthy())
    await waitFor(() => expect(container.querySelector('[data-filter-hospital]')).toBeTruthy())
    expect(container.querySelector('[data-ledger-tab="reports"]')).toBeNull()
    unmount(); vi.restoreAllMocks()
    mock(true)
    const r = render(<CaseTracker user={{ token: 't' }} onBack={() => {}} />)
    await waitFor(() => expect(r.container.querySelector('[data-ledger-tab="reports"]')).toBeTruthy())
    fireEvent.click(r.container.querySelector('[data-ledger-tab="reports"]'))
    expect(r.container.querySelector('[data-sales-reports]')).toBeTruthy()
    expect(r.container.querySelector('[data-sales-report-file]')).toBeTruthy()
  })
})
