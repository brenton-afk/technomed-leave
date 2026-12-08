import { tget, tset, tdel } from './_treasuryStore.js'
import { xeroJournals, xeroGstBasis, xeroDrafts, connectionStatus, fyStart } from './_treasuryXero.js'
import {
  BAS_DEFAULTS, emptyBucket, addJournal, statementsFor, checksFor, monthAdd, lastDayOf, figuresOf, journalDay
} from '../src/treasury/bas.js'

// ─── BAS, from Xero's ledger ─────────────────────────────────────────────────
// Reads Xero's journals (read-only, GET) and folds them into one encrypted
// bucket per month — the lines themselves are never stored. The arithmetic is
// in src/treasury/bas.js.
//
//   treasury:bas:sync           where each stream is up to, the GST basis
//   treasury:bas:acc:{YYYY-MM}  accrual bucket (GST if accrual, and payroll)
//   treasury:bas:cash:{YYYY-MM} cash-basis bucket, only if GST is on cash
//   treasury:bas:settings       accounts, PAYGW frequency, instalments
//   treasury:bas:lodged         what was lodged, figure by figure
//
// A run reads at most MAX_PAGES pages per stream (100 journals each) and says
// whether there is more, so a first read of two years of ledger takes a few
// taps rather than one request that Vercel cuts off at 60 seconds.

export const MAX_PAGES = 12

export async function basSettings() {
  return { ...BAS_DEFAULTS, ...(await tget('bas:settings', {})) }
}

const emptyState = () => ({ streams: {}, months: [], basis: null, basisAt: null, since: null })

/** Two financial years back from today's. */
export function defaultSince(today) {
  const fy = fyStart(today)
  return `${Number(fy.slice(0, 4)) - 1}-07-01`
}

export async function resetBas() {
  const state = await tget('bas:sync', emptyState())
  for (const key of state.months || []) await tdel(`bas:${key}`)
  await tdel('bas:sync')
}

export async function syncBas({ today, fetchImpl = fetch, maxPages = MAX_PAGES, now = Date.now() } = {}) {
  const status = await connectionStatus()
  if (!status.connected) return { ok: false, problem: 'Xero is not connected.' }
  const s = await basSettings()
  const state = { ...emptyState(), ...(await tget('bas:sync', {})) }
  state.since = state.since || defaultSince(today)

  if (!state.basis || now - Date.parse(state.basisAt || 0) > 86400e3) {
    try { state.basis = await xeroGstBasis(fetchImpl); state.basisAt = new Date(now).toISOString() } catch { state.basis = state.basis || 'accrual' }
  }
  const basis = s.basis === 'auto' ? state.basis : s.basis
  const streams = basis === 'cash' ? ['acc', 'cash'] : ['acc']

  const buckets = new Map()
  const bucketFor = async key => {
    if (!buckets.has(key)) buckets.set(key, (await tget(`bas:${key}`)) || emptyBucket())
    return buckets.get(key)
  }

  let more = false
  let read = 0
  let problem = null
  for (const stream of streams) {
    const st = state.streams[stream] || { offset: 0 }
    try {
      for (let page = 0; page < maxPages; page++) {
        const list = await xeroJournals({ offset: st.offset, paymentsOnly: stream === 'cash', since: state.since }, fetchImpl)
        for (const j of list) {
          const d = journalDay(j.JournalDate)
          if (d) addJournal(await bucketFor(`${stream}:${d.slice(0, 7)}`), j, s)
          st.offset = Math.max(st.offset, Number(j.JournalNumber) || 0)
        }
        read += list.length
        if (list.length < 100) { st.done = true; break }
        if (page === maxPages - 1) { more = true; st.done = false }
      }
    } catch (err) {
      more = true
      problem = err.status === 401 || err.status === 403
        ? 'Xero refused the ledger. Reconnect Xero in Treasury settings so it can grant journal access.'
        : err.status === 429 ? 'Xero asked us to slow down. Try again in a minute.' : 'Xero did not answer. Try again shortly.'
    }
    st.at = new Date(now).toISOString()
    state.streams[stream] = st
  }

  const months = new Set(state.months)
  for (const [key, b] of buckets) { await tset(`bas:${key}`, b); months.add(key) }
  state.months = [...months].sort()
  await tset('bas:sync', state)
  return { ok: !problem, problem, more, read, basis, upToDate: !more && !problem }
}

async function loadMonths(stream, months) {
  const out = {}
  for (const m of months) {
    const b = await tget(`bas:${stream}:${m}`)
    if (b) out[m] = b
  }
  return out
}

/**
 * Everything the BAS screen shows for one quarter. A month the sync has never
 * reached is absent rather than zero, so the statement says it is incomplete
 * instead of showing a confident nil.
 */
