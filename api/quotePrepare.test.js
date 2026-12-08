import { describe, it, expect, vi, beforeEach } from 'vitest'

// Brent, 8 Dec 2026: a CNS request asked for 4 Diplomat screws for a T9–T11
// fixation, which needs 6. Prepare the quote in the portal, and an editable
// reply that goes once the quote is sent. Invented patient and prices.

const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, key, val, ...rest) => {
    const c = cmd.toUpperCase()
    if (c === 'SET') { if (rest.includes('NX') && store.has(key)) return null; store.set(key, val); return 'OK' }
    if (c === 'GET') return store.get(key) ?? null
    if (c === 'DEL') { store.delete(key); return 1 }
    if (c === 'MGET') return [key, val, ...rest].map(k => store.get(k) ?? null)
    return 1
  }),
  redisSetBody: vi.fn(async (key, val) => { store.set(key, val) })
}))
const request = { id: 'msg123456', from: '"Kathy" <bookings2@example-practice.com.au>', subject: 'Quotation Please', messageId: '<abc@mail>', text: 'Please quote 4 Diplomat screws T9/10. Thanks, Kathy', receivedAt: '2026-12-08T03:00:00Z' }
vi.mock('./_quoteRequests.js', () => ({ listQuoteRequests: vi.fn(async () => ({ requests: [request], errors: [] })) }))
const template = { id: 'tpl1', title: 'Diplomat fixation', lines: [
  { code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 4, unitPrice: 100, discount: 0 },
  { code: 'ROD', description: 'Diplomat rod', quantity: 2, unitPrice: 50, discount: 0 }
] }
const xero = {
  quoteTemplates: vi.fn(async () => [template]),
  quotesFor: vi.fn(async () => []),
  findContacts: vi.fn(async () => [{ id: 'c1', name: 'Centre for Neurosurgery' }]),
  createDraftQuote: vi.fn(async () => ({ id: 'q1', number: 'QU-0600', total: 1 })),
  updateDraftQuote: vi.fn(async () => ({ id: 'q1', number: 'QU-0600', total: 1 })),
  getQuote: vi.fn(async () => ({ id: 'q1', number: 'QU-0600', status: 'DRAFT', lines: [] })),
  quotePdf: vi.fn(async () => 'UERG'),
  markQuoteSent: vi.fn(async quote => ({ ...quote, status: 'SENT' }))
}
vi.mock('./_xeroAccounting.js', () => xero)
const sent = []
vi.mock('./_email.js', () => ({ sendBookingNotice: vi.fn(async m => { sent.push(m) }), escapeHtml: s => s }))
vi.mock('./_priceList.js', () => ({ priceList: vi.fn(async () => null), listPrice: () => ({ found: false }) }))
vi.mock('./_googleCalendar.js', () => ({ findUpcomingBooking: vi.fn(async () => null), markSelfFunding: vi.fn() }))
vi.mock('./_anthropic.js', () => ({ askClaude: vi.fn() }))
const dbx = { on: false, folders: [] }
const uploads = []
vi.mock('./_dropbox.js', () => ({
  ensureFolder: vi.fn(), uploadFile: vi.fn(async path => { uploads.push(path) }), dropboxConfigured: () => dbx.on,
  caseFoldersOnDay: vi.fn(async () => dbx.folders),
  caseFolderPath: ({ surgeonSurname, monthFolder, folderName }) => `/ALL SURGEON USAGE/SPINE/${surgeonSurname}/${monthFolder}/${folderName}`
}))

const q = await import('./_quoteAuto.js')

beforeEach(() => { store.clear(); sent.length = 0; uploads.length = 0; dbx.on = false; dbx.folders = []; vi.clearAllMocks() })

