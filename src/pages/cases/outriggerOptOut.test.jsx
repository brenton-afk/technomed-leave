import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import EditBooking from './EditBooking.jsx'

// Brent, 30 Nov 2026: "I need the ability to override the automatic Mariner
// outrigger for a revision. It should be default but I should be able to tick
// Mariner Outrigger not needed for this revision."
const USER = { name: 'Brenton Lovering', email: 'brenton@technomed.com.au', token: 'tok' }
const BOOKING = {
  id: 'evt-r', etag: '"v1"',
  summary: 'Testcase MARINER - Ibbett',
  description: '',
  fields: {
    surgeon: 'Ibbett', patient: 'Testcase', procedure: 'Revision L4-5 posterior fusion',
    kit: 'Mariner (Consignment) / Mariner Outrigger (DNO) (Consignment)', hospital: 'Calvary Lenah Valley'
  },
  notes: 'Long rods please',
  start: '2026-12-02T09:00:00+11:00', end: '2026-12-02T10:00:00+11:00',
  allDay: false, colorId: null, reps: []
}

let saved
beforeEach(() => {
  saved = null
  global.fetch = vi.fn(async (url, init) => {
    if (String(url).includes('action=booking')) return { status: 200, json: async () => BOOKING }
    if (init?.method === 'POST' && String(url).includes('action=save')) saved = JSON.parse(init.body)
    return { status: 200, ok: true, json: async () => ({ ok: true, event: BOOKING }) }
  })
})
afterEach(() => vi.restoreAllMocks())

describe('Mariner Outrigger not needed for this case', () => {
  it('ticking takes it off the kit and writes the opt-out into the notes that are saved', async () => {
    render(<EditBooking eventId="evt-r" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-no-outrigger]')).not.toBeNull())
    const tick = document.querySelector('[data-no-outrigger] input')
    expect(tick.checked).toBe(false)
    fireEvent.click(tick)
    expect(tick.checked).toBe(true)
    expect(screen.getByDisplayValue('Mariner (Consignment)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Save to calendar/ }))
    await waitFor(() => expect(saved).not.toBeNull())
    expect(saved.fields.kit).toBe('Mariner (Consignment)')
    expect(saved.notes).toBe('Long rods please\nMariner Outrigger not needed')
  })

  it('is not offered on a case the rule leaves alone', async () => {
    global.fetch = vi.fn(async url => String(url).includes('action=booking')
      ? { status: 200, json: async () => ({ ...BOOKING, fields: { ...BOOKING.fields, procedure: 'C5-6 ACDF', kit: 'Dakota' } }) }
      : { status: 200, json: async () => ({ ok: true }) })
    render(<EditBooking eventId="evt-r" user={USER} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByDisplayValue('C5-6 ACDF')).toBeInTheDocument())
    expect(document.querySelector('[data-no-outrigger]')).toBeNull()
  })
})
