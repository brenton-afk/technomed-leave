// ─── Case tracker: the rules (Brent, 10 Dec 2026) ─────────────────────────────
// A live replacement for Toni's booking spreadsheet
// (/Admin/Bookings/Spine_Booking_Doc_Reconciliation.xlsx, sheet "Bookings").
// Pure: shared by api/_ledger.js (the store) and the Case tracker screens.
//
// A case is `{ id, date, f: {field: text}, eventId?, source, importKey?,
// edited?: {field: {at, by}}, history?: [{at, by, field, from, to}] }` —
// `f` holds exactly the sheet's columns, as typed. What the portal already
// knows (the booking, the usage scan, the resupply scan) is worked out on
// every read into `auto` and never written into `f` by itself.

import { normaliseSurgeon, surnameFromField, readBooking, isCancelled, normaliseEvent, detectHospital, stripIdentifiers } from '../clinicalPlan/parse.js'
import { colourNameFor, surgeonForColourName } from '../clinicalPlan/colours.js'
import { INVENTORY } from '../clinicalPlan/inventory.js'
import { descriptionNotes } from '../clinicalPlan/labelledFields.js'
import { sortMonth, KIND_LABEL, whoAttended } from '../clinicalPlan/brainlabBilling.js'

// ── The sheet's columns, in its order ───────────────────────────────────────
// `admin`: PO numbers, the RHH proforma / recs / quote columns, commission
// months, ALL PO's and Case billed are for admins only (Brent) — the server
// leaves them out of every answer to anyone else.
const C = (key, header, extra = {}) => ({ key, header, ...extra })
export const COLUMNS = [
  C('date', 'Procedure Date'),
  C('patient', 'Patient'),
  C('procedure', 'Procedure Description'),
  C('system', 'System'),
  C('supply', 'Loan / Consignment'),
  C('hospital', 'Hospital'),
  C('surgeon', 'Surgeon'),
  C('funding', 'Funding'),
  C('allPos', "ALL PO's Accounted For", { admin: true }),
  C('signusPo', 'Signus PO', { admin: true, dist: 'signus', role: 'po' }),
  C('signusProforma', 'RHH - Signus Proforma Invoice sent', { admin: true, dist: 'signus', role: 'proforma' }),
  C('signusRecs', 'RHH -Recs sent to Supply for Signus PO', { admin: true, dist: 'signus', role: 'recs' }),
  C('signusResupply', 'Signus Implant Resupply', { dist: 'signus', role: 'resupply' }),
  C('signusComms', 'Signus Comms INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'signus', role: 'comms', from: '2025-10-01' }),
  C('devicePo', 'Device Implant PO', { admin: true, dist: 'device', role: 'po' }),
  C('deviceResupply', 'Device Implant Resupply', { dist: 'device', role: 'resupply' }),
  C('deviceComms', 'DT Comms INVOICED in month: (from Dec 25 onwards)', { admin: true, dist: 'device', role: 'comms', from: '2025-12-01' }),
  C('e4Po', 'E4 PO', { admin: true, dist: 'e4', role: 'po' }),
  C('e4Resupply', 'E4 (Reform / Dakota / BMD)  Implant Resupply', { dist: 'e4', role: 'resupply' }),
  C('e4Comms', 'E4 Comms INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'e4', role: 'comms', from: '2025-10-01' }),
  C('newclipResupply', 'NewClip Implant Resupply', { dist: 'newclip', role: 'resupply' }),
  C('newclipComms', 'NewClip Comms INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'newclip', role: 'comms', from: '2025-10-01' }),
  C('lhcPo', 'Life Health Care -PO', { admin: true, dist: 'lhc', role: 'po' }),
  C('lhcResupply', 'Life Health Care-(Scarlet) Implant Resupply', { dist: 'lhc', role: 'resupply' }),
  C('orthotechPo', 'Orthotech PO', { admin: true, dist: 'orthotech', role: 'po' }),
  C('orthotechResupply', 'Orthotech (ESP) Resupply', { dist: 'orthotech', role: 'resupply' }),
  C('globusPo', 'Nuvasive PO (Currently LOAN - not expecting resupply)', { admin: true, dist: 'globus', role: 'po' }),
  C('nuvasiveComms', 'Nuvasive Comms INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'globus', role: 'comms2' }),
  C('globusComms', 'Globus Comms INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'globus', role: 'comms', from: '2025-10-01' }),
  C('boostPo', 'Device Boost PO', { admin: true, dist: 'boost', role: 'po' }),
  C('boostQuote', 'RHH - Device Quote sent to RHH', { admin: true, dist: 'boost', role: 'quote' }),
  C('boostRecs', 'RHH -Recs sent to Supply for (LOANED) Device PO', { admin: true, dist: 'boost', role: 'recs' }),
  C('boostResupply', 'Boost UF Resupply Date', { dist: 'boost', role: 'resupply' }),
  C('boostComms', 'BOOST (DT) Comms INVOICED in month: (from Dec 25 onwards)', { admin: true, dist: 'boost', role: 'comms', from: '2025-12-01' }),
  C('allResupplied', 'ALL Implants Resupplied '),
  C('dtbvComms', 'CBM/DTBV INVOICED in month: (from Oct 25 onwards)', { admin: true, dist: 'dtbv', role: 'comms', from: '2025-10-01' }),
  C('ktComms', 'KT implants INVOICED in month: (from OCT 25 onwards)', { admin: true, dist: 'kt', role: 'comms', from: '2025-10-01' }),
  C('billed', 'Case Billed - ie included on relevant sales report', { admin: true }),
  C('notes', 'Notes')
]
export const COLUMN = Object.fromEntries(COLUMNS.map(c => [c.key, c]))
// Not in the sheet: when a back order was last chased, one per distributor.
export const CHASED = key => `${key}Chased`
export const ADMIN_FIELDS = new Set(COLUMNS.filter(c => c.admin).map(c => c.key))
export const isAdminField = field => ADMIN_FIELDS.has(field)

// ── Distributors ────────────────────────────────────────────────────────────
// The systems each one carries come from the inventory (inventory.js), plus
// the words the spreadsheet itself has used over the years.
const inventoryWords = dist => INVENTORY.filter(i => i.distributor === dist)
  .flatMap(i => [i.system, ...(i.aka || [])])
  .map(w => w.toLowerCase().replace(/[^a-z0-9]+/g, '\\W*'))
const wordsPattern = (dist, extra) => new RegExp(`\\b(?:${[...inventoryWords(dist), ...extra].join('|')})\\b`, 'i')

export const DISTS = [
  { key: 'signus', name: 'Signus', pattern: wordsPattern('signus', ['signus', 'tasmin', 'poseidon', 'cercess', 'introx', 'cement']), usage: ['signus'] },
  { key: 'device', name: 'Device', pattern: wordsPattern('device', ['seaspine', 'sea\\W*spine', 'icotec', 'reef']), usage: ['device'] },
  { key: 'e4', name: 'E4', pattern: wordsPattern('e4', ['e4', 'bmd', 'catenary', 'reform', 'poct', 'global\\W*(?:alif|plif|cage)']), usage: ['e4'] },
  { key: 'kt', name: 'KT', pattern: wordsPattern('kt', ['kt', 'lone\\W*star', 'orthofix', 'firebird', 'forza', 'blackstone', 'pillar']), usage: ['kt'] },
  { key: 'globus', name: 'Globus', pattern: wordsPattern('globus', ['nuvasive', 'globus', 'x\\W*core', 're\\W*line', 'acp']), usage: ['globus'] },
  { key: 'boost', name: 'Boost', pattern: /\bboost\b/i, usage: ['device_boost'] },
  { key: 'dtbv', name: 'DTBV', pattern: /\b(?:cbm|dtbv|dbm)\b/i, usage: ['dtbv'] },
  { key: 'newclip', name: 'NewClip', pattern: /\bnew\s*clip\b/i, usage: [] },
  { key: 'lhc', name: 'Life Healthcare', pattern: /\b(?:scarlett?|life\s*health\s*care|lhc)\b/i, usage: [] },
  { key: 'orthotech', name: 'Orthotech', pattern: /\b(?:esp|orthotech)\b/i, usage: [] }
]
export const DIST = Object.fromEntries(DISTS.map(d => [d.key, d]))
export const fieldsOf = dist => COLUMNS.filter(c => c.dist === dist)
export const fieldFor = (dist, role) => COLUMNS.find(c => c.dist === dist && c.role === role)?.key || null
/** A usage record's distributor key (api/_distributors.js) → ours. */
export function ledgerDistFor(usageKey) {
  return DISTS.find(d => d.usage.includes(usageKey))?.key || null
}

// ── Cells ───────────────────────────────────────────────────────────────────
/** Text as typed, with non-breaking spaces and runs of spaces tidied. */
export function clean(value) {
  if (value == null) return ''
  return String(value).replace(/[   ]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}
// "NA", "NA - LOAN", "na loan set", "Loan no resupply": nothing comes back.
const NA = /^(?:n\s*\/\s*a|na)\b|^(?:nil|none|-+|\/|no usage|not required|not needed|loan(?:\s*-?\s*no resupply)?)$/i
export const isNA = v => NA.test(clean(v))
const YES = /^(?:yes|y|complete|completed|done|all)\b/i

/** "6.11.26", "6/11/2026" → "2026-11-06"; the last date in the text. Pure. */
export function datesIn(textValue) {
  const out = []
  for (const m of clean(textValue).matchAll(/(\d{1,2})\s*[./]+\s*(\d{1,2})\s*[./]+\s*(\d{2,4})/g)) {
    const d = Number(m[1]); const mo = Number(m[2]); let y = Number(m[3])
    if (y < 100) y += 2000
    if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2000 || y > 2100) continue
    out.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  }
  return out
}
/** The team's own short form: 2026-11-06 → "6.11.26". */
export const shortDate = iso => iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(2, 4)}` : ''
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 2026-11-06 → "6 Nov". */
export const dayMonth = iso => iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}` : ''
export const monthLabel = m => /^\d{4}-\d{2}$/.test(m || '') ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : 'No date'
export const monthOf = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date.slice(0, 7) : 'undated'
export function stepMonth(m, n) {
  const y = Number(m.slice(0, 4)); const mo = Number(m.slice(5, 7)) - 1 + n
  const d = new Date(Date.UTC(y, mo, 1))
  return d.toISOString().slice(0, 7)
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

/**
 * Where a resupply stands, from the words in its cell. Blank is "nothing
 * written"; "partial 6.11.26" is partial; "partial 6.11.26, remaining
 * 27.11.26" or a bare date is done; "backorder …" is a back order.
 */
export function resupplyState(value) {
  const v = clean(value)
  if (!v) return { state: 'blank' }
  if (isNA(v)) return { state: 'na' }
  const dates = datesIn(v)
  const last = dates[dates.length - 1] || ''
  if (/back\s*-?\s*order|\bb\/?o\b/i.test(v) && !/\b(?:remaining|complete|all)\b/i.test(v)) return { state: 'backorder', date: last }
  if (/partial/i.test(v) && !/\b(?:remaining|rest|complete|final|all)\b/i.test(v)) return { state: 'partial', date: last }
  if (dates.length || YES.test(v)) return { state: 'done', date: last }
  return { state: 'noted' }
}

// ── Names ───────────────────────────────────────────────────────────────────
/** "Calvary ", "Cavlary", "CLV" → Calvary; "RHh" → RHH; else as typed. */
export function normaliseHospital(value) {
  const v = clean(value)
  if (!v) return { code: '', name: '' }
  if (/^rhh|royal\s*hobart/i.test(v)) return { code: 'RHH', name: 'RHH' }
  if (/calvary|^clv\b|lenah/i.test(v) || /^ca\w{0,2}[lv]\w*$/i.test(v.split(/[\s(]/)[0])) return { code: 'CLV', name: 'Calvary' }
  return { code: v.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim(), name: v }
}
/** "Thani ", "Nova Thani", "THani" → Thani; "Dubey/Sher" → each; unknown kept. */
export function normaliseSurgeonName(value) {
  const v = clean(value)
  if (!v) return ''
  const parts = v.split(/\s*[/&+]\s*|\s+and\s+/i).filter(Boolean)
  return parts.map(p => normaliseSurgeon(p) || normaliseSurgeon(p.toLowerCase()) || p).join(' / ')
}

/** The surname, lower case, letters only — what matching is done on. */
export function surnameKey(value) {
  const v = clean(value)
  if (!v) return ''
  const s = surnameFromField(v) || v
  return s.toLowerCase().replace(/[^a-z]/g, '')
}

/** The key a row is found again by: date, surname and hospital. */
export const baseKey = (date, patient, hospital) =>
  `${date || 'undated'}|${surnameKey(patient)}|${normaliseHospital(hospital).code}`
export const caseKey = c => baseKey(c.date, c.f?.patient, c.f?.hospital)

// ── The importer: Bookings rows → cases ─────────────────────────────────────
const headerWords = h => clean(h).toLowerCase().replace(/[^a-z0-9]+/g, '')

/** Which column of the sheet each field is in. By header text, else by place. */
export function mapColumns(header = []) {
  const seen = header.map(headerWords)
  const at = {}
  const missing = []
  COLUMNS.forEach((col, i) => {
    const want = headerWords(col.header)
    let idx = seen.indexOf(want)
    if (idx < 0) idx = seen.findIndex(h => h && (h.startsWith(want.slice(0, 18)) || want.startsWith(h.slice(0, 18))) && h.length >= 4)
    if (idx < 0 && seen.length === COLUMNS.length) idx = i
    if (idx < 0) missing.push(col.key)
    else at[col.key] = idx
  })
  return { at, missing }
}

/** A cell from the workbook: a Date, a number, or text. → "YYYY-MM-DD" or ''. */
export function cellDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  const d = datesIn(value)
  return /week/i.test(String(value || '')) ? '' : (d[0] || '')
}
const cellText = value => value instanceof Date ? shortDate(value.toISOString().slice(0, 10)) : clean(value)

/**
 * rows: arrays of cell values (Date | number | string | null), header row
 * first or given apart. → { cases, skipped: {blank, weekHeading, noPatient},
 * missing }. Each case gets `importKey` — date|surname|hospital, and #n for
 * the nth row with that key, so two real cases for one surname that day are
 * both kept and re-importing finds each again.
 */
export function parseBookingRows(header, rows, { now = '', by = '' } = {}) {
  const { at, missing } = mapColumns(header)
  const skipped = { blank: 0, weekHeading: 0, noPatient: 0 }
  const counts = new Map()
  const cases = []
  for (const row of rows || []) {
    const get = key => at[key] === undefined ? undefined : row[at[key]]
    const values = (row || []).filter(v => v != null && clean(v) !== '')
    if (!values.length) { skipped.blank++; continue }
    const patient = clean(get('patient'))
    if (!patient) {
      if (/week\s+co/i.test(String(get('date') || ''))) skipped.weekHeading++
      else skipped.noPatient++
      continue
    }
    const date = cellDate(get('date'))
    const f = {}
    for (const col of COLUMNS) {
      if (col.key === 'date') continue
      let v = cellText(get(col.key))
      if (col.key === 'hospital') v = normaliseHospital(v).name
      if (col.key === 'surgeon') v = normaliseSurgeonName(v)
      if (v) f[col.key] = v
    }
    if (!date) {
      const typed = clean(get('date'))
      if (typed) f.dateText = typed
    }
    const base = baseKey(date, patient, f.hospital)
    const n = (counts.get(base) || 0) + 1
    counts.set(base, n)
    cases.push({
      id: '',
      date,
      f,
      source: 'import',
      importKey: n > 1 ? `${base}#${n}` : base,
      ...(now ? { importedAt: now } : {}),
      ...(by ? { importedBy: by } : {})
    })
  }
  return { cases, skipped, missing }
}

/**
 * Merge an import into what the portal holds. Matched by importKey; a field
 * edited in the portal (`edited[field]`) is never overwritten; a case made
 * from the calendar with no import yet is matched by date, surname and
 * hospital. Nothing is ever duplicated or removed. Pure.
 */
export function mergeImport(existing, incoming, { newId = () => '', now = '' } = {}) {
  const out = existing.map(c => ({ ...c, f: { ...c.f } }))
  const byImport = new Map(out.filter(c => c.importKey).map(c => [c.importKey, c]))
  let added = 0; let updated = 0; let unchanged = 0
  for (const inc of incoming) {
    let c = byImport.get(inc.importKey)
    if (!c) {
      c = out.find(x => !x.importKey && caseKey(x) === inc.importKey)
      if (c) c.importKey = inc.importKey
    }
    if (!c) {
      out.push({ ...inc, id: inc.id || newId(), createdAt: now || inc.importedAt || '' })
      added++
      continue
    }
    let changed = false
    for (const col of COLUMNS) {
      if (col.key === 'date') continue
      if (c.edited?.[col.key]) continue
      const want = inc.f[col.key] || ''
      if ((c.f[col.key] || '') !== want) {
        if (want) c.f[col.key] = want
        else delete c.f[col.key]
        changed = true
      }
    }
    if (now) c.importedAt = now
    if (changed) updated++
    else unchanged++
  }
  return { cases: out, added, updated, unchanged }
}

// ── The calendar: bookings → rows ───────────────────────────────────────────
/**
 * Every case on the bookings calendar (spine, ortho, CMF, navigation — any
 * case, Brent 10 Dec 2026), read the way the week reads them. Leave, away,
 * meetings, tasks and other notes are not cases (readBooking says null).
 */
export function bookingsFromEvents(rawEvents = []) {
  const out = []
  for (const raw of rawEvents) {
    const event = normaliseEvent(raw)
    if (event.allDay || !event.start) continue
    if (/^\s*task\s*:/i.test(event.rawTitle)) continue
    const colourSurgeon = surgeonForColourName(colourNameFor(event.colorId))
    let read = null
    try { read = readBooking(event.rawTitle, event.description, { colourSurgeon, knownPatient: event.knownPatient }) } catch { read = null }
    if (!read) continue
    // The systems the case page shows (its chips come from the supplies), never
    // the title's leftover words (Brent, 20 Dec 2026: "STROCKNETTER / MICHAEL /
    // SHORELINE + Shoreline" — the title's read.system rode along). The title's
    // system is used only when the booking names no kit at all.
    const named = (read.supplies || []).map(s => s.system).filter(Boolean)
    const kit = named.length ? named : [read.system].filter(Boolean)
    const supplies = (read.supplies || []).map(s => s.supply ? `${s.system} (${s.supply})` : s.system).filter(Boolean)
    out.push({
      eventId: event.id,
      date: String(event.start).slice(0, 10),
      patient: clean(read.patient || ''),
      firstName: firstNameFrom(event.description, read.patient),
      procedure: clean(stripIdentifiers(read.operation || '')),
      system: clean([...new Set(kit)].join(' + ') || read.kit || ''),
      supply: clean(supplies.join(', ') || read.supply || ''),
      hospital: normaliseHospital(detectHospital(event.location, event.description, { caseEvent: true })).name,
      surgeon: normaliseSurgeonName(read.surgeon || ''),
      cancelled: Boolean(isCancelled(event.rawTitle, event.description)),
      selfFundingQuote: read.selfFundingQuote || '',
      selfFunding: Boolean(read.selfFunding),
      // "No usage" in Edit booking writes "No implants used" (Brent, 21 Dec 2026:
      // the tracker must say it too — it is the single source of truth).
      noImplantsUsed: Boolean(read.noImplantsUsed),
      // What the Brainlab invoice reads (api/_brainlabMonth.js), so the
      // tracker says exactly what the invoice will (13 Dec 2026).
      brainlabIn: {
        id: event.id, date: String(event.start).slice(0, 10), patient: clean(read.patient || ''),
        surgeon: read.surgeon || '', procedure: read.operation || '', hospital: read.hospital || event.location || '',
        kit: read.kit || '', notes: descriptionNotes(event.description || '').join('\n'), brainlab: read.brainlab || '',
        reps: read.reps || [], notRequired: Boolean(read.notRequired),
        cancelled: Boolean(isCancelled(event.rawTitle, event.description)),
        navigation: read.navigation || '', navigationNotUsed: Boolean(read.navigationNotUsed)
      }
    })
  }
  return out
}

const BOOKING_FIELDS = ['patient', 'procedure', 'system', 'supply', 'hospital', 'surgeon']

/**
 * The month's rows: the stored cases, each linked to its booking (by event
 * id, else date + surname + hospital, else date + surname when only one), and
 * a row for every booking with none. A stored case's blank fields show the
 * booking's values as `auto` (from: 'calendar'). Pure.
 */
/**
 * Whether a booking field on this case follows the calendar (Brent, 20 Dec
 * 2026: "the tracker must maintain sync with the portal case page"). Nobody
 * typed it in the portal (`edited`), and the case came from the calendar, or
 * is today or later — an imported past case keeps Toni's words ("Diplomat +
 * E4 BMD (Dip changed to Mariner)"), which say what happened on the day.
 */
export function followsBooking(row, field, today = '') {
  if (!BOOKING_FIELDS.includes(field) || row.edited?.[field]) return false
  return row.source === 'calendar' || row.virtual || !today || !row.date || row.date >= today
}

export function mergeCalendar(cases, bookings, { today = '' } = {}) {
  const rows = cases.map(c => ({ ...c, auto: { ...(c.auto || {}) } }))
  const taken = new Set()
  const link = (row, b) => {
    taken.add(row)
    row.eventId = row.eventId || b.eventId
    row.calendar = { eventId: b.eventId, cancelled: b.cancelled, ...(b.firstName ? { firstName: b.firstName } : {}), ...(b.noImplantsUsed ? { noImplantsUsed: true } : {}) }
    if (b.brainlabIn) row.brainlabIn = b.brainlabIn
    for (const k of BOOKING_FIELDS) {
      if (!b[k]) continue
      // A value seeded or imported earlier is not the record once the booking
      // says otherwise: the booking shows until someone types over it here.
      if (row.f[k] && row.f[k] !== b[k] && followsBooking(row, k, today)) {
        row.f = { ...row.f }
        delete row.f[k]
      }
      if (!row.f[k]) row.auto[k] = { value: b[k], from: 'calendar' }
    }
    if (!row.f.funding && (b.selfFundingQuote || b.selfFunding)) {
      row.auto.funding = { value: b.selfFundingQuote ? `Self funding (${b.selfFundingQuote})` : 'Self funding', from: 'calendar' }
    }
  }
  const virtual = []
  for (const b of bookings) {
    let row = rows.find(r => !taken.has(r) && r.eventId && r.eventId === b.eventId)
    if (!row) row = rows.find(r => !taken.has(r) && !r.eventId && r.date === b.date && caseKey(r) === baseKey(b.date, b.patient, b.hospital))
    if (!row && surnameKey(b.patient)) {
      const same = rows.filter(r => !taken.has(r) && !r.eventId && r.date === b.date && surnameKey(r.f.patient) === surnameKey(b.patient))
      if (same.length === 1) row = same[0]
    }
    if (row) { link(row, b); continue }
    const v = { id: `cal-${b.eventId}`, virtual: true, date: b.date, f: {}, auto: {}, source: 'calendar', eventId: b.eventId }
    link(v, b)
    virtual.push(v)
  }
  return sortCases([...rows, ...virtual])
}

export function sortCases(rows) {
  return rows.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')
    || (shown(a, 'hospital')).localeCompare(shown(b, 'hospital'))
    || (shown(a, 'surgeon')).localeCompare(shown(b, 'surgeon'))
    || (shown(a, 'patient')).localeCompare(shown(b, 'patient')))
}

// ── The same surname twice in a week (Toni, 21 Dec 2026) ─────────────────────
// "Where there are two or more cases during the same week with the same
// surname, can the portal also please include the patient's first name. This
// helps for both billing and resupply tracking purposes." Brent, same day:
// "Just display the first name, don't give the option to add it." The first
// name is read off the booking — a "Patient: Sam Example" line in its notes,
// as the team writes it — and shown only where the surname repeats that week.

/** The given name a booking's notes write beside the surname, or ''. Pure. */
export function firstNameFrom(description, surname) {
  const key = surnameKey(surname)
  if (!key) return ''
  const lines = String(description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').split(/\n/)
  for (const line of lines) {
    const m = line.match(/^\s*(?:patient|pt)\s*[:\-]\s*(.+)$/i)
    if (!m) continue
    const value = m[1].replace(/\(.*?\)/g, ' ').replace(/\b(?:UR|MRN)\b.*$/i, '').trim()
    let given = ''
    const comma = value.match(/^([^,]+),\s*(.+)$/)
    if (comma && surnameKey(comma[1]) === key) given = comma[2]
    else {
      const words = value.split(/\s+/).filter(Boolean)
      const at = words.findIndex(w => w.toLowerCase().replace(/[^a-z]/g, '') === key)
      if (at > 0) given = words.slice(0, at).join(' ')
      else if (at === 0 && words.length > 1) given = words.slice(1).join(' ')
    }
    given = given.split(/\s+/).filter(w => /^[A-Za-z][A-Za-z'\-]*$/.test(w)).slice(0, 2).join(' ')
    if (given && !/^(mr|mrs|ms|miss|dr)$/i.test(given)) {
      return given.toLowerCase().replace(/(^|[\s'\-])[a-z]/g, c => c.toUpperCase())
    }
  }
  return ''
}

/** Ids of live cases sharing a surname with another live case that Monday-to-Sunday week. Pure. */
export function sameSurnameInWeek(rows) {
  const groups = new Map()
  for (const r of rows || []) {
    if (!r?.date || r.calendar?.cancelled) continue
    const key = surnameKey(shown(r, 'patient'))
    if (!key) continue
    const k = `${weekMonday(r.date)}|${key}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r.id)
  }
  return new Set([...groups.values()].filter(ids => ids.length > 1).flat())
}

/** The Monday of a YYYY-MM-DD day's week, as YYYY-MM-DD (calendar maths only). */
function weekMonday(date) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}

/** The patient as the tracker writes it: "Example, Sam" when `withFirst` and the booking gives one. Pure. */
export function patientLabel(row, withFirst = false) {
  const patient = shown(row, 'patient')
  const first = withFirst ? (row?.calendar?.firstName || '') : ''
  return first && patient ? `${patient}, ${first}` : patient
}

/** What a field shows: typed, else what the portal knows. */
export function shown(row, field) {
  return row.f?.[field] || row.auto?.[field]?.value || ''
}

// ── Usage and resupply scans ────────────────────────────────────────────────
/** Cases from this day are tracked item by item by the resupply scanner (Brent, 18 Dec 2026). */
export const RESUPPLY_TRACK_FROM = '2027-01-01'

const WHY_WORDS = {
  backorder: () => 'on back order',
  'not-received': told => `not received${told ? ` — distributor told ${shortDate(told)}` : ''}`,
  wrong: told => `wrong item sent${told ? ` — distributor asked to collect it ${shortDate(told)}` : ''}`,
  'not-sent': () => ''
}
/** "the cage (BMD2409…)", "2 × rod (AB0955-00450)". */
const itemWords = a => `${a.qty > 1 ? `${a.qty} × ` : 'the '}${a.product || a.referenceCode || 'item'}${a.referenceCode && a.product ? ` (${a.referenceCode})` : ''}`

/**
 * The resupply cell, as the portal writes it for a tracked case: nothing
 * back yet, everything back, or what is still awaited and why. Pure.
 */
export function awaitingCell(dist, scan = {}) {
  const name = DIST[dist]?.name || dist
  const list = [...(scan.resupplies || [])].sort((a, b) => String(a.at || a.day).localeCompare(String(b.at || b.day)))
  if (!list.length) return scan.sent || scan.used ? { value: `Waiting on ${name} resupply`, from: 'resupply', state: 'owed' } : null
  const latest = [...list].reverse().find(x => Array.isArray(x.awaiting)) || list[list.length - 1]
  const told = list.map(x => x.told).filter(Boolean).pop() || ''
  const dates = list.map(x => (/^\d{4}-\d{2}-\d{2}$/.test(x.day) ? shortDate(x.day) : '')).filter(Boolean)
  const items = Array.isArray(latest.awaiting) ? latest.awaiting : null
  if (items && !items.length) {
    return { value: `${dates.length > 1 ? `partial ${dates.slice(0, -1).join(', ')}, remaining ${dates[dates.length - 1]}` : dates[0] || 'received'} — all back`, from: 'resupply', state: 'done', date: list[list.length - 1].day }
  }
  if (!items) return null
  const parts = items.map(a => {
    const why = (WHY_WORDS[a.why] || WHY_WORDS['not-sent'])(told)
    return `${itemWords(a)}${why ? ` (${why})` : ''}`
  })
  const allBack = items.every(a => a.why === 'backorder')
  return {
    value: `Still awaiting ${parts.join(', ')} from ${name} to complete this resupply${dates.length ? ` · received ${dates.join(', ')}` : ''}`,
    from: 'resupply', state: allBack ? 'backorder' : 'partial', date: list[list.length - 1].day, items
  }
}

/**
 * The usage records for this case — same surname, within two days, and the
 * same hospital where both say — and what they say per distributor: the
 * usage sent, and where the resupply stands (resupply:case:{usageId}).
 * Fills `auto` for the distributors' resupply fields that are blank. Pure.
 */
export function withScans(row, usageRecords = [], resupplies = []) {
  const key = surnameKey(shown(row, 'patient'))
  if (!key || !row.date) return row
  const hosp = normaliseHospital(shown(row, 'hospital')).code
  const records = usageRecords.filter(r => r && surnameKey(r.patientSurname) === key && r.date
    && Math.abs(daysBetween(r.date, row.date)) <= 2
    && (!hosp || !r.hospital || normaliseHospital(r.hospital).code === hosp))
  if (!records.length) return row
  // The usages behind the case, so Case billing can price it there (15 Dec 2026).
  const out = { ...row, auto: { ...(row.auto || {}) }, scans: {}, usageIds: records.map(r => r.id).filter(Boolean) }
  for (const r of records) {
    for (const item of r.items || []) {
      const d = ledgerDistFor(item?.distributorKey)
      if (d && !item.excluded) out.scans[d] = { ...(out.scans[d] || {}), used: true }
    }
    for (const e of r.emailsSent || []) {
      if (!e?.ok || e.test || e.testOnly) continue
      const d = ledgerDistFor(e.key)
      if (d) out.scans[d] = { ...(out.scans[d] || {}), sent: (e.sentAt || e.at || r.updatedAt || '').slice(0, 10) || true }
    }
    const mine = resupplies.filter(x => x?.usageId === r.id)
    for (const x of mine) {
      const d = ledgerDistFor(x.distributorKey)
      if (!d) continue
      const s = out.scans[d] = { ...(out.scans[d] || {}) }
      const day = String(x.documentDate || x.at || '').slice(0, 10)
      const back = (x.lines || []).some(l => l?.backordered)
      const stage = x.stage || (x.owingAfter > 0 ? 'partial' : 'complete')
      ;(s.resupplies = s.resupplies || []).push({ day, stage, back, at: x.at || '', awaiting: Array.isArray(x.awaiting) ? x.awaiting : null,
        told: x.notice?.status === 'sent' ? String(x.notice.sentAt || '').slice(0, 10) : '' })
    }
  }
  // From 1 Jan 2027 the scanner says item by item what is still to come
  // (Brent, 18 Dec 2026): "Still awaiting the E4 cage to complete this
  // resupply", the case incomplete until every distributor has everything back.
  if (row.date >= RESUPPLY_TRACK_FROM) {
    out.awaiting = {}
    for (const [d, s] of Object.entries(out.scans)) {
      const field = fieldFor(d, 'resupply')
      if (!field || row.f?.[field]) continue
      const auto = awaitingCell(d, s)
      if (!auto) continue
      out.auto[field] = auto
      if (auto.items?.length) out.awaiting[d] = auto.items
    }
    return out
  }
  for (const [d, s] of Object.entries(out.scans)) {
    const field = fieldFor(d, 'resupply')
    if (!field || row.f?.[field] || !s.resupplies?.length) continue
    const list = [...s.resupplies].sort((a, b) => a.day.localeCompare(b.day))
    const finished = list.some(x => x.stage === 'complete' || x.stage === 'remaining')
    const words = list.map((x, i) => {
      const when = /^\d{4}-\d{2}-\d{2}$/.test(x.day) ? shortDate(x.day) : ''
      if (x.stage === 'partial') return `partial ${when}`.trim()
      if (x.stage === 'remaining' || (finished && i > 0)) return `remaining ${when}`.trim()
      return when || 'received'
    })
    const back = !finished && list.some(x => x.back)
    out.auto[field] = { value: `${back ? 'backorder — ' : ''}${words.join(', ')}`, from: 'resupply' }
  }
  return out
}

// ── Brainlab: booked, used, billed (Brent, 13 Dec 2026) ─────────────────────
/**
 * Where the case stands for Brainlab, worked out exactly as Admin → Brainlab
 * invoice works it out (sortMonth), with that month's answers and whether the
 * month's invoice already carries it. Null when the case has no navigation
 * and no Brainlab service. Pure.
 *   navigation  what the booking says is booked ("AIRO + Curve")
 *   notUsed     booked but "Navigation not used"
 *   state       'bill' | 'noF2F' | 'ask' | 'notBilled'
 *   label       for everyone; `billing` and `amount` are for admins (forViewer)
 */
export function brainlabOf(row, { decisions = {}, invoiced = [] } = {}) {
  const c = row.brainlabIn
  if (!c) return null
  const sorted = sortMonth([c], decisions)
  const state = ['bill', 'noF2F', 'ask', 'notBilled'].find(k => sorted[k].length) || null
  const hit = state ? sorted[state][0] : null
  if (!c.navigation && !state) return null
  const attended = whoAttended(c.reps)
  const kind = hit?.kind || null
  const said = decisions[c.id] || {}
  const booked = c.navigation || (kind ? KIND_LABEL[kind] : '')
  let label
  if (c.navigationNotUsed) label = `${booked || 'Navigation'} booked — not used`
  else if (c.cancelled) label = `${booked || 'Navigation'} — case cancelled`
  else if (c.notRequired) label = `${booked || 'Navigation'} — No F2F`
  else label = [booked || 'No navigation booked', attended.length ? `attended (${attended.join(', ')})` : (said.attended === true ? 'attended' : '')].filter(Boolean).join(' · ')
  const isInvoiced = state === 'bill' && invoiced.includes(c.id)
  const billing = state === 'bill' ? (isInvoiced ? `Invoiced to Brainlab · ${KIND_LABEL[kind]}` : `To bill Brainlab · ${KIND_LABEL[kind]}`)
    : state === 'noF2F' ? 'No F2F — tracked, not billed'
    : state === 'ask' ? (hit.question === 'kind' ? 'To answer: AIRO or navigation?' : 'To answer: did we attend?')
    : state === 'notBilled' ? `Not billed — ${hit.reason}`
    : 'Not a Brainlab case'
  return {
    navigation: c.navigation || '', notUsed: c.navigationNotUsed, kind, state, label,
    why: hit?.why || '', question: hit?.question || '', suggested: hit?.suggested || null,
    attended, answered: said, invoiced: isInvoiced, billing, amount: state === 'bill' ? hit.amount : null,
    eventId: c.id
  }
}

/** The case with its Brainlab standing laid on (row.brainlab). Pure. */
export function withBrainlab(row, brainlab) {
  const b = brainlabOf(row, brainlab)
  if (!b) return row
  return { ...row, brainlab: b }
}

// ── Who is on the case, and where each one stands ───────────────────────────
/** The distributors on a case: its words, any of their cells filled, its scans. */
export function distributorsOn(row) {
  const words = ['system', 'procedure', 'supply'].map(k => shown(row, k)).join(' ')
  return DISTS.filter(d => d.pattern.test(words)
    || fieldsOf(d.key).some(c => { const v = row.f?.[c.key]; return v && !isNA(v) })
    || row.scans?.[d.key]?.used || row.scans?.[d.key]?.sent).map(d => d.key)
}

/**
 * One distributor on one case, in a few words: done / partial / backorder /
 * owed / sent / booked / na. `today` decides whether a case is past.
 */
/**
 * Where one resupply cell stands: what Toni typed, read from its words; else
 * the portal's own state for it (the resupply scanner says exactly, from
 * 1 Jan 2027 — words like "to complete this resupply" must not be misread);
 * else the portal's words. Pure.
 */
export function cellState(row, field) {
  if (!field) return { state: 'none' }
  const typed = row.f?.[field]
  if (typed) return resupplyState(typed)
  const auto = row.auto?.[field]
  if (auto?.state) return { state: auto.state, date: auto.date || '' }
  return resupplyState(auto?.value || '')
}

export function distributorStatus(row, dist, { today = '' } = {}) {
  const name = DIST[dist]?.name || dist
  const field = fieldFor(dist, 'resupply')
  const value = field ? shown(row, field) : ''
  const from = field && !row.f?.[field] && row.auto?.[field] ? row.auto[field].from : ''
  const st = cellState(row, field)
  if (st.state === 'owed') return { dist, name, state: 'owed', label: `Waiting on ${name}`, from }
  const sent = row.scans?.[dist]?.sent
  const future = row.date && today && row.date > today
  if (st.state === 'done') return { dist, name, state: 'done', label: `${name} ✓${st.date ? ` ${dayMonth(st.date)}` : ''}`, from }
  if (st.state === 'partial') return { dist, name, state: 'partial', label: `${name} partial`, from }
  if (st.state === 'backorder') return { dist, name, state: 'backorder', label: `${name} back order`, from }
  if (st.state === 'na') return { dist, name, state: 'na', label: `${name} n/a`, from }
  if (st.state === 'noted') return { dist, name, state: 'noted', label: `${name}: ${value.slice(0, 24)}`, from }
  if (row.calendar?.cancelled && !sent) return { dist, name, state: 'na', label: `${name} · cancelled` }
  if (noImplants(row) && !sent && !row.scans?.[dist]?.used) return { dist, name, state: 'na', label: `${name} · no implants used` }
  if (future) return { dist, name, state: 'booked', label: `${name} booked` }
  if (!field) return { dist, name, state: sent ? 'sent' : 'none', label: sent ? `${name} usage sent` : name }
  if (sent) return { dist, name, state: 'sent', label: `${name} usage sent`, from: 'usage' }
  return { dist, name, state: 'owed', label: `Waiting on ${name}` }
}

/** The booking says "No implants used" (Edit booking's No usage). */
export const noImplants = row => Boolean(row?.calendar?.noImplantsUsed)

const isDoneWord = v => YES.test(clean(v)) || isNA(v)
/** Every implant back? The ALL Implants Resupplied column. */
export const allResupplied = row => isDoneWord(shown(row, 'allResupplied'))

/**
 * The back orders: a distributor whose resupply is partial or a back order
 * while the case is not marked all resupplied (the sheet's "… Resup
 * Outstanding"). Pure.
 */
export function backOrders(rows) {
  const out = []
  for (const row of rows) {
    if (row.calendar?.cancelled || allResupplied(row)) continue
    for (const d of distributorsOn(row)) {
      const field = fieldFor(d, 'resupply')
      if (!field) continue
      const st = cellState(row, field)
      if (st.state !== 'partial' && st.state !== 'backorder') continue
      out.push({ row, dist: d, field, text: shown(row, field), state: st.state, chased: row.f?.[CHASED(d)] || '' })
    }
  }
  return out
}

/**
 * Is the case complete? (Brent, 15 Dec 2026: "when all resupply has been
 * received at the office, and there is nothing outstanding".) Resupply only —
 * commission and billing are their own ticks. A past, live case marked ALL
 * Implants Resupplied, or whose every distributor's resupply is in or not
 * needed. A case with nothing to resupply is not called complete. Pure.
 */
export function isComplete(row, { today = '' } = {}) {
  if (row.calendar?.cancelled) return false
  if (row.date && today && row.date > today) return false
  if (clean(shown(row, 'allResupplied')) && allResupplied(row)) return true
  // Only distributors who resupply (a loan-only one, Globus, has no column).
  const states = distributorsOn(row).filter(d => fieldFor(d, 'resupply')).map(d => distributorStatus(row, d, { today }).state)
  if (!states.length) return noImplants(row)
  return states.every(s => s === 'done' || s === 'na')
}

/** How far back the resupply owed list looks — older blanks are history, not chasing. */
export const OWED_SINCE_DAYS = 180

/** Days after the case a resupply is overdue to chase (as commissions). */
export const RESUPPLY_OVERDUE_DAYS = 14

/**
 * Every resupply still owed, by distributor (Toni's "… Resup Outstanding"
 * tabs, and more): a past, live case not marked all resupplied whose
 * distributor is owed, has had the usage sent with nothing back, is partial,
 * or is on back order. Fed by the resupply scanner (withScans) and the typed
 * cells alike. Oldest first. Pure.
 */
export function resupplyOwed(rows, { today }) {
  const out = []
  for (const row of rows) {
    if (row.calendar?.cancelled || allResupplied(row) || !row.date || (today && row.date > today)) continue
    for (const d of distributorsOn(row)) {
      const field = fieldFor(d, 'resupply')
      if (!field) continue
      const st = distributorStatus(row, d, { today })
      if (!['owed', 'sent', 'partial', 'backorder'].includes(st.state)) continue
      const days = daysBetween(row.date, today)
      const value = shown(row, field)
      const sent = row.scans?.[d]?.sent
      const text = value || (sent ? `Usage sent${typeof sent === 'string' ? ` ${shortDate(sent)}` : ''} — nothing back yet` : 'Nothing recorded yet')
      out.push({ row, dist: d, field, state: st.state === 'sent' ? 'owed' : st.state, text, days,
        overdue: days > RESUPPLY_OVERDUE_DAYS, chased: row.f?.[CHASED(d)] || '', from: st.from || '' })
    }
  }
  return out.sort((a, b) => b.days - a.days)
}

/**
 * Toni's commission timing, from her workbook's Comms Owing tab (Brent,
 * 18 Dec 2026: "follow Toni's spreadsheet for overdue timing and start
 * date"): not due yet up to 45 days after the case, expected on the next
 * report up to 75, OVERDUE — chase after that; only cases from 1 January 2026.
 */
export const NOT_DUE_DAYS = 45
export const OVERDUE_DAYS = 75
export const OWING_FROM = '2026-01-01'

/**
 * Commission owing (admins): a distributor on a past case whose commission
 * month is blank, from the column's own start (Oct 25, Dec 25 for Device and
 * Boost), and never before OWING_FROM. Toni's timing, above. Pure.
 */
/**
 * Why a distributor named on a case is owed no commission, or '' (Brent,
 * 16 Dec 2026: Signus cases "outstanding for over 400 days" that never used
 * Signus). Never when the usage went to them. Their resupply written n/a
 * ("NA - no signus usage"); a system swapped on the day ("Diplomat + E4 BMD
 * (Dip changed to Mariner)") where they are named only before "changed to";
 * a removal with nothing resupplied. Pure.
 */
// The system a "changed to" swapped out: the words just before it, back to a
// bracket or a dash ("(Dip changed to Mariner)"), else the first system named
// ("Diplomat + E4 BMD - changed to Mariner"). Never one named after it.
const names = (text, d) => DIST[d]?.pattern.test(text) || (d === 'signus' && /\bdip\b/i.test(text))
function swappedOut(system, d) {
  const at = system.search(/\bchanged\s+to\b/i)
  if (at < 0) return false
  if (names(system.slice(at), d)) return false
  const before = system.slice(0, at)
  const cut = Math.max(before.lastIndexOf('('), before.lastIndexOf(' - '))
  const clause = cut >= 0 ? before.slice(cut + 1).trim() : ''
  if (clause && clause !== '-') return names(clause, d)
  const first = before.split(/\+|\/|,|\band\b/i)[0]
  return names(first, d)
}

export function notOwedReason(row, d) {
  if (row.scans?.[d]?.sent || row.scans?.[d]?.used) return ''
  const field = fieldFor(d, 'resupply')
  const value = field ? clean(shown(row, field)) : ''
  if (value && isNA(value)) return 'Resupply n/a — nothing of theirs used'
  if (noImplants(row)) return 'No implants used'
  if (swappedOut(String(shown(row, 'system') || ''), d)) return 'System changed on the day'
  const words = `${shown(row, 'system')} ${shown(row, 'procedure')}`
  if (/\b(?:removal|r\/o|romw|explant)\b/i.test(words) && !/\b(?:fusion|fixation|plif|tlif|acdf|alif|extension|revision|insertion)\b/i.test(words) && !value) return 'Removal — no implants used'
  return ''
}

export function commissionsOwing(rows, { today, leftOut } = {}) {
  const out = []
  for (const row of rows) {
    if (!row.date || row.date > today || row.calendar?.cancelled) continue
    for (const d of distributorsOn(row)) {
      const col = COLUMNS.find(c => c.dist === d && c.role === 'comms')
      if (!col || (col.from && row.date < col.from) || row.date < OWING_FROM) continue
      if (clean(row.f?.[col.key])) continue
      const second = fieldFor(d, 'comms2')
      if (second && clean(row.f?.[second])) continue
      const why = notOwedReason(row, d)
      if (why) { if (leftOut) leftOut.push({ row, dist: d, field: col.key, why }); continue }
      const days = daysBetween(row.date, today)
      // Toni's three words (Commissions Owing): Not due yet, Expect next
      // report, OVERDUE - chase — by days since the case, as her sheet does.
      const status = days > OVERDUE_DAYS ? 'overdue' : days > NOT_DUE_DAYS ? 'expect' : 'notdue'
      out.push({ row, dist: d, field: col.key, days, overdue: days > OVERDUE_DAYS, status })
    }
  }
  return out.sort((a, b) => b.days - a.days)
}

/** Does this case need something? A back order, a resupply owed, commission owing (admins). */
export function needsSomething(row, { today, isAdmin = false } = {}) {
  if (row.calendar?.cancelled) return false
  const states = distributorsOn(row).map(d => distributorStatus(row, d, { today }).state)
  if (states.some(s => s === 'partial' || s === 'backorder')) return true
  if (!allResupplied(row) && states.some(s => s === 'owed')) return true
  if (isAdmin && row.brainlab?.state === 'ask' && row.date && row.date <= today) return true
  return isAdmin && commissionsOwing([row], { today }).length > 0
}

// ── Seeing and finding ──────────────────────────────────────────────────────
/** What a viewer may see: an admin all of it, anyone else no admin field. */
export function forViewer(row, isAdmin) {
  if (isAdmin) return row
  const drop = obj => obj ? Object.fromEntries(Object.entries(obj).filter(([k]) => !ADMIN_FIELDS.has(k))) : obj
  const out = { ...row, f: drop(row.f) }
  if (row.auto) out.auto = drop(row.auto)
  if (row.edited) out.edited = drop(row.edited)
  if (row.history) out.history = row.history.filter(h => !ADMIN_FIELDS.has(h.field))
  // Billing is the admin team's (Brent, 22 Nov 2026): what was booked and used, never the money.
  if (row.brainlab) {
    const { billing, amount, invoiced, state, question, answered, ...seen } = row.brainlab
    out.brainlab = seen
  }
  delete out.brainlabIn
  return out
}

/** Every word somewhere in the case (POs only reach an admin's rows anyway). */
export function matchesSearch(row, q) {
  const words = clean(q).toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [row.date, noImplants(row) ? 'no implants used' : '', row.brainlab?.label || '', row.brainlab?.billing || '', ...Object.keys({ ...row.f, ...row.auto }).map(k => shown(row, k)),
    ...distributorsOn(row).map(d => DIST[d].name)].join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}

// ── Editing ─────────────────────────────────────────────────────────────────
export const EDITABLE = new Set([...COLUMNS.map(c => c.key), 'dateText', ...DISTS.map(d => CHASED(d.key))])

/**
 * One field changed by one person. `expect` is the value they saw: a
 * different current value is a conflict (someone else changed it). Pure.
 */
export function applyEdit(row, { field, value, expect, by, at }) {
  if (!EDITABLE.has(field)) return { error: 'That field cannot be changed' }
  const before = field === 'date' ? (row.date || '') : (row.f?.[field] || '')
  // A booking field nobody typed shows the calendar's value, not the stored
  // one (followsBooking), so the person never saw `before`: no conflict.
  const fromBooking = BOOKING_FIELDS.includes(field) && !row.edited?.[field]
  if (expect !== undefined && !fromBooking && clean(expect) !== clean(before)) return { conflict: true, current: before }
  let next = clean(value)
  if (field === 'date') {
    if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) return { error: 'A date is YYYY-MM-DD' }
  }
  if (field === 'hospital') next = normaliseHospital(next).name
  if (next === before) return { row, unchanged: true }
  const out = { ...row, f: { ...row.f }, edited: { ...(row.edited || {}) }, history: [...(row.history || [])] }
  if (field === 'date') out.date = next
  else if (next) out.f[field] = next
  else delete out.f[field]
  out.edited[field] = { at, by }
  out.history = [{ at, by, field, from: before, to: next }, ...out.history].slice(0, 60)
  out.updatedAt = at
  return { row: out }
}

/** A stored case from a booking row nobody had saved yet. */
export function caseFromBooking(seed, { id, at, by }) {
  const f = {}
  for (const k of BOOKING_FIELDS) if (clean(seed?.[k])) f[k] = clean(seed[k])
  if (f.hospital) f.hospital = normaliseHospital(f.hospital).name
  return { id, date: /^\d{4}-\d{2}-\d{2}$/.test(seed?.date || '') ? seed.date : '', f, eventId: String(seed?.eventId || '') || undefined, source: 'calendar', createdAt: at, createdBy: by }
}

// ── The spreadsheet again ───────────────────────────────────────────────────
/** Rows in the sheet's column order; admin columns only for admins. Pure. */
export function exportTable(rows, { isAdmin }) {
  const twins = sameSurnameInWeek(rows)
  const cols = COLUMNS.filter(c => isAdmin || !c.admin)
  const header = [...cols.map(c => c.header), 'Brainlab', ...(isAdmin ? ['Brainlab billing'] : []), 'Back order chased', 'Calendar']
  const body = rows.map(row => [
    ...cols.map(c => c.key === 'date' ? (row.date || row.f?.dateText || '')
      : c.key === 'patient' ? patientLabel(row, twins.has(row.id))
      : c.key === 'system' && noImplants(row) ? `${shown(row, c.key)}${shown(row, c.key) ? ' — ' : ''}No implants used`
      : shown(row, c.key)),
    row.brainlab?.label || '',
    ...(isAdmin ? [row.brainlab ? `${row.brainlab.billing}${row.brainlab.amount ? ` · $${row.brainlab.amount}` : ''}` : ''] : []),
    DISTS.filter(d => row.f?.[CHASED(d.key)]).map(d => `${d.name} ${row.f[CHASED(d.key)]}`).join('; '),
    row.calendar?.cancelled ? 'Cancelled' : (row.eventId ? 'On the calendar' : '')
  ])
  return { header, body }
}
