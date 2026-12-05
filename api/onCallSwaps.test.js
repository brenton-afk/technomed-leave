import { describe, it, expect } from 'vitest'
import { onCallStore, onCallCalendar, endRule, setUpCalendar, swapApprovers } from './_onCallSwaps.js'
import { personByFirst } from '../src/clinicalPlan/onCallRoster.js'
import { whoIsOnCall } from '../src/clinicalPlan/onCall.js'

const email = n => personByFirst(n).email

function fakeRedis() {
  const m = new Map()
  const redis = async (cmd, key, value, ...opts) => {
    const c = cmd.toUpperCase()
    if (c === 'GET') return m.has(key) ? m.get(key) : null
    if (c === 'DEL') { m.delete(key); return 1 }
    if (c === 'SET') {
      if (opts.includes('NX') && m.has(key)) return null
      m.set(key, value); return 'OK'
    }
    throw new Error(`fake redis: ${cmd}`)
  }
  return { m, redis, redisSetBody: async (k, v) => { m.set(k, v) } }
}

function setup({ calendarFails = false } = {}) {
  const r = fakeRedis()
  const calls = { cal: [], pushes: [], emails: [] }
  const store = onCallStore({
    ...r,
    today: () => '2026-12-05',
    portalUrl: 'https://portal.example',
    calendar: { setWeekend: async (friday, first) => { if (calendarFails) throw new Error('nope'); calls.cal.push([friday, first]) } },
    notify: async (emails, payload) => { calls.pushes.push({ emails, ...payload }); return { sent: emails.length } },
    sendEmail: async mail => { calls.emails.push(mail) }
  })
  return { store, calls, r }
}
const ben = { email: email('Ben'), name: 'Ben' }
const aimee = { email: email('Aimee'), name: 'Aimee' }
const SWAP = { kind: 'swap', to: email('Aimee'), give: '2027-01-15', take: '2027-03-19', note: 'as we talked about' }

describe('on-call swaps (Brent, 5 Dec 2026)', () => {
  it('a request tells the other person by push and email, and changes nothing yet', async () => {
    const { store, calls } = setup()
    const out = await store.request(ben, SWAP)
    expect(out.status).toBe(200)
    expect(calls.pushes[0].emails).toEqual([email('Aimee')])
    expect(calls.pushes[0].url).toBe('/?go=oncall')
    expect(calls.emails[0].to).toEqual([email('Aimee')])
    expect(calls.emails[0].html).toContain('as we talked about')
    expect(calls.cal).toEqual([])
    expect((await store.readRoster()).weekends['2027-01-15']).toBe(email('Ben'))
  })

  it('accepted: the roster and both calendar weekends change, Erin and the clinical team are told', async () => {
    const { store, calls } = setup()
    const { request } = await store.request(ben, SWAP)
    const out = await store.respond(aimee, { id: request.id, accept: true, reply: 'all good' })
    expect(out.status).toBe(200)
    const roster = await store.readRoster()
    expect(roster.weekends['2027-01-15']).toBe(email('Aimee'))
    expect(roster.weekends['2027-03-19']).toBe(email('Ben'))
    expect(calls.cal).toEqual([['2027-01-15', 'Aimee'], ['2027-03-19', 'Ben']])
    const made = calls.emails.at(-1)
    for (const e of swapApprovers()) expect(made.to).toContain(e)
    expect(made.to).toContain(email('Ben'))
    expect(made.cc).toContain(email('Mat'))
    expect(made.subject).toBe('On-call swap: Ben and Aimee')
    expect(calls.pushes.some(p => p.emails.includes(email('Ben')))).toBe(true)
  })

  it('only the person asked can answer, once', async () => {
    const { store } = setup()
    const { request } = await store.request(ben, SWAP)
    expect((await store.respond(ben, { id: request.id, accept: true })).status).toBe(403)
    expect((await store.respond(aimee, { id: request.id, accept: false })).status).toBe(200)
    expect((await store.respond(aimee, { id: request.id, accept: true })).status).toBe(409)
    expect((await store.readRoster()).weekends['2027-01-15']).toBe(email('Ben'))
  })

  it('refused: the asker hears, nothing changes', async () => {
    const { store, calls } = setup()
    const { request } = await store.request(ben, SWAP)
    await store.respond(aimee, { id: request.id, accept: false, reply: 'away that weekend' })
    expect(calls.pushes.at(-1).emails).toEqual([email('Ben')])
    expect(calls.emails.at(-1).subject).toMatch(/refused by Aimee/)
    expect(calls.cal).toEqual([])
  })

  it('a request made stale by another swap is not made when accepted', async () => {
    const { store } = setup()
    const first = (await store.request(ben, SWAP)).request
    const other = (await store.request(ben, { kind: 'cover', to: email('Mat'), give: '2027-01-15' })).request
    await store.respond({ email: email('Mat') }, { id: other.id, accept: true })
    const out = await store.respond(aimee, { id: first.id, accept: true })
    expect(out.status).toBe(409)
    expect((await store.readRoster()).weekends['2027-03-19']).toBe(email('Aimee'))
  })

  it('the asker can take a request back; nobody else can', async () => {
    const { store } = setup()
    const { request } = await store.request(ben, SWAP)
    expect((await store.cancel(aimee, { id: request.id })).status).toBe(403)
    expect((await store.cancel(ben, { id: request.id })).status).toBe(200)
  })

  it('a calendar that refuses still leaves the swap made, and says so', async () => {
    const { store } = setup({ calendarFails: true })
    const { request } = await store.request(ben, SWAP)
    const out = await store.respond(aimee, { id: request.id, accept: true })
    expect(out.status).toBe(200)
    expect(out.calendarError).toMatch(/fix it in Google/)
  })
})

