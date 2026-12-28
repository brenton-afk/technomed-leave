import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import NewBooking from './NewBooking.jsx'
import { groupsFor, suggestSystems } from '../../clinicalPlan/systemSuggestions.js'

// Brent, 22 Dec 2026: a second Shoreline ACDF at RHH said "nothing to order"
// while RHH's one set was booked for another patient, and a C7/T1 ACDF was
// given Northstar (a lateral mass system).

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-09-23T02:00:00.000Z'))
  global.fetch = vi.fn(async () => ({ status: 200, json: async () => ({ ok: true }) }))
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('a second case on the shelf set', () => {
  const BOOKED = [{ id: 'a1', patient: 'Example', surgeon: 'JPW', hospital: 'RHH',
    system: 'SHORELINE', kit: 'Shoreline (Consignment)' }]

  it('does not put it on the set already in use, and says so', async () => {
    render(<NewBooking user={{ token: 't' }} onClose={() => {}} date="2026-10-02" alreadyBooked={BOOKED} />)
    fireEvent.click(screen.getByRole('button', { name: 'RHH' }))
    fireEvent.change(screen.getByLabelText(/Add a system/), { target: { value: 'Shoreline' } })
    const box = await waitFor(() => {
      const el = document.querySelector('[data-day-set-in-use]')
      expect(el).toBeTruthy(); return el
    })
    expect(box.textContent).toMatch(/already booked that day/)
    expect(box.textContent).toMatch(/pt Example/)
    expect(box.textContent).not.toMatch(/nothing to order/)
    expect(screen.getByRole('button', { name: 'Consignment', pressed: false })).toBeInTheDocument()
  })

  it('is consignment when the day is clear', async () => {
    render(<NewBooking user={{ token: 't' }} onClose={() => {}} date="2026-10-02" alreadyBooked={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'RHH' }))
    fireEvent.change(screen.getByLabelText(/Add a system/), { target: { value: 'Shoreline' } })
    await waitFor(() => expect(screen.getByText(/nothing to order/)).toBeInTheDocument())
    expect(document.querySelector('[data-day-set-in-use]')).toBeNull()
  })
})

describe('a cervicothoracic ACDF is an ACDF', () => {
  it('C7/T1 ACDF offers ACDF systems, never Northstar', () => {
    expect(groupsFor('C7/T1 ACDF')).toEqual(['acdf'])
    const s = suggestSystems({ operation: 'C7/T1 ACDF', surgeon: 'Dubey', hospital: 'RHH' })
    expect(s.systems).not.toContain('Northstar')
    expect(s.picks).not.toContain('Northstar')
  })
  it('a posterior C7-T1 construct is still posterior cervical', () => {
    expect(groupsFor('C5-T2 posterior fixation')).toContain('posteriorCervical')
    expect(groupsFor('C7-T1 fusion')).toContain('posteriorCervical')
  })
})
