// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import AdminHub from './AdminHub.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const HUB = {
  today: '2026-12-15',
  resupply: { owed: 7, overdue: 3, backorders: 2 },
  commissions: { owing: 12, overdue: 4, expect: 6 },
  brainlab: { toAnswer: 1 },
  months: [{ month: '2026-12', cases: 10, complete: 4 }, { month: '2026-11', cases: 30, complete: 25 }, { month: '2026-10', cases: 28, complete: 28 }]
}

describe('Admin hub', () => {
  it('shows the numbers and taps through to the tracker tab', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => HUB })))
    const nav = vi.fn()
    const { container } = render(<AdminHub user={{ token: 't', email: 'toni@technomed.com.au' }} onBack={() => {}} onNavigate={nav} />)
    await screen.findByText('Resupply outstanding', { selector: 'span' })
    expect(container.querySelector('[data-hub-stat="owed"]').textContent).toMatch(/7.*3 overdue/)
    expect(container.querySelector('[data-hub-stat="complete"]').textContent).toMatch('4/10')
    fireEvent.click(container.querySelector('[data-hub-stat="owed"]'))
    expect(nav).toHaveBeenCalledWith({ tab: 'office', sub: 'casetracker', view: 'owed', from: 'adminhub' })
    expect(container.querySelectorAll('[data-hub-month]').length).toBe(3)
  })

  it('holds every admin tool for an admin, and only the office ones for an office admin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => HUB })))
    const nav = vi.fn()
    render(<AdminHub user={{ token: 't', email: 'brenton@technomed.com.au', isAdmin: true }} onBack={() => {}} onNavigate={nav} />)
    await screen.findByText('Commission pay run')
    for (const l of ['Case billing', 'Invoices, POs and quotes', 'Brainlab invoice', 'Price lists', 'Usage checks']) expect(screen.getAllByText(l).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Price lists'))
    expect(nav).toHaveBeenCalledWith({ tab: 'admin', sub: 'prices', from: 'adminhub' })
    cleanup()
    render(<AdminHub user={{ token: 't', email: 'toni@technomed.com.au' }} onBack={() => {}} onNavigate={nav} />)
    await screen.findAllByText('Case billing')
    expect(screen.queryByText('Price lists')).toBeNull()
    expect(screen.queryByText('Commission pay run')).toBeNull()
  })

  it('gives Toni and Brent the Brainlab invoice, and not Erin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => HUB })))
    const nav = vi.fn()
    const { container } = render(<AdminHub user={{ token: 't', email: 'toni@technomed.com.au' }} onBack={() => {}} onNavigate={nav} />)
    fireEvent.click(await screen.findByText('Brainlab invoice'))
    expect(nav).toHaveBeenCalledWith({ tab: 'office', sub: 'brainlab', from: 'adminhub' })
    expect(container.querySelector('[data-hub-stat="brainlab"]')).not.toBeNull()
    cleanup()
    const erin = render(<AdminHub user={{ token: 't', email: 'erin@technomed.com.au', isAdmin: true }} onBack={() => {}} onNavigate={nav} />)
    await screen.findAllByText('Case billing')
    expect(screen.queryByText('Brainlab invoice')).toBeNull()
    expect(erin.container.querySelector('[data-hub-stat="brainlab"]')).toBeNull()
  })
})
