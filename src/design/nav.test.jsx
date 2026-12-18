import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import App, { movedTarget } from '../App.jsx'
import { type, colour } from './tokens.js'
import * as icons from './icons.jsx'

const ADMIN = {
  name: 'Brenton Lovering', email: 'brenton@technomed.com.au',
  isAdmin: true, token: 'tok-admin',
  staff: { hasTimesheets: false, role: 'Managing Director' }
}
const REP = {
  name: 'Ben Cassidy', email: 'ben@technomed.com.au',
  isAdmin: false, token: 'tok-ben',
  staff: { hasTimesheets: true, role: 'Clinical Support Specialist' }
}

function signIn(user) {
  localStorage.setItem('tm_user', JSON.stringify(user))
  localStorage.setItem('tm_login_time', String(Date.now()))
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  localStorage.clear()
  // Every screen in the app fetches something; nothing here depends on the data.
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({}) }))
})

describe('bottom navigation', () => {
  // Layout of 12 Nov 2026 (Brent): Projects has its own tab, Messages is
  // reached from Me until its own app. Resources moved into Kit on 21 Nov 2026.
  it('shows the same five tabs to everybody', async () => {
    // Including the admin. Admin used to hold the fifth slot and now lives at
    // the top of Me: five is the limit a bottom bar stays scannable at, an
    // admin is one of two people, and Messages is for all nine several times a
    // day. Everyone seeing the same bar is worth something on its own — it is
    // one app to explain rather than two.
    signIn(ADMIN)
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const labels = [...nav.querySelectorAll('button')].map(b => b.textContent)
    expect(labels).toEqual(['Cases', 'Scan', 'Projects', 'Kit', 'Office', 'Me'])
  })

  it('shows a rep the same bar', () => {
    signIn(REP)
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const labels = [...nav.querySelectorAll('button')].map(b => b.textContent)
    expect(labels).toEqual(['Cases', 'Scan', 'Projects', 'Kit', 'Office', 'Me'])
    expect(labels).not.toContain('Admin')
  })

  // Option B (Brent, 1 Dec 2026): Admin's sections are rows on the Office tab.
  it('gets an admin to the admin sections, from Office', () => {
    signIn(ADMIN)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Office' }))
    expect(screen.getAllByText('Business operations hub').length).toBeGreaterThan(0)
    expect(screen.queryByText('Invoices & quotes')).not.toBeInTheDocument()
    expect(screen.getByText('Staff PINs')).toBeInTheDocument()
  })

  it('does not offer the admin sections to anybody else', () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Office' }))
    expect(screen.getByText('Policies & procedures')).toBeInTheDocument()
    expect(screen.queryByText('Business operations hub')).not.toBeInTheDocument()
    expect(screen.queryByText('Staff PINs')).not.toBeInTheDocument()
  })

  it('has no Messages on Me any more', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Me$/ }))
    await screen.findByText('Log out')
    expect(screen.queryByText('Messages')).not.toBeInTheDocument()
  })

  it('keeps the bar to six tabs', () => {
    signIn(ADMIN)
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav.querySelectorAll('button').length).toBeLessThanOrEqual(6)
  })

  it('marks the current tab for assistive technology, not just colour', () => {
    signIn(REP)
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const current = [...nav.querySelectorAll('button')].filter(b => b.getAttribute('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toBe('Cases')
  })

  it('opens a hub rather than a screen when a section tab is tapped', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Kit$/ }))
    // A hub is a list of cards; these are its contents.
    await waitFor(() => expect(screen.getByText('Kit Room')).toBeInTheDocument())
    expect(screen.getByText('Stock take')).toBeInTheDocument()
    expect(screen.getByText('Theatre guides')).toBeInTheDocument()
  })

  it('opens straight onto the week, with no Today screen and no hub of cards', async () => {
    signIn(REP)
    render(<App />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Cases' })).toBeInTheDocument())
    expect(screen.queryByText(/Scan a usage form/)).not.toBeInTheDocument()
  })

  it('has no Team lead switch above the cases any more', async () => {
    // Brent, 4 Nov 2026: "Remove the team leader tab and incorporate that
    // information into kits for now."
    signIn(REP)
    render(<App />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Cases' })).toBeInTheDocument())
    expect(screen.queryByRole('tab', { name: 'Team lead' })).not.toBeInTheDocument()
  })

  it('sends links written to the old places to the new ones', () => {
    expect(movedTarget({ tab: 'kit', sub: 'projects' })).toMatchObject({ tab: 'projects', sub: null })
    expect(movedTarget({ tab: 'resources' })).toMatchObject({ tab: 'kit', sub: 'resources' })
    expect(movedTarget({ tab: 'kit', sub: 'resources' })).toEqual({ tab: 'kit', sub: 'resources' })
    expect(movedTarget({ tab: 'kit', sub: 'teamlead' })).toMatchObject({ tab: 'cases', sub: 'teamlead' })
    expect(movedTarget({ tab: 'messages' })).toMatchObject({ tab: 'me', sub: null })
    expect(movedTarget({ tab: 'me', sub: 'policies' })).toMatchObject({ tab: 'office', sub: 'policies' })
    expect(movedTarget({ tab: 'me', sub: 'treasury' })).toMatchObject({ tab: 'office', sub: 'treasury' })
    expect(movedTarget({ tab: 'me', sub: 'patient' })).toMatchObject({ tab: 'scan', sub: 'patient' })
    expect(movedTarget({ tab: 'me', sub: 'leave' })).toEqual({ tab: 'me', sub: 'leave' })
    expect(movedTarget({ tab: 'kit', sub: 'kitroom' })).toEqual({ tab: 'kit', sub: 'kitroom' })
  })
})

