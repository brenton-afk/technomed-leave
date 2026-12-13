import { describe, it, expect, vi, beforeEach } from 'vitest'

// Claude's read key reaches the shared mailboxes and Case billing (Brent,
// 13 Dec 2026), and nothing else: never a person's own inbox.
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async () => null),
  bookingEmailRecord: vi.fn(), getBookingQueue: vi.fn(async () => []),
  getUsageRecordsBulk: vi.fn(async () => [
    { id: 'u1', date: '2026-11-03', items: [] },
    { id: 'u2', date: '2026-12-02', items: [] },
    { id: 'u3', date: '2026-11-20', removed: true }
  ]),
  getUsageRecord: vi.fn()
}))
const search = vi.fn(async () => ['m1'])
vi.mock('./_gmail.js', () => ({
  readMessage: vi.fn(), addressOf: x => x,
  searchMailboxOf: (...a) => search(...a),
  readMessageHeadline: vi.fn(async (mb, id) => ({ id, threadId: 't', from: 'a@b', to: mb, subject: 'Sales report', receivedAt: '', text: 'hello', attachments: [{ filename: 'r.xlsx', size: 10 }] })),
  attachmentByName: vi.fn(async () => Buffer.from('xlsx'))
}))

const { default: handler, AGENT_MAILBOXES } = await import('./agent.js')

function call(query) {
  const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this }, json(b) { this.body = b; return this } }
  return handler({ method: 'GET', query, headers: { authorization: `Bearer ${'k'.repeat(40)}` } }, res).then(() => res)
}

describe('agent read key — mail and records', () => {
  beforeEach(() => { process.env.AGENT_READ_KEY = 'k'.repeat(40); search.mockClear() })

  it('names only the shared mailboxes', () => {
    expect(Object.values(AGENT_MAILBOXES).sort()).toEqual(['accounts@technomed.com.au', 'admin@technomed.com.au', 'bookings@technomed.com.au'])
  })

  it('refuses any other mailbox', async () => {
    const res = await call({ action: 'mail-find', mailbox: 'brenton', q: 'x' })
    expect(res.code).toBe(400)
    expect(search).not.toHaveBeenCalled()
  })

  it('finds in accounts@ and returns one attachment', async () => {
    const found = await call({ action: 'mail-find', mailbox: 'accounts', q: 'sales report' })
    expect(search).toHaveBeenCalledWith('accounts@technomed.com.au', 'sales report', { max: 25 })
    expect(found.body.messages[0].files[0].name).toBe('r.xlsx')
    const file = await call({ action: 'mail-file', mailbox: 'accounts', id: 'abcdef12', name: 'r.xlsx' })
    expect(Buffer.from(file.body.base64, 'base64').toString()).toBe('xlsx')
  })

  it('gives the usage records in a window, removed ones left out', async () => {
    const res = await call({ action: 'usage-records', from: '2026-11-01', to: '2026-11-30' })
    expect(res.body.records.map(r => r.id)).toEqual(['u1'])
  })

  it('without the key, nothing', async () => {
    const res = { code: 0, setHeader() {}, status(c) { this.code = c; return this }, json() { return this } }
    await handler({ method: 'GET', query: { action: 'mail-find', mailbox: 'accounts', q: 'x' }, headers: {} }, res)
    expect(res.code).toBe(401)
  })
})
