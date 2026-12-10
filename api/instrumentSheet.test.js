import { describe, it, expect, vi, beforeEach } from 'vitest'

// ─── The instrument projects sheet over the wire (Brent, 10 Dec 2026) ───────
// Brent and Ben only — everyone else a plain 404; a cell written against a
// value somebody has since changed is a 409 with the row as it now is; the
// projects@ suggestions are read once and wait for Apply. Invented data only.

const kv = new Map()
const lists = new Map()
const store = { projects: new Map(), items: new Map() }
let who = { name: 'Brenton Lovering', email: 'brenton@technomed.com.au' }

const fakeRedis = vi.fn(async (cmd, ...args) => {
  const c = cmd.toLowerCase()
  if (c === 'get') return kv.get(args[0]) ?? null
  if (c === 'set') {
    if (args.includes('NX') && kv.has(args[0])) return null
    kv.set(args[0], args[1]); return 'OK'
  }
  if (c === 'del') { kv.delete(args[0]); return 1 }
  if (c === 'lrange') {
    if (args[0] === 'worklist:all') return [...store.items.keys()]
    if (args[0] === 'project:all') return [...store.projects.keys()]
    return lists.get(args[0]) || []
  }
  if (c === 'mget') {
    return args.map(k => {
      const [kind, id] = k.split(/:(.+)/)
      const v = kind === 'worklist' ? store.items.get(id) : kind === 'project' ? store.projects.get(id) : null
      return v ? JSON.stringify(v) : null
    })
  }
  return null
})

vi.mock('./_redis.js', () => ({
  redis: (...a) => fakeRedis(...a),
  redisSetBody: vi.fn(async (k, v) => { kv.set(k, v) }),
  saveProject: vi.fn(async p => { store.projects.set(p.id, JSON.parse(JSON.stringify(p))) }),
  getProject: vi.fn(async id => store.projects.get(id) || null),
  getProjects: vi.fn(async () => [...store.projects.values()]),
  deleteProject: vi.fn(),
  saveWorklistItem: vi.fn(async i => { store.items.set(i.id, JSON.parse(JSON.stringify(i))) }),
  getWorklist: vi.fn(async () => ({ items: [...store.items.values()], unreadable: [] })),
  getWorklistItem: vi.fn(async id => store.items.get(id) || null),
  updateWorklistItem: vi.fn(),
  deleteWorklistItem: vi.fn(),
  saveMeeting: vi.fn(), getMeeting: vi.fn(), getAllMeetings: vi.fn(async () => []), updateMeetingStatus: vi.fn()
}))
vi.mock('./_auth.js', () => ({
  requireSession: vi.fn(async () => who),
  getSession: vi.fn(async () => who)
}))
vi.mock('./_email.js', () => ({ sendMeetingSummaryEmail: vi.fn() }))
vi.mock('./_taskDone.js', () => ({ settleWorklistItem: vi.fn(async () => []) }))
vi.mock('@vercel/blob/client', () => ({ handleUpload: vi.fn() }))
vi.mock('@vercel/blob', () => ({ del: vi.fn() }))

const { default: handler } = await import('./meetings/agent.js')
const { checkProjectsInbox, READ_FROM } = await import('./_instrumentSheet.js')
const { ENGINEERING_COLUMNS } = await import('./_projectSeeds.js')

const call = async (action, method, { body, query } = {}) => {
  const res = {
    statusCode: 0, payload: null,
    status(code) { this.statusCode = code; return this },
    json(data) { this.payload = data; return this },
    end() { return this },
    setHeader() { return this }
  }
  await handler({ method, query: { action, ...query }, body, headers: {} }, res)
  return res
}

const board = () => store.projects.set('prj-instruments', {
  id: 'prj-instruments', name: 'Instrument projects', division: 'Engineering', columns: ENGINEERING_COLUMNS, createdAt: '2026-11-29T00:00:00Z'
})
const row = (id, over = {}) => store.items.set(id, {
  id, task: `Invented clamp ${id}`, assignee: 'Ben Cassidy', projectId: 'prj-instruments',
  column: 'maker', status: 'in_progress', priority: 'normal', due_date: '', ...over
})

