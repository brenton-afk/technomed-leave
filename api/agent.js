// ─── A read-only door for Claude (Brent, 9 Nov 2026) ─────────────────────────
// "You need to be able to cross check with the portal." Claude, working in a
// cloud session, can reach this site but has no staff login — and should not
// have one: a login can do everything its owner can.
//
// This is a key, not a login, and it opens two things only:
//   GET  ?action=usage&from=YYYY-MM-DD&to=YYYY-MM-DD   usage cases in a window
//   POST ?action=sales-check  { file: <base64 .xlsx> }  the sales-report check
//   GET  ?action=bookings-find&q=…     emails in bookings@ and what the portal
//                                      made of each (no q: everything set aside)
//   GET  ?action=bookings-email&id=…   one bookings@ email: headers, text,
//                                      attachment names, its record and cards
//   GET  ?action=bookings-read&id=…    what the reader finds in it, as a dry
//                                      run — nothing queued, nothing marked
// (Brent, 11 Nov 2026: "you must be able to access the bookings email from
// here so we can work through a resolution".)
//   GET  ?action=billing-month&month=YYYY-MM  Case billing for a month, as the
//                                      admin screen shows it (prices included)
//   GET  ?action=billing-case&id=…     one usage case, every line priced
//   GET  ?action=usage-records&from=&to=  the whole usage records in a window
//   GET  ?action=mail-find&mailbox=accounts|admin|bookings&q=…  messages found
//   GET  ?action=mail-email&mailbox=…&id=…  one message: headers, text, files
//   GET  ?action=mail-file&mailbox=…&id=…&name=…  one attachment, base64
// (Brent, 13 Dec 2026: "You need to be able to access the portal's database …
// and the accounts email through the portal", to check case billing against
// the distributors' commission reports.)
// All only read. No action here writes to Redis (except the log below), the
// calendar, Dropbox, Xero or anyone's inbox.
//
// The key is AGENT_READ_KEY in Vercel. Unset or short, this route does not
// exist (404), the same as any other wrong address. Every call is logged —
// refused ones included — under `agent:log`, readable by admins.

import { payrollCheck } from './_payrollCheck.js'
import { timingSafeEqual, createHash } from 'node:crypto'
import { redis } from './_redis.js'
import { clientIp, ipBlockedFor, ipFailure, blockedAnswer, tooFast, slowDown } from './_guard.js'
import { usageCasesBetween, checkSalesReport } from './_salesCheck.js'
import { listBookingEmails } from './calendar/today.js'
import { readMessage, addressOf } from './_gmail.js'
import { bookingEmailRecord, getBookingQueue } from './_redis.js'
import { readBookingDocument } from './_readBookingDocument.js'
import { parseTheatreList } from '../src/clinicalPlan/parseTheatreList.js'
import { sourceOf } from '../src/clinicalPlan/bookingSources.js'
import { defaultDeps as billingDeps } from './_billingRoute.js'
import { monthBilling, priceCase } from '../src/billing/model.js'
import { getUsageRecordsBulk, getAllTimesheets } from './_redis.js'
import { searchMailboxOf, readMessageHeadline, attachmentByName } from './_gmail.js'

// The mailboxes this key may read — the business's shared ones only, never a
// person's own inbox.
export const AGENT_MAILBOXES = {
  accounts: 'accounts@technomed.com.au',
  admin: 'admin@technomed.com.au',
  bookings: 'bookings@technomed.com.au'
}
const MAX_FILE_BYTES = 8 * 1024 * 1024

const MIN_KEY_LENGTH = 32
const MAX_WINDOW_DAYS = 400

function keyMatches(given, expected) {
  // Hashed first so the comparison is constant-time whatever the lengths.
  const a = createHash('sha256').update(String(given)).digest()
  const b = createHash('sha256').update(String(expected)).digest()
  return timingSafeEqual(a, b)
}

