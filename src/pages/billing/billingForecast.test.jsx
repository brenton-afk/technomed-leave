// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import CaseBilling from './CaseBilling.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Invented figures only.
const FORECAST = {
  from: '2026-12-21', to: '2026-12-27', today: '2026-12-18',
  totals: { cases: 1, amount: 1000, commission: 300, estimated: 1 },
  byDistributor: [{ key: 'signus', name: 'Signus', cases: 1, amount: 1000, commission: 300 }],
  weeks: [{ key: '2026-12-21', cases: 1, amount: 1000, commission: 300 }],
  cases: [{ id: 'b1', date: '2026-12-22', patient: 'Example', surgeon: 'Thani', procedure: 'L3-5 PLIF', hospital: 'Calvary', levels: 3, source: 'booked',
    parts: [{ key: 'signus', name: 'Signus', amount: 1000, commission: 300, basis: '4 similar cases' }], amount: 1000, commission: 300 }]
}

describe('Case billing forecast', () => {
  it('switches to the forecast and shows next week’s cases', async () => {
    const fetch = vi.fn(url => Promise.resolve({ ok: true, json: () => Promise.resolve(String(url).includes('forecast') ? FORECAST : { cases: [], totals: {}, byDistributor: [], byHospital: [] }) }))
    vi.stubGlobal('fetch', fetch)
    const { container } = render(<CaseBilling user={{ token: 't' }} onBack={() => {}} />)
    fireEvent.click(screen.getByText('Forecast from bookings'))
    await waitFor(() => expect(container.querySelector('[data-forecast-case="b1"]')).toBeTruthy())
    expect(fetch.mock.calls.some(([u]) => /billing=forecast&from=\d{4}-\d{2}-\d{2}&to=/.test(u))).toBe(true)
    expect(container.querySelector('[data-forecast-total]').textContent).toMatch(/\$300\.00/)
    expect(container.querySelector('[data-billing-controls]')).toBeNull()
  })
})
