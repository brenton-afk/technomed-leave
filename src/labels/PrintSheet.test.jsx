import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const printPdf = vi.fn(async () => 'printed')
vi.mock('./print.js', async orig => ({
  ...(await orig()),
  makeLabelPdf: vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })),
  printPdf: (...a) => printPdf(...a)
}))
const PrintSheet = (await import('./PrintSheet.jsx')).default

const implant = { id: 'x1', name: 'Diplomat 6.5 Pedicle Screw', w: 70.7, h: 23, items: [] }

describe('Print label (Brent, 10 Dec 2026)', () => {
  beforeEach(() => { localStorage.clear(); printPdf.mockClear() })

  it('opens on A4 sheets with L7157 chosen for an implant label', () => {
    render(<PrintSheet jobs={[{ label: implant, qty: 1 }]} logos={{}} onChange={() => {}} onClose={() => {}} />)
    expect(document.querySelector('[data-print-layout-pick="sheet"]').getAttribute('aria-checked')).toBe('true')
    expect(document.querySelector('[data-print-stock]').value).toBe('L7157')
    expect(screen.getByRole('option', { name: /L7157.*suggested/ })).toBeTruthy()
  })

  it('closes once the print is sent, and stays if the share was cancelled', async () => {
    const onClose = vi.fn()
    render(<PrintSheet jobs={[{ label: implant, qty: 33 }]} logos={{}} onChange={() => {}} onClose={onClose} />)
    fireEvent.click(document.querySelector('[data-print-go]'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    printPdf.mockResolvedValueOnce('cancelled')
    const stay = vi.fn()
    render(<PrintSheet jobs={[{ label: { ...implant, id: 'x2' }, qty: 33 }]} logos={{}} onChange={() => {}} onClose={stay} />)
    fireEvent.click(document.querySelectorAll('[data-print-go]')[1])
    await waitFor(() => expect(printPdf).toHaveBeenCalledTimes(2))
    expect(stay).not.toHaveBeenCalled()
  })
})
