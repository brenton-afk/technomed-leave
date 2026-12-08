import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import RegistrarText from './RegistrarText.jsx'

// Invented case. Brent, 4 Nov 2026: levels from the booking, sizes typed in,
// no codes in the text.
describe('registrar text form', () => {
  const caseRecord = {
    id: 'x', patientSurname: 'Sample', surgeonSurname: 'Fowler',
    items: [{ productName: 'Straight Ti rod', size: '150mm', referenceCode: 'R-150', lotNumber: 'LOT9' }]
  }
  it('lists the booking\'s levels and builds the text as it is filled in', () => {
    render(<RegistrarText caseRecord={caseRecord} booking={{ procedure: 'T12-L2 posterior fixation', kit: 'Diplomat (Consignment)' }} />)
    expect(screen.getByLabelText('L1 Left')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('T12 Left'), { target: { value: '6.5 x 45mm' } })
    const text = document.querySelector('pre').textContent
    expect(text).toContain('Patient: Sample')
    expect(text).toContain('Consultant: Mr Fowler')
    expect(text).toContain('System: Signus Diplomat')
    expect(text).toContain('T12 Left: 6.5 x 45mm')
    expect(text).not.toContain('L1 Left')
    expect(text).not.toMatch(/R-150|LOT9/)
  })

  // Brent, 9 Nov 2026: screw sizes and sides for pedicle / lateral mass
  // fixation only, not for an ACDF or ALIF.
  it('asks for no screw levels on an ACDF, unless the rep adds them', () => {
    render(<RegistrarText caseRecord={caseRecord} booking={{ procedure: 'C5/6 ACDF, fixation + decompression', kit: 'CYLOX' }} />)
    expect(screen.queryByLabelText('C5 Left')).toBeNull()
    expect(screen.queryByPlaceholderText('e.g. T12-L2')).toBeNull()
    fireEvent.click(document.querySelector('[data-add-screw-levels]'))
    expect(screen.getByLabelText('C5 Left')).toBeInTheDocument()
  })

  // Aimee, 7 Dec 2026: "for ACDF … copy over the screws used in the usage
  // form and then we can just match them to levels ie C3/4 … L/R doesn't apply".
  it('gives an ACDF a row per disc level, with the usage screws to tap on', () => {
    const acdf = {
      id: 'y', patientSurname: 'Sample', surgeonSurname: 'Fowler',
      items: [
        { productName: 'Dakota screw', size: '4.0 x 14mm', quantity: 'x4', referenceCode: 'S-414' },
        { productName: 'Dakota interbody', size: '16 x 14mm x 7mm', quantity: 'x1' },
        { productName: 'Dakota interbody', size: '18 x 15mm x 8mm', quantity: 'x1' }
      ]
    }
    render(<RegistrarText caseRecord={acdf} booking={{ procedure: 'C5/6, C6/7 ACDF', kit: 'Dakota' }} />)
    expect(screen.queryByLabelText('C5 Left')).toBeNull()
    expect(screen.getByLabelText('C5/6')).toBeInTheDocument()
    expect(screen.getByLabelText('C6/7')).toBeInTheDocument()
    const row = document.querySelector('[data-disc-level="C6/7"]')
    const chips = [...row.querySelectorAll('[data-add-part]')]
    expect(chips.map(c => c.textContent)).toContain('+ 4 x Dakota screw 4.0 x 14mm')
    fireEvent.click(chips.find(c => /18 x 15/.test(c.textContent)))
    const text = document.querySelector('pre').textContent
    expect(text).toContain('C6/7: Dakota interbody 18 x 15mm x 8mm')
    expect(text).not.toMatch(/Left|Right|S-414/)
  })

  it('puts the screws on the level by itself when there is one', () => {
    const one = { id: 'z', patientSurname: 'Sample', items: [{ productName: 'Plate screw', size: '4.0 x 14mm', quantity: 'x4' }] }
    render(<RegistrarText caseRecord={one} booking={{ procedure: 'C5/6 ACDF', kit: 'CYLOX' }} />)
    expect(document.querySelector('pre').textContent).toContain('C5/6: 4 x Plate screw 4.0 x 14mm')
  })
})
