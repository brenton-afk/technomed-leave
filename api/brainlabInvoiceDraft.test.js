// The Brainlab draft said only "Xero failed (400)" (Toni, 16 Dec 2026). The
// month check now reads Brainlab's own invoices (no where-clause), and Xero's
// Title/Detail error shape reaches the screen.
import { describe, it, expect } from 'vitest'
import { invoicesForContact, sameReference } from './_xeroAccounting.js'
import { readXero } from './_xeroResponse.js'

describe('Brainlab invoice draft', () => {
  it("reads one contact's invoices by ContactIDs, leaving out voided and bills", async () => {
    const paths = []
    const xero = async (method, path) => {
      paths.push(path)
      return { Invoices: [
        { InvoiceID: 'a', InvoiceNumber: 'INV-1', Status: 'PAID', Type: 'ACCREC', Reference: 'NOVEMBER 2026 Clinical Support' },
        { InvoiceID: 'b', InvoiceNumber: 'INV-2', Status: 'VOIDED', Type: 'ACCREC', Reference: 'DECEMBER 2026 Clinical Support' },
        { InvoiceID: 'c', InvoiceNumber: 'B-1', Status: 'PAID', Type: 'ACCPAY', Reference: 'DECEMBER 2026 Clinical Support' }
      ] }
    }
    const got = await invoicesForContact('cid-1', xero)
    expect(paths[0]).toMatch(/ContactIDs=cid-1/)
    expect(paths[0]).not.toMatch(/where=/)
    expect(got.map(i => i.id)).toEqual(['a'])
    expect(sameReference(got, 'december 2026 clinical support')).toEqual([])
    expect(sameReference(got, ' NOVEMBER 2026 Clinical Support ').map(i => i.number)).toEqual(['INV-1'])
  })

  it("shows Xero's Detail rather than a bare status", async () => {
    const res = { status: 400, ok: false, text: async () => JSON.stringify({ Title: 'Bad request', Detail: 'The where clause is not valid', Status: 400 }) }
    const out = await readXero(res, 'Xero')
    expect(out.error).toBe('Xero: The where clause is not valid (400)')
  })
})

describe('Brainlab draft due date', () => {
  it('is a real date thirty days on', async () => {
    const { dueIn30 } = await import('./_brainlabMonth.js')
    expect(dueIn30('2026-12-16')).toBe('2027-01-15')
    expect(dueIn30('2026-12-16')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('Brainlab draft refresh', () => {
  it('never touches an invoice past draft', async () => {
    const { updateDraftInvoice } = await import('./_xeroAccounting.js')
    await expect(updateDraftInvoice({ invoiceId: 'x', status: 'AUTHORISED', lines: [] })).rejects.toMatchObject({ code: 'not-draft' })
  })
})