async function log(entry) {
  try {
    await redis('lpush', 'agent:log', JSON.stringify({ at: new Date().toISOString(), ...entry }))
    await redis('ltrim', 'agent:log', '0', '499')
  } catch { /* a log that cannot be written is no reason to fail the read */ }
}

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const expected = process.env.AGENT_READ_KEY || ''
  if (expected.length < MIN_KEY_LENGTH) return res.status(404).json({ error: 'Not found' })

  const action = String(req.query.action || '')
  const ip = clientIp(req)
  if (tooFast(ip)) return slowDown(res)
  const blocked = await ipBlockedFor(ip)
  if (blocked) return blockedAnswer(res, blocked)
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!given || !keyMatches(given, expected)) {
    await ipFailure(ip, 'read key')
    await log({ action, ok: false, reason: 'bad key', ip })
    return res.status(401).json({ error: 'Not authorised' })
  }

  try {
    // Read-only payroll check (Brent, 14 Nov 2026): Xero's pay items and each
    // person's pay template against their contract. Nothing is written.
    if (action === 'payroll-check' && req.method === 'GET') {
      const result = await payrollCheck()
      await log({ action, ok: true, problems: result.people.reduce((n, p) => n + p.problems.length, 0), ip })
      return res.status(200).json(result)
    }
    // Timesheets (Brent, 14 Dec 2026: "You need to have access to the
    // timesheet"). Read-only: submitted and approved records, optionally one
    // person (email) and one fortnight (period = its Monday). Staff hours and
    // TOIL only — nothing about patients.
    if (action === 'timesheets' && req.method === 'GET') {
      const email = String(req.query.email || '').toLowerCase()
      const period = String(req.query.period || '')
      const all = await getAllTimesheets(200)
      const records = all.filter(r =>
        (!email || String(r.email || '').toLowerCase() === email) &&
        (!period || r.periodStart === period))
      await log({ action, ok: true, count: records.length, ip })
      return res.status(200).json({ records })
    }
    if (action === 'usage' && req.method === 'GET') {
      const from = String(req.query.from || '')
      const to = String(req.query.to || '')
      if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ error: 'from and to must be YYYY-MM-DD, from first' })
      if ((Date.parse(to) - Date.parse(from)) / 86400000 > MAX_WINDOW_DAYS) return res.status(400).json({ error: `At most ${MAX_WINDOW_DAYS} days at a time` })
      const cases = await usageCasesBetween(from, to)
      await log({ action, ok: true, from, to, count: cases.length, ip })
      return res.status(200).json({ cases })
    }
    if (action === 'sales-check' && req.method === 'POST') {
      const file = String(req.body?.file || '')
      if (!file) return res.status(400).json({ error: 'POST { file: <base64 .xlsx> }' })
      const result = await checkSalesReport(Buffer.from(file, 'base64'))
      await log({ action, ok: true, invoices: result.totals?.invoices, ip })
      return res.status(200).json(result)
    }
    if (action === 'billing-month' && req.method === 'GET') {
      const month = String(req.query.month || '')
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'month=YYYY-MM' })
      const [records, book, rows] = await Promise.all([billingDeps.loadRecords(), billingDeps.loadBook(), billingDeps.loadRules()])
      const answer = { ...monthBilling(records, book, { month, rows }), noPriceBook: !book }
      await log({ action, ok: true, month, ip })
      return res.status(200).json(answer)
    }
    if (action === 'usage-records' && req.method === 'GET') {
      const from = String(req.query.from || '')
      const to = String(req.query.to || '')
      if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ error: 'from and to must be YYYY-MM-DD, from first' })
      if ((Date.parse(to) - Date.parse(from)) / 86400000 > MAX_WINDOW_DAYS) return res.status(400).json({ error: `At most ${MAX_WINDOW_DAYS} days at a time` })
      const day = r => String(r?.date || '').slice(0, 10)
      const records = (await getUsageRecordsBulk(600)).filter(r => r && !r.removed && day(r) >= from && day(r) <= to)
      await log({ action, ok: true, from, to, count: records.length, ip })
      return res.status(200).json({ records })
    }
    const id = String(req.query.id || '')
    const goodId = /^[A-Za-z0-9_-]{6,64}$/.test(id)
    if (action === 'billing-case' && req.method === 'GET') {
      if (!id) return res.status(400).json({ error: 'id=<usage id>' })
      const [record, book, rows] = await Promise.all([billingDeps.loadRecord(id), billingDeps.loadBook(), billingDeps.loadRules()])
      if (!record || record.removed) return res.status(404).json({ error: 'That usage is not in the portal' })
      await log({ action, ok: true, ip })
      return res.status(200).json({ case: priceCase(record, book, { rows }), record, noPriceBook: !book })
    }
    if (action.startsWith('mail-') && req.method === 'GET') {
      const mailbox = AGENT_MAILBOXES[String(req.query.mailbox || '')]
      if (!mailbox) return res.status(400).json({ error: `mailbox=${Object.keys(AGENT_MAILBOXES).join('|')}` })
      if (action === 'mail-find') {
        const q = String(req.query.q || '').slice(0, 300)
        if (!q) return res.status(400).json({ error: 'q=<Gmail search>' })
        const ids = await searchMailboxOf(mailbox, q, { max: Math.min(Number(req.query.max) || 25, 50) })
        const messages = []
        for (const mid of ids) {
          try {
            const m = await readMessageHeadline(mailbox, mid)
            messages.push({ id: m.id, threadId: m.threadId, from: m.from, to: m.to, subject: m.subject, receivedAt: m.receivedAt,
              snippet: String(m.text || '').replace(/\s+/g, ' ').slice(0, 240), files: m.attachments.map(a => ({ name: a.filename, size: a.size })) })
          } catch { messages.push({ id: mid, error: 'unreadable' }) }
        }
        await log({ action, ok: true, mailbox, count: messages.length, ip })
        return res.status(200).json({ messages })
      }
      if (!goodId) return res.status(400).json({ error: 'id=<Gmail message id>' })
      if (action === 'mail-email') {
        const m = await readMessageHeadline(mailbox, id)
        await log({ action, ok: true, mailbox, ip })
        return res.status(200).json({ id, threadId: m.threadId, from: m.from, to: m.to, cc: m.cc, subject: m.subject, receivedAt: m.receivedAt,
          text: String(m.text || '').slice(0, 30000), files: m.attachments.map(a => ({ name: a.filename, mediaType: a.mediaType, size: a.size })) })
      }
      if (action === 'mail-file') {
        const name = String(req.query.name || '')
        if (!name) return res.status(400).json({ error: 'name=<attachment file name>' })
        const buf = await attachmentByName(mailbox, id, name)
        if (!buf) return res.status(404).json({ error: 'No attachment of that name' })
        if (buf.length > MAX_FILE_BYTES) return res.status(413).json({ error: 'Attachment too large' })
        await log({ action, ok: true, mailbox, bytes: buf.length, ip })
        return res.status(200).json({ name, base64: buf.toString('base64') })
      }
    }
    if (action === 'bookings-find' && req.method === 'GET') {
      const result = await listBookingEmails({ q: String(req.query.q || '') })
      await log({ action, ok: true, count: result.emails.length, ip })
      return res.status(200).json(result)
    }
    if (action === 'bookings-email' && req.method === 'GET') {
      if (!goodId) return res.status(400).json({ error: 'id=<Gmail message id>' })
      const email = await readMessage(id, { withAttachments: false })
      const record = await bookingEmailRecord(id)
      const cards = (await getBookingQueue()).filter(c => c.messageId === id)
      await log({ action, ok: true, ip })
      return res.status(200).json({
        id, from: email.from, subject: email.subject, date: email.date, receivedAt: email.receivedAt,
        source: sourceOf(addressOf(email.from))?.id || null,
        text: String(email.text || '').slice(0, 20000),
        html: email.text ? '' : String(email.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 20000),
        attachments: (email.attachments || []).map(a => ({ filename: a.filename, mediaType: a.mediaType })),
        record, cards
      })
    }
    if (action === 'bookings-read' && req.method === 'GET') {
      if (!goodId) return res.status(400).json({ error: 'id=<Gmail message id>' })
      const email = await readMessage(id)
      let found = sourceOf(addressOf(email.from))?.id === 'rhh' ? parseTheatreList(email) : []
      if (!found.length) found = await readBookingDocument(email)
      await log({ action, ok: true, found: found.length, ip })
      return res.status(200).json({ id, found })
    }
    await log({ action, ok: false, reason: 'unknown action', ip })
    return res.status(400).json({ error: 'Unknown action. GET usage | usage-records | billing-month | billing-case | mail-find | mail-email | mail-file | bookings-find | bookings-email | bookings-read | payroll-check, or POST sales-check' })
  } catch (err) {
    await log({ action, ok: false, reason: 'failed', ip })
    return res.status(err.status || 500).json({ error: err.status ? err.message : 'That could not be read just now.' })
  }
}