describe('the calendar', () => {
  it('ends an old repeating entry on 31 Dec 2026, other lines kept', () => {
    expect(endRule('RRULE:FREQ=WEEKLY;INTERVAL=4;BYDAY=FR', '20261231')).toBe('RRULE:FREQ=WEEKLY;INTERVAL=4;BYDAY=FR;UNTIL=20261231')
    expect(endRule('RRULE:FREQ=WEEKLY;COUNT=200;BYDAY=FR', '20261231')).toBe('RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261231')
    expect(endRule('RRULE:FREQ=WEEKLY;UNTIL=20260601', '20261231')).toBe('RRULE:FREQ=WEEKLY;UNTIL=20260601')
    expect(endRule('EXDATE;VALUE=DATE:20261009', '20261231')).toBe('EXDATE;VALUE=DATE:20261009')
  })

  it('sets up once: old series ended without emailing anyone, one entry a weekend', async () => {
    const calls = []
    const gcal = async (method, path, body) => {
      calls.push([method, path, body])
      if (method === 'GET' && path.startsWith('/events?singleEvents')) {
        return { items: [
          { id: 'old1_20270108', recurringEventId: 'old1', summary: 'Ben on Call 5:00pm Fri - 7:30am Mon' },
          { id: 'old1_20270205', recurringEventId: 'old1', summary: 'Ben on Call 5:00pm Fri - 7:30am Mon' },
          { id: 'x', summary: 'Invented booking - Gupta' }
        ] }
      }
      if (method === 'GET' && path === '/events/old1') return { recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=4;BYDAY=FR'] }
      if (method === 'GET') return { items: [] }
      return {}
    }
    const roster = { weekends: { '2027-01-08': email('Aimee'), '2027-01-15': email('Ben') } }
    const out = await setUpCalendar({ gcal, roster, whoIsOnCall })
    expect(out).toEqual({ ended: 1, made: 2 })
    const patch = calls.find(c => c[0] === 'PATCH')
    expect(patch[1]).toBe('/events/old1?sendUpdates=none')
    expect(patch[2].recurrence[0]).toMatch(/UNTIL=20261231$/)
    const posts = calls.filter(c => c[0] === 'POST')
    expect(posts.every(p => p[1] === '/events?sendUpdates=none')).toBe(true)
    expect(posts[0][2]).toMatchObject({ summary: 'Aimee on Call 5:00pm Fri - 7:30am Mon', start: { date: '2027-01-08' }, end: { date: '2027-01-12' } })
  })

  it('a swap retitles the portal\'s own entry for that weekend', async () => {
    const calls = []
    const gcal = async (method, path, body) => {
      calls.push([method, path, body])
      if (method === 'GET') return { items: [{ id: 'ours1', status: 'confirmed' }] }
      return {}
    }
    await onCallCalendar(gcal).setWeekend('2027-01-15', 'Aimee')
    expect(calls[0][1]).toContain(encodeURIComponent('tmOnCall=2027-01-15'))
    expect(calls[1]).toEqual(['PATCH', '/events/ours1?sendUpdates=none', { summary: 'Aimee on Call 5:00pm Fri - 7:30am Mon' }])
  })
})
