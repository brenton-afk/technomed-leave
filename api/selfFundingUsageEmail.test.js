import { describe, it, expect } from 'vitest'
import { usageEmailContent } from './_usageEmailBody.js'
import { checkPlan, isBoostLine } from './_quoteAuto.js'

describe('self-funding usage email', () => {
  it('says SELF FUNDING and names the quote', () => {
    const { html, text } = usageEmailContent({ greeting: 'Signus team', record: { patientSurname: 'Testcase' }, selfFunding: 'QU-0001' })
    expect(text).toMatch(/SELF FUNDING/)
    expect(text).toMatch(/Self funding: Yes — quote QU-0001 attached/)
    expect(html).toMatch(/QU-0001/)
  })
  it('says nothing about it for an ordinary case', () => {
    const { text } = usageEmailContent({ greeting: 'Signus team', record: { patientSurname: 'Testcase' } })
    expect(text).not.toMatch(/SELF FUNDING|Self funding/)
  })
})

describe('Boost is never discounted on a quote', () => {
  const tpl = { id: 't1', lines: [
    { code: 'NCC90', description: 'Boost UltraFibres 2.5g', unitPrice: 100, discount: 20 },
    { code: 'AB0321-xxxxx', description: 'Signus Diplomat pedicle screw', unitPrice: 100 }
  ] }
  it('gives Boost 0% and the screw 20%', () => {
    const r = checkPlan({ templateId: 't1', lines: [
      { code: 'NCC90', description: 'Boost UltraFibres 2.5g', quantity: 1 },
      { code: 'AB0321-xxxxx', description: 'Signus Diplomat pedicle screw', quantity: 4 }
    ] }, [tpl])
    expect(r.ok).toBe(true)
    expect(r.lines[0].discount).toBe(0)
    expect(r.lines[1].discount).toBe(20)
    expect(isBoostLine(tpl.lines[0])).toBe(true)
  })
})
