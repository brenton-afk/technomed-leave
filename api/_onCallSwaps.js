// ─── On-call swaps (Brent, 5 Dec 2026) ───────────────────────────────────────
// "Ben … could chat to Aimee in person and then get her agreement to swap, they
// could then apply to the portal to swap and the portal would then swap the two
// weekends and notify Erin of the swap. It should also notify the rest of the
// clinical team that the swap has taken place (by email)."
//
// Redis: `oncall:roster` ({weekends: {friday: email}, version}, seeded once from
// ROSTER_2027), `oncall:swaps` (every request, newest first, last 200), both
// written under `oncall:lock`. `oncall:setup` marks the one-time calendar
// setup done. The calendar is what the rest of the portal reads (timesheets,
// call-ins, the Cases chip), so an accepted swap retitles both weekends' entries.
//
// Everything outside Redis is passed in (`onCallStore(deps)`) so the rules can
// be tested without Google, Resend or a push service.

import { randomUUID } from 'node:crypto'
import {
  seedRoster, checkChange, applyChange, changedWeekends, personByEmail, onRoster,
  ROSTER_PEOPLE, ROSTER_UNTIL, REVIEW_FROM, benHasBoys, onCallTitle, addDays
} from '../src/clinicalPlan/onCallRoster.js'
import { emailShell, para, factsPanel, button, signoff } from './_emailLayout.js'
import { STAFF } from '../src/staffConfig.js'

const ROSTER_KEY = 'oncall:roster'
const SWAPS_KEY = 'oncall:swaps'
const LOCK = 'oncall:lock'
const SETUP_KEY = 'oncall:setup'
const KEEP = 200
const NOTE_MAX = 400

/** Erin hears of every swap made; the leave approvers are who that is. */
export const swapApprovers = () => STAFF.filter(s => s.isLeaveApprover).map(s => s.email)
/** The rest of the clinical team, told by email. */
export const clinicalTeam = () => STAFF.filter(s => s.isClinicalTeam || s.paidOnCall).map(s => s.email)

const parse = raw => { try { return raw ? JSON.parse(raw) : null } catch { return null } }
const first = email => personByEmail(email)?.firstName || STAFF.find(s => s.email === email)?.firstName || email
const cleanNote = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX)

/** "Fri 15 Jan" from a Friday. */
export function weekendWords(friday) {
  const d = new Date(`${friday}T00:00:00Z`)
  const mon = new Date(d.getTime() + 3 * 86400000)
  const fmt = x => x.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `Fri ${fmt(d)} – Mon ${fmt(mon)}`
}

/** What a request is, in a line: "Ben and Aimee swap Fri 15 Jan … for Fri 22 Jan …". */
export function changeWords({ kind, from, to, give, take }) {
  return kind === 'swap'
    ? `${first(from)} takes ${weekendWords(take)} and ${first(to)} takes ${weekendWords(give)}`
    : `${first(to)} covers ${first(from)}'s weekend, ${weekendWords(give)}`
}

