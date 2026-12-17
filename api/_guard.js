import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { redis } from './_redis.js'

// ─── Brute-force guard (Brent, 17 Dec 2026) ──────────────────────────────────
// "It needs to be absolute brute force hack resistant … not offensive to use,
// but make it extremely difficult to attack."
//
// What _pinSecurity.js already did: PINs hashed, five wrong in a row lock that
// PIN for fifteen minutes, a first PIN needs a code from the staff inbox. What
// was left open, and what this closes:
//
// 1. The lock reset itself every fifteen minutes — 480 guesses a day at one
//    person's 10,000 PINs, so a patient attacker got in within weeks. Now ten
//    wrong in a day (STEP_UP_AFTER) puts that person's PIN behind a code
//    emailed to them: the PIN is not even checked until the code is right, so
//    the guessing has nothing to learn from.
// 2. Nothing stopped one connection working through every name. Now any wrong
//    PIN, code, passkey, guest link or read key from one internet address
//    counts against it, and IP_MAX in an hour blocks that address for an hour.
// 3. A PIN alone opened a new phone. Now a phone or computer signing in with a
//    PIN for the first time needs the emailed code once; it is then trusted
//    (a random token kept on the device, only its hash here) for TRUST_DAYS
//    of use. Face ID devices are trusted already — a passkey is the device.
// 4. A lock could be used to keep someone out. Face ID and the emailed code
//    still sign them in, and a blocked address blocks only itself.
// 5. Brent hears about it: an email whenever an account locks or an address
//    is blocked, at most one an hour of each kind.
//
// Every check is a couple of Redis commands on the sign-in paths only — the
// free tier's limit is why nothing here runs on an ordinary request.

export const IP_MAX = 20
export const IP_WINDOW = 60 * 60
export const IP_BLOCK = 60 * 60
export const STEP_UP_AFTER = 10
export const DAY = 24 * 60 * 60
export const TRUST_DAYS = 90
export const CODES_PER_DAY = 8
export const BURST_MAX = 30
export const BURST_WINDOW_MS = 60 * 1000
export const MISS_MAX = 40
const ALERT_EVERY = 60 * 60

const on = name => !process.env.VITEST || process.env[name] === 'on'

/** The caller's address, as Vercel's edge saw it (its own header first). */
export function clientIp(req) {
  const h = req?.headers || {}
  const first = v => String(Array.isArray(v) ? v[0] : v || '').split(',')[0].trim()
  return first(h['x-vercel-forwarded-for']) || first(h['x-real-ip']) || first(h['x-forwarded-for'])
    || req?.socket?.remoteAddress || 'unknown'
}

// ─── In memory first: a flood costs no database calls ───────────────────────
// Upstash is metered (and was near its free limit), so a flood of requests
// that each touched Redis could take the portal down without ever getting in.
// Each instance keeps its own counts: BURST_MAX sign-in requests a minute from
// one address, and a blocked address remembered here once Redis has said so.

const burst = new Map()
const blockedHere = new Map()
const misses = new Map()

function countIn(map, key, max) {
  const now = Date.now()
  if (map.size > 5000) map.clear()
  const held = map.get(key)
  if (!held || held.reset <= now) { map.set(key, { n: 1, reset: now + BURST_WINDOW_MS }); return false }
  held.n += 1
  return held.n > max
}

/** For tests: forget every in-memory count. */
export function resetGuardMemory() { burst.clear(); blockedHere.clear(); misses.clear() }

/** True when this address has sent too many sign-in requests this minute. */
export function tooFast(ip) {
  if (!on('GUARD')) return false
  return countIn(burst, ip, BURST_MAX)
}

/** A request with no valid session, counted in memory; true once it is too many. */
export function sessionMiss(ip) {
  if (!on('GUARD')) return false
  return countIn(misses, ip, MISS_MAX)
}

/** True while this address has had too many failed session lookups this minute. */
export function missingTooOften(ip) {
  if (!on('GUARD')) return false
  const held = misses.get(ip)
  return Boolean(held && held.reset > Date.now() && held.n > MISS_MAX)
}

export function slowDown(res) {
  res.setHeader?.('Retry-After', '60')
  return res.status(429).json({ error: 'Too many requests from this connection. Wait a minute and try again.', blocked: true })
}

const ipKey = ip => `guard:ip:${createHash('sha256').update(String(ip)).digest('hex').slice(0, 32)}`

/** Seconds an address is still blocked for, or 0. */
export async function ipBlockedFor(ip) {
  if (!on('GUARD')) return 0
  const known = blockedHere.get(ip)
  if (known && known > Date.now()) return Math.ceil((known - Date.now()) / 1000)
  const blocked = await redis('get', `${ipKey(ip)}:block`)
  if (!blocked) return 0
  const ttl = Number(await redis('ttl', `${ipKey(ip)}:block`))
  const wait = ttl > 0 ? ttl : IP_BLOCK
  if (blockedHere.size > 5000) blockedHere.clear()
  blockedHere.set(ip, Date.now() + wait * 1000)
  return wait
}