describe('the reply', () => {
  it('drafts a greeting and what differs', () => {
    const text = q.replyDraft({ requesterName: 'Kathy', patient: 'Anna Testa', differences: ['You asked for 4 Diplomat screws; a T9–T11 fixation needs 6, so we have quoted 6.'] })
    expect(text).toMatch(/^Hi Kathy,/)
    expect(text).toMatch(/for Testa/)
    expect(text).toMatch(/needs 6, so we have quoted 6/)
    expect(text).toMatch(/let me know if that is not right/)
  })
  it('reads the address out of a From header', () => {
    expect(q.addressOf(request.from)).toBe('bookings2@example-practice.com.au')
    expect(q.addressOf('a@b.com')).toBe('a@b.com')
  })
})

describe('drafting what the person settled on', () => {
  const settled = { templateId: 'tpl1', reading: { patient: 'Anna Testa', surgeon: 'Thani', procedure: 'Pedicle screw fixation', levels: 'T9-T11' },
    lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 6 }, { code: 'ROD', description: 'Diplomat rod', quantity: 2 }], reply: 'Hi Kathy' }

  it('drafts 6 screws from the template, keeps the reply waiting', async () => {
    const out = await q.draftQuoteFromPlan(request.id, settled, 'brenton@technomed.com.au')
    expect(xero.createDraftQuote.mock.calls[0][0].lines[0]).toMatchObject({ code: 'SCREW', quantity: 6, unitPrice: 100 })
    expect(out.record.reply).toEqual({ text: 'Hi Kathy', status: 'waiting' })
  })
  it('never takes a line the template does not have', async () => {
    await expect(q.draftQuoteFromPlan(request.id, { ...settled, lines: [{ code: 'X', description: 'Something else', quantity: 1 }] })).rejects.toThrow(/not in the "Diplomat fixation" template/)
  })
  it('redoes its own draft in place instead of making a second quote', async () => {
    await q.draftQuoteFromPlan(request.id, settled)
    await q.draftQuoteFromPlan(request.id, { ...settled, lines: [{ ...settled.lines[0], quantity: 8 }] })
    expect(xero.createDraftQuote).toHaveBeenCalledTimes(1)
    expect(xero.updateDraftQuote.mock.calls[0][0]).toMatchObject({ quoteId: 'q1' })
  })
})

describe('sending the reply', () => {
  it('waits until the quote is sent from Xero', async () => {
    await q.draftQuoteFromPlan(request.id, { templateId: 'tpl1', reading: { patient: 'Testa' }, lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 6 }], reply: 'Hi Kathy' })
    await expect(q.sendQuoteReply(request.id, 'Hi Kathy')).rejects.toMatchObject({ code: 'not-sent' })
    expect(sent).toHaveLength(0)
  })
  it('goes once, to who sent the request, in their thread, with the quote', async () => {
    await q.draftQuoteFromPlan(request.id, { templateId: 'tpl1', reading: { patient: 'Testa' }, lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 6 }], reply: 'Hi Kathy' })
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', lines: [] })
    const rec = await q.sendQuoteReply(request.id, 'Hi Kathy, 6 screws for T9–T11.')
    expect(sent[0].to).toEqual(['bookings2@example-practice.com.au'])
    expect(sent[0].subject).toBe('Re: Quotation Please')
    expect(sent[0].headers).toEqual({ 'In-Reply-To': '<abc@mail>', References: '<abc@mail>' })
    expect(sent[0].attachments[0].filename).toMatch(/QU0600\.pdf$/)
    expect(rec.reply.status).toBe('sent')
    await expect(q.sendQuoteReply(request.id, 'again')).rejects.toMatchObject({ code: 'duplicate' })
    expect(sent).toHaveLength(1)
  })
})

describe('the template picker', () => {
  it('prices every template the way the quote would', () => {
    const out = q.pricedTemplates([template], null)
    expect(out[0]).toMatchObject({ id: 'tpl1', title: 'Diplomat fixation' })
    expect(out[0].lines[0]).toMatchObject({ code: 'SCREW', quantity: 4, unitPrice: 100 })
  })
})

