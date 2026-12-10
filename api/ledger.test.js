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
  return { r, s: ledgerStore({ redis: r.redis, setBody: r.setBody, readCalendar: async m => m === '2026-12' ? [EVENT] : [], readScans: async () => ({ usage: [], resupplies: [] }), today: () => '2026-12-10' }) }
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
  it('answers Brent, and keeps commissions and import to admins', async () => {
    const r = res()
    await handleLedger({ query: { ledger: 'access' } }, r, { email: 'brenton@technomed.com.au' }, {})
    expect(r.body).toEqual({ ok: true, isAdmin: true })
  })
})
