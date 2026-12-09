import { describe, it, expect, vi } from 'vitest'

// Brent, 9 Dec 2026: the portal reads Ben's forward and builds the quote.
// Invented names and prices.
const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, ...a) => {
    const c = cmd.toUpperCase()
    if (c === 'SET') { store.set(a[0], a[1]); return 'OK' }
    if (c === 'MGET') return a.map(k => store.get(k) ?? null)
    return null
  })
}))
vi.mock('./_xeroAccounting.js', () => ({ findContacts: vi.fn(async () => []), createDraftQuote: vi.fn() }))
vi.mock('./_anthropic.js', () => ({ askClaude: vi.fn() }))
vi.mock('./_gmail.js', () => ({ searchMailboxOf: vi.fn(), readMessageHeadline: vi.fn(), readAttachment: vi.fn(), sniffMediaType: () => '' }))

const iq = await import('./_instrumentQuotes.js')

const forward = { id: 'msg0000001', from: 'Ben <projects@technomed.com.au>', subject: 'Fwd: Quote request – 2 x TM00002 Cold Chisel', receivedAt: '2026-12-08T21:54:22Z',
  text: 'Hey mate,\n\nKylie has requested a quote for these chisels, $595 each from Mac Surgical.\n\n> Laser marking "Calvary Lenah Valley Ortho Cold Chisel TM00002"', attachments: [] }

describe('instrument quotes from the email', () => {
  it('finds who asked by first name, the hospital by their address', () => {
    const people = iq.tallyPeople('Kylie', [
      { from: 'Brent <brenton@technomed.com.au>', to: 'Casey Cheetham <caseycheetham@ths.tas.gov.au>, Kylie Testa <kylietesta@ths.tas.gov.au>' },
      { from: 'Kylie Testa <kylietesta@ths.tas.gov.au>', to: 'bookings@technomed.com.au' },
      { from: 'x@calvarycare.org.au', to: 'kylietesta@calvarycare.org.au' }
    ])
    expect(people[0]).toMatchObject({ email: 'kylietesta@ths.tas.gov.au', name: 'Kylie Testa', count: 2, customer: 'Royal Hobart Hospital' })
    expect(people[1].customer).toBe('Calvary Lenah Valley')
  })

  it('reads the email, gives the model the people, and finds the hospital in Xero', async () => {
    const ask = vi.fn(async ({ request }) => {
      const prompt = request.messages[0].content.at(-1).text
      expect(prompt).toMatch(/kylietesta@ths\.tas\.gov\.au · Kylie Testa · 1 · Royal Hobart Hospital/)
      return { content: [{ type: 'text', text: JSON.stringify({ customer: 'Royal Hobart Hospital', attention: 'Kylie Testa', supplier: 'MAC Surgical', leadTime: '2–3 weeks after the holidays', reference: 'Cold Chisel TM00002',
        items: [{ code: 'TM00002', description: 'Cold chisel, 210 mm', quantity: 2, unitCost: 595 }], checks: ['The laser marking names Calvary Lenah Valley'] }) }] }
    })
    const out = await iq.readInstrumentQuote('msg0000001', {
      read: vi.fn(async (mb, id) => (id === 'msg0000001' ? forward : { id, from: 'Kylie Testa <kylietesta@ths.tas.gov.au>', to: '' })),
      search: vi.fn(async (mb, q) => (/Kylie/.test(q) ? ['p1'] : [])),
      ask, findContacts: vi.fn(async n => (/Royal Hobart/.test(n) ? [{ id: 'rhh', name: 'Royal Hobart Hospital' }] : []))
    })
    expect(out.reading).toMatchObject({ customer: 'Royal Hobart Hospital', attention: 'Kylie Testa', items: [{ code: 'TM00002', quantity: 2, cost: 595 }] })
    expect(out.contacts[0].id).toBe('rhh')
    expect(out.summary).toBe('Attention: Kylie Testa\nManufactured in Australia by MAC Surgical.\nLead time: 2–3 weeks after the holidays')
    expect(out.markup).toBe(40)
  })

  it('drafts at cost + 40% plus freight, once, never sending the cost', async () => {
    const create = vi.fn(async () => ({ id: 'q9', number: 'QU-0900', total: 1920.6 }))
    const body = { contactId: 'rhh', items: [{ code: 'TM00002', description: 'Cold chisel', quantity: 2, cost: 595 }], summary: 'Attention: Kylie Testa' }
    const out = await iq.draftInstrumentQuote('msg0000001', body, 'brent', { createDraftQuote: create })
    expect(out.quote.number).toBe('QU-0900')
    const sent = create.mock.calls[0][0]
    expect(sent.lines.map(l => [l.description, l.quantity, l.unitPrice])).toEqual([['Cold chisel', 2, 833], ['Freight – Sydney to Hobart', 1, 80]])
    expect(JSON.stringify(sent)).not.toMatch(/595/)
    await expect(iq.draftInstrumentQuote('msg0000001', body, 'brent', { createDraftQuote: create })).rejects.toMatchObject({ code: 'duplicate' })
  })

  it('keeps a known customer by its Xero name, any other as written, and only a price it read', () => {
    const r = iq.cleanReading({ customer: 'Somewhere Else', items: [{ description: 'x', quantity: 1, unitCost: 'lots' }] })
    expect(r.customer).toBe('Somewhere Else')
    expect(r.items[0].cost).toBe(null)
    expect(iq.customerName('Brainlab')).toBe('Brainlab Australia Pty Ltd')
    expect(iq.customerName('royal hobart hospital')).toBe('Royal Hobart Hospital')
    expect(iq.customerName('<script>')).toBe('script')
  })
})