export async function readBas({ quarter, today, fetchImpl = fetch }) {
  const [s, state, lodged] = await Promise.all([basSettings(), tget('bas:sync', emptyState()), tget('bas:lodged', [])])
  const basis = s.basis === 'auto' ? (state.basis || 'accrual') : s.basis
  const months = [0, 1, 2].map(i => monthAdd(quarter, i))
  const acc = await loadMonths('acc', months)
  const gst = basis === 'cash' ? await loadMonths('cash', months) : acc

  // A month counts as read once the sync has gone past it: its bucket exists,
  // or the stream has finished and simply found nothing dated in it.
  const reached = stream => state.streams?.[stream]?.done && state.streams[stream].at
  for (const [stream, into] of [['acc', acc], ['cash', gst]]) {
    if (stream === 'cash' && basis !== 'cash') continue
    if (!reached(stream)) continue
    for (const m of months) if (!into[m] && lastDayOf(m) < state.streams[stream].at.slice(0, 10) && m >= state.since?.slice(0, 7)) into[m] = emptyBucket()
  }

  const statements = statementsFor({ quarter, gst, acc, settings: s })
  let drafts = null
  try {
    if ((await connectionStatus()).connected) drafts = await xeroDrafts(`${quarter}-01`, lastDayOf(months[2]), fetchImpl)
  } catch { drafts = null }
  const checks = checksFor({ quarter, gst, acc, settings: s, statements, drafts, lodged, basis })
  return {
    quarter, today, basis, settings: s, statements, checks,
    lodged: lodged.filter(l => statements.some(st => st.id === l.id)),
    sync: {
      since: state.since, basis: state.basis,
      streams: Object.fromEntries(Object.entries(state.streams || {}).map(([k, v]) => [k, { at: v.at, done: Boolean(v.done) }]))
    }
  }
}

/**
 * Records a statement as lodged with the figures it has now — worked out
 * again here, never taken from the phone — and, if asked, puts the payment
 * on the Treasury ATO schedule.
 */
export async function markLodged({ quarter, id, reference, schedule, today, fetchImpl = fetch }) {
  const view = await readBas({ quarter, today, fetchImpl })
  const st = view.statements.find(x => x.id === id)
  if (!st) return null
  const entry = { id, title: st.title, lodgedAt: new Date().toISOString(), reference: String(reference || '').slice(0, 60), figures: figuresOf(st), total: st.total, due: st.due }
  const list = (await tget('bas:lodged', [])).filter(l => l.id !== id)
  list.push(entry)
  await tset('bas:lodged', list)
  if (schedule && st.total > 0) {
    const ato = await tget('ato', [])
    const atoId = `bas-${id}`
    const item = { id: atoId, due: st.due, amount: st.total, label: st.title, status: 'due' }
    const i = ato.findIndex(a => a.id === atoId)
    if (i >= 0) ato[i] = { ...ato[i], ...item, status: ato[i].status }; else ato.push(item)
    await tset('ato', ato)
  }
  return entry
}

export async function unmarkLodged(id) {
  const list = (await tget('bas:lodged', [])).filter(l => l.id !== id)
  await tset('bas:lodged', list)
}

const ACCOUNT = /^[A-Za-z0-9-]{1,12}$/

/** Validates and saves settings. Returns null if something was not acceptable. */
export async function saveBasSettings(input = {}, quarter) {
  const s = await basSettings()
  const next = { ...s, instalments: { ...(s.instalments || {}) } }
  if (['auto', 'accrual', 'cash'].includes(input.basis)) next.basis = input.basis
  if (typeof input.paygwMonthly === 'boolean') next.paygwMonthly = input.paygwMonthly
  for (const k of ['gstAccount', 'paygwAccount', 'superPayableAccount', 'wagesPayableAccount']) {
    if (input[k] != null) { if (!ACCOUNT.test(String(input[k]))) return null; next[k] = String(input[k]) }
  }
  for (const k of ['wagesAccounts', 'noGstAccounts']) {
    if (input[k] != null) {
      const list = (Array.isArray(input[k]) ? input[k] : String(input[k]).split(/[\s,]+/)).map(String).filter(Boolean)
      if (list.length > 40 || !list.every(c => ACCOUNT.test(c))) return null
      next[k] = list
    }
  }
  if (input.instalment && /^\d{4}-(01|04|07|10)$/.test(quarter || '')) {
    const i = input.instalment
    const method = ['amount', 'rate', 'none'].includes(i.method) ? i.method : 'amount'
    const amount = i.amount === '' || i.amount == null ? null : Number(i.amount)
    const rate = i.rate === '' || i.rate == null ? null : Number(i.rate)
    if ((amount != null && !(Number.isFinite(amount) && amount >= 0 && amount < 1e9)) || (rate != null && !(Number.isFinite(rate) && rate >= 0 && rate <= 100))) return null
    next.instalments[quarter] = method === 'none' ? { method, amount: 0 } : { method, amount, rate }
  }
  const accountsChanged = ['gstAccount', 'paygwAccount', 'superPayableAccount', 'wagesPayableAccount', 'wagesAccounts', 'noGstAccounts', 'basis']
    .some(k => JSON.stringify(next[k]) !== JSON.stringify(s[k]))
  await tset('bas:settings', next)
  return { settings: next, needsResync: accountsChanged }
}
