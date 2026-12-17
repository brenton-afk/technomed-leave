import { describe, it, expect, vi, beforeEach } from 'vitest'

// Brute-force guard (Brent, 17 Dec 2026): a new device needs a code once,
// ten wrong PINs in a day put the PIN behind a code, an address that keeps
// failing is blocked, a lock never keeps the real person out. Invented staff.

process.env.GUARD = 'on'
process.env.DEVICE_CHECK = 'on'
process.env.GUARD_ALERT = 'on'

const store = new Map()
const sets = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, key, ...rest) => {
    if (cmd === 'get') return store.get(key) ?? null
    if (cmd === 'set') {
      if (rest.includes('NX') && store.has(key)) return null
      store.set(key, rest[0]); return 'OK'
    }
    if (cmd === 'del') { store.delete(key); sets.delete(key); return 1 }
    if (cmd === 'incr') { const n = (Number(store.get(key)) || 0) + 1; store.set(key, String(n)); return n }
    if (cmd === 'expire') return 1
    if (cmd === 'ttl') return 600
    if (cmd === 'sadd') { if (!sets.has(key)) sets.set(key, new Set()); sets.get(key).add(rest[0]); return 1 }
    if (cmd === 'smembers') return [...(sets.get(key) || [])]
    return null
  })
}))
vi.mock('../src/staffConfig.js', () => ({
  STAFF: [
    { name: 'Pat Example', firstName: 'Pat', email: 'pat@example.test' },
    { name: 'Alex Admin', firstName: 'Alex', email: 'alex@example.test', isAdmin: true }
  ]
}))
const sentCodes = []
const alerts = []
vi.mock('./_email.js', () => ({
  sendPinResetRequestEmail: vi.fn(),
  sendSignInCodeEmail: vi.fn(async (staff, code, purpose) => { sentCodes.push({ to: staff.email, code, purpose }) }),
  sendSecurityAlertEmail: vi.fn(async a => { alerts.push(a) })
}))
const removed = []
vi.mock('./_passkeys.js', () => ({
  beginRegistration: vi.fn(), finishRegistration: vi.fn(), beginAuthentication: vi.fn(),
  finishAuthentication: vi.fn(async (req, email, response) => { if (response === 'bad') throw new Error('Face ID did not match') }), listPasskeys: vi.fn(), hasPasskeys: vi.fn(), removePasskey: vi.fn(),
  removeAllPasskeys: vi.fn(async email => { removed.push(email) })
}))

const { hashPin } = await import('./_pinSecurity.js')
const { secretMatches, isCron, IP_MAX, STEP_UP_AFTER, CODES_PER_DAY, BURST_MAX, resetGuardMemory } = await import('./_guard.js')
const { default: handler } = await import('./auth/pin.js')

function call(body, headers = { 'x-vercel-forwarded-for': '203.0.113.5' }) {
  return new Promise(resolve => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this },
      setHeader() {},
      json(data) { resolve({ status: this.statusCode, data }) }
    }
    handler({ method: 'POST', body, headers, query: {} }, res)
  })
}

beforeEach(() => { store.clear(); sets.clear(); sentCodes.length = 0; removed.length = 0; alerts.length = 0; resetGuardMemory() })

const PAT = 'pat@example.test'
const lastCode = () => sentCodes[sentCodes.length - 1].code
const clearResendGate = () => store.delete(`pincode:sent:${PAT}`)

async function trustedDevice() {
  store.set(`pin:${PAT}`, hashPin('1234'))
  await call({ action: 'verify', email: PAT, pin: '1234' })
  const r = await call({ action: 'verify', email: PAT, pin: '1234', code: lastCode() })
  sentCodes.length = 0
  return r.data.device
}

