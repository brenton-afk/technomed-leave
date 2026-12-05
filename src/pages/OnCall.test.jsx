import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import OnCall from './OnCall.jsx'
import { seedRoster, personByFirst, ROSTER_PEOPLE } from '../clinicalPlan/onCallRoster.js'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const email = n => personByFirst(n).email

function serve(extra = {}) {
  const roster = seedRoster()
  const body = {
    today: '2026-12-05', onRoster: true, reviewDue: false,
    people: ROSTER_PEOPLE.map(p => ({ email: p.email, firstName: p.firstName })),
    roster,
    weekends: Object.entries(roster.weekends).map(([friday, e]) => ({ friday, email: e, firstName: personByFirst(ROSTER_PEOPLE.find(p => p.email === e).firstName).firstName, past: false })),
    away: {}, requests: [], ...extra
  }
  const fetch = vi.fn(async () => ({ ok: true, json: async () => body }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('On-call swaps screen', () => {
  it('shows your weekends, suggests swaps and sends the request', async () => {
    const fetch = serve()
    const { container } = render(<OnCall user={{ token: 't', email: email('Ben') }} onBack={() => {}} />)
    await screen.findByText(/Your weekends/)
    fireEvent.click(container.querySelector('[data-oncall-swap="2027-03-12"]'))
    fireEvent.click(container.querySelector('[data-oncall-person="Mat"]'))
    const suggested = container.querySelector('[data-suggested="yes"]')
    expect(suggested).toBeTruthy()
    fireEvent.click(suggested)
    fireEvent.click(container.querySelector('[data-oncall-send]'))
    await vi.waitFor(() => expect(fetch.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true))
    const sent = JSON.parse(fetch.mock.calls.find(c => c[1]?.method === 'POST')[1].body)
    expect(sent).toMatchObject({ op: 'request', kind: 'swap', to: email('Mat'), give: '2027-03-12', take: '2027-02-26' })
  })

  it('a request asked of you has Accept and Refuse', async () => {
    serve({ requests: [{ id: 'r1', kind: 'cover', from: email('Mat'), to: email('Ben'), give: '2027-02-19', status: 'pending', note: 'invented note' }] })
    const { container } = render(<OnCall user={{ token: 't', email: email('Ben') }} onBack={() => {}} />)
    await screen.findByText(/Asked of you/)
    expect(container.querySelector('[data-oncall-accept]')).toBeTruthy()
    expect(container.querySelector('[data-oncall-refuse]')).toBeTruthy()
    expect(screen.getByText('"invented note"')).toBeTruthy()
  })
})
