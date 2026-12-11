import { describe, it, expect } from 'vitest'
import { handleBilling } from './_billingRoute.js'

// Invented data only.
function res() {
  const r = { code: 0, body: null, headers: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.headers[k] = v }
  return r
}
const BOOK = { meta: { file: 'Invented.xlsx' }, lists: { signus: [{ code: 'ZZ1', price: 10, setting: 'All', description: 'Thing', range: 'Fake' }] } }
const RECORDS = [{ id: 'u1', date: '2026-11-03', patientSurname: 'Exampleton', hospital: 'CLV', emailsSent: [{ key: 'signus', ok: true }], items: [{ referenceCode: 'ZZ1', quantity: 4, distributorKey: 'signus' }] }]
const deps = () => ({
  loadRecords: async () => RECORDS, loadRecord: async id => RECORDS.find(r => r.id === id) || null,
  loadBook: async () => BOOK, loadRules: async () => [], memo: new Map(), now: () => 0
})
const call = (email, query, d = deps()) => { const r = res(); return handleBilling({ query, method: 'GET' }, r, { email }, d).then(() => r) }

describe('case billing route', () => {
  it('is a plain 404 for anyone but Brent and Erin', async () => {
    expect((await call('erin@technomed.com.au', { billing: 'access' })).code).toBe(200)
    for (const email of ['toni@technomed.com.au', 'ben@technomed.com.au', '', 'someone@example.com']) {
      const r = await call(email, { billing: 'access' })
      expect(r.code, email).toBe(404)
    }
    const r = await call('toni@technomed.com.au', { billing: 'month', month: '2026-11' })
    expect(r.code).toBe(404)
    expect(JSON.stringify(r.body)).not.toMatch(/ZZ1|\$/)
  })

  it('stays closed to a non-admin even when the drafts are opened', async () => {
    const before = process.env.DRAFT_OPEN
    process.env.DRAFT_OPEN = 'on'
    try {
      expect((await call('toni@technomed.com.au', { billing: 'access' })).code).toBe(404)
    } finally { if (before === undefined) delete process.env.DRAFT_OPEN; else process.env.DRAFT_OPEN = before }
  })

  it('prices a month and a case for Brent', async () => {
    const brent = 'brenton@technomed.com.au'
    expect((await call(brent, { billing: 'access' })).code).toBe(200)
    const m = await call(brent, { billing: 'month', month: '2026-11' })
    expect(m.code).toBe(200)
    expect(m.body.totals.amount).toBe(40)
    const c = await call(brent, { billing: 'case', id: 'u1' })
    expect(c.body.case.lines[0]).toMatchObject({ unit: 10, amount: 40 })
    expect((await call(brent, { billing: 'month', month: 'nope' })).code).toBe(400)
  })
})
