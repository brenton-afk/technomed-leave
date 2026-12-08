import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ReportIncident from './ReportIncident.jsx'

let calls
beforeEach(() => {
  calls = []
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null
    calls.push({ url, body })
    if (url.includes('op=save')) return { ok: true, json: async () => ({ incident: { id: 'inc-test1', photos: [], ...body.incident } }) }
    if (url.includes('op=send')) return { ok: true, json: async () => ({ incident: { status: 'sent', sent: { at: new Date().toISOString(), told: ['Device Technologies'] } } }) }
    return { ok: true, json: async () => ({ cases: [] }) }
  })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.restoreAllMocks())

describe('Report an incident, three steps', () => {
  it('kind → story → the report written from the taps, then sent', async () => {
    const { container } = render(<ReportIncident user={{ token: 't' }} onClose={() => {}} />)
    fireEvent.click(container.querySelector('[data-incident-no-case]'))
    fireEvent.click(container.querySelector('[data-incident-kind="courier"]'))
    fireEvent.click(screen.getByText('Next: tell the story'))

    const late = container.querySelector('[data-incident-chip="Late"]')
    fireEvent.click(late)
    expect(late.getAttribute('data-state')).toBe('1')
    const lost = container.querySelector('[data-incident-chip="Lost"]')
    fireEvent.click(lost); fireEvent.click(lost)
    expect(lost.getAttribute('data-state')).toBe('2')
    fireEvent.click(screen.getByText('Next: check the report'))

    await waitFor(() => expect(container.querySelector('[data-incident-step="3"]')).toBeTruthy())
    const report = container.querySelector('[data-incident-text]').value
    expect(report).toContain('- Late')
    expect(report).toContain('No evidence of: lost')
    expect(calls.find(c => c.url.includes('op=save')).body.incident.kind).toBe('courier')

    fireEvent.click(container.querySelector('[data-incident-send]'))
    await waitFor(() => expect(calls.some(c => c.url.includes('op=send'))).toBe(true))
    expect(calls.find(c => c.url.includes('op=send')).body).toEqual({ id: 'inc-test1' })
  })
})