describe('a new phone or computer', () => {
  it('needs the emailed code once, then is remembered', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    const first = await call({ action: 'verify', email: PAT, pin: '1234' })
    expect(first.data.valid).toBe(false)
    expect(first.data.newDevice).toBe(true)
    expect(first.data.needsCode).toBe(true)
    expect(sentCodes[0].purpose).toBe('device')
    expect(first.data.token).toBeUndefined()

    const withCode = await call({ action: 'verify', email: PAT, pin: '1234', code: lastCode() })
    expect(withCode.data.valid).toBe(true)
    expect(withCode.data.device).toMatch(/^[\w-]{30,}$/)

    const again = await call({ action: 'verify', email: PAT, pin: '1234', device: withCode.data.device })
    expect(again.data.valid).toBe(true)
    expect(again.data.device).toBeUndefined()
  })

  it('keeps only a hash of the device token', async () => {
    const device = await trustedDevice()
    expect([...store.keys()].some(k => k.includes(device))).toBe(false)
    expect([...store.values()].some(v => String(v).includes(device))).toBe(false)
  })

  it('does not trust a made-up token', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    const r = await call({ action: 'verify', email: PAT, pin: '1234', device: 'x'.repeat(43) })
    expect(r.data.newDevice).toBe(true)
  })

  it('Face ID trusts the device for the PIN too', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    const face = await call({ action: 'passkey-login', email: PAT, response: 'ok' })
    expect(face.data.valid).toBe(true)
    const pin = await call({ action: 'verify', email: PAT, pin: '1234', device: face.data.device })
    expect(pin.data.valid).toBe(true)
  })

  it('an admin reset forgets every device', async () => {
    const device = await trustedDevice()
    const { createSession } = await import('./_auth.js')
    const { token } = await createSession('alex@example.test')
    await call({ action: 'reset', targetEmail: PAT }, { authorization: `Bearer ${token}` })
    store.set(`pin:${PAT}`, hashPin('1234'))
    const r = await call({ action: 'verify', email: PAT, pin: '1234', device })
    expect(r.data.newDevice).toBe(true)
  })
})

describe('a day of wrong PINs', () => {
  it(`after ${STEP_UP_AFTER}, the PIN is not checked until the emailed code is right`, async () => {
    const device = await trustedDevice()
    store.set(`guard:day:${PAT}`, String(STEP_UP_AFTER))
    clearResendGate()
    const r = await call({ action: 'verify', email: PAT, pin: '1234', device })
    expect(r.data.valid).toBe(false)
    expect(r.data.stepUp).toBe(true)
    expect(sentCodes[0].purpose).toBe('stepup')

    // A wrong code says nothing about the PIN.
    const wrong = await call({ action: 'verify', email: PAT, pin: '1234', device, code: '000000' === lastCode() ? '111111' : '000000' })
    expect(wrong.data.wrongCode).toBe(true)
    expect(wrong.data.triesLeft).toBeUndefined()

    const ok = await call({ action: 'verify', email: PAT, pin: '1234', device, code: lastCode() })
    expect(ok.data.valid).toBe(true)
    expect(store.get(`guard:day:${PAT}`)).toBeUndefined()
  })

  it('counts towards it and tells Brent when it is reached', async () => {
    const device = await trustedDevice()
    for (let i = 0; i < STEP_UP_AFTER; i++) {
      store.delete(`pinfail:${PAT}`)
      await call({ action: 'verify', email: PAT, pin: '9999', device }, { 'x-vercel-forwarded-for': `198.51.100.${i}` })
    }
    expect(Number(store.get(`guard:day:${PAT}`))).toBe(STEP_UP_AFTER)
    expect(alerts.some(a => a.kind === 'stepup' && a.email === PAT)).toBe(true)
  })
})

describe('a locked PIN', () => {
  it('still lets the person in with the emailed code', async () => {
    const device = await trustedDevice()
    for (let i = 0; i < 5; i++) await call({ action: 'verify', email: PAT, pin: '9999', device })
    expect(alerts.some(a => a.kind === 'lock')).toBe(true)
    const locked = await call({ action: 'verify', email: PAT, pin: '1234', device })
    expect(locked.status).toBe(429)
    expect(locked.data.codeOffered).toBe(true)

    clearResendGate()
    const asked = await call({ action: 'verify', email: PAT, pin: '1234', device, sendCode: true })
    expect(asked.data.needsCode).toBe(true)
    const ok = await call({ action: 'verify', email: PAT, pin: '1234', device, code: lastCode() })
    expect(ok.data.valid).toBe(true)
  })
})

describe('one address failing again and again', () => {
  it(`is blocked after ${IP_MAX}, whoever it tries`, async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    store.set('pin:alex@example.test', hashPin('5678'))
    const from = { 'x-vercel-forwarded-for': '192.0.2.9' }
    for (let i = 0; i < IP_MAX; i++) {
      store.delete(`pinfail:${PAT}`); store.delete('pinfail:alex@example.test')
      await call({ action: 'verify', email: i % 2 ? PAT : 'alex@example.test', pin: '0000' }, from)
    }
    const r = await call({ action: 'verify', email: PAT, pin: '1234' }, from)
    expect(r.status).toBe(429)
    expect(r.data.blocked).toBe(true)
    expect(alerts.some(a => a.kind === 'ip')).toBe(true)

    // Only that address: the real person elsewhere is not kept out.
    const elsewhere = await call({ action: 'verify', email: PAT, pin: '1234' }, { 'x-vercel-forwarded-for': '198.51.100.77' })
    expect(elsewhere.status).toBe(200)
    expect(elsewhere.data.needsCode).toBe(true)
  })

  it('counts failed Face ID too', async () => {
    const from = { 'x-vercel-forwarded-for': '192.0.2.10' }
    for (let i = 0; i < IP_MAX; i++) await call({ action: 'passkey-login', email: PAT, response: 'bad' }, from)
    const r = await call({ action: 'passkey-login', email: PAT, response: 'ok' }, from)
    expect(r.status).toBe(429)
  })

  it('emails Brent at most once an hour', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    for (let n = 0; n < 2; n++) {
      const from = { 'x-vercel-forwarded-for': `192.0.2.${20 + n}` }
      for (let i = 0; i < IP_MAX; i++) await call({ action: 'verify', email: PAT, pin: '0000' }, from)
    }
    expect(alerts.filter(a => a.kind === 'ip').length).toBe(1)
  })
})

