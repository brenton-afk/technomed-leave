// ─── Case tracker store (Brent, 10 Dec 2026) ─────────────────────────────────
// Toni's booking spreadsheet, kept in the portal. Keys:
//   ledger:month:{YYYY-MM}   { version, cases: [...] } — one bucket a month
//                            ('undated' for a row with no readable date),
//                            written through the body (redisSetBody)
//   ledger:lock:{YYYY-MM}    SET NX PX — every write to a month holds it
//   ledger:meta              { months: [...], importedAt, importedBy, counts }
//   ledger:billed:{company}  { invoices: {no: {month, date, ref, lines}} } —
//                            every sales report invoice matched to a case
// A month's read is one MGET (the month and the meta). The bookings calendar
// and the usage / resupply records are read beside it and kept a minute in
// the instance's memory — the Upstash allowance is small. Nothing here ever
// logs a case: they carry patient surnames.

import { randomUUID } from 'node:crypto'
import { redis as realRedis, redisSetBody as realSetBody, getUsageRecordsBulk } from './_redis.js'
import { downloadFile, listFolder } from './_dropbox.js'
import { getGoogleToken, getCalendarId, CALENDAR_SCOPE_READONLY } from './_googleCalendar.js'
import { isDistributorEmail } from '../src/clinicalPlan/bookingSources.js'
import { readBookingsWorkbook, trackerWorkbook } from './_ledgerSheet.js'
import {
  parseBookingRows, mergeImport, mergeCalendar, bookingsFromEvents, withScans, forViewer, applyEdit,
  caseFromBooking, monthOf, stepMonth, backOrders, commissionsOwing, resupplyOwed, isComplete, OWED_SINCE_DAYS, sortCases, isAdminField, withBrainlab, COLUMNS
} from '../src/ledger/model.js'
const recentRows = (rows, t) => { const from = shiftDay(t, -OWED_SINCE_DAYS); return rows.filter(r => r.date && r.date >= from) }
function shiftDay(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const COMMS_FIELDS = new Set(COLUMNS.filter(c => c.role === 'comms' || c.role === 'comms2').map(c => c.key))
import { decide as brainlabDecide } from './_brainlabMonth.js'
import { readSalesWorkbook } from './_salesCheck.js'
import { reconcile, reportFamily } from './_salesReconcile.js'
import { loadPriceBook } from './_priceStore.js'

export const LEDGER_SOURCE = '/Admin/Bookings/Spine_Booking_Doc_Reconciliation.xlsx'
export const LEDGER_FOLDER = '/Admin/Bookings'

/**
 * Toni's current bookings workbook (Brent, 18 Dec 2026): she saves a dated
 * copy ("…_17Dec2026_v2.xlsx") and moves the old ones to Superseded, so the
 * fixed name stopped existing. The newest "Spine_Booking_Doc_Reconciliation…
 * .xlsx" in the folder itself, never a calendar-sync or backup copy. Pure.
 */
export function pickBookingsFile(entries = []) {
  return entries
    .filter(e => e.kind === 'file' && /^spine_booking_doc_reconciliation.*\.xlsx$/i.test(e.name)
      && !/calendar\s*sync|backup|copy/i.test(e.name))
    .sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')))[0] || null
}
const MONTH = m => `ledger:month:${m}`
const LOCK = m => `ledger:lock:${m}`
const META = 'ledger:meta'
// Every sales report invoice the check has matched, per company (14 Dec 2026).
const BILLED = fam => `ledger:billed:${fam}`
const parse = raw => { try { return raw ? JSON.parse(raw) : null } catch { return null } }
const isMonth = m => m === 'undated' || /^\d{4}-\d{2}$/.test(String(m || ''))
const sleep = ms => new Promise(r => setTimeout(r, ms))

function hobartToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
}

// ── What the portal already knows, kept a minute per instance ──
const memo = new Map()
/** Bumped by the resupply scanner (api/usage/agent.js bumpScans). */
export const SCANS_VERSION = 'ledger:scans:v'

async function remembered(key, ms, load) {
  const held = memo.get(key)
  if (held && Date.now() - held.at < ms) return held.value
  const value = await load()
  if (memo.size > 60) memo.clear()
  memo.set(key, { at: Date.now(), value })
  return value
}