describe('the surgery date on the quote (Brent, 8 Dec 2026: a date next year)', async () => {
  const { surgeryDay, surnameCandidates } = await import('./_quoteAuto.js')
  it('takes the booking first, else the day the request names', () => {
    expect(surgeryDay({ surgeryDate: '2026-12-15' }, { date: '2026-12-16' }, '2026-12-08')).toBe('16/12/2026')
    expect(surgeryDay({ surgeryDate: '2026-12-15' }, null, '2026-12-08')).toBe('15/12/2026')
  })
  it('never a day gone by or more than a year off', () => {
    expect(surgeryDay({ surgeryDate: '2025-12-15' }, null, '2026-12-08')).toBe('')
    expect(surgeryDay({ surgeryDate: '2028-12-15' }, null, '2026-12-08')).toBe('')
    expect(surgeryDay({}, null, '2026-12-08')).toBe('')
  })
  it('does not look for a booking under "Please"', () => {
    expect(surnameCandidates('', 'Quotation Please')).toEqual([])
  })
})

describe('the right booking and surgeon for a quote (Brent, 8 Dec 2026)', async () => {
  const { bookingFits, knownSurgeonOrBlank } = await import('./_quoteAuto.js')
  it('a booking on another day than the request names is not this case', () => {
    expect(bookingFits({ date: '2027-03-24', surgeon: 'Thani' }, { surgeryDate: '2026-12-15' })).toBe(false)
    expect(bookingFits({ date: '2026-12-15', surgeon: 'Thani' }, { surgeryDate: '2026-12-15' })).toBe(true)
    expect(bookingFits({ date: '2027-03-24', surgeon: '', procedure: '' }, {})).toBe(false)
  })
  it('a first name is the surgeon it belongs to; an unknown name is left blank', () => {
    expect(knownSurgeonOrBlank('Imogen')).toBe('Ibbett')
    expect(knownSurgeonOrBlank('Kathy')).toBe('')
    expect(knownSurgeonOrBlank('Dr Nova Thani')).toBe('Thani')
  })
})

