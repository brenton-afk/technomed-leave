import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import CaseTracker from './CaseTracker.jsx'

const row = (id, surgeon, patient) => ({ id, date: '2026-12-02', f: { surgeon, patient, hospital: 'Calvary' }, auto: {}, edited: {} })

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Case tracker surgeon filter', () => {
  it('tapping a surgeon shows only their cases, and All surgeons brings them back', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      const body = String(url).includes('ledger=list')
        ? { month: '2026-12', today: '2026-12-13', isAdmin: false, rows: [row('a', 'Thani', 'Alpha'), row('b', 'Gupta', 'Bravo'), row('c', 'Thani', 'Charlie')] }
        : { backorders: [], owing: [] }
      return { ok: true, status: 200, json: async () => body }
    })
    const { container } = render(<CaseTracker user={{ token: 't', email: 'x@technomed.com.au' }} onBack={() => {}} />)
    await waitFor(() => expect(container.querySelector('[data-surgeon-filter="Thani"]')).toBeTruthy())
    expect(screen.getAllByText(/Alpha|Bravo|Charlie/).length).toBeGreaterThanOrEqual(3)
    fireEvent.click(container.querySelector('[data-surgeon-filter="Thani"]'))
    expect(screen.queryByText('Bravo')).toBeNull()
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('Charlie')).toBeTruthy()
    fireEvent.click(container.querySelector('[data-surgeon-all]'))
    expect(screen.getByText('Bravo')).toBeTruthy()
  })
})