/** The bookings calendar for one month, as Google gives it. */
async function realReadCalendar(month) {
  const calendarId = getCalendarId()
  if (!calendarId || month === 'undated') return []
  const token = await getGoogleToken(CALENDAR_SCOPE_READONLY)
  const end = stepMonth(month, 1)
  const events = []
  let pageToken = ''
  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({
      timeMin: `${month}-01T00:00:00+11:00`, timeMax: `${end}-01T00:00:00+10:00`,
      singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', timeZone: 'Australia/Hobart',
      ...(pageToken ? { pageToken } : {})
    })
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
      { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`The bookings calendar could not be read (${r.status})`)
    const data = await r.json()
    for (const e of data.items || []) {
      if (isDistributorEmail(e.organizer?.email)) continue
      events.push({
        id: e.id, summary: e.summary || '', description: e.description || '', location: e.location || '',
        colorId: e.colorId || null, start: e.start, end: e.end,
        knownPatient: e.extendedProperties?.private?.tmPatient || null
      })
    }
    pageToken = data.nextPageToken || ''
    if (!pageToken) break
  }
  return events
}

/** Usage records and resupplies: one LRANGE and a few MGETs. */
async function realReadScans(redis) {
  const usage = await getUsageRecordsBulk(600)
  const ids = await redis('lrange', 'resupply:all', '0', '599') || []
  const resupplies = []
  for (let i = 0; i < ids.length; i += 100) {
    const raws = await redis('mget', ...ids.slice(i, i + 100).map(id => `resupply:${id}`)) || []
    for (const raw of raws) { const r = parse(raw); if (r) resupplies.push(r) }
  }
  return { usage, resupplies }
}