describe('sending the quote from the portal (Brent, 8 Dec 2026)', () => {
  const settled = { templateId: 'tpl1', reading: { patient: 'Anna Testa', surgeon: 'Imogen', procedure: 'Pedicle screw fixation', levels: 'T9-T11', date: '15/12/2026' },
    lines: [{ code: 'SCREW', description: 'Diplomat pedicle screw', quantity: 6 }], reply: 'Hi Kathy' }

  it('marks it Sent in Xero, emails who asked, and files it in the case folder', async () => {
    dbx.on = true
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'DRAFT', summary: 'Date: 15/12/2026', lines: [] })
    xero.markQuoteSent.mockImplementation(async quote => { xero.getQuote.mockResolvedValue({ ...quote, status: 'SENT' }); return { ...quote, status: 'SENT' } })
    const rec = await q.sendQuoteToRequester(request.id, 'Hi Kathy, 6 screws.')
    expect(xero.markQuoteSent).toHaveBeenCalledTimes(1)
    expect(sent[0].to).toEqual(['bookings2@example-practice.com.au'])
    expect(rec.reply.status).toBe('sent')
    expect(rec.complete).toBe(true) // off the waiting list (Brent, 9 Dec 2026)
    expect(uploads[0]).toBe('/ALL SURGEON USAGE/SPINE/Ibbett/December 2026/Testa_15122026_Ibbett_Fixation_CLV/Anna Testa Self Funding Quote QU0600.pdf')
    expect(store.get('quote:casefolder:testa_15122026_ibbett_fixation_clv')).toBe('QU-0600')
    expect(await q.quoteFilePath('QU-0600')).toBe(uploads[0])
    await expect(q.sendQuoteToRequester(request.id, 'again')).rejects.toMatchObject({ code: 'duplicate' })
  })
  it('amends a sent quote in place and sends it again (Brent, 9 Dec 2026)', async () => {
    dbx.on = true
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', summary: 'Date: 15/12/2026', lines: [] })
    await q.sendQuoteToRequester(request.id, 'Hi Kathy, 6 screws.')
    const out = await q.draftQuoteFromPlan(request.id, { ...settled, lines: [{ ...settled.lines[0], quantity: 4 }], reply: 'Hi Kathy, amended.', amend: true })
    expect(xero.updateDraftQuote.mock.calls.at(-1)[0]).toMatchObject({ quoteId: 'q1', allowSent: true })
    expect(xero.createDraftQuote).toHaveBeenCalledTimes(1)
    expect(out.record).toMatchObject({ status: 'drafted', amended: 1, filed: false, complete: false, reply: { status: 'waiting' } })
    const rec = await q.sendQuoteToRequester(request.id, 'Hi Kathy, amended.')
    expect(xero.markQuoteSent).not.toHaveBeenCalled()
    expect(sent.at(-1).text).toBe('Hi Kathy, amended.')
    expect(rec).toMatchObject({ status: 'sent', complete: true })
    expect(uploads).toHaveLength(2)
    expect(uploads[1]).toBe(uploads[0]) // over the old PDF, same name
  })
  it('a quote Xero renumbers keeps going under its new number, and the booking is marked again', async () => {
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', lines: [] })
    await q.sendQuoteToRequester(request.id, 'Hi Kathy')
    xero.updateDraftQuote.mockResolvedValueOnce({ id: 'q1', number: 'QU-0602', total: 1 })
    const out = await q.draftQuoteFromPlan(request.id, { ...settled, amend: true })
    expect(out.record).toMatchObject({ quoteNumber: 'QU-0602', booking: null, replaces: 'QU-0600' })
  })
  it('a second heads-up for the same request says amended, however it is sent (Brent, 9 Dec 2026)', async () => {
    const lines = [{ description: 'DIPLOMAT Pedicle Screw', code: 'AB0321-xxxxx' }]
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', lines })
    await q.sendQuoteToRequester(request.id, 'Hi Kathy')
    const first = sent.filter(m => /self-funding quote/i.test(m.subject))
    expect(first.at(-1).subject).toMatch(/^Self-funding quote sent/)
    // Redone without the amend mark: the record forgets, the portal does not.
    store.delete('quote:reply:msg123456')
    const rec = JSON.parse(store.get('quote:req:msg123456'))
    store.set('quote:req:msg123456', JSON.stringify({ ...rec, status: 'drafted', notified: [], amended: undefined, reply: { text: 'x', status: 'waiting' } }))
    await q.sendQuoteToRequester(request.id, 'Hi Kathy, amended')
    const heads = sent.filter(m => /self-funding quote/i.test(m.subject))
    expect(heads.at(-1).subject).toMatch(/^Amended self-funding quote/)
    expect(heads.at(-1).text).toMatch(/amended quote \(QU-0600\).*replaces/)
  })
  it('never amends a sent quote unless asked', async () => {
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', lines: [] })
    await q.sendQuoteToRequester(request.id, 'Hi Kathy')
    await q.draftQuoteFromPlan(request.id, settled)
    expect(xero.updateDraftQuote.mock.calls.at(-1)[0].allowSent).toBe(false)
  })
  it('files beside a usage already in that case folder', async () => {
    dbx.on = true
    dbx.folders = ['Testa_15122026_Ibbett_ACDF_CLV']
    await q.draftQuoteFromPlan(request.id, settled)
    xero.getQuote.mockResolvedValue({ id: 'q1', number: 'QU-0600', status: 'SENT', lines: [] })
    await q.sendQuoteToRequester(request.id, 'Hi Kathy')
    expect(uploads[0]).toMatch(/Testa_15122026_Ibbett_ACDF_CLV\//)
    expect(store.has('quote:casefolder:testa_15122026_ibbett_acdf_clv')).toBe(false)
  })
  it('without a surgery day, the old self-funding folder', () => {
    expect(q.quoteCaseFolder({ patient: 'Testa', surgeon: 'Ibbett', date: '' })).toBeNull()
    expect(q.isoDay('5/1/2027')).toBe('2027-01-05')
  })
})
