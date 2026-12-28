import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CaseDocuments from './CaseDocuments.jsx'

// Brent, 20 Dec 2026: "click the case and click a usage button, or a resupply
// button … ALL of the resupply documents for that case in one place (e.g.
// Signus and E4 resupply)". Invented cases.
afterEach(() => { vi.restoreAllMocks() })

const resupply = (id, distributor) => ({ id, at: '2027-01-20T01:00:00Z', distributor, stage: 'complete', canOpen: true, filed: `${id}.pdf`,
  lines: [{ referenceCode: 'X1', description: 'Screw', quantity: 1 }], case: null })

describe('the paperwork on a case', () => {
  it('says nothing has been scanned when there is no usage', () => {
    render(<CaseDocuments row={{ id: 'r' }} user={{ token: 't' }} patient="Exampleton" />)
    expect(screen.getByText('No usage scanned yet')).toBeDisabled()
    expect(screen.getByText('No resupply yet')).toBeDisabled()
  })

  it('lists every distributor’s resupply for the case', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ rows: [resupply('a', 'Signus'), resupply('b', 'E4 Surgical')] }) })
    const row = { id: 'r', usageIds: ['u1'], scans: { signus: { resupplies: [{}] }, e4: { resupplies: [{}] } } }
    const { container } = render(<CaseDocuments row={row} user={{ token: 't' }} patient="Exampleton" />)
    fireEvent.click(screen.getByText('Resupply (2)'))
    await waitFor(() => expect(document.querySelectorAll('[data-past-resupply]').length).toBe(2))
    expect(fetch.mock.calls[0][0]).toContain('action=resupply-list&usage=u1')
    expect(document.querySelector('[data-resupply-dist="Signus"]')).toBeTruthy()
    expect(document.querySelector('[data-resupply-dist="E4 Surgical"]')).toBeTruthy()
    expect(document.querySelectorAll('[data-past-resupply-view]').length).toBe(2)
    expect(container).toBeTruthy()
  })

  it('opens the usage itself', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ record: { id: 'u1', patientSurname: 'Exampleton', items: [], filesSaved: [] } }) })
    render(<CaseDocuments row={{ id: 'r', usageIds: ['u1'] }} user={{ token: 't' }} patient="Exampleton" />)
    fireEvent.click(screen.getByText('Usage'))
    await waitFor(() => expect(document.querySelector('[data-usage-view]')).toBeTruthy())
  })
})