/** Swappable for tests: { redis, setBody, readCalendar(month), readScans(), download(path), today() }. */
export function ledgerStore(deps = {}) {
  const redis = deps.redis || realRedis
  const setBody = deps.setBody || realSetBody
  const readCalendar = deps.readCalendar || (m => remembered(`cal:${m}`, 60000, () => realReadCalendar(m)))
  // Real time (Brent, 18 Dec 2026: "flawless and real time"): every resupply
  // save or notice bumps ledger:scans:v, so one GET says whether the copy held
  // here is still current; the two minutes only cover a missing key.
  const readScans = deps.readScans || (async () => {
    const v = await redis('get', SCANS_VERSION).catch(() => null)
    return remembered(`scans:${v || 0}`, 120000, () => realReadScans(redis))
  })
  const download = deps.download || downloadFile
  const list = deps.listFolder || listFolder
  const today = deps.today || hobartToday
  const newId = () => `lc_${randomUUID().replace(/-/g, '').slice(0, 16)}`

  async function lock(m) {
    const token = randomUUID()
    for (let i = 0; i < 30; i++) {
      if (await redis('set', LOCK(m), token, 'NX', 'PX', '8000')) return token
      await sleep(120)
    }
    throw Object.assign(new Error('Someone else is saving that month — try again in a moment'), { status: 409 })
  }
  const unlock = m => redis('del', LOCK(m)).catch(() => {})

  async function readMonths(months) {
    const out = {}
    for (let i = 0; i < months.length; i += 12) {
      const chunk = months.slice(i, i + 12)
      const raws = await redis('mget', ...chunk.map(MONTH)) || []
      chunk.forEach((m, j) => { out[m] = parse(raws[j]) || { version: 0, cases: [] } })
    }
    return out
  }
  const writeMonth = (m, bucket) => setBody(MONTH(m), JSON.stringify(bucket))
  async function readMeta() { return parse(await redis('get', META)) || { months: [] } }

  /**
   * The Brainlab invoice's answers and what each month's invoice carried
   * (brainlab:month:{m}, brainlab:invoiced:{m}) — one MGET for the months.
   */
  const readBrainlab = deps.readBrainlab || (async months => {
    const real = months.filter(m => m !== 'undated')
    if (!real.length) return {}
    const raws = await redis('mget', ...real.flatMap(m => [`brainlab:month:${m}`, `brainlab:invoiced:${m}`])) || []
    return Object.fromEntries(real.map((m, i) => [m, { decisions: parse(raws[2 * i]) || {}, invoiced: parse(raws[2 * i + 1])?.cases || [] }]))
  })

  /** Rows for some months, each with the calendar, the scans and Brainlab laid on. */
  async function rowsFor(months, { calendar = true, buckets, brainlab: given } = {}) {
    const held = buckets || await readMonths(months)
    const scans = await readScans().catch(() => ({ usage: [], resupplies: [], failed: true }))
    const brainlab = given || (calendar ? await readBrainlab(months).catch(() => ({})) : {})
    const calendarError = []
    const rows = []
    for (const m of months) {
      let bookings = []
      if (calendar && m !== 'undated') {
        try { bookings = bookingsFromEvents(await readCalendar(m)) } catch (err) { calendarError.push(err.message) }
      }
      for (const row of mergeCalendar(held[m]?.cases || [], bookings, { today: today() })) {
        const at = monthOf(row.date)
        rows.push(withBrainlab(withScans(row, scans.usage, scans.resupplies), brainlab[at] || {}))
      }
    }
    return { rows: sortCases(rows), calendarError: calendarError[0] || '', scansFailed: Boolean(scans.failed) }
  }

  return {
    /** One month as a viewer may see it. */
    async listMonth(month, { isAdmin }) {
      if (!isMonth(month)) throw Object.assign(new Error('A month is YYYY-MM'), { status: 400 })
      // One MGET: the month, the meta, and the Brainlab invoice's answers and invoice for the month.
      const raws = await redis('mget', MONTH(month), META, `brainlab:month:${month}`, `brainlab:invoiced:${month}`) || []
      const bucket = parse(raws[0]) || { version: 0, cases: [] }
      const meta = parse(raws[1]) || { months: [] }
      const brainlab = { [month]: { decisions: parse(raws[2]) || {}, invoiced: parse(raws[3])?.cases || [] } }
      const { rows, calendarError, scansFailed } = await rowsFor([month], { buckets: { [month]: bucket }, brainlab })
      return {
        month, today: today(), version: bucket.version || 0,
        rows: rows.map(r => forViewer(r, isAdmin)),
        imported: Boolean(meta.importedAt), importedAt: meta.importedAt || '', importedBy: meta.importedBy || '',
        months: meta.months || [], calendarError, scansFailed
      }
    },

    /** Every month held (and the calendar for the last few), for the two summary views and the download. */
    async everything({ calendarMonths = 3 } = {}) {
      const meta = await readMeta()
      const now = today().slice(0, 7)
      const recent = Array.from({ length: calendarMonths }, (_, i) => stepMonth(now, -i))
      const months = [...new Set([...(meta.months || []), ...recent])].sort()
      const buckets = await readMonths(months)
      const withCal = new Set(recent)
      const rows = []
      const errors = []
      for (const m of months) {
        const part = await rowsFor([m], { calendar: withCal.has(m), buckets: { [m]: buckets[m] } })
        rows.push(...part.rows)
        if (part.calendarError) errors.push(part.calendarError)
      }
      return { rows, today: today(), calendarError: errors[0] || '' }
    },

    async backorders({ isAdmin }) {
      const { rows, today: t } = await this.everything()
      return { today: t, items: backOrders(rows).map(b => ({ ...b, row: forViewer(b.row, isAdmin) })) }
    },

    /** Every resupply still owed (Brent, 15 Dec 2026): Toni's Resup Outstanding tabs. */
    async owed({ isAdmin }) {
      const { rows, today: t } = await this.everything()
      return { today: t, items: resupplyOwed(recentRows(rows, t), { today: t }).map(b => ({ ...b, row: forViewer(b.row, isAdmin) })) }
    },

    /**
     * The Admin hub's numbers in one read (Brent, 15 Dec 2026): resupply owed
     * and overdue, back orders, commission owing and overdue, Brainlab to
     * answer, and how many of this month's and last month's cases are
     * complete. Counts only.
     */
    async hub({ isAdmin }) {
      const { rows, today: t, calendarError } = await this.everything()
      const owed = resupplyOwed(recentRows(rows, t), { today: t })
      const owing = isAdmin ? commissionsOwing(rows, { today: t }) : []
      const monthOfCases = m => {
        const list = rows.filter(r => r.date && r.date.slice(0, 7) === m && r.date <= t && !r.calendar?.cancelled)
        return { month: m, cases: list.length, complete: list.filter(r => isComplete(r, { today: t })).length }
      }
      const now = t.slice(0, 7)
      return {
        today: t, calendarError,
        resupply: { owed: owed.length, overdue: owed.filter(o => o.overdue).length, backorders: owed.filter(o => o.state === 'backorder' || o.state === 'partial').length },
        commissions: isAdmin ? { owing: owing.length, overdue: owing.filter(o => o.status === 'overdue').length, expect: owing.filter(o => o.status === 'expect').length } : null,
        brainlab: isAdmin ? { toAnswer: rows.filter(r => r.brainlab?.state === 'ask' && r.date && r.date <= t).length } : null,
        months: [monthOfCases(now), monthOfCases(stepMonth(now, -1)), monthOfCases(stepMonth(now, -2))]
      }
    },

    async owing() {
      const { rows, today: t } = await this.everything()
      const leftOut = []
      const items = commissionsOwing(rows, { today: t, leftOut })
      return { today: t, items, leftOut }
    },

    /**
     * A distributor's sales report against every case still owed a bill
     * (admins). Read-only: the report is not stored.
     */
    async salesReport({ buffer, lines: given }) {
      const lines = given || (await (deps.readSales || readSalesWorkbook)(buffer)).lines
      const fam = reportFamily(lines)
      const [{ rows, today: t }, scans, book, register] = await Promise.all([
        this.everything({ calendarMonths: 5 }),
        readScans().catch(() => ({ usage: [] })),
        (deps.priceBook || (() => loadPriceBook()))().catch(() => null),
        fam ? redis('get', BILLED(fam)).then(parse).catch(() => null) : null
      ])
      const out = reconcile({ lines, rows, usage: scans.usage || [], today: t, book, register })
      // Every invoice this report matched is remembered, so next month's report
      // is checked against it (a repeat, or a case already paid). Keyed by
      // invoice number: checking the same report twice changes nothing.
      if (fam && Object.keys(out.registerUpdate || {}).length) {
        const invoices = { ...(register?.invoices || {}), ...out.registerUpdate }
        const cutoff = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10)
        for (const [no, e] of Object.entries(invoices)) if (e?.date && e.date < cutoff) delete invoices[no]
        await setBody(BILLED(fam), JSON.stringify({ invoices, at: new Date().toISOString() })).catch(() => {})
      }
      delete out.registerUpdate
      return out
    },

    /**
     * Fill a distributor's "Comms INVOICED in month" cell on the cases a
     * report paid — only cells still blank, one lock per month.
     */
    async markInvoiced({ picks = [], value, by }) {
      const words = String(value || '').trim().slice(0, 40)
      if (!words) throw Object.assign(new Error('Which month?'), { status: 400 })
      const at = new Date().toISOString()
      const byMonth = new Map()
      for (const p of picks.slice(0, 400)) {
        if (!isMonth(p?.month) || !p?.id || !COMMS_FIELDS.has(p.field)) continue
        if (!byMonth.has(p.month)) byMonth.set(p.month, [])
        byMonth.get(p.month).push(p)
      }
      let marked = 0; let skipped = 0
      const months = new Set()
      for (const [m, list] of byMonth) {
        await lock(m)
        try {
          const bucket = parse(await redis('get', MONTH(m))) || { version: 0, cases: [] }
          let changed = false
          for (const p of list) {
            let idx = bucket.cases.findIndex(c => c.id === p.id)
            if (idx < 0 && String(p.id).startsWith('cal-')) {
              const eventId = String(p.id).slice(4)
              idx = bucket.cases.findIndex(c => c.eventId === eventId)
              if (idx < 0 && p.seed && String(p.seed.eventId || '') === eventId) {
                bucket.cases.push(caseFromBooking(p.seed, { id: newId(), at, by }))
                idx = bucket.cases.length - 1
              }
            }
            if (idx < 0) { skipped++; continue }
            const out = applyEdit(bucket.cases[idx], { field: p.field, value: words, expect: '', by, at })
            if (out.conflict || out.error || out.unchanged) { skipped++; continue }
            bucket.cases[idx] = out.row
            marked++; changed = true
          }
          if (changed) {
            bucket.version = (bucket.version || 0) + 1
            await writeMonth(m, bucket)
            months.add(m)
          }
        } finally { await unlock(m) }
      }
      if (months.size) {
        const meta = await readMeta()
        const missing = [...months].filter(m => !(meta.months || []).includes(m))
        if (missing.length) await setBody(META, JSON.stringify({ ...meta, months: [...(meta.months || []), ...missing].sort() }))
      }
      return { marked, skipped }
    },

    async exportFile({ isAdmin }) {
      const { rows } = await this.everything()
      return trackerWorkbook(rows, { isAdmin })
    },

    /**
     * One field of one case. `expect` is the value the person saw; a case
     * from the calendar nobody had saved yet comes with its `seed` (the
     * booking's own fields) and is stored on its first change.
     */
    async saveField({ month, id, field, value, expect, seed, by, isAdmin }) {
      if (!isMonth(month)) throw Object.assign(new Error('A month is YYYY-MM'), { status: 400 })
      if (isAdminField(field) && !isAdmin) throw Object.assign(new Error('Only an admin can change that'), { status: 403 })
      const at = new Date().toISOString()
      await lock(month)
      try {
        const bucket = parse(await redis('get', MONTH(month))) || { version: 0, cases: [] }
        let idx = bucket.cases.findIndex(c => c.id === id)
        if (idx < 0 && String(id).startsWith('cal-')) {
          const eventId = String(id).slice(4)
          idx = bucket.cases.findIndex(c => c.eventId === eventId)
          if (idx < 0) {
            if (!seed || String(seed.eventId || '') !== eventId) throw Object.assign(new Error('That case is no longer there'), { status: 404 })
            bucket.cases.push(caseFromBooking(seed, { id: newId(), at, by }))
            idx = bucket.cases.length - 1
          }
        }
        if (idx < 0) throw Object.assign(new Error('That case is no longer there'), { status: 404 })
        const out = applyEdit(bucket.cases[idx], { field, value, expect, by, at })
        if (out.error) throw Object.assign(new Error(out.error), { status: 400 })
        if (out.conflict) return { conflict: true, current: out.current }
        if (out.unchanged) return { row: forViewer(out.row, isAdmin), month }
        let target = month
        if (field === 'date' && monthOf(out.row.date) !== month) target = monthOf(out.row.date)
        if (target === month) {
          bucket.cases[idx] = out.row
          bucket.version = (bucket.version || 0) + 1
          await writeMonth(month, bucket)
        } else {
          // Moved to another month: both held while it goes.
          await lock(target)
          try {
            const other = parse(await redis('get', MONTH(target))) || { version: 0, cases: [] }
            other.cases.push(out.row)
            other.version = (other.version || 0) + 1
            bucket.cases.splice(idx, 1)
            bucket.version = (bucket.version || 0) + 1
            await writeMonth(target, other)
            await writeMonth(month, bucket)
            const meta = await readMeta()
            if (!(meta.months || []).includes(target)) await setBody(META, JSON.stringify({ ...meta, months: [...(meta.months || []), target].sort() }))
          } finally { await unlock(target) }
        }
        return { row: forViewer(out.row, isAdmin), month: target }
      } finally { await unlock(month) }
    },

    /**
     * An answer for the Brainlab invoice, given on the case (admins): the same
     * store Admin → Brainlab invoice writes, so the two never disagree.
     */
    async brainlabAnswer({ date, eventId, change, by }) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw Object.assign(new Error('Which case?'), { status: 400 })
      const clean = {}
      if ('attended' in (change || {})) clean.attended = change.attended === null ? null : Boolean(change.attended)
      if ('kind' in (change || {})) clean.kind = change.kind
      if (!Object.keys(clean).length) throw Object.assign(new Error('Nothing to answer'), { status: 400 })
      const decide = deps.brainlabDecide || brainlabDecide
      const all = await decide(String(date).slice(0, 7), String(eventId || ''), clean, by)
      return { answered: all[eventId] || {} }
    },

    /** Rows from a workbook into the months. Safe to run again: see mergeImport. */
    async importRows(header, rows, { by }) {
      const now = new Date().toISOString()
      const parsed = parseBookingRows(header, rows, { now, by })
      const byMonth = new Map()
      for (const c of parsed.cases) {
        const m = monthOf(c.date)
        if (!byMonth.has(m)) byMonth.set(m, [])
        byMonth.get(m).push(c)
      }
      const meta = await readMeta()
      const months = [...byMonth.keys()].sort()
      const known = new Set(meta.months || [])
      const existing = await readMonths(months.filter(m => known.has(m)))
      let added = 0; let updated = 0; let unchanged = 0
      const work = months.map(m => async () => {
        const already = known.has(m)
        if (already) await lock(m)
        try {
          const bucket = already ? (parse(await redis('get', MONTH(m))) || existing[m] || { version: 0, cases: [] }) : { version: 0, cases: [] }
          const merged = mergeImport(bucket.cases, byMonth.get(m), { newId, now })
          added += merged.added; updated += merged.updated; unchanged += merged.unchanged
          if (merged.added || merged.updated || !already) {
            await writeMonth(m, { version: (bucket.version || 0) + 1, cases: merged.cases })
          }
        } finally { if (already) await unlock(m) }
      })
      for (let i = 0; i < work.length; i += 8) await Promise.all(work.slice(i, i + 8).map(f => f()))
      const counts = { rows: rows.length, cases: parsed.cases.length, skipped: parsed.skipped, added, updated, unchanged }
      const next = { ...meta, months: [...new Set([...(meta.months || []), ...months])].sort(), importedAt: now, importedBy: by, counts, missingColumns: parsed.missing }
      await setBody(META, JSON.stringify(next))
      return { ...counts, months: months.length, missingColumns: parsed.missing }
    },

    async importFromDropbox({ by }) {
      const listed = await list(LEDGER_FOLDER).catch(() => null)
      const file = pickBookingsFile(listed?.entries)
      const path = file?.path || LEDGER_SOURCE
      const buffer = await download(path)
      const { header, rows } = await readBookingsWorkbook(buffer)
      const result = await this.importRows(header, rows, { by })
      return { ...result, source: file?.name || path.split('/').pop() }
    }
  }
}