export function onCallStore(deps) {
  const { redis, redisSetBody, today, calendar, notify, sendEmail } = deps

  async function readRoster() {
    const stored = parse(await redis('GET', ROSTER_KEY))
    if (stored?.weekends) return stored
    const seeded = seedRoster()
    // Seeded only if nobody else did meanwhile.
    await redis('SET', ROSTER_KEY, JSON.stringify(seeded), 'NX')
    return parse(await redis('GET', ROSTER_KEY)) || seeded
  }
  const readSwaps = async () => {
    const list = parse(await redis('GET', SWAPS_KEY))
    return Array.isArray(list) ? list : []
  }

  async function withLock(fn) {
    for (let i = 0; i < 20; i++) {
      if (await redis('SET', LOCK, '1', 'NX', 'EX', '20') === 'OK') {
        try { return await fn() } finally { await redis('DEL', LOCK).catch(() => {}) }
      }
      await new Promise(r => setTimeout(r, 150))
    }
    const e = new Error('Someone else is changing the roster — try again in a moment.')
    e.status = 409
    throw e
  }

  /** What the screen draws. */
  async function list(email, { isAdmin = false, away = {} } = {}) {
    const [roster, swaps] = await Promise.all([readRoster(), readSwaps()])
    const day = today()
    const weekends = Object.entries(roster.weekends)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([friday, who]) => ({
        friday, email: who, firstName: first(who),
        ...(personByEmail(who)?.firstName === 'Ben' && benHasBoys(friday) ? { boys: true } : {}),
        past: addDays(friday, 3) < day
      }))
    const mine = s => s.from === email || s.to === email
    return {
      today: day,
      until: ROSTER_UNTIL,
      reviewDue: day >= REVIEW_FROM,
      onRoster: onRoster(email),
      people: ROSTER_PEOPLE.map(p => ({ email: p.email, firstName: p.firstName })),
      roster: { weekends: roster.weekends, version: roster.version },
      weekends,
      away,
      requests: swaps.filter(s => isAdmin || mine(s)).slice(0, 60)
    }
  }

  /** A person asks someone to swap or cover. */
  async function request(session, body) {
    const from = session.email
    const change = {
      kind: body.kind === 'cover' ? 'cover' : body.kind === 'swap' ? 'swap' : '',
      from,
      to: String(body.to || '').toLowerCase(),
      give: String(body.give || ''),
      take: body.kind === 'swap' ? String(body.take || '') : ''
    }
    const roster = await readRoster()
    const problem = checkChange(roster, change, today())
    if (problem) return { status: 400, error: problem }
    const swaps = await readSwaps()
    if (swaps.some(s => s.status === 'pending' && s.from === from && s.give === change.give && s.to === change.to)) {
      return { status: 409, error: `You have already asked ${first(change.to)} about that weekend.` }
    }
    const record = {
      id: `ocs-${randomUUID()}`, ...change, note: cleanNote(body.note),
      status: 'pending', createdAt: new Date().toISOString(), byName: session.name || first(from)
    }
    await withLock(async () => {
      const fresh = await readSwaps()
      await redisSetBody(SWAPS_KEY, JSON.stringify([record, ...fresh].slice(0, KEEP)))
    })
    const told = await tell([change.to], {
      title: change.kind === 'swap' ? `${first(from)} asks to swap on-call weekends` : `${first(from)} asks you to cover on call`,
      body: changeWords(change) + (record.note ? ` — "${record.note}"` : ''),
      subject: change.kind === 'swap' ? `On-call swap request from ${first(from)}` : `On-call cover request from ${first(from)}`,
      label: 'On-call swap',
      lines: [
        para(`${first(from)} has asked ${change.kind === 'swap' ? 'to swap on-call weekends with you' : 'you to cover their on-call weekend'}.`, { strong: true }),
        factsPanel(factsFor(change)),
        record.note ? para(`"${record.note}"`) : '',
        para('Open the portal to accept or refuse. Nothing changes until you accept.')
      ]
    })
    return { status: 200, request: record, told }
  }

  /** The other person answers. */
  async function respond(session, body) {
    const id = String(body.id || '')
    const accept = body.accept === true
    const reply = cleanNote(body.reply)
    let outcome = null
    try {
      outcome = await withLock(async () => {
        const swaps = await readSwaps()
        const record = swaps.find(s => s.id === id)
        if (!record) return { status: 404, error: 'That request has gone.' }
        if (record.to !== session.email) return { status: 403, error: 'Only the person asked can answer.' }
        if (record.status !== 'pending') return { status: 409, error: `Already ${record.status}.` }
        const at = new Date().toISOString()
        if (!accept) {
          Object.assign(record, { status: 'refused', reply, decidedAt: at })
          await redisSetBody(SWAPS_KEY, JSON.stringify(swaps))
          return { status: 200, record }
        }
        const roster = await readRoster()
        const problem = checkChange(roster, record, today())
        if (problem) {
          Object.assign(record, { status: 'failed', reply, decidedAt: at, failed: problem })
          await redisSetBody(SWAPS_KEY, JSON.stringify(swaps))
          return { status: 409, error: `The roster has changed since this was asked: ${problem}`, record }
        }
        const next = applyChange(roster, record)
        await redisSetBody(ROSTER_KEY, JSON.stringify(next))
        Object.assign(record, { status: 'accepted', reply, decidedAt: at })
        await redisSetBody(SWAPS_KEY, JSON.stringify(swaps))
        return { status: 200, record, roster: next }
      })
    } catch (err) {
      return { status: err.status || 500, error: err.message }
    }
    if (outcome.status !== 200 && !outcome.record) return outcome
    const record = outcome.record

    if (record.status === 'refused' || record.status === 'failed') {
      const told = await tell([record.from], {
        title: record.status === 'refused' ? `${first(record.to)} can't swap` : 'On-call swap not made',
        body: record.status === 'refused'
          ? `${first(record.to)} said no to ${weekendWords(record.give)}${reply ? ` — "${reply}"` : ''}`
          : record.failed,
        subject: record.status === 'refused' ? `On-call swap refused by ${first(record.to)}` : 'On-call swap not made',
        label: 'On-call swap',
        lines: [
          para(record.status === 'refused'
            ? `${first(record.to)} can't do the ${record.kind}.`
            : `The ${record.kind} could not be made: ${record.failed}`, { strong: true }),
          factsPanel(factsFor(record)),
          reply ? para(`"${reply}"`) : ''
        ]
      })
      return { ...outcome, told }
    }

    // Accepted: the calendar, then everyone told.
    const calendarResults = []
    for (const w of changedWeekends(record)) {
      try {
        await calendar.setWeekend(w.friday, first(w.to))
        calendarResults.push({ friday: w.friday, ok: true })
      } catch (err) {
        calendarResults.push({ friday: w.friday, ok: false, error: String(err?.message || err).slice(0, 200) })
      }
    }
    const calendarError = calendarResults.some(r => !r.ok)
      ? 'The roster is changed, but the calendar entry could not be updated — fix it in Google.' : null
    if (calendarError) {
      await withLock(async () => {
        const swaps = await readSwaps()
        const r = swaps.find(s => s.id === record.id)
        if (r) { r.calendar = calendarResults; await redisSetBody(SWAPS_KEY, JSON.stringify(swaps)) }
      }).catch(() => {})
    }

    const words = changeWords(record)
    const pushed = await notify([record.from], {
      title: `${first(record.to)} accepted — on-call ${record.kind} made`,
      body: words, tag: `oncall-${record.id}`, url: '/?go=oncall'
    }).catch(() => ({ sent: 0 }))
    await notify(swapApprovers().filter(e => e !== record.to && e !== record.from), {
      title: `On-call ${record.kind}: ${first(record.from)} and ${first(record.to)}`,
      body: words, tag: `oncall-${record.id}`, url: '/?go=oncall'
    }).catch(() => {})

    const to = [...new Set([...swapApprovers(), record.from, record.to])]
    const cc = clinicalTeam().filter(e => !to.includes(e))
    let emailError = null
    try {
      await sendEmail({
        to, cc,
        subject: `On-call ${record.kind}: ${first(record.from)} and ${first(record.to)}`,
        ...build({
          label: 'On-call swap',
          lines: [
            para(record.kind === 'swap'
              ? `${first(record.from)} and ${first(record.to)} have swapped on-call weekends.`
              : `${first(record.to)} is covering ${first(record.from)}'s on-call weekend.`, { strong: true }),
            factsPanel(madeFacts(record)),
            para('The portal and the bookings calendar have been updated. Timesheets and call-ins follow the calendar.'),
            calendarError ? para(calendarError) : ''
          ]
        })
      })
    } catch (err) {
      emailError = String(err?.message || 'Email not sent')
    }
    return { ...outcome, calendar: calendarResults, calendarError, emailError, pushed: pushed.sent || 0 }
  }

  /** The asker takes it back, or an admin clears one. */
  async function cancel(session, body, { isAdmin = false } = {}) {
    try {
      return await withLock(async () => {
        const swaps = await readSwaps()
        const record = swaps.find(s => s.id === String(body.id || ''))
        if (!record) return { status: 404, error: 'That request has gone.' }
        if (record.from !== session.email && !isAdmin) return { status: 403, error: 'Only the person who asked can take it back.' }
        if (record.status !== 'pending') return { status: 409, error: `Already ${record.status}.` }
        Object.assign(record, { status: 'cancelled', decidedAt: new Date().toISOString() })
        await redisSetBody(SWAPS_KEY, JSON.stringify(swaps))
        return { status: 200, record }
      })
    } catch (err) {
      return { status: err.status || 500, error: err.message }
    }
  }

  // A push and an email to each, each on its own — one failing never stops the other.
  async function tell(emails, { title, body, subject, label, lines }) {
    const pushed = await notify(emails, { title, body, tag: 'oncall', url: '/?go=oncall' }).catch(() => ({ sent: 0 }))
    let emailed = true
    try {
      await sendEmail({ to: emails, subject, ...build({ label, lines: [...lines, button('Open on-call swaps', `${deps.portalUrl}/?go=oncall`)] }) })
    } catch { emailed = false }
    return { pushed: pushed.sent || 0, emailed }
  }

  function build({ label, lines }) {
    const body = [...lines.filter(Boolean), signoff()].join('\n')
    const text = lines.filter(Boolean).join('\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ')
      .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    return { html: emailShell({ label, body }), text }
  }

  return { readRoster, readSwaps, list, request, respond, cancel }
}

