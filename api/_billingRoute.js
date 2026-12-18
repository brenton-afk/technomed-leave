// ─── Case billing route (Brent, 10 Dec 2026) ─────────────────────────────────
// api/guides.js?billing= — access | month (&month=YYYY-MM) | case (&id=).
// Every usage line priced from the distributor price lists (src/billing/model.js).
// Prices are commercially confidential: only an admin `mayUseDraft` lets in
// (Brent, for now) — everyone else gets the same plain 404 as a missing route,
// even with DRAFT_OPEN on. isAdmin is read from staffConfig.js every request.
//
// Redis: one bulk read of the usage records (LRANGE + MGETs), the price book
// (memoised ten minutes by loadPriceBook) and the commission rules (one GET).
// A month's answer is kept a minute in this instance.

import { STAFF } from '../src/staffConfig.js'
import { mayUseDraft } from '../src/draftAccess.js'
import { isOfficeAdmin } from '../src/officeAccess.js'
import { DEFAULT_RULES } from '../src/commissions/rules.js'
import { monthBilling, priceCase } from '../src/billing/model.js'
import { forecastBilling, plusDays } from '../src/billing/forecast.js'
import { todayStr } from '../src/clinicalPlan/week.js'
import { redis, getUsageRecordsBulk, getUsageRecord } from './_redis.js'
import { loadPriceBook } from './_priceStore.js'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const KEEP_MS = 60 * 1000

async function loadRules() {
  try {
    const raw = await redis('get', 'commission:rules')
    const rules = raw ? JSON.parse(raw) : null
    return Array.isArray(rules?.rows) ? rules.rows : DEFAULT_RULES.rows
  } catch { return DEFAULT_RULES.rows }
}

export const defaultDeps = {
  loadRecords: () => getUsageRecordsBulk(600),
  loadRecord: id => getUsageRecord(id),
  loadBook: () => loadPriceBook(),
  loadRules,
  loadCases: async (from, to) => (await import('./_brainlabMonth.js')).casesBetween(from, to),
  memo: new Map(),
  now: () => Date.now()
}

/** May this person see case billing? An admin in the draft group. */
export function mayUseBilling(email) {
  const staff = STAFF.find(s => s.email === String(email || '').trim().toLowerCase())
  // Office admins too (Toni, 15 Dec 2026: "case billing").
  return Boolean((staff?.isAdmin && mayUseDraft(staff.email)) || (staff && isOfficeAdmin(staff.email)))
}

export async function handleBilling(req, res, session, deps = defaultDeps) {
  if (!mayUseBilling(session?.email)) return res.status(404).json({ error: 'Not found' })
  res.setHeader('Cache-Control', 'no-store')
  const what = String(req.query.billing)
  try {
    if (what === 'access') return res.status(200).json({ ok: true })
    if (what === 'month') {
      const month = String(req.query.month || '')
      if (!MONTH.test(month)) return res.status(400).json({ error: 'Give a month as YYYY-MM' })
      const kept = deps.memo?.get(month)
      if (kept && deps.now() - kept.at < KEEP_MS && !req.query.fresh) return res.status(200).json(kept.answer)
      const [records, book, rows] = await Promise.all([deps.loadRecords(), deps.loadBook(), deps.loadRules()])
      const answer = { ...monthBilling(records, book, { month, rows }), noPriceBook: !book }
      deps.memo?.set(month, { at: deps.now(), answer })
      return res.status(200).json(answer)
    }
    if (what === 'case') {
      const id = String(req.query.id || '')
      if (!id) return res.status(400).json({ error: 'Which case?' })
      const [record, book, rows] = await Promise.all([deps.loadRecord(id), deps.loadBook(), deps.loadRules()])
      if (!record || record.removed) return res.status(404).json({ error: 'That usage is not in the portal' })
      return res.status(200).json({ case: priceCase(record, book, { rows }), noPriceBook: !book })
    }
    // The forecast (Brent, 18 Dec 2026): bookings still to come, or done and
    // not yet billed, priced from their usage or from similar cases.
    if (what === 'forecast') {
      const today = todayStr()
      const DAY = /^\d{4}-\d{2}-\d{2}$/
      const from = DAY.test(String(req.query.from || '')) ? String(req.query.from) : `${today.slice(0, 7)}-01`
      const to = DAY.test(String(req.query.to || '')) ? String(req.query.to) : plusDays(today, 13)
      if (from > to || (Date.parse(to) - Date.parse(from)) / 864e5 > 120) return res.status(400).json({ error: 'Pick up to four months' })
      const memoKey = `forecast:${from}:${to}`
      const kept = deps.memo?.get(memoKey)
      if (kept && deps.now() - kept.at < KEEP_MS && !req.query.fresh) return res.status(200).json(kept.answer)
      const [cases, records, book, rows] = await Promise.all([deps.loadCases(from, to), deps.loadRecords(), deps.loadBook(), deps.loadRules()])
      const answer = { ...forecastBilling(cases, records, book, { rows, today, from, to }), noPriceBook: !book }
      deps.memo?.set(memoKey, { at: deps.now(), answer })
      return res.status(200).json(answer)
    }
    return res.status(400).json({ error: 'Unknown billing action' })
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Case billing could not be worked out' })
  }
}
