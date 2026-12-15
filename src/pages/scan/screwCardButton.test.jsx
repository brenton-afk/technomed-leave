import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../../chat/photo.js', () => ({ shrink: async () => ({ blob: new Blob(['x'], { type: 'image/jpeg' }) }) }))
import RegistrarText from './RegistrarText.jsx'

// Brent, 15 Dec 2026: photograph the screw card, the levels fill themselves,
// and a card that disagrees with the usage is said.
afterEach(() => { vi.unstubAllGlobals() })

describe('Read my screw card', () => {
  it('fills the levels from the card and flags a size the usage does not have', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ card: { levels: [
        { level: 'C3', left: '3.5 x 16mm', right: '3.5 x 18mm' },
        { level: 'C4', left: '3.5 x 16mm', right: '' }
      ] } })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const caseRecord = { id: 'c', patientSurname: 'Sample', items: [
      { productName: 'Reform screw', size: '3.5 x 16mm', quantity: 2 },
      { productName: 'Reform screw', size: '3.5 x 18mm', quantity: 1 }
    ] }
    render(<RegistrarText caseRecord={caseRecord} booking={{ procedure: 'C3-4 posterior fixation' }} user={{ token: 't' }} />)
    const input = document.querySelector('[data-screw-card-input]')
    fireEvent.change(input, { target: { files: [new File(['x'], 'card.jpg', { type: 'image/jpeg' })] } })
    await waitFor(() => expect(document.querySelector('[data-screw-card-read]')).not.toBeNull())
    expect(fetchMock.mock.calls[0][0]).toContain('action=screw-card')
    const text = document.querySelector('pre').textContent
    expect(text).toContain('C3 Left: 3.5 x 16mm')
    expect(text).toContain('C3 Right: 3.5 x 18mm')
    expect(text).toContain('C4 Left: 3.5 x 16mm')
    expect(text).not.toContain('C4 Right')
    expect(document.querySelector('[data-screw-card-mismatch]')).toBeNull()
  })

  it('says when the card and usage disagree', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ card: { levels: [
      { level: 'T1', left: '4.0 x 30mm', right: '4.0 x 30mm' }] } }) })))
    const caseRecord = { id: 'c', items: [{ productName: 'Pedicle screw', size: '4.0 x 30mm', quantity: 1 }] }
    render(<RegistrarText caseRecord={caseRecord} booking={{ procedure: 'T1 fixation' }} user={{ token: 't' }} />)
    fireEvent.change(document.querySelector('[data-screw-card-input]'), { target: { files: [new File(['x'], 'c.jpg', { type: 'image/jpeg' })] } })
    await waitFor(() => expect(document.querySelector('[data-screw-card-mismatch]')).not.toBeNull())
    expect(document.querySelector('[data-screw-card-mismatch]').textContent).toContain('4.0 x 30mm: 2 on the card, 1 on the usage')
  })
})
