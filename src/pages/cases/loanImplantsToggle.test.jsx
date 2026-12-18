import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import KitPicker from './KitPicker.jsx'

// Brent, 18 Dec 2026: consignment instruments with a loan bank of implants.
describe('the loan implants add-on in the kit picker', () => {
  it('adds it beside the instruments\' supply and takes it off again', () => {
    const onChange = vi.fn()
    const { rerender } = render(<KitPicker kit="Global BMD PLIF (Consignment)" onChange={onChange} hospital="CLV" operation="L4/5 PLIF" />)
    fireEvent.click(screen.getByRole('button', { name: 'Global BMD PLIF: plus loan implants' }))
    expect(onChange).toHaveBeenLastCalledWith('Global BMD PLIF (Consignment + loan implants)')
    rerender(<KitPicker kit="Global BMD PLIF (Consignment + loan implants)" onChange={onChange} hospital="CLV" operation="L4/5 PLIF" />)
    const on = screen.getByRole('button', { name: 'Global BMD PLIF: plus loan implants' })
    expect(on).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(on)
    expect(onChange).toHaveBeenLastCalledWith('Global BMD PLIF (Consignment)')
  })
  it('is not offered on a whole distributor loan set', () => {
    render(<KitPicker kit="Global BMD PLIF (Distributor Loan)" onChange={() => {}} hospital="CLV" operation="L4/5 PLIF" />)
    expect(screen.queryByRole('button', { name: 'Global BMD PLIF: plus loan implants' })).toBeNull()
  })
})
