import { describe, it, expect, vi, beforeEach } from 'vitest'

// Label Studio for everyone (Brent, 10 Dec 2026); delete and Tidy all stay with admins.
let who = null
const calls = []
vi.mock('./_auth.js', () => ({ requireSession: vi.fn(async () => who) }))
vi.mock('./_labels.js', () => ({
  labelStore: () => ({
    listLabels: async () => ({ labels: [], logos: {} }),
    createLabel: async (label, by) => { calls.push(['create', by]); return { id: 'x', ...label } },
    saveLabel: async (id, label, version, by, opts) => { calls.push(['save', by, opts]); return { label: { id } } },
    deleteLabel: async (id, by) => { calls.push(['delete', by]); return { ok: true } },
    restoreLabel: async () => ({ label: {} }),
    addLogo: async () => ({ logo: {} })
  })
}))

const { default: handler } = await import('./guides.js')
async function call(method, query, body) {
  const res = { statusCode: 0, payload: null, headers: {}, status(c) { this.statusCode = c; return this },
    json(d) { this.payload = d; return this }, setHeader(k, v) { this.headers[k] = v }, end() { return this } }
  await handler({ method, query, headers: {}, body }, res)
  return res
}
const aimee = { name: 'Aimee Vulinovich', email: 'aimee@technomed.com.au' }
const brent = { name: 'Brenton', email: 'brenton@technomed.com.au' }

beforeEach(() => { calls.length = 0; who = aimee })

describe('Label Studio access', () => {
  it('any member of staff lists, makes and saves labels', async () => {
    expect((await call('GET', { labels: 'list' })).statusCode).toBe(200)
    expect((await call('POST', { labels: 'create' }, { label: { name: 'A' } })).statusCode).toBe(200)
    expect((await call('POST', { labels: 'save' }, { id: 'x', label: {}, version: 1 })).statusCode).toBe(200)
    expect(calls.map(c => c[0])).toEqual(['create', 'save'])
  })

  it('only an admin deletes a label or tidies them all', async () => {
    expect((await call('POST', { labels: 'delete' }, { id: 'x' })).statusCode).toBe(403)
    expect((await call('POST', { labels: 'save' }, { id: 'x', label: {}, version: 1, tidy: true })).statusCode).toBe(403)
    expect(calls).toEqual([])
    who = brent
    expect((await call('POST', { labels: 'delete' }, { id: 'x' })).statusCode).toBe(200)
    expect((await call('POST', { labels: 'save' }, { id: 'x', label: {}, version: 1, tidy: true })).statusCode).toBe(200)
  })

  it('someone not on the staff list gets a 404', async () => {
    who = { name: 'Guest', email: 'someone@example.com' }
    expect((await call('GET', { labels: 'list' })).statusCode).toBe(404)
  })
})
