import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { Editor } from './Invoices.jsx'

describe('Quote instruments (9 Dec 2026)', () => {
  it('prices from the cost with the margin, adds freight, and sends only the quoted prices', async () => {
    const api = vi.fn(async (action, opts) => {
      if (action === 'sales-lookup') return { contacts: [{ id: 'rhh', name: 'Royal Hobart Hospital' }], items: [] }
      if (action === 'quote-create') return { quote: { id: 'q1', number: 'QU-0600', total: 1920.6 } }
      return {}
    })
    render(<Editor api={api} draft={{ kind: 'instruments' }} onClose={() => {}} />)
    await waitFor(() => expect(api).toHaveBeenCalledWith('sales-lookup', expect.anything()))
    fireEvent.change(document.querySelector('select'), { target: { value: 'rhh' } })
    fireEvent.change(document.querySelector('[data-quote-attention]'), { target: { value: 'Kylie Campbell' } })
    const desc = document.querySelector('[data-invoice-line] textarea')
    fireEvent.change(desc, { target: { value: 'Cold chisel' } })
    fireEvent.change(document.querySelector('[data-invoice-line] input[type="number"]'), { target: { value: '2' } })
    fireEvent.change(document.querySelector('[data-line-cost]'), { target: { value: '595' } })
    expect(document.querySelector('[data-line-sell]').textContent).toBe('$833.00')
    expect(document.querySelector('[data-quote-total]').textContent).toMatch(/\$1,746\.00/)
    expect(document.querySelector('[data-instrument-made]').textContent).toMatch(/\$476\.00/)
    fireEvent.click(screen.getByRole('button', { name: 'Create draft quote in Xero' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('quote-create', expect.anything()))
    const body = api.mock.calls.find(c => c[0] === 'quote-create')[1].body
    expect(body.contactId).toBe('rhh')
    expect(body.summary).toMatch(/^Attention: Kylie Campbell/)
    expect(body.lines.map(l => [l.description, l.quantity, l.unitPrice])).toEqual([['Cold chisel', '2', 833], ['Freight – Sydney to Hobart', 1, 80]])
    expect(JSON.stringify(body)).not.toMatch(/595/)
  })
})
