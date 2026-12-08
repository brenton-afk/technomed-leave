import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { PrepareQuote, QuoteReply } from './PrepareQuote.jsx'

// Brent, 8 Dec 2026: 4 screws asked for, a T9–T11 fixation needs 6.
const REQUEST = { id: 'msg123456', from: '"Kathy" <bookings2@example-practice.com.au>', subject: 'Quotation Please' }
const PLAN = {
  reading: { patient: 'Testa', surgeon: 'Thani', procedure: 'Pedicle screw fixation', levels: 'T9/10' },
  templateId: 'tpl1', template: 'Single level fixation', flags: [], hold: '', booking: null, priceList: '',
  templates: [{ id: 'tpl1', title: 'Single level fixation', lines: [] }, { id: 'tpl2', title: 'Two level fixation', lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 6, unitPrice: 100, discount: 20 }] }],
  lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 4, unitPrice: 100, discount: 20 }, { code: 'ROD', description: 'Diplomat rod', quantity: 2, unitPrice: 50, discount: 20 }],
  reply: 'Hi Kathy,\n\nThanks for the quote request.'
}

describe('prepare a quote', () => {
  it('reads, lets the screws be changed, takes an instruction, and drafts what was settled', async () => {
    const api = vi.fn(async action => (action === 'quote-plan' ? PLAN : { quote: { number: 'QU-0600' } }))
    const done = vi.fn()
    const { container } = render(<PrepareQuote api={api} request={REQUEST} onDone={done} onCancel={() => {}} />)
    await screen.findByText('Diplomat pedicle screw')
    const plus = screen.getAllByLabelText('One more')[0]
    fireEvent.click(plus); fireEvent.click(plus)
    expect(container.querySelector('[data-quote-qty]').textContent).toBe('6')
    fireEvent.change(container.querySelector('[data-quote-field="levels"]'), { target: { value: 'T9-T11' } })
    fireEvent.change(container.querySelector('[data-quote-reply]'), { target: { value: 'Hi Kathy, it needs 6 screws for T9–T11.' } })
    fireEvent.click(container.querySelector('[data-quote-draft]'))
    await waitFor(() => expect(done).toHaveBeenCalled())
    const [, { body }] = api.mock.calls.find(c => c[0] === 'quote-draft')
    expect(body.lines[0]).toMatchObject({ code: 'SCREW', quantity: 6 })
    expect(body.reading.levels).toBe('T9-T11')
    expect(body.reply).toMatch(/needs 6 screws/)

  })

  it('reads the request again with an instruction', async () => {
    const api = vi.fn(async () => PLAN)
    const { container } = render(<PrepareQuote api={api} request={REQUEST} onDone={() => {}} onCancel={() => {}} />)
    await screen.findByText('Diplomat pedicle screw')
    fireEvent.change(container.querySelector('[data-quote-instruction]'), { target: { value: 'Two-level fixation T9–T11, 6 screws' } })
    fireEvent.click(container.querySelector('[data-quote-reread]'))
    await waitFor(() => expect(api).toHaveBeenLastCalledWith('quote-plan', { body: { id: 'msg123456', instruction: 'Two-level fixation T9–T11, 6 screws' } }))
  })
})

describe('the reply', () => {
  it('sends the quote from the portal while it is still a draft (Brent, 8 Dec 2026)', async () => {
    const api = vi.fn(async () => ({ record: { reply: { status: 'sent' } } }))
    const onDone = vi.fn()
    const { container } = render(<QuoteReply api={api} request={REQUEST} record={{ quoteId: 'q1', quoteNumber: 'QU-0600', status: 'drafted', reply: { text: 'Hi Kathy,\n\nThe quote is attached.', status: 'waiting' } }} onDone={onDone} />)
    expect(container.querySelector('[data-quote-send]').textContent).toBe('Send the quote to Kathy')
    expect(container.querySelector('[data-quote-reply-send]')).toBeNull()
    fireEvent.click(container.querySelector('[data-quote-send]'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(api.mock.calls[0][0]).toBe('quote-send')
  })
  it('after a send from Xero, only the reply goes', async () => {
    const api = vi.fn(async () => { throw new Error('The reply has already been sent') })
    const { container } = render(<QuoteReply api={api} request={REQUEST} record={{ quoteId: 'q1', quoteNumber: 'QU-0600', status: 'sent', reply: { text: 'Hi Kathy', status: 'waiting' } }} onDone={() => {}} />)
    fireEvent.click(container.querySelector('[data-quote-reply-send]'))
    await screen.findByText(/already been sent/)
  })
  it('shows when it went', () => {
    const { container } = render(<QuoteReply api={vi.fn()} request={REQUEST} record={{ quoteId: 'q1', reply: { status: 'sent', to: 'bookings2@example-practice.com.au', sentAt: '2026-12-08T05:00:00Z' } }} onDone={() => {}} />)
    expect(container.querySelector('[data-quote-reply-sent]').textContent).toMatch(/Reply sent to bookings2@/)
  })
})

describe('choosing the template and when the answer never came', () => {
  it('swaps to another template with its own lines, and drafts against it', async () => {
    const api = vi.fn(async action => (action === 'quote-plan' ? PLAN : { quote: { number: 'QU-0600' } }))
    const { container } = render(<PrepareQuote api={api} request={REQUEST} onDone={() => {}} onCancel={() => {}} />)
    await screen.findByText('Diplomat pedicle screw')
    fireEvent.change(container.querySelector('[data-quote-template]'), { target: { value: 'tpl2' } })
    expect(container.querySelector('[data-quote-qty]').textContent).toBe('6')
    fireEvent.click(container.querySelector('[data-quote-draft]'))
    await waitFor(() => expect(api.mock.calls.some(c => c[0] === 'quote-draft')).toBe(true))
    expect(api.mock.calls.find(c => c[0] === 'quote-draft')[1].body.templateId).toBe('tpl2')
  })
  it('says the portal took too long, and offers Try again', async () => {
    const api = vi.fn(async () => { throw new TypeError('Load failed') })
    const { container } = render(<PrepareQuote api={api} request={REQUEST} onDone={() => {}} onCancel={() => {}} />)
    await screen.findByText(/took too long to answer/)
    expect(container.querySelector('[data-quote-plan-retry]')).not.toBeNull()
  })
})