describe('secrets', () => {
  it('are compared whole', () => {
    expect(secretMatches('abc', 'abc')).toBe(true)
    expect(secretMatches('abd', 'abc')).toBe(false)
    expect(secretMatches('', 'abc')).toBe(false)
    expect(secretMatches('abc', '')).toBe(false)
  })

  it('a cron call needs the exact secret', () => {
    process.env.CRON_SECRET = 'c'.repeat(32)
    expect(isCron({ headers: { authorization: `Bearer ${'c'.repeat(32)}` } })).toBe(true)
    expect(isCron({ headers: { authorization: `Bearer ${'c'.repeat(31)}` } })).toBe(false)
    expect(isCron({ headers: {} })).toBe(false)
    delete process.env.CRON_SECRET
  })
})

describe('a PIN cannot even be tested from a new device', () => {
  it('answers a wrong PIN exactly as it answers the right one, and checks neither', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    const right = await call({ action: 'verify', email: PAT, pin: '1234' }, { 'x-vercel-forwarded-for': '198.51.100.1' })
    clearResendGate()
    const wrong = await call({ action: 'verify', email: PAT, pin: '9999' }, { 'x-vercel-forwarded-for': '198.51.100.2' })
    const shape = r => ({ status: r.status, keys: Object.keys(r.data).sort(), newDevice: r.data.newDevice })
    expect(shape(wrong)).toEqual(shape(right))
    expect(store.get(`pinfail:${PAT}`)).toBeUndefined()
    expect(store.get(`guard:day:${PAT}`)).toBeUndefined()
  })

  it('a wrong PIN with the right code is still a wrong PIN', async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    await call({ action: 'verify', email: PAT, pin: '9999' })
    const r = await call({ action: 'verify', email: PAT, pin: '9999', code: lastCode() })
    expect(r.data.valid).toBe(false)
    expect(r.data.codeSpent).toBe(true)
    expect(r.data.token).toBeUndefined()
  })
})

describe('sign-in codes', () => {
  it(`stop after ${CODES_PER_DAY} in a day, and Brent hears`, async () => {
    store.set(`pin:${PAT}`, hashPin('1234'))
    for (let i = 0; i < CODES_PER_DAY; i++) {
      clearResendGate()
      await call({ action: 'verify', email: PAT, pin: '1234' }, { 'x-vercel-forwarded-for': `198.51.100.${i + 10}` })
    }
    expect(sentCodes.length).toBe(CODES_PER_DAY)
    clearResendGate()
    const r = await call({ action: 'verify', email: PAT, pin: '1234' }, { 'x-vercel-forwarded-for': '198.51.100.99' })
    expect(r.status).toBe(429)
    expect(r.data.codeLimit).toBe(true)
    expect(sentCodes.length).toBe(CODES_PER_DAY)
    expect(alerts.some(a => a.kind === 'codes')).toBe(true)
  })
})

describe('a flood', () => {
  it(`is turned away in memory after ${BURST_MAX} requests a minute`, async () => {
    const { redis } = await import('./_redis.js')
    const from = { 'x-vercel-forwarded-for': '192.0.2.50' }
    for (let i = 0; i < BURST_MAX; i++) await call({ action: 'check', email: PAT }, from)
    const before = redis.mock.calls.length
    const r = await call({ action: 'check', email: PAT }, from)
    expect(r.status).toBe(429)
    expect(redis.mock.calls.length).toBe(before)
  })

  it('a token that is not a session token never reaches the database', async () => {
    process.env.SESSION_SHAPE = 'on'
    const { getSession } = await import('./_auth.js')
    const { redis } = await import('./_redis.js')
    const before = redis.mock.calls.length
    expect(await getSession('not-a-token')).toBe(null)
    expect(await getSession("x' OR 1=1")).toBe(null)
    expect(redis.mock.calls.length).toBe(before)
    delete process.env.SESSION_SHAPE
  })
})
