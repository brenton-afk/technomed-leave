import { describe, it, expect, vi } from 'vitest'
import { refileQuote, currentAsTemplate, checkPlan } from './_quoteAuto.js'

// Brent, 16 Dec 2026: a quote amended in Xero by hand, filed again from the
// portal; Amend starts from the quote as Xero has it, not a template.
const quote = { id: 'q1', number: 'QU-0900', status: 'SENT', title: 'Single Level PLIF', lines: [
  { code: 'AB1', description: 'Pedicle screw — single level', quantity: 4, unitPrice: 123, discount: 15 },
  { code: 'NCC90', description: 'Boost UltraFibres 2.5g', quantity: 1, unitPrice: 50, discount: 0 }
] }

describe('Save Xero\'s copy to Dropbox', () => {
  it('writes the PDF over every copy the portal filed, and emails nobody', async () => {
    const upload = vi.fn(async () => {})
    const save = vi.fn(async () => {})
    const out = await refileQuote('req123', {
      records: async () => ({ req123: { quoteId: 'q1', quoteNumber: 'QU-0900', status: 'sent', filedPath: '/A/Testa Self Funding Quote QU0900.pdf' } }),
      quote: async () => quote, pdf: async () => Buffer.from('PDF').toString('base64'),
      filedPath: async () => '/Usage/Testa_01012027/Testa Self Funding Quote QU0900.pdf',
      upload, remember: async () => {}, save
    })
    expect(upload.mock.calls.map(c => c[0])).toEqual(['/A/Testa Self Funding Quote QU0900.pdf', '/Usage/Testa_01012027/Testa Self Funding Quote QU0900.pdf'])
    expect(String(upload.mock.calls[0][1])).toBe('PDF')
    expect(out.files).toHaveLength(2)
    expect(save).toHaveBeenCalledOnce()
  })
  it('refuses a quote not yet sent', async () => {
    await expect(refileQuote('req123', {
      records: async () => ({ req123: { quoteId: 'q1' } }), quote: async () => ({ ...quote, status: 'DRAFT' })
    })).rejects.toMatchObject({ code: 'not-sent' })
  })
})

describe('Amend starts from the quote as it is in Xero', () => {
  it('keeps its own prices, discounts and wording', () => {
    const t = currentAsTemplate(quote)
    expect(t.label).toBe('As it is in Xero now (QU-0900)')
    const checked = checkPlan({ templateId: t.id, lines: t.lines, levels: 'three levels' }, [t], { prices: [{ code: 'AB1', price: 999 }] })
    expect(checked.ok).toBe(true)
    expect(checked.lines[0]).toMatchObject({ description: 'Pedicle screw — single level', unitPrice: 123, discount: 15, quantity: 4 })
    expect(checked.lines[1].discount).toBe(0)
  })
})
