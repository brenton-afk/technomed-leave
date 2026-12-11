import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import UsageView from './UsageView.jsx'

// Brent, 11 Dec 2026: a usage found by search opens the usage, not the
// scanner. Invented case.
const record = {
  id: 'u1', patientSurname: 'Sample', surgeonSurname: 'Thani', hospital: 'CLV', date: '2026-11-09',
  folderName: 'Sample_09112026_Thani_ALIF_CLV',
  dropboxPath: '/ALL SURGEON USAGE/SPINE/Thani/November 2026/Sample_09112026_Thani_ALIF_CLV',
  filesSaved: ['Sample_09112026_Thani_ALIF_CLV_Usage_Scan.pdf'],
  items: [{ productName: 'Catenary cage', size: '12mm', referenceCode: 'ABC-1', lotNumber: 'L1', quantity: 1 }]
}

afterEach(() => vi.restoreAllMocks())

describe('a usage opened from search', () => {
  it('shows its details, items and filed documents', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ record }) })
    render(<UsageView id="u1" user={{ token: 't' }} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('Scanned form')).toBeInTheDocument())
    expect(String(fetchMock.mock.calls[0][0])).toContain('action=record&id=u1')
    expect(screen.getByText(/Catenary cage/)).toBeInTheDocument()
    expect(screen.getByText('Items used · 1')).toBeInTheDocument()
  })

  it('says so when the record cannot be read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, json: async () => ({ error: 'Usage record not found' }) })
    render(<UsageView id="x" user={{ token: 't' }} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Usage record not found'))
  })
})