function factsFor({ kind, from, to, give, take }) {
  return kind === 'swap'
    ? [['Asked by', first(from)], [`${first(from)} gives`, weekendWords(give)], [`${first(to)} gives`, weekendWords(take)]]
    : [['Asked by', first(from)], ['Weekend', weekendWords(give)], ['Cover', `${first(to)}, nothing back`]]
}
function madeFacts({ kind, from, to, give, take }) {
  return kind === 'swap'
    ? [[weekendWords(give), `${first(to)} (was ${first(from)})`], [weekendWords(take), `${first(from)} (was ${first(to)})`]]
    : [[weekendWords(give), `${first(to)} (was ${first(from)})`]]
}

// ─── The calendar ─────────────────────────────────────────────────────────────

/**
 * The bookings calendar's on-call entries, through `gcal(method, path, body)`.
 * An entry the portal wrote carries extendedProperties.private.tmOnCall = Friday.
 */
export function onCallCalendar(gcal) {
  const entryFor = (friday, firstName) => ({
    summary: onCallTitle(firstName),
    start: { date: friday },
    end: { date: addDays(friday, 4) },
    colorId: '8',
    transparency: 'transparent',
    description: 'On call 5:00pm Friday to 7:30am Monday. Swaps are made in the portal (Me → On-call swaps).',
    extendedProperties: { private: { tmOnCall: friday } }
  })

  async function findOurs(friday) {
    const q = `?privateExtendedProperty=${encodeURIComponent(`tmOnCall=${friday}`)}&showDeleted=false&maxResults=5`
    const data = await gcal('GET', `/events${q}`)
    return (data.items || []).filter(e => e.status !== 'cancelled')
  }

  return {
    /** Puts `firstName` on that weekend's entry, making one if there is none. */
    async setWeekend(friday, firstName) {
      const [ours] = await findOurs(friday)
      if (ours) return gcal('PATCH', `/events/${encodeURIComponent(ours.id)}?sendUpdates=none`, { summary: onCallTitle(firstName) })
      return gcal('POST', '/events?sendUpdates=none', entryFor(friday, firstName))
    },
    findOurs,
    entryFor
  }
}

