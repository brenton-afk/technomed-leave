import { describe, it, expect } from 'vitest'
import { ledgerStore } from './_ledger.js'
import { handleLedger } from './_ledgerRoute.js'
import { COLUMNS } from '../src/ledger/model.js'

// Invented data only.
function fakeRedis() {
  const kv = new Map()
  const calls = []
  const redis = async (cmd, ...args) => {
    calls.push(cmd)
    if (cmd === 'get') return kv.get(args[0]) ?? null
    if (cmd === 'mget') return args.map(k => kv.get(k) ?? null)
    if (cmd === 'set') {
      if (args.includes('NX') && kv.has(args[0])) return null
      kv.set(args[0], args[1]); return 'OK'
    }
    if (cmd === 'del') { kv.delete(args[0]); return 1 }
    if (cmd === 'lrange') return []
    throw new Error(`unexpected ${cmd}`)
  }
  const setBody = async (k, v) => { calls.push('setbody'); kv.set(k, v); return 'OK' }
  return { kv, calls, redis, setBody }
}
const HEADER = COLUMNS.map(c => c.header)
const row = v => COLUMNS.map(c => v[c.key] ?? null)
const ROWS = [
  row({ date: new Date('2026-11-02T00:00:00Z'), patient: 'Exampleton', system: 'Diplomat', hospital: 'Calvary', surgeon: 'Thani', signusPo: 'PO-77', signusResupply: 'partial 9.11.26', allResupplied: 'BO' }),
  row({ date: new Date('2026-12-01T00:00:00Z'), patient: 'Sampleford', system: 'Shoreline', hospital: 'RHH', surgeon: 'Fowler' })
]
const EVENT = { id: 'ev9', summary: 'Mockley ACDF - Gupta', description: 'Patient: Mockley\nSurgeon: Gupta\nHospital: Calvary\nProcedure: ACDF\nKit: Dakota', start: { dateTime: '2026-12-04T08:00:00+11:00' }, end: { dateTime: '2026-12-04T10:00:00+11:00' } }

function store(r = fakeRedis()) {
  return { r, s: ledgerStore({ redis: r.redis, setBody: r.setBody, readCalendar: async m => m === '2026-12' ? [EVENT] : [], readScans: async () => ({ usage: [], resupplies: [] }), today: () => '2026-12-10', priceBook: async () => null }) }
}

