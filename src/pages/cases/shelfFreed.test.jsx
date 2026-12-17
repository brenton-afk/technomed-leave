import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'
import NoticeSheet from './NoticeSheet.jsx'
import { offerNotices, clearNotices } from '../../notices.js'

// Toni, 17 Dec 2026: the consignment set came free — move the loan case onto it.
afterEach(() => { cleanup(); act(() => clearNotices()); vi.restoreAllMocks() })

const offer = { eventId: 'b', patient: 'Bianchi', surgeon: 'Thani', system: 'Mariner MIS', supply: 'Distributor Loan',
  place: 'Calvary', reason: "Calvary's consignment set is in use for pt Testa that day" }

describe('shelf set freed', () => {
  it('asks, moves the case, and offers the loan-not-needed email', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true, json: async () => ({ ok: true, notices: [{ id: 'n1', name: 'Device — loan set no longer needed', to: ['x@example.com'], cc: [], subject: 'Loan set no longer needed', text: 'Hi' }] })
    })
    render(<NoticeSheet user={{ token: 't' }} />)
    act(() => offerNotices({ shelfFreed: [offer] }))
    expect(document.querySelector('[data-shelf-freed]').textContent).toMatch(/consignment Mariner MIS set is free now/)
    expect(document.querySelector('[data-shelf-freed]').textContent).toMatch(/in use for pt Testa/)
    fireEvent.click(document.querySelector('[data-shelf-move]'))
    await waitFor(() => expect(screen.getByText('Device — loan set no longer needed')).toBeTruthy())
    expect(String(fetchMock.mock.calls[0][0])).toContain('action=shelf-move')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ eventId: 'b', system: 'Mariner MIS' })
    expect(document.querySelector('[data-shelf-freed]')).toBeNull()
  })

  it('keeps the loan set when told to', () => {
    render(<NoticeSheet user={{ token: 't' }} />)
    act(() => offerNotices({ shelfFreed: [offer] }))
    fireEvent.click(document.querySelector('[data-shelf-keep]'))
    expect(document.querySelector('[data-shelf-freed]')).toBeNull()
  })
})
