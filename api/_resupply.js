import { detectDistributor, distributorName, DISTRIBUTORS, isExcludedProduct } from './_distributors.js'
import { parseFolderName } from './_usageCase.js'

// ─── Resupply (Brent, 6 Nov 2026: "go ahead with the scanner for resupply") ──
// After a usage goes to a distributor, the stock comes back: a delivery
// docket or packing slip with the box, or — E4's habit — a photo of the
// resupply in reply to the usage email. Today each one is filed by hand in
// the usage case's own Dropbox folder as "{Surname} {Distributor} resupply.pdf"
// ("partial … resupply 2" when it comes in parts), and whether everything used
// has come back is in somebody's head.
//
// This reads the document, finds the usage case it replaces, says product by
// product what was used, what has come back and what is still owed, and files
// it the way the team already does. Resupplied stock carries new lot numbers,
// so the match is by product code, never by lot. The new lot is kept — it is
// what the shelf now holds.
//
// Patient data: only a surname, as on the usage side. Nothing read is logged.

export const RESUPPLY_PROMPT = `You are reading a resupply document sent to TechnoMed, a surgical implant distributor in Tasmania, by one of its suppliers after implants were used in a case. It may be a delivery docket, packing slip, consignment replenishment note, sales order, or simply a photo of the resupplied items showing their labels.

Extract:
- the supplier (company) as printed;
- the document number (docket, delivery, sales order, consignment or invoice number) and the document date;
- the case it replaces, from any reference on it: the patient's SURNAME only, the surgeon, the hospital (CLV for Calvary, RHH for Royal Hobart), the surgery date, any reference in the form "Surname_DDMMYYYY_Surgeon_Procedure_Hospital", and any PO or customer reference;
- every line supplied: catalogue / reference code, description, lot or serial number, quantity supplied, and any quantity marked back-ordered or to follow;
- what TechnoMed's own team wrote by hand beside a line when they checked the stock in: "not received" / "NR" / "not here" (the line is on the paper but the item did not arrive) → "notReceived": true; "wrong item" / "wrong size" / "incorrect" → "wrongItem": true. Only handwriting beside that line counts — never the supplier's printed text.

Also say what the document is, as "documentKind": "resupply" for anything a supplier sends with or about stock (docket, packing slip, replenishment note, sales order, invoice, a photo of supplied items); "usage" if it is instead the hospital's own record of implantable / rebatable / chargeable items used in an operation — a form with implant stickers stuck on it, filled in in theatre — or a Boost allograft patient tracking form; "other" for anything else. E4 Surgical send a reprint or copy of the hospital's chargeable-items form back as their resupply record: when an E4 form is printed or photocopied rather than an original with the stickers stuck on, or anything on it shows it came back from E4 with stock, say "resupply". People sometimes scan an original usage form here by mistake, so say "usage" when it is one.

Do NOT extract the patient's first name, UR number, date of birth or any other identifier — the surname is the only patient identifier this system holds. Never invent a value: return an empty string for anything not legible. If you are unsure of a line, set "confidence" to "low".

Return ONLY a JSON object (no markdown fences, no commentary) of exactly this shape:
{
  "documentKind": "resupply | usage | other",
  "supplier": "",
  "documentNumber": "",
  "documentDate": "YYYY-MM-DD, or the raw text if you cannot resolve it",
  "patientSurname": "",
  "surgeon": "",
  "hospital": "CLV or RHH or empty string",
  "surgeryDate": "YYYY-MM-DD or raw text or empty",
  "caseReference": "",
  "poReference": "",
  "lines": [
    { "referenceCode": "", "description": "", "lotNumber": "", "quantity": "1", "backordered": "0", "notReceived": false, "wrongItem": false, "confidence": "high | medium | low" }
  ]
}`

const str = v => (v == null ? '' : String(v)).trim()