/** A recurrence line ended on `untilDate` (YYYYMMDD), COUNT and any later UNTIL dropped. */
export function endRule(line, untilDate) {
  if (!/^RRULE:/i.test(line)) return line
  const parts = line.slice(6).split(';').filter(p => !/^(UNTIL|COUNT)=/i.test(p))
  const existing = (line.match(/UNTIL=(\d{8})/i) || [])[1]
  if (existing && existing <= untilDate) return line
  return `RRULE:${[...parts, `UNTIL=${untilDate}`].join(';')}`
}

/**
 * One time (Brent, 5 Dec 2026: "Yes do that"): the old repeating on-call
 * entries end on 31 Dec 2026, and the adopted roster is written as one entry
 * per weekend from Fri 8 Jan 2027. Nobody is emailed (sendUpdates=none); the
 * Christmas cover entries are not repeating and are left alone.
 */
export async function setUpCalendar({ gcal, roster, whoIsOnCall }) {
  const ended = []
  const data = await gcal('GET', `/events?singleEvents=true&timeMin=${encodeURIComponent('2027-01-01T00:00:00+11:00')}`
    + `&timeMax=${encodeURIComponent('2027-12-31T23:59:59+11:00')}&maxResults=2500&q=${encodeURIComponent('call')}`)
  const masters = [...new Set((data.items || [])
    .filter(e => e.recurringEventId && whoIsOnCall(e.summary) && !e.extendedProperties?.private?.tmOnCall)
    .map(e => e.recurringEventId))]
  for (const id of masters) {
    const master = await gcal('GET', `/events/${encodeURIComponent(id)}`)
    const recurrence = (master.recurrence || []).map(l => endRule(l, '20261231'))
    if (JSON.stringify(recurrence) === JSON.stringify(master.recurrence || [])) continue
    await gcal('PATCH', `/events/${encodeURIComponent(id)}?sendUpdates=none`, { recurrence })
    ended.push(id)
  }
  const cal = onCallCalendar(gcal)
  let made = 0
  for (const [friday, email] of Object.entries(roster.weekends).sort(([a], [b]) => a.localeCompare(b))) {
    const [ours] = await cal.findOurs(friday)
    if (ours) continue
    await gcal('POST', '/events?sendUpdates=none', cal.entryFor(friday, first(email)))
    made++
  }
  return { ended: ended.length, made }
}

export const ONCALL_SETUP_KEY = SETUP_KEY
export const ONCALL_LOCK = LOCK