/** One failure from this address; blocks it once IP_MAX is reached. Returns true if now blocked. */
export async function ipFailure(ip, what = 'sign-in') {
  if (!on('GUARD')) return false
  const key = `${ipKey(ip)}:fails`
  const n = Number(await redis('incr', key)) || 1
  if (n === 1) await redis('expire', key, String(IP_WINDOW))
  if (n >= IP_MAX) {
    await redis('set', `${ipKey(ip)}:block`, '1', 'EX', String(IP_BLOCK))
    blockedHere.set(ip, Date.now() + IP_BLOCK * 1000)
    await alert('ip', { what, count: n }).catch(() => {})
    return true
  }
  return false
}

/** The answer for a blocked address — the same words whatever it was trying. */
export function blockedAnswer(res, wait) {
  res.setHeader?.('Retry-After', String(wait))
  return res.status(429).json({
    error: `Too many failed attempts from this connection. Try again in ${Math.max(1, Math.ceil(wait / 60))} minutes, or use Face ID.`,
    blocked: true
  })
}

// ─── A day's wrong PINs per person: past STEP_UP_AFTER, the code first ──────

const dayKey = email => `guard:day:${email}`

export async function dayFailures(email) {
  return Number(await redis('get', dayKey(email))) || 0
}

export async function countDayFailure(email) {
  const n = Number(await redis('incr', dayKey(email))) || 1
  if (n === 1) await redis('expire', dayKey(email), String(DAY))
  if (n === STEP_UP_AFTER) await alert('stepup', { email }).catch(() => {})
  return n
}

export async function clearDayFailures(email) {
  await redis('del', dayKey(email))
}

export async function needsStepUp(email) {
  if (!on('GUARD')) return false
  return (await dayFailures(email)) >= STEP_UP_AFTER
}

// ─── Codes a day per person ─────────────────────────────────────────────────
// Every code is an email to the real person, so a flood of "send me a code"
// would be a flood of email. CODES_PER_DAY is plenty for a person (a new phone,
// a wrong PIN, a resend) and caps a guesser at 40 tries at a million codes.

const codesKey = email => `guard:codes:${email}`

export async function codesLeftToday(email) {
  if (!on('GUARD')) return CODES_PER_DAY
  return Math.max(0, CODES_PER_DAY - (Number(await redis('get', codesKey(email))) || 0))
}

export async function countCodeSent(email) {
  if (!on('GUARD')) return
  const n = Number(await redis('incr', codesKey(email))) || 1
  if (n === 1) await redis('expire', codesKey(email), String(DAY))
  if (n === CODES_PER_DAY) await alert('codes', { email }).catch(() => {})
}

export async function clearCodesToday(email) {
  await redis('del', codesKey(email))
}

// ─── Trusted devices ─────────────────────────────────────────────────────────

const sha = s => createHash('sha256').update(String(s)).digest('hex')
const deviceKey = (email, token) => `device:${email}:${sha(token)}`
const devicesKey = email => `devices:${email}`

export const deviceCheckOn = () => on('DEVICE_CHECK')

/** Whether this device token is one this person was given and still holds. */
export async function isTrustedDevice(email, token) {
  if (!deviceCheckOn()) return true
  if (!token || typeof token !== 'string' || token.length < 20 || token.length > 200) return false
  const found = await redis('get', deviceKey(email, token))
  if (!found) return false
  // Sliding, like a session: kept while it is used.
  redis('expire', deviceKey(email, token), String(TRUST_DAYS * DAY)).catch(() => {})
  return true
}

/** A new token for this device; the device keeps it, only its hash is stored. */
export async function trustDevice(email, label = '') {
  const token = randomBytes(32).toString('base64url')
  await redis('set', deviceKey(email, token), JSON.stringify({ at: new Date().toISOString(), label: String(label).slice(0, 80) }),
    'EX', String(TRUST_DAYS * DAY))
  await redis('sadd', devicesKey(email), sha(token))
  return token
}

/** Every device forgotten — part of an admin PIN reset. */
export async function forgetDevices(email) {
  const hashes = (await redis('smembers', devicesKey(email))) || []
  for (const h of hashes) await redis('del', `device:${email}:${h}`)
  await redis('del', devicesKey(email))
  return hashes.length
}

// ─── Secrets compared in constant time ──────────────────────────────────────

export function secretMatches(given, expected) {
  if (!expected) return false
  const a = Buffer.from(sha(String(given || '')), 'hex')
  const b = Buffer.from(sha(String(expected)), 'hex')
  return timingSafeEqual(a, b) && String(given || '').length === String(expected).length
}

/** A cron caller: `Authorization: Bearer {CRON_SECRET}`, checked in constant time. */
export function isCron(req) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const header = String(req?.headers?.authorization || '')
  return header.startsWith('Bearer ') && secretMatches(header.slice(7), secret)
}

// ─── Telling Brent ──────────────────────────────────────────────────────────

async function alert(kind, detail) {
  if (!on('GUARD_ALERT')) return
  const claimed = await redis('set', `guard:alerted:${kind}`, '1', 'NX', 'EX', String(ALERT_EVERY))
  if (claimed !== 'OK') return
  const { sendSecurityAlertEmail } = await import('./_email.js')
  await sendSecurityAlertEmail({ kind, ...detail })
}

export async function alertLocked(email) {
  await alert('lock', { email }).catch(() => {})
}
