import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { InstrumentQuotes } from './Invoices.jsx'

describe('Quote instruments from the email (9 Dec 2026)', () => {
  it('lists the email, builds the quote from it, and drafts it in one tap', async () => {
    const api = vi.fn(async (action) => {
      if (action === 'instr-quotes') return { emails: [{ id: 'msg0000001', from: 'Ben', subject: 'Fwd: Quote request – 2 x TM00002 Cold Chisel', receivedAt: '2026-12-08T21:54:22Z' }] }
      if (action === 'instr-quote-read') return {
        email: { id: 'msg0000001', subject: 'Fwd: Quote request' },
        reading: { customer: 'Royal Hobart Hospital', attention: 'Kylie Testa', supplier: 'MAC Surgical', leadTime: '', reference: 'Cold Chisel TM00002',
          items: [{ code: 'TM00002', description: 'Cold chisel', quantity: 2, cost: 595 }], checks: ['The laser marking names Calvary Lenah Valley'] },
        contacts: [{ id: 'rhh', name: 'Royal Hobart Hospital' }], customers: ['Royal Hobart Hospital', 'Calvary Lenah Valley'],
        markup: 40, freight: 80, freightText: 'Freight – Sydney to Hobart', summary: 'Attention: Kylie Testa\nManufactured in Australia by MAC Surgical.'
      }
      if (action === 'instr-quote-draft') return { quote: { number: 'QU-0900', total: 1920.6 } }
      return {}
    })
    render(<InstrumentQuotes api={api} onClose={() => {}} onByHand={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-instr-build]')).not.toBeNull())
    fireEvent.click(document.querySelector('[data-instr-build]'))
    await waitFor(() => expect(document.querySelector('[data-instr-sell]')).not.toBeNull())
    expect(document.querySelector('[data-instr-sell]').textContent).toBe('$833.00')
    expect(document.querySelector('[data-instr-total]').textContent).toMatch(/\$1,746\.00 ex GST · \$1,920\.60 incl\. GST/)
    expect(document.querySelector('[data-instr-checks]').textContent).toMatch(/Calvary Lenah Valley/)
    fireEvent.click(document.querySelector('[data-instr-draft]'))
    await waitFor(() => expect(document.querySelector('[data-instr-made]')).not.toBeNull())
    const body = api.mock.calls.find(c => c[0] === 'instr-quote-draft')[1].body
    expect(body).toMatchObject({ id: 'msg0000001', contactId: 'rhh', markup: 40, freight: 80 })
    expect(body.summary).toMatch(/^Attention: Kylie Testa\nManufactured/)
    expect(document.querySelector('[data-instr-made]').textContent).toMatch(/QU-0900 drafted/)
  })

  it('shows the emails by kind, folds the rest, and sends back-order and stock lines', async () => {
    const api = vi.fn(async (action) => {
      if (action === 'instr-quotes') return {
        kinds: { 'quote-needed': 'Needs a quote', 'customer-request': 'Customer asking', buying: 'We are buying', other: 'Not a quote' },
        emails: [
          { id: 'msg0000002', from: 'Maker', subject: 'Re: pins', kind: 'quote-needed', forWhom: 'Brainlab', why: 'maker priced pins' },
          { id: 'msg0000003', from: 'Shop', subject: 'Toner quote', kind: 'buying', why: 'office toner' }
        ]
      }
      if (action === 'instr-quote-read') return {
        email: { id: 'msg0000002', subject: 'Re: pins' },
        reading: { customer: 'Brainlab Australia Pty Ltd', attention: '', supplier: 'Maker', leadTime: '', reference: '', items: [{ code: 'H1', description: 'Slap hammer', quantity: 2, cost: 680 }], checks: [] },
        contacts: [{ id: 'bl', name: 'Brainlab Australia Pty Ltd' }], customers: ['Brainlab Australia Pty Ltd'],
        markup: 40, freight: 80, freightText: 'Freight – Sydney to Hobart', summary: ''
      }
      if (action === 'instr-quote-draft') return { quote: { number: 'QU-0901', total: 1 } }
      return {}
    })
    render(<InstrumentQuotes api={api} onClose={() => {}} onByHand={() => {}} />)
    await waitFor(() => expect(document.querySelectorAll('[data-instr-email]').length).toBe(1))
    expect(document.querySelector('[data-instr-why]').textContent).toBe('For Brainlab · maker priced pins')
    expect(document.querySelector('[data-instr-kind="buying"]').textContent).toMatch(/We are buying · 1/)
    fireEvent.click(document.querySelector('[data-instr-build]'))
    await waitFor(() => expect(document.querySelector('[data-instr-backorder]')).not.toBeNull())
    fireEvent.click(document.querySelector('[data-instr-backorder]'))
    fireEvent.click(document.querySelector('[data-instr-add-line]'))
    expect(document.querySelectorAll('[data-instr-item]').length).toBe(2)
    fireEvent.change(document.querySelector('[data-instr-freight-text]'), { target: { value: 'Freight – Hobart to Sydney' } })
    fireEvent.change(document.querySelectorAll('[data-instr-item] textarea')[1], { target: { value: 'Pin 100mm' } })
    fireEvent.change(document.querySelectorAll('[data-instr-cost]')[1], { target: { value: '495' } })
    fireEvent.click(document.querySelector('[data-instr-draft]'))
    await waitFor(() => expect(document.querySelector('[data-instr-made]')).not.toBeNull())
    const body = api.mock.calls.find(c => c[0] === 'instr-quote-draft')[1].body
    expect(body.items[0]).toMatchObject({ code: 'H1', backOrder: true })
    expect(body.items[1]).toMatchObject({ description: 'Pin 100mm', cost: '495' })
    expect(body.freightText).toBe('Freight – Hobart to Sydney')
  })
})
