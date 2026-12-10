import { describe, it, expect, vi, beforeEach } from 'vitest'

// Stock on hand is a draft until 14 Dec 2026 (src/draftAccess.js): anyone else gets a 404.
let who = null
const calls = []
vi.mock('./_auth.js', () => ({ requireSession: vi.fn(async () => who) }))
// Who the draft is open to changes (src/draftAccess.js); the route only asks it.
vi.mock('../src/draftAccess.js', () => ({ mayUseDraft: email => ['mat@technomed.com.au', 'brenton@technomed.com.au'].includes(email) }))
vi.mock('./_stock.js', () => ({
  stockStore: () => ({
    overview: async () => ({ rows: [], places: [] }),
    setQty: async (args, by) => { calls.push(['set', by]); return { row: { qty: args.qty } } },
    addPlace: async (args, by) => { calls.push(['place', by]); return { place: { id: 'p' } } }
  })
}))

const { default: handler } = await import('./guides.js')
async function call(method, query, body) {
  const res = { statusCode: 0, payload: null, status(c) { this.statusCode = c; return this },
    json(d) { this.payload = d; return this }, setHeader() {}, end() { return this } }
  await handler({ method, query, headers: {}, body }, res)
  return res
}

beforeEach(() => { calls.length = 0 })

describe('Stock on hand access', () => {
  it('a draft user reads and edits; adding a place is for admins', async () => {
    who = { name: 'Mat', email: 'mat@technomed.com.au' }
    expect((await call('GET', { stock: 'access' })).statusCode).toBe(200)
    expect((await call('GET', { stock: 'overview' })).statusCode).toBe(200)
    expect((await call('POST', { stock: 'set' }, { loc: 'x', key: 'A', qty: 1, v: 0 })).statusCode).toBe(200)
    expect((await call('POST', { stock: 'places' }, { name: 'Shelf' })).statusCode).toBe(403)
    who = { name: 'Brenton', email: 'brenton@technomed.com.au' }
    expect((await call('POST', { stock: 'places' }, { name: 'Shelf' })).statusCode).toBe(200)
  })

  it('anyone else gets a plain 404', async () => {
    who = { name: 'Ben', email: 'ben@technomed.com.au' }
    expect((await call('GET', { stock: 'access' })).statusCode).toBe(404)
    expect((await call('POST', { stock: 'set' }, {})).statusCode).toBe(404)
    expect(calls).toEqual([])
  })
})
