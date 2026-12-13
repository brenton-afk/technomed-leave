import { describe, it, expect, vi, beforeEach } from 'vitest'

// Brent, 13 Dec 2026: answering the usage's kit question moves the set in the
// kit room. Invented kits and patients.
const store = new Map()
const lists = {}
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, ...args) => {
    if (cmd === 'get') return store.get(args[0]) ?? null
    if (cmd === 'mget') return args.map(k => store.get(k) ?? null)
    if (cmd === 'del') { store.delete(args[0]); return 1 }
    if (cmd === 'lpush') { (lists[args[0]] ||= []).unshift(args[1]); return 1 }
    return 1
  }),
  redisSetBody: vi.fn(async (k, v) => { store.set(k, v) })
}))
vi.mock('./_bookingNotices.js', () => ({ getNoticeSettings: async () => ({ contacts: [] }) }))
const { settleLoanSet, loanSetGoneBack, KIT_CORRECTIONS } = await import('./_kits.js')

beforeEach(() => {
  store.clear(); for (const k of Object.keys(lists)) delete lists[k]
  store.set('kits:defs', JSON.stringify([
    { id: 'r1', name: 'Reform E4 loan set', system: 'Reform Cervical', distributor: 'e4', kind: 'loan', home: 'CLV', trays: [], heldFor: { surname: 'Firstpt' } },
    { id: 'd1', name: 'Dakota TM loan', system: 'Dakota', kind: 'floating', home: 'office', trays: [] }
  ]))
  store.set('kits:applied', JSON.stringify(KIT_CORRECTIONS.map(c => c.id)))
  store.set('kits:loc:d1', JSON.stringify({ at: 'RHH', surname: 'Firstpt', caseDate: '2026-12-10' }))
})
const defs = () => JSON.parse(store.get('kits:defs'))
const history = () => (lists['kits:history'] || []).map(l => JSON.parse(l).text)

describe('a loan set after its case', () => {
  it('back to the distributor takes a distributor loan set off the kit room, kept on kits:returned', async () => {
    const out = await settleLoanSet({ kitId: 'r1', outcome: 'return', toName: 'E4 Surgical', after: { patient: 'Firstpt', date: '2026-12-04' } }, { firstName: 'Ben' })
    expect(out.done).toBe('removed')
    expect(defs().map(k => k.id)).toEqual(['d1'])
    expect(JSON.parse(lists['kits:returned'][0]).kit.id).toBe('r1')
    expect(history()[0]).toBe('Going back to E4 Surgical after pt Firstpt · 2026-12-04 — off the kit room')
  })
  it('a TM loan set comes home to the office', async () => {
    expect((await settleLoanSet({ kitId: 'd1', outcome: 'return' }, { firstName: 'Ben' })).done).toBe('home')
    expect(JSON.parse(store.get('kits:loc:d1')).at).toBe('office')
  })
  it('held for the next case: the set is down for that case', async () => {
    const next = { patient: 'Nextpt', surgeon: 'Gupta', date: '2026-12-18' }
    await settleLoanSet({ kitId: 'r1', outcome: 'hold', next }, { firstName: 'Ben' })
    expect(defs()[0].heldFor).toEqual({ surname: 'Nextpt', surgeon: 'Gupta', caseDate: '2026-12-18' })
    await settleLoanSet({ kitId: 'd1', outcome: 'hold', next }, { firstName: 'Ben' })
    expect(JSON.parse(store.get('kits:loc:d1'))).toMatchObject({ at: 'RHH', surname: 'Nextpt', caseDate: '2026-12-18' })
  })
  it('gone back from ⚙ names the distributor', async () => {
    await loanSetGoneBack('r1', { firstName: 'Brent' })
    expect(history()[0]).toMatch(/^Going back to E4 Surgical/)
  })
})
