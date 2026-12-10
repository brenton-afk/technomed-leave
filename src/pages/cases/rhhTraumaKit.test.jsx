import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import EditBooking from './EditBooking.jsx'

// Brent, 10 Dec 2026: "The portal has auto booked the RHH Mariner kit for the
// second case … Ben is team leader so he now needs an option to unhook and
// rebook and you need to ask him the question so that he can rebook."
// The patient is invented.
const USER = { name: 'Ben', email: 'ben@technomed.com.au', token: 'tok' }
const BOOKING = {
  id: 'evt-t', etag: '"v1"',
  summary: 'Testcase MARINER - Gupta',
  description: '',
  fields: {
    surgeon: 'Gupta', patient: 'Testcase', procedure: 'L4/5 PLIF',
    kit: 'Mariner MIS (RHH Loan)', hospital: 'Calvary Lenah Valley'
  },
  notes: 'Second on the list',
  start: '2027-01-08T11:00:00+11:00', end: '2027-01-08T13:00:00+11:00',
  allDay: false, colorId: null, reps: []
}

let saved
const serve = booking => vi.fn(async (url, init) => {
  if (String(url).includes('action=booking')) return { status: 200, json: async () => booking }
  if (init?.method === 'POST' && String(url).includes('action=save')) saved = JSON.parse(init.body)
  return { status: 200, ok: true, json: async () => ({ ok: true, event: booking, events: [] }) }
})
beforeEach(() => { saved = null; global.fetch = serve(BOOKING) })
afterEach(() => vi.restoreAllMocks())

describe('a Calvary booking put on the RHH trauma kit', () => {
  it('asks the question, and Book a Distributor loan rebooks it', async () => {
    render(<EditBooking eventId="evt-t" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-rhh-kit-question]')).not.toBeNull())
    expect(screen.getByText(/Do you want to book a Distributor loan kit, or borrow the RHH kit\?/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Book a Distributor loan' }))
    await waitFor(() => expect(document.querySelector('[data-rhh-kit-question]')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /Save to calendar/ }))
    await waitFor(() => expect(saved).not.toBeNull())
    expect(saved.fields.kit).toBe('Mariner MIS (Distributor Loan)')
    expect(saved.notes || '').not.toMatch(/RHH kit confirmed/)
  })

  it('Keep the RHH kit writes the confirmation and the question goes', async () => {
    render(<EditBooking eventId="evt-t" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-rhh-kit-question]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Keep the RHH kit' }))
    await waitFor(() => expect(document.querySelector('[data-rhh-kit-question]')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /Save to calendar/ }))
    await waitFor(() => expect(saved).not.toBeNull())
    expect(saved.fields.kit ?? 'Mariner MIS (RHH Loan)').toBe('Mariner MIS (RHH Loan)')
    expect(saved.notes).toBe('Second on the list\nMariner: RHH kit confirmed')
  })

  it('does not ask once it is confirmed, or at RHH', async () => {
    global.fetch = serve({ ...BOOKING, notes: 'Mariner: RHH kit confirmed' })
    const { unmount } = render(<EditBooking eventId="evt-t" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByDisplayValue('L4/5 PLIF')).toBeInTheDocument())
    expect(document.querySelector('[data-rhh-kit-question]')).toBeNull()
    unmount()
    global.fetch = serve({ ...BOOKING, fields: { ...BOOKING.fields, hospital: 'RHH', kit: 'Mariner MIS (Consignment)' } })
    render(<EditBooking eventId="evt-t" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByDisplayValue('L4/5 PLIF')).toBeInTheDocument())
    expect(document.querySelector('[data-rhh-kit-question]')).toBeNull()
  })
})