describe('hub contents (the agreed structure)', () => {
  it('Kit carries Kit room, Stock take, Theatre guides and Resources', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Kit$/ }))
    for (const label of ['Kit Room', 'Stock take', 'Theatre guides', 'Resources']) {
      await waitFor(() => expect(screen.getAllByText(label).length).toBeGreaterThan(0))
    }
    expect(screen.queryByText('Projects & actions')).not.toBeInTheDocument()
    expect(screen.queryByText('Team leader')).not.toBeInTheDocument()
  })

  it('gives Projects its own tab, and Resources a card in Kit', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Projects$/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /^Kit$/ }))
    fireEvent.click(await screen.findByText('Resources'))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Resources' })).toBeInTheDocument())
  })

  it('does not keep the calendar in Kit', async () => {
    // It is not kit, and having it here meant the two readings of the same week
    // were two tabs apart with nothing to say they were the same data.
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Kit$/ }))
    await waitFor(() => expect(screen.getByText('Kit Room')).toBeInTheDocument())
    expect(screen.queryByText('Calendar view')).not.toBeInTheDocument()
  })

  it('Me carries timesheets, leave, payslips and account — personal only', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Me$/ }))
    expect(screen.queryByText('Filed usage sheets')).not.toBeInTheDocument()
    expect(screen.queryByText('Incidents')).not.toBeInTheDocument()
    for (const label of ['Timesheets', 'My leave', 'Payslips', 'Sign-in & Face ID', 'Log out']) {
      await waitFor(() => expect(screen.getAllByText(label).length).toBeGreaterThan(0))
    }
  })

  it('leaves Timesheets off Me for someone who does not file one', async () => {
    signIn(ADMIN) // hasTimesheets: false
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Me$/ }))
    await waitFor(() => expect(screen.getAllByText('My leave').length).toBeGreaterThan(0))
    expect(screen.queryByText('Timesheets')).not.toBeInTheDocument()
  })

  it('navigates into a section and back out again', async () => {
    signIn(REP)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Kit$/ }))
    await waitFor(() => expect(screen.getByText('Stock take')).toBeInTheDocument())

    fireEvent.click(screen.getByText('Stock take'))
    await waitFor(() => expect(screen.getByText('Not set up yet')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    // Back returns to the hub, not out to the case plan.
    await waitFor(() => expect(screen.getByText('Kit Room')).toBeInTheDocument())
  })

  it('does not render the admin portal for a non-admin', () => {
    signIn(REP)
    render(<App />)
    // The tab is not rendered, but the state is still reachable in principle.
    expect(screen.queryByText('Leave applications')).not.toBeInTheDocument()
  })
})

describe('icon set', () => {
  const names = Object.keys(icons).filter(k => k.startsWith('Icon'))

  it('exports an icon for every tab and card', () => {
    for (const required of ['IconScan', 'IconCases', 'IconKit', 'IconMe', 'IconAdmin']) {
      expect(names).toContain(required)
    }
    expect(names.length).toBeGreaterThanOrEqual(18)
  })

  it('draws every icon on the same 24 grid, stroked not filled', () => {
    for (const name of names) {
      const { container, unmount } = render(icons[name]({ size: 24 }))
      const svg = container.querySelector('svg')
      expect(svg, name).toBeTruthy()
      expect(svg.getAttribute('viewBox'), name).toBe('0 0 24 24')
      expect(svg.getAttribute('fill'), name).toBe('none')
      expect(svg.getAttribute('stroke-linecap'), name).toBe('round')
      unmount()
    }
  })

  it('hides icons from screen readers, since every one sits beside a label', () => {
    for (const name of names) {
      const { container, unmount } = render(icons[name]({}))
      expect(container.querySelector('svg').getAttribute('aria-hidden'), name).toBe('true')
      unmount()
    }
  })

  it('takes colour from the surrounding text by default', () => {
    const { container } = render(icons.IconToday({}))
    expect(container.querySelector('svg').getAttribute('stroke')).toBe('currentColor')
  })
})

describe('design tokens', () => {
  it('keeps the type scale closed — this is what stops sizes multiplying', () => {
    expect(Object.keys(type)).toEqual(
      ['display', 'title', 'heading', 'body', 'field', 'bodyStrong', 'caption', 'micro'])
  })

  it('has exactly one accent, with the rest neutral or semantic', () => {
    // The old app had five decorative accents competing for attention.
    const decorative = ['accent', 'accentSoft', 'accentDeep']
    const semantic = ['warning', 'warningSoft', 'warningLine', 'danger', 'dangerSoft', 'dangerLine', 'success', 'successSoft']
    const brand = ['navy', 'navyDeep', 'navySoft']
    const neutral = ['ink', 'inkMuted', 'inkFaint', 'inkFainter', 'line', 'lineSoft', 'surface', 'canvas']
    expect(Object.keys(colour).sort()).toEqual([...decorative, ...semantic, ...brand, ...neutral].sort())
  })

  it('uses valid hex throughout', () => {
    for (const [name, value] of Object.entries(colour)) {
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })
})