beforeEach(() => {
  kv.clear(); lists.clear(); store.projects.clear(); store.items.clear()
  who = { name: 'Brenton Lovering', email: 'brenton@technomed.com.au' }
  board()
  row('r1', { instrument: { maker: 'MAC Surgical', nextAction: 'Chase drawing' } })
  row('r2', { column: 'customer' })
})

describe('who may open it', () => {
  it('Brent and Ben get it', async () => {
    expect((await call('instruments', 'GET', { query: { op: 'access' } })).statusCode).toBe(200)
    who = { name: 'Ben Cassidy', email: 'ben@technomed.com.au' }
    expect((await call('instruments', 'GET', { query: { op: 'access' } })).statusCode).toBe(200)
  })
  it('anyone else gets a plain 404, for every op', async () => {
    who = { name: 'Toni Hoppitt', email: 'toni@technomed.com.au' }
    for (const [method, op] of [['GET', 'access'], ['GET', 'sheet'], ['POST', 'check'], ['POST', 'apply'], ['POST', 'add']]) {
      const res = await call('instruments', method, { query: { op }, body: { op, id: 'x', task: 'y' } })
      expect(res.statusCode).toBe(404)
      expect(res.payload).toEqual({ error: 'Not found' })
    }
  })
  it('nobody else may write the sheet\'s fields through the task PATCH', async () => {
    who = { name: 'Toni Hoppitt', email: 'toni@technomed.com.au' }
    const res = await call('task', 'PATCH', { body: { id: 'r1', instrument: { ourPo: 'PO-0999' } } })
    expect(res.statusCode).toBe(404)
    expect(store.items.get('r1').instrument.ourPo).toBeUndefined()
  })
})

describe('the sheet', () => {
  it('lists the Engineering rows and the waiting suggestions', async () => {
    const res = await call('instruments', 'GET', { query: { op: 'sheet' } })
    expect(res.statusCode).toBe(200)
    expect(res.payload.items.map(i => i.id).sort()).toEqual(['r1', 'r2'])
    expect(res.payload.projects.map(p => p.id)).toEqual(['prj-instruments'])
    expect(res.payload.suggestions).toEqual([])
    expect(res.payload.staff).toContain('Ben Cassidy')
  })
  it('adds a row to the board\'s first column', async () => {
    const res = await call('instruments', 'POST', { body: { op: 'add', task: 'Invented retractor', instrument: { maker: 'Acme' } } })
    expect(res.statusCode).toBe(200)
    expect(res.payload.item).toMatchObject({ projectId: 'prj-instruments', column: 'scoping', assignee: 'Ben Cassidy' })
    expect(res.payload.item.instrument.maker).toBe('Acme')
  })
})

describe('a cell saved against what it showed', () => {
  it('saves, and writes a history line', async () => {
    const res = await call('task', 'PATCH', { body: { id: 'r1', instrument: { ourPo: 'PO-0150' }, expect: { ourPo: '' } } })
    expect(res.statusCode).toBe(200)
    const saved = store.items.get('r1')
    expect(saved.instrument).toEqual({ maker: 'MAC Surgical', nextAction: 'Chase drawing', ourPo: 'PO-0150' })
    expect(saved.sheetLog).toEqual([expect.objectContaining({ field: 'ourPo', from: '', to: 'PO-0150', by: 'Brenton Lovering' })])
  })
  it('a 409 with the row as it is when somebody changed it meanwhile — nothing written', async () => {
    const res = await call('task', 'PATCH', { body: { id: 'r1', instrument: { nextAction: 'Mine' }, expect: { nextAction: 'Old words' } } })
    expect(res.statusCode).toBe(409)
    expect(res.payload.conflict).toEqual({ field: 'nextAction', seen: 'Old words', now: 'Chase drawing' })
    expect(res.payload.item.id).toBe('r1')
    expect(store.items.get('r1').instrument.nextAction).toBe('Chase drawing')
  })
  it('the status is checked the same way', async () => {
    const res = await call('task', 'PATCH', { body: { id: 'r2', column: 'production', expect: { column: 'maker' } } })
    expect(res.statusCode).toBe(409)
    const ok = await call('task', 'PATCH', { body: { id: 'r2', column: 'production', expect: { column: 'customer' } } })
    expect(ok.statusCode).toBe(200)
    expect(store.items.get('r2').column).toBe('production')
  })
})