// Brent, 9 Dec 2026: "read all supplier emails and discern which ones are
// which and which ones require quotes to be generated". Invented emails.
describe('every supplier email, sorted', () => {
  const mails = {
    a1: { id: 'a1', threadId: 't1', from: 'Maker <eng@maker.example>', subject: 'Re: pins', receivedAt: '2026-12-09T00:07:00Z', text: 'Quote attached', attachments: [{ filename: 'QUOTE1.pdf' }] },
    a2: { id: 'a2', threadId: 't1', from: 'Maker <eng@maker.example>', subject: 'Re: pins', receivedAt: '2026-12-09T01:12:00Z', text: 'Updated for 2 x slap hammers. > for a Brainlab spine navigation request', attachments: [{ filename: 'QUOTE1.pdf' }, { filename: 'image.png' }] },
    b1: { id: 'b1', threadId: 't2', from: 'Shop <sales@shop.example>', subject: 'Quote for printer toner', receivedAt: '2026-12-08T00:00:00Z', text: '$80', attachments: [] },
    c1: { id: 'c1', threadId: 't3', from: 'News <news@x.example>', subject: 'Price drop!', receivedAt: '2026-12-07T00:00:00Z', text: 'sale', attachments: [] }
  }
  const deps = ask => ({ search: vi.fn(async () => Object.keys(mails)), read: vi.fn(async (mb, id) => mails[id]), ask })

  it('keeps the newest of a conversation, sorts each once, needs-a-quote first', async () => {
    store.clear()
    const ask = vi.fn(async ({ request }) => {
      const prompt = request.messages[0].content
      expect(prompt).toMatch(/id: a2/)
      expect(prompt).not.toMatch(/id: a1/)
      return { content: [{ type: 'text', text: JSON.stringify({ emails: [
        { id: 'c1', kind: 'other', why: 'newsletter' },
        { id: 'b1', kind: 'buying', why: 'toner for the office' },
        { id: 'a2', kind: 'quote-needed', forWhom: 'Brainlab', why: 'maker priced pins for Brainlab' },
        { id: 'zz', kind: 'quote-needed' }
      ] }) }] }
    })
    const out = await iq.listInstrumentQuoteEmails({}, deps(ask))
    expect(out.emails.map(e => [e.id, e.kind])).toEqual([['a2', 'quote-needed'], ['b1', 'buying'], ['c1', 'other']])
    expect(out.emails[0]).toMatchObject({ forWhom: 'Brainlab', files: ['QUOTE1.pdf'] })
    expect(out.emails[0]._text).toBeUndefined()
    // Sorted once: the next look asks nobody.
    const again = vi.fn()
    await iq.listInstrumentQuoteEmails({}, deps(again))
    expect(again).not.toHaveBeenCalled()
  })

  it('an email the reader could not sort is shown with those needing a quote', async () => {
    store.clear()
    const out = await iq.listInstrumentQuoteEmails({}, deps(vi.fn(async () => { throw new Error('busy') })))
    expect(out.emails.every(e => e.kind === 'quote-needed' && /Not sorted/.test(e.why))).toBe(true)
  })

  it('reads every supplier, not only forwards from Ben', () => {
    expect(iq.INSTRUMENT_QUOTE_QUERY).not.toMatch(/from:projects@technomed/)
    expect(iq.INSTRUMENT_QUOTE_QUERY).toMatch(/-from:brenton@technomed\.com\.au/)
  })

  it('a back-order line says so, once', async () => {
    store.clear()
    const create = vi.fn(async () => ({ id: 'q1', number: 'QU-0901', total: 1 }))
    await iq.draftInstrumentQuote('a2', { contactId: 'bl', freight: 100, freightText: 'Freight – Hobart to Sydney', items: [
      { code: 'P100', description: 'Pin 100mm', quantity: 2, cost: 495 },
      { code: 'H1', description: 'Slap hammer', quantity: 2, cost: 680, backOrder: true },
      { code: 'T1', description: 'Tray – back order', quantity: 2, cost: 585, backOrder: true }
    ] }, 'brent', { createDraftQuote: create })
    const lines = create.mock.calls[0][0].lines
    expect(lines.map(l => [l.description, l.unitPrice])).toEqual([
      ['Pin 100mm', 693], ['Slap hammer – BACK ORDER', 952], ['Tray – back order', 819], ['Freight – Hobart to Sydney', 100]
    ])
  })
})

describe('the route', () => {
  it('answers the list as a read, before the POST-only line (9 Dec 2026: "method not allowed")', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('api/xero/info.js', 'utf8')
    const gate = src.indexOf("if (req.method !== 'POST') return res.status(405)")
    expect(src.indexOf("action === 'instr-quotes'")).toBeGreaterThan(0)
    expect(src.indexOf("action === 'instr-quotes'")).toBeLessThan(gate)
    // The screen fetches the list with no body — a GET.
    const screen = readFileSync('src/pages/admin/Invoices.jsx', 'utf8')
    expect(screen).toMatch(/api\('instr-quotes'\)/)
  })
})