/** A product code reduced to what identifies it: letters and digits, upper case. */
export function codeKey(code) {
  return str(code).toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function count(value, fallback) {
  const m = /\d+/.exec(str(value))
  if (!m) return fallback
  const n = Number(m[0])
  return Number.isFinite(n) && n >= 0 && n < 1000 ? n : fallback
}

/** A date as YYYY-MM-DD, from that or from Australian day-first text. */
export function isoDate(value) {
  const s = str(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s)
  if (!m) return ''
  const year = m[3].length === 2 ? `20${m[3]}` : m[3]
  return `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** What the model read, typed and tidied. Never invents a field. */
/** What a page was read as: 'usage', 'resupply', 'other', or '' when not said. */
export function documentKindOf(value) {
  const v = str(value).toLowerCase()
  return ['usage', 'resupply', 'other'].includes(v) ? v : ''
}

/**
 * One answer for several pages (Brent, 18 Nov 2026: usage forms scanned with
 * the resupply scanner). A kind only when every page that said anything
 * agrees; a mixed bundle says nothing, so nobody is stopped on a guess.
 */
export function documentKindOfPages(kinds = []) {
  const said = [...new Set(kinds.map(documentKindOf).filter(k => k && k !== 'other'))]
  return said.length === 1 ? said[0] : ''
}

export function normaliseResupply(raw = {}) {
  const lines = (Array.isArray(raw.lines) ? raw.lines : [])
    .map((l, i) => ({
      id: `line-${i}`,
      referenceCode: str(l.referenceCode || l.code || l.ref),
      description: str(l.description || l.productName),
      lotNumber: str(l.lotNumber || l.lot || l.serial),
      quantity: count(l.quantity, 1),
      backordered: count(l.backordered, 0),
      unsure: str(l.confidence).toLowerCase() === 'low',
      ...lineFlags(l)
    }))
    .filter(l => l.referenceCode || l.description)
    // Haemostats are nothing to do with us (Brent, 25 Nov 2026): off the paper.
    .filter(l => !isExcludedProduct(l.description, l.referenceCode))
  const text = [raw.supplier, ...lines.map(l => `${l.description} ${l.referenceCode}`)].join(' ')
  const distributorKey = detectDistributor(raw.supplier) || detectDistributor(text)
  const reference = str(raw.caseReference)
  const folder = reference ? parseFolderName(reference) : null
  // E4 send the chargeable-items form back, reprinted, as their resupply
  // record (Brent, 21 Nov 2026: "E4 use the chargeable form reprint as a
  // resupply document"). An E4 paper read as a usage is not stopped as one.
  const kind = documentKindOf(raw.documentKind)
  return {
    documentKind: kind === 'usage' && distributorKey === 'e4' ? 'resupply' : kind,
    distributorKey: distributorKey || null,
    distributor: distributorKey ? distributorName(distributorKey) : str(raw.supplier),
    supplier: str(raw.supplier),
    documentNumber: str(raw.documentNumber),
    documentDate: isoDate(raw.documentDate),
    patientSurname: str(raw.patientSurname) || (folder?.recognised ? folder.patientSurname : ''),
    surgeon: str(raw.surgeon) || (folder?.recognised ? folder.surgeonSurname : ''),
    hospital: /^(CLV|RHH)$/i.test(str(raw.hospital)) ? str(raw.hospital).toUpperCase() : (folder?.hospital || ''),
    surgeryDate: isoDate(raw.surgeryDate) || (folder?.recognised ? folder.date : ''),
    caseReference: reference,
    poReference: str(raw.poReference),
    lines
  }
}

// ─── What came, line by line (Brent, 18 Dec 2026) ──────────────────────────
// "If the rep flags something as missing, or if the paperwork shows something
// on back order, the portal needs to read back orders and flag them"; "Reps
// can write the words not received"; "treat a wrong item as such". Each line
// has a status the rep can change with one tap on the review — their choice
// is final. Only what was received counts towards the usage.
export const LINE_STATUSES = ['received', 'notReceived', 'backorder', 'wrong']
const truthy = v => v === true || /^(?:true|yes|y|1)$/i.test(str(v))

/** The status and wrong-item link a line carries, from the reader or the rep. Pure. */
export function lineFlags(l = {}) {
  const out = {}
  if (LINE_STATUSES.includes(l.status)) out.status = l.status
  if (truthy(l.notReceived)) out.notReceived = true
  if (truthy(l.wrongItem)) out.wrongItem = true
  if (str(l.wrongFor)) out.wrongFor = str(l.wrongFor).slice(0, 80)
  if (str(l.wrongForName)) out.wrongForName = str(l.wrongForName).slice(0, 160)
  return out
}

/** A line's status: the rep's, else what the paper said. Pure. */
export function lineStatus(l = {}) {
  if (LINE_STATUSES.includes(l.status)) return l.status
  if (l.notReceived) return 'notReceived'
  if (l.wrongItem) return 'wrong'
  const q = Number(l.quantity) || 0
  const bo = Number(l.backordered) || 0
  if (bo > 0 && bo >= q) return 'backorder'
  return 'received'
}

/** How many of a line actually arrived. Not received and wrong items count for nothing. Pure. */
export function receivedQty(l = {}) {
  const st = lineStatus(l)
  const q = Number(l.quantity) || 0
  if (st === 'notReceived' || st === 'wrong') return 0
  // A line on back order has not come. A received line's quantity is what
  // was supplied (the reader reads the back-ordered count apart from it).
  if (st === 'backorder') return 0
  return q
}

const DAY = 86400000
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)
const same = (a, b) => str(a).toLowerCase() === str(b).toLowerCase() && str(a) !== ''

/** The usage items a distributor supplied on a case. */
export function itemsFor(record, distributorKey, { strict = false } = {}) {
  if (strict) return (record?.items || []).filter(i => !i.excluded && i.distributorKey === distributorKey)
  return (record?.items || []).filter(i => !i.excluded
    && (!distributorKey || i.distributorKey === distributorKey
      // Boost comes back from Device's Boost desk; either key is the same company.
      || (distributorKey === 'device' && i.distributorKey === 'device_boost')
      || (distributorKey === 'device_boost' && i.distributorKey === 'device')))
}

/**
 * Which saved usage cases this document could be resupplying, best first.
 *
 * The folder name in a reference is the strongest sign (it is how the usage
 * email was titled, and distributors reply to it), then the surname, then the
 * surgery date, then product codes in common. A case with none of the
 * distributor's items is never offered.
 */
export function candidateCases(resupply, records, { limit = 5 } = {}) {
  const lines = resupply.lines || []
  // Device's Boost dockets name no patient (Erin, 10 Nov 2026: the case was
  // never offered). With no name on the paper, the distributor's cases from
  // the weeks before the docket are offered by date, nearest first.
  const unnamed = !resupply.caseReference && !resupply.patientSurname
  const scored = records.map(record => {
    const items = itemsFor(record, resupply.distributorKey)
    if (!items.length) return null
    let score = 0
    const why = []
    if (resupply.caseReference && same(record.folderName, resupply.caseReference.replace(/\.\w+$/, ''))) {
      score += 10; why.push('reference')
    }
    if (same(record.patientSurname, resupply.patientSurname)) { score += 6; why.push('surname') }
    if (resupply.surgeryDate && record.date === resupply.surgeryDate) { score += 3; why.push('date') }
    if (resupply.surgeon && same(record.surgeonSurname, resupply.surgeon)) { score += 1; why.push('surgeon') }
    if (resupply.hospital && record.hospital === resupply.hospital) score += 1
    const shared = pairLines(items, lines).size
    if (shared) { score += Math.min(4, shared); why.push(`${shared} code${shared === 1 ? '' : 's'}`) }
    // A resupply comes after the case, usually within a few weeks.
    let near = false
    if (resupply.documentDate && record.date) {
      const gap = daysBetween(record.date, resupply.documentDate)
      if (gap < -2) score -= 5
      else if (gap <= 21) { score += 2; near = true }
      else if (gap > 45) score -= 3
    }
    if (near && unnamed && !why.includes('date')) why.push('recent case')
    const named = why.includes('reference') || why.includes('surname')
    if (!named && !shared && !(unnamed && near)) return null
    return { record, score, why }
  }).filter(Boolean)
  return scored.sort((a, b) => b.score - a.score || String(b.record.date).localeCompare(String(a.record.date))).slice(0, limit)
}

/** Usage cases whose surname, surgeon or folder name contains what was typed. */
export function findCases(query, records, { limit = 8 } = {}) {
  const q = str(query).toLowerCase()
  if (q.length < 2) return []
  return records
    .filter(r => [r.patientSurname, r.surgeonSurname, r.folderName].some(v => str(v).toLowerCase().includes(q)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, limit)
}

// ─── Codes that are the same product written differently (10 Nov 2026) ─────
// Mat's Shoreline resupply read "2 still owed" when everything had come back:
// the usage held "85-6509" and "SEA-85-09" (as read off the stickers) and the
// docket printed the full catalogue codes. An exact match missed both. A code
// read short, or with or without the maker's prefix, is still the same product.

const digitsOf = k => k.replace(/[^0-9]/g, '')

/** How closely two product codes agree: 0 (not the same) up to 3 (identical). */
export function codeMatch(a, b) {
  const x = codeKey(a), y = codeKey(b)
  if (!x || !y) return 0
  if (x === y) return 3
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  if (short.length >= 5 && (long.startsWith(short) || long.endsWith(short))) return 2
  const dx = digitsOf(x), dy = digitsOf(y)
  if (dx.length >= 5 && dx === dy) return 2
  if (short.length >= 6 && long.includes(short)) return 1
  const [ds, dl] = dx.length <= dy.length ? [dx, dy] : [dy, dx]
  if (ds.length >= 5 && dl.startsWith(ds)) return 1
  return 0
}

/** One code is the other with characters missing (in order), sharing its start. */
export function codesRelated(a, b) {
  const x = codeKey(a), y = codeKey(b)
  if (!x || !y || x === y) return false
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  if (short.length < 5 || long.length - short.length > 4 || short.slice(0, 3) !== long.slice(0, 3)) return false
  let i = 0
  for (const ch of long) if (ch === short[i]) i++
  return i === short.length
}

const WORD = /[a-z0-9.]+/g
const STOP = new Set(['the', 'and', 'with', 'for', 'x', 'mm', 'of', 'set', 'kit'])
const wordsOf = t => new Set((str(t).toLowerCase().match(WORD) || []).filter(w => w.length > 1 && !STOP.has(w)))

/** Same product by description, for a line or item with no usable code. */
function describedAlike(a, b) {
  const x = wordsOf(a), y = wordsOf(b)
  if (!x.size || !y.size) return false
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared >= 2 && shared / Math.min(x.size, y.size) >= 0.6
}

/**
 * Pairs each document line with the used item it resupplies, best match first:
 * identical codes, then a code read short or with a prefix, then (only where a
 * code is missing) the description. Each line goes to one item.
 */
export function pairLines(items, lines) {
  const pairs = new Map()           // line index -> item index
  const scored = []
  lines.forEach((l, li) => items.forEach((it, ii) => {
    let score = codeMatch(it.referenceCode, l.referenceCode) * 10
    const alike = describedAlike(it.productName || it.description, l.description)
    // A code with characters lost from the middle ("SEA-85-09" for
    // "SEA-85-0509", Mat 10 Nov 2026: the sticker was obscured) counts only
    // when the descriptions agree as well.
    if (!score && alike && codesRelated(it.referenceCode, l.referenceCode)) score = 6
    if (!score && (!codeKey(it.referenceCode) || !codeKey(l.referenceCode)) && alike) score = 5
    if (score) scored.push({ li, ii, score })
  }))
  scored.sort((a, b) => b.score - a.score)
  for (const { li, ii } of scored) if (!pairs.has(li)) pairs.set(li, ii)
  return pairs
}

/**
 * Product by product: used on the case, already resupplied, on this document,
 * and still owed. Lines on the document that the case did not use are listed
 * apart — a consignment top-up or a substitute, for a person to look at.
 */
export function compareResupply(record, distributorKey, lines, earlier = [], { strict = false } = {}) {
  const items = itemsFor(record, distributorKey, { strict })

  // One row a product: the same code used twice is one row with both counted.
  const rows = []
  const rowOf = []
  items.forEach((item, i) => {
    const k = codeKey(item.referenceCode)
    const existing = k && rows.find(r => r.codeKey === k)
    if (existing) { existing.used += Number(item.quantity) || 1; rowOf[i] = existing; return }
    const row = {
      key: k || `item:${item.id || i}`,
      codeKey: k,
      referenceCode: item.referenceCode,
      product: item.productName || item.description || item.referenceCode,
      used: Number(item.quantity) || 1,
      before: 0,
      now: 0
    }
    rows.push(row); rowOf[i] = row
  })

  const tally = (docLines, field) => {
    const pairs = pairLines(items, docLines)
    const unmatched = []
    docLines.forEach((l, li) => {
      const ii = pairs.get(li)
      const st = lineStatus(l)
      // A wrong item is set against the item it should have been, when the rep said.
      const meant = st === 'wrong' && l.wrongFor ? rows.find(r => r.codeKey && codeMatch(r.referenceCode, l.wrongFor) >= 2) : null
      if (meant) { meant.wrong.push(l); if (ii === undefined) return }
      if (ii === undefined) { if (!meant) unmatched.push(l); return }
      rowOf[ii][field] += receivedQty(l)
      if (st !== 'received') rowOf[ii].statuses.push(st)
      else if (Number(l.backordered) > 0) rowOf[ii].statuses.push('backorder')
    })
    return unmatched
  }
  rows.forEach(r => { r.statuses = []; r.wrong = [] })
  tally(earlier.flatMap(e => e.lines || []), 'before')
  const extras = tally(lines, 'now')

  for (const r of rows) { r.owing = Math.max(0, r.used - r.before - r.now); delete r.codeKey }
  const sum = f => rows.reduce((n, r) => n + r[f], 0)
  return {
    rows,
    extras,
    totals: { used: sum('used'), before: sum('before'), now: sum('now'), owing: sum('owing') }
  }
}

/**
 * What is still awaited from one supplier on a case, item by item, once every
 * resupply of theirs so far (this one included) is counted — and why: the rep
 * marked it not received, the supplier sent the wrong item, it is on back
 * order, or it has not been sent yet. Pure.
 */
export function awaitingFrom(comparison) {
  return (comparison?.rows || []).filter(r => r.owing > 0).map(r => {
    const statuses = r.statuses || []
    const why = (r.wrong || []).length ? 'wrong'
      : statuses.includes('notReceived') ? 'not-received'
        : statuses.includes('wrong') ? 'wrong'
          : statuses.includes('backorder') ? 'backorder' : 'not-sent'
    const came = (r.wrong || [])[0]
    return {
      referenceCode: r.referenceCode || '', product: r.product || '', qty: r.owing, why,
      ...(came ? { came: { referenceCode: came.referenceCode || '', description: came.description || '' } } : {})
    }
  })
}

/** The lines of this paper the supplier must hear about: not received, or the wrong item. Pure. */
export function linesToReport(lines = []) {
  return lines.filter(l => ['notReceived', 'wrong'].includes(lineStatus(l)))
}

const SHORT_NAMES = {
  signus: 'Signus', device: 'Device', device_boost: 'Boost', e4: 'E4',
  kt: 'KT', globus: 'Globus', dtbv: 'DTBV'
}

// ─── Named for the team, never by them (Brent, 20 Nov 2026) ─────────────────
// Toni: "this resupply was saved as partial device resupply, it should be
// 'Matthews Boost resupply'". Brent: "Don't let the staff label things,
// automatically suggest the label based on the information in the resupply
// paperwork and how it matches to the usage." The names below are the ones
// the team has used in Dropbox since 2020, read from the folders:
//   Testa Signus resupply.pdf            – everything back in one go
//   Testa partial Signus resupply.pdf    – the first of several, some still owed
//   Testa partial Signus resupply 2.pdf  – a later one, some still owed
//   Testa remaining Signus resupply.pdf  – the one that finishes it
// Boost is its own word ("Testa Boost resupply"), never "Device": Device's
// Boost desk sends the allograft separately from Device's implants.

/** Device or Boost, from the paper's own lines and the usage they pair with. */
export function familyKey(resupply, record) {
  const key = resupply?.distributorKey
  if (key !== 'device' && key !== 'device_boost') return key || null
  const lines = resupply.lines || []
  const items = itemsFor(record, 'device')
  const pairs = record ? pairLines(items, lines) : new Map()
  let boost = 0
  let device = 0
  lines.forEach((l, li) => {
    const said = detectDistributor(`${l.description} ${l.referenceCode}`)
    const paired = pairs.has(li) ? items[pairs.get(li)].distributorKey : null
    const k = said === 'device_boost' ? 'device_boost' : (paired || (said === 'device' ? 'device' : null))
    if (k === 'device_boost') boost++
    else if (k === 'device') device++
  })
  if (boost || device) return boost > device ? 'device_boost' : 'device'
  // Nothing on the paper settles it: the usage does, if it had only one.
  const used = new Set(items.map(i => i.distributorKey))
  if (used.size === 1) return [...used][0]
  if (/\bboost\b/i.test(resupply.supplier || '')) return 'device_boost'
  return key
}

/**
 * Where this paper stands among the case's resupplies from one supplier:
 * 'complete' (all back in one), 'partial' (some still owed), 'remaining'
 * (the one that finishes it) — and its number among that supplier's.
 * Without a case, or with nothing of theirs on the usage, it is 'complete':
 * nothing says otherwise.
 */
export function resupplyStage({ record, distributorKey, lines, earlier = [] }) {
  const n = earlier.length + 1
  if (!record || !itemsFor(record, distributorKey, { strict: true }).length) return { stage: 'complete', n }
  const { totals } = compareResupply(record, distributorKey, lines, earlier, { strict: true })
  if (totals.owing > 0) return { stage: 'partial', n, owing: totals.owing }
  return { stage: earlier.length ? 'remaining' : 'complete', n }
}

/** The filed name, the way the team already names them. */
export function resupplyFileName({ patientSurname, distributorKey, stage = 'complete', n = 1, partial }) {
  const who = str(patientSurname).replace(/[\\/:*?"<>|]/g, '') || 'Case'
  const company = SHORT_NAMES[distributorKey] || DISTRIBUTORS[distributorKey]?.name || 'Supplier'
  const s = partial === true && stage === 'complete' ? 'partial' : stage
  if (s === 'partial') return `${who} partial ${company} resupply${n > 1 ? ` ${n}` : ''}.pdf`
  if (s === 'remaining') return `${who} remaining ${company} resupply.pdf`
  return `${who} ${company} resupply.pdf`
}

/** The name and the reason for it, for the review screen and the filing. */
export function resupplyNaming({ record, resupply, earlierAll = [] }) {
  const key = familyKey(resupply, record)
  const earlier = earlierAll.filter(e => e.distributorKey === key)
  const { stage, n, owing } = resupplyStage({ record, distributorKey: key, lines: resupply.lines || [], earlier })
  const company = SHORT_NAMES[key] || DISTRIBUTORS[key]?.name || 'Supplier'
  const why = [
    key === 'device_boost' ? 'Boost allograft — filed as Boost, apart from Device implants'
      : key === 'device' ? 'Device implants — Boost is filed separately' : `From ${company}`,
    stage === 'partial' ? `${owing} still owed after this one` : stage === 'remaining' ? 'finishes what was owed' : 'everything used is back',
    earlier.length ? `${earlier.length} earlier ${company} resupply${earlier.length === 1 ? '' : 's'} on this case` : ''
  ].filter(Boolean)
  return {
    distributorKey: key,
    stage, n,
    fileName: record ? resupplyFileName({ patientSurname: record.patientSurname, distributorKey: key, stage, n }) : '',
    why
  }
}
