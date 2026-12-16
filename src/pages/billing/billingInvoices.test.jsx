// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import CaseBilling from './CaseBilling.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Case billing', () => {
  it('opens Invoices, POs and quotes from the top of the page', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const open = vi.fn()
    const { container } = render(<CaseBilling user={{ token: 't' }} onBack={() => {}} onOpenInvoices={open} />)
    expect(container.querySelector('[data-billing-invoices]')).toBeTruthy()
    fireEvent.click(screen.getByText('Invoices, POs and quotes'))
    expect(open).toHaveBeenCalled()
  })
})