describe('projects@', () => {
  const at = new Date(Date.parse(READ_FROM) + 3600e3).toISOString()
  const deps = (answer, extra = {}) => ({
    listThreads: vi.fn(async () => ['t1', 't2']),
    threadMeta: vi.fn(async (mailbox, id) => id === 't1'
      ? [{ id: 'm1', at }]
      : [{ id: 'm0', at: '2026-12-01T00:00:00Z' }]), // before the seed — marked seen, never read
    readMessage: vi.fn(async () => ({ from: 'Someone <someone@example.com>', subject: 'Clamp drawing', receivedAt: at, text: 'Invented text' })),
    ask: vi.fn(async () => ({ content: [{ type: 'text', text: JSON.stringify(answer) }] })),
    ...extra
  })

  it('reads a new email once, into a suggestion that waits; Apply writes it to the row', async () => {
    const d = deps({ kind: 'update', taskId: 'r1', column: 'production', instrument: { theirQuote: 'Q-777' }, note: 'Quote received' })
    const out = await checkProjectsInbox({ by: 'test' }, d)
    expect(out).toMatchObject({ read: 1, added: 1, failed: 0 })
    expect(d.readMessage).toHaveBeenCalledTimes(1)
    expect(store.items.get('r1').instrument.theirQuote).toBeUndefined() // nothing until Apply

    const again = await checkProjectsInbox({ by: 'test' }, d)
    expect(again).toMatchObject({ read: 0, added: 0 })

    const sheet = await call('instruments', 'GET', { query: { op: 'sheet' } })
    const [s] = sheet.payload.suggestions
    expect(s).toMatchObject({ kind: 'update', taskId: 'r1', column: 'production', instrument: { theirQuote: 'Q-777' }, status: 'waiting', from: 'Someone' })
    expect(JSON.stringify(s)).not.toContain('example.com')

    const applied = await call('instruments', 'POST', { body: { op: 'apply', id: s.id } })
    expect(applied.statusCode).toBe(200)
    const saved = store.items.get('r1')
    expect(saved.instrument.theirQuote).toBe('Q-777')
    expect(saved.column).toBe('production')
    expect((await call('instruments', 'GET', { query: { op: 'sheet' } })).payload.suggestions).toEqual([])
  })

  it('Dismiss puts it away and changes nothing', async () => {
    await checkProjectsInbox({}, deps({ kind: 'new', title: 'Invented chisel', column: 'scoping', note: 'Asked for' }))
    const [s] = (await call('instruments', 'GET', { query: { op: 'sheet' } })).payload.suggestions
    expect(s).toMatchObject({ kind: 'new', title: 'Invented chisel' })
    const res = await call('instruments', 'POST', { body: { op: 'dismiss', id: s.id } })
    expect(res.statusCode).toBe(200)
    expect(store.items.size).toBe(2)
    expect((await call('instruments', 'GET', { query: { op: 'sheet' } })).payload.suggestions).toEqual([])
  })

  it('an email about nothing on the sheet makes no suggestion, and is not read again', async () => {
    const d = deps({ kind: 'none' })
    expect(await checkProjectsInbox({}, d)).toMatchObject({ read: 1, added: 0 })
    expect(await checkProjectsInbox({}, d)).toMatchObject({ read: 0 })
  })

  it('a second check while one runs is told to wait', async () => {
    kv.set('instruments:inbox:lock', '1')
    const res = await call('instruments', 'POST', { body: { op: 'check' } })
    expect(res.statusCode).toBe(409)
  })
})
