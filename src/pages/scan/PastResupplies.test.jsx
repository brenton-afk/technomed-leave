// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import PastResupplies from './PastResupplies.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ROWS = [
  { id: 'r1', at: '2026-12-03T01:00:00Z', distributor: 'Signus', stage: 'partial', owingAfter: 2, scannedBy: 'Toni', filed: 'Testcase partial Signus resupply.pdf', canOpen: true,
    lines: [{ referenceCode: 'AB0955-00085', description: 'Rod curved 85mm', quantity: 2, backordered: 1 }], units: 2, backordered: 1,
    case: { id: 'u1', patientSurname: 'Testcase', surgeonSurname: 'Thani', hospital: 'CLV', date: '2026-12-01' } },
  { id: 'r2', at: '2026-12-02T01:00:00Z', distributor: 'E4 Surgical', stage: 'complete', scannedBy: 'Mat', filed: '', canOpen: false,
    lines: [], units: 0, backordered: 0, case: { id: 'u2', patientSurname: 'Sample', surgeonSurname: 'Gupta', hospital: 'RHH', date: '2026-11-28' } }
]

describe('Past resupplies', () => {
  it('lists, filters and opens a resupply by its id', async () => {
    const fetch = vi.fn(async url => {
      if (String(url).includes('resupply-list')) return { ok: true, json: async () => ({ rows: ROWS }) }
      if (String(url).includes('resupply-open')) return { ok: false, json: async () => ({ error: 'Dropbox is not connected' }) }
      return { ok: true, json: async () => ({}) }
    })
    vi.stubGlobal('fetch', fetch)
    const { container } = render(<PastResupplies user={{ token: 't' }} />)
    await screen.findByText('Testcase · Thani')
    expect(container.querySelectorAll('[data-past-resupply]').length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'E4 Surgical' }))
    expect(container.querySelectorAll('[data-past-resupply]').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'All distributors' }))
    fireEvent.change(container.querySelector('[data-past-resupply-search]'), { target: { value: 'AB0955' } })
    expect(container.querySelectorAll('[data-past-resupply]').length).toBe(1)
    fireEvent.click(screen.getByText('Testcase · Thani'))
    expect(screen.getByText('Rod curved 85mm')).toBeTruthy()
    fireEvent.click(container.querySelector('[data-past-resupply-view]'))
    await screen.findByText('Dropbox is not connected')
    expect(fetch.mock.calls.some(([u]) => String(u).includes('action=resupply-open&id=r1'))).toBe(true)
  })
})