describe('ledger store', () => {
  it('imports by month, and again without duplicating', async () => {
    const { r, s } = store()
    const first = await s.importRows(HEADER, ROWS, { by: 'Brent' })
    expect(first).toMatchObject({ cases: 2, added: 2, months: 2 })
    const again = await s.importRows(HEADER, ROWS, { by: 'Brent' })
    expect(again).toMatchObject({ added: 0, unchanged: 2 })
    expect(JSON.parse(r.kv.get('ledger:meta')).months).toEqual(['2026-11', '2026-12'])
  })

  it('reads a month in one MGET, with the calendar laid on', async () => {
    const { r, s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    r.calls.length = 0
    const out = await s.listMonth('2026-12', { isAdmin: false })
    expect(r.calls).toEqual(['mget'])
    expect(out.rows.map(x => x.virtual ? 'calendar' : 'stored')).toEqual(['stored', 'calendar'])
    expect(out.rows[1].auto.surgeon.value).toBe('Gupta')
  })

  it('hides admin fields from a non-admin and refuses their save', async () => {
    const { s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    const nov = await s.listMonth('2026-11', { isAdmin: false })
    expect(JSON.stringify(nov)).not.toContain('PO-77')
    expect((await s.listMonth('2026-11', { isAdmin: true })).rows[0].f.signusPo).toBe('PO-77')
    await expect(s.saveField({ month: '2026-11', id: nov.rows[0].id, field: 'signusPo', value: 'x', by: 'Toni', isAdmin: false })).rejects.toMatchObject({ status: 403 })
  })

  it('saves a field, refuses a stale one, stores a calendar row on its first change', async () => {
    const { s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    const dec = await s.listMonth('2026-12', { isAdmin: false })
    const id = dec.rows[0].id
    expect((await s.saveField({ month: '2026-12', id, field: 'notes', value: 'one', expect: '', by: 'Toni', isAdmin: false })).row.f.notes).toBe('one')
    expect(await s.saveField({ month: '2026-12', id, field: 'notes', value: 'two', expect: '', by: 'Erin', isAdmin: false })).toEqual({ conflict: true, current: 'one' })
    const cal = dec.rows[1]
    const saved = await s.saveField({ month: '2026-12', id: cal.id, field: 'notes', value: 'hi', expect: '', seed: { eventId: 'ev9', date: '2026-12-04', patient: 'Mockley', hospital: 'Calvary' }, by: 'Toni', isAdmin: false })
    expect(saved.row).toMatchObject({ eventId: 'ev9', f: { notes: 'hi', patient: 'Mockley' } })
    const after = await s.listMonth('2026-12', { isAdmin: false })
    expect(after.rows).toHaveLength(2)
    expect(after.rows.some(x => x.virtual)).toBe(false)
  })

  it('moves a case to its new month when the date changes', async () => {
    const { s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    const nov = await s.listMonth('2026-11', { isAdmin: true })
    const out = await s.saveField({ month: '2026-11', id: nov.rows[0].id, field: 'date', value: '2026-12-02', expect: '2026-11-02', by: 'Brent', isAdmin: true })
    expect(out.month).toBe('2026-12')
    expect((await s.listMonth('2026-11', { isAdmin: true })).rows).toHaveLength(0)
  })

  it('lists back orders and commission owing over every month', async () => {
    const { s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    expect((await s.backorders({ isAdmin: false })).items.map(b => b.dist)).toEqual(['signus'])
    const owing = (await s.owing()).items
    expect(owing.map(o => o.dist).sort()).toEqual(['device', 'e4', 'signus']) // e4: the calendar's Dakota case
  })
})

function res() {
  const out = { statusCode: 0, body: null, headers: {} }
  out.status = c => { out.statusCode = c; return out }
  out.json = b => { out.body = b; return out }
  out.send = b => { out.body = b; return out }
  out.setHeader = (k, v) => { out.headers[k] = v }
  return out
}

describe('ledger route', () => {
  it('is a plain 404 to anyone the draft does not let in', async () => {
    const r = res()
    await handleLedger({ query: { ledger: 'access' } }, r, { email: 'aimee@technomed.com.au' }, {})
    expect(r.statusCode).toBe(404)
  })
  it('only Brent, Erin and Toni, even with DRAFT_OPEN on', async () => {
    const was = process.env.DRAFT_OPEN
    process.env.DRAFT_OPEN = 'on'
    try {
      for (const email of ['mat@technomed.com.au', 'ben@technomed.com.au']) {
        const r = res()
        await handleLedger({ query: { ledger: 'access' } }, r, { email }, {})
        expect(r.statusCode).toBe(404)
      }
      for (const email of ['brenton@technomed.com.au', 'erin@technomed.com.au', 'toni@technomed.com.au']) {
        const r = res()
        await handleLedger({ query: { ledger: 'access' } }, r, { email }, {})
        expect(r.body).toEqual({ ok: true, isAdmin: true })
      }
    } finally {
      if (was === undefined) delete process.env.DRAFT_OPEN; else process.env.DRAFT_OPEN = was
    }
  })
  it('answers Brent, and keeps commissions and import to admins', async () => {
    const r = res()
    await handleLedger({ query: { ledger: 'access' } }, r, { email: 'brenton@technomed.com.au' }, {})
    expect(r.body).toEqual({ ok: true, isAdmin: true })
  })
})

// ── Brainlab on the case (Brent, 13 Dec 2026) ──
describe('Brainlab in the case tracker', () => {
  const NAV = { id: 'ev7', summary: 'Mockley L4-S1 PSF - Ibbett (Mat)', description: 'Patient: Mockley\nSurgeon: Ibbett\nHospital: RHH\nProcedure: L4-S1 posterior fusion\nKit: Diplomat', start: { dateTime: '2026-12-04T08:00:00+11:00' }, end: { dateTime: '2026-12-04T10:00:00+11:00' } }
  const ASK = { ...NAV, id: 'ev8', summary: 'Sampleford L2-3 PSF - Ibbett', description: NAV.description.replace('Mockley', 'Sampleford') }
  const make = (r = fakeRedis(), decide) => ledgerStore({ redis: r.redis, setBody: r.setBody, readCalendar: async () => [NAV, ASK], readScans: async () => ({ usage: [], resupplies: [] }), today: () => '2026-12-10', brainlabDecide: decide })

  it('says what the Brainlab invoice says, still in one MGET; billing for admins only', async () => {
    const r = fakeRedis()
    r.kv.set('brainlab:invoiced:2026-12', JSON.stringify({ cases: ['ev7'] }))
    r.calls.length = 0
    const admin = await make(r).listMonth('2026-12', { isAdmin: true })
    expect(r.calls).toEqual(['mget'])
    const [a, b] = admin.rows
    expect(a.brainlab).toMatchObject({ state: 'bill', kind: 'airo', invoiced: true, amount: 300 })
    expect(a.brainlab.label).toMatch(/AIRO.*attended \(Mat\)/)
    expect(b.brainlab).toMatchObject({ state: 'ask', question: 'attended', billing: 'To answer: did we attend?' })
    const staff = await make(r).listMonth('2026-12', { isAdmin: false })
    expect(staff.rows[0].brainlab.label).toMatch(/AIRO/)
    expect(staff.rows[0].brainlab).not.toHaveProperty('amount')
    expect(staff.rows[0].brainlab).not.toHaveProperty('billing')
    expect(staff.rows[0]).not.toHaveProperty('brainlabIn')
  })

  it('an answer given on the case is the Brainlab invoice\'s answer', async () => {
    const r = fakeRedis()
    const seen = []
    const s = make(r, async (month, id, change, by) => { seen.push({ month, id, change, by }); const all = { [id]: { ...change, by } }; r.kv.set(`brainlab:month:${month}`, JSON.stringify(all)); return all })
    const out = await s.brainlabAnswer({ date: '2026-12-04', eventId: 'ev8', change: { attended: true }, by: 'Brent' })
    expect(seen).toEqual([{ month: '2026-12', id: 'ev8', change: { attended: true }, by: 'Brent' }])
    expect(out.answered.attended).toBe(true)
    const after = await s.listMonth('2026-12', { isAdmin: true })
    expect(after.rows.find(x => x.eventId === 'ev8').brainlab.state).toBe('bill')
  })

  it('only an admin may answer', async () => {
    const res = { code: 0, body: null, status(c) { this.code = c; return this }, json(b) { this.body = b; return this } }
    await handleLedger({ query: { ledger: 'brainlab' }, method: 'POST', body: {} }, res, { email: 'mat@technomed.com.au' }, make())
    expect([403, 404]).toContain(res.code)
  })
})

describe('sales report check (14 Dec 2026)', () => {
  const LINES = [
    { invoice: '9401', invoiceDate: '2026-12-05', procedureDate: '2026-12-01', hospital: 'RHH', surgeon: 'DR FOWLER', patient: 'SAMPLEFORD', code: 'SEA-12-1065', product: 'SHORELINE CAGE', qty: 1, sales: 900, type: '', customer: '' }
  ]
  it('checks a report against the cases and marks what it paid, blank cells only', async () => {
    const { r, s } = store()
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    const out = await s.salesReport({ lines: LINES })
    expect(out.family).toBe('device')
    expect(out.markable.map(m => m.patient)).toEqual(['Sampleford'])
    const done = await s.markInvoiced({ picks: out.markable, value: out.invoicedAs, by: 'Brent' })
    expect(done).toEqual({ marked: 1, skipped: 0 })
    const dec = JSON.parse(r.kv.get('ledger:month:2026-12'))
    expect(dec.cases[0].f.deviceComms).toBe('Dec 26')
    expect(dec.cases[0].history[0]).toMatchObject({ field: 'deviceComms', by: 'Brent' })
    // A second tap changes nothing: the cell is no longer blank.
    expect(await s.markInvoiced({ picks: out.markable, value: 'Jan 27', by: 'Brent' })).toEqual({ marked: 0, skipped: 1 })
    // Its invoices are remembered for next month's check.
    const billed = JSON.parse(r.kv.get('ledger:billed:device'))
    expect(Object.keys(billed.invoices)).toEqual(['9401'])
    expect(billed.invoices['9401'].lines[0]).toMatchObject({ code: 'SEA-12-1065', qty: 1, dist: 'device' })
  })

  it('is for admins only, and only fills commission cells', async () => {
    const { s } = store()
    const res = { code: 0, body: null, status(c) { this.code = c; return this }, json(b) { this.body = b; return this } }
    await handleLedger({ query: { ledger: 'sales-report' }, method: 'POST', body: { file: 'x' } }, res, { email: 'mat@technomed.com.au' }, s)
    expect([403, 404]).toContain(res.code)
    await s.importRows(HEADER, ROWS, { by: 'Brent' })
    const out = await s.markInvoiced({ picks: [{ month: '2026-12', id: 'x', field: 'notes' }], value: 'Dec 26', by: 'Brent' })
    expect(out).toEqual({ marked: 0, skipped: 0 })
  })
})
