import { redis, redisSetBody, getUsageRecordsBulk } from './_redis.js'
import { askClaude } from './_anthropic.js'
import { listQuoteRequests } from './_quoteRequests.js'
import { quoteTemplates, quotesFor, findContacts, createDraftQuote, updateDraftQuote, getQuote, quotePdf, markQuoteSent } from './_xeroAccounting.js'
import { DISTRIBUTORS, detectDistributor, distributorsForKit } from './_distributors.js'
import { ensureFolder, uploadFile, dropboxConfigured, caseFolderPath, caseFoldersOnDay, downloadFile } from './_dropbox.js'
import { buildFolderName, monthFolder, knownSurgeon } from './_usageCase.js'
import { sendBookingNotice, escapeHtml } from './_email.js'
import { priceList, listPrice } from './_priceList.js'
import { findUpcomingBooking, markSelfFunding } from './_googleCalendar.js'
import { todayStr, addCivilDays, parseDateStr, toDateStr } from '../src/clinicalPlan/week.js'
import { normaliseSurgeon } from '../src/clinicalPlan/parse.js'

// ─── Self-funding quotes, drafted and followed up by themselves ──────────────
// Brent, 5 Nov 2026: "Use the templates to inform. 20% is blanket for all
// distributors, and I want you to automate an email once we send the quote
// that goes to the respective distributor with the quote attached to give
// them a heads up. Yes portal should save it in the same way."
//
//  1. A CNS request (bookings@ or brenton@, _quoteRequests.js) is matched to
//     one of the quote templates kept in Xero, and a DRAFT quote is made for
//     Centre for Neurosurgery from that template's lines and prices — never a
//     line or price the templates do not have. No good match: held, with why.
//  2. Once someone has sent it from Xero (status SENT or later), the PDF is
//     filed in the surgeon's self-funding folder, named as the team names them,
//     and each distributor with products on it gets a heads-up with the quote
//     attached, from Brent, bookings@ copied. Each step once, recorded.
// The patient's surname appears in the subject and body, as on booking notices;
// the full details travel only in the attached quote.

const MODEL = process.env.QUOTE_MODEL || process.env.PO_VISION_MODEL || 'claude-opus-5'
const CUSTOMER = process.env.QUOTE_CUSTOMER || 'Centre for Neurosurgery'
const SENDER = { name: 'Brenton Lovering', email: process.env.QUOTE_SENDER || 'brenton@technomed.com.au' }
export const DISCOUNT = 20
const KEY = id => `quote:req:${id}`
const LOG = 'quote:req:log'
const LOCK = 'quote:auto:lock'
const SENT = new Set(['SENT', 'ACCEPTED', 'INVOICED'])

// Where the team already files them (seen in Dropbox, 5 Nov 2026); anyone else
// gets the same shape under their own surgeon folder.
const FOLDERS = {
  thani: '/ALL SURGEON USAGE/SPINE Usage/THANI - SPINE/Thani Self Funding Quotes',
  ibbett: '/ALL SURGEON USAGE/SPINE Usage/IBBETT - SPINE/Self Funding Quotes',
  gupta: '/ALL SURGEON USAGE/SPINE Usage/GUPTA - SPINE/Gupta Self Funding Quotes',
  hannan: '/ALL SURGEON USAGE/SPINE Usage/HANNAN - SPINE/Self Funding Quotes - Hannan'
}
const clean = s => String(s || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()

export function quoteFolder(surgeon) {
  const surname = clean(String(surgeon || '').replace(/^dr\.?\s+/i, '').split(' ').pop())
  if (!surname) return '/ALL SURGEON USAGE/SPINE Usage/Self-funding Quotes - Surgeon Unknown'
  const known = FOLDERS[surname.toLowerCase()]
  if (known) return known
  const title = surname[0].toUpperCase() + surname.slice(1).toLowerCase()
  return `/ALL SURGEON USAGE/SPINE Usage/${surname.toUpperCase()} - SPINE/${title} Self Funding Quotes`
}

/**
 * The patient's case folder, where the usage will be filed too (Brent, 8 Dec
 * 2026: "The quote should go to a folder the same as a case usage folder … then
 * everything for that patient lives in one place"). CNS operate only at
 * Calvary. An existing case folder for that patient and day is used; else the
 * name the usage would get. Needs the surgeon (one the portal knows) and the
 * surgery day; without them, null - the old self-funding folder is used.
 */
export function quoteCaseFolder({ patient, surgeon, procedure, date }, existing = []) {
  const iso = isoDay(date)
  const surgeonSurname = knownSurgeon(surgeon, { near: false })
  const patientSurname = String(patient || '').trim().split(/\s+/).pop()
  if (!iso || !surgeonSurname || !patientSurname) return null
  const built = buildFolderName({ patientSurname, date: iso, surgeonSurname, procedure, hospital: 'CLV', items: [] })
  const folderName = existing[0] || built
  const month = monthFolder(iso)
  return { folderName, path: caseFolderPath({ surgeonSurname, monthFolder: month, folderName }), surgeonSurname, monthFolder: month, built }
}

/** "15/12/2026" or "2026-12-15" → "2026-12-15", else ''. */
export function isoDay(d) {
  const t = String(d || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}

// A case folder the quote made, before any usage: the usage save files into
// it instead of calling it someone else's case (api/usage/agent.js).
const QUOTE_FOLDER_KEY = name => `quote:casefolder:${String(name || '').toLowerCase()}`
export async function quoteMadeFolders(names = []) {
  if (!names.length) return []
  const got = await redis('MGET', ...names.map(QUOTE_FOLDER_KEY)).catch(() => [])
  return names.filter((_, i) => got?.[i])
}

export function quoteFileName(patient, number) {
  return `${clean(patient) || 'Patient'} Self Funding Quote ${String(number || '').replace(/-/g, '')}.pdf`.replace(/\s+\./, '.')
}

/** Every distributor with a product on the quote, from what each line says. */
/** A Boost allograft line: never discounted. */
export function isBoostLine(l = {}) {
  return detectDistributor(`${l.description || ''} ${l.code || ''}`) === 'device_boost'
}

export function distributorsOnQuote(lines = []) {
  const keys = new Set()
  for (const l of lines) {
    const text = `${l.description || ''} ${l.code || ''}`
    const k = detectDistributor(text) || distributorsForKit(text)[0]
    if (k && DISTRIBUTORS[k]) keys.add(k)
  }
  return [...keys]
}

/**
 * The model's choice, checked against the templates. Lines and prices come
 * only from the chosen template: a quantity may change (levels), a line may
 * be dropped, nothing may be invented or repriced. 20% off every line that
 * carries a distributor's product unless the template says otherwise.
 *
 * Prices (Brent, 5 Nov 2026, "option 2"): from Toni's distributor price list
 * when the line's code is on it; otherwise the template's price, and the
 * line is flagged so a person checks it before the quote is sent.
 */
// A template's line wording says how many levels it was written for ("3 level
// fixation"); the quantities follow the case, so the wording must too
// (Brent, 16 Dec 2026: a single-level PLIF quoted as three levels).
const NUMBER_WORDS = { one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5, six: 6 }
const SPINE = ['C1','C2','C3','C4','C5','C6','C7','T1','T2','T3','T4','T5','T6','T7','T8','T9','T10','T11','T12','L1','L2','L3','L4','L5','S1']
export function levelCount(text) {
  const t = String(text || '')
  const said = t.match(/\b(\d|one|single|two|double|three|four|five|six)[\s-]*levels?\b/i)
  if (said) return NUMBER_WORDS[said[1].toLowerCase()] || Number(said[1])
  const span = t.toUpperCase().match(/\b([CTLS]\d{1,2})\s*[-\/–]\s*([CTLS]?\d{1,2})\b/)
  if (span) {
    const a = SPINE.indexOf(span[1])
    let b = span[2]
    if (/^\d/.test(b)) b = span[1][0] + b
    const j = SPINE.indexOf(b)
    if (a >= 0 && j > a) return j - a
  }
  return 0
}
export function withLevels(description, levels) {
  if (!levels) return description
  const word = levels === 1 ? 'Single' : String(levels)
  return String(description || '').replace(/\b(\d|one|single|two|double|three|four|five|six)([\s-]*)(levels?)\b/gi,
    (m, n, gap, lv) => (NUMBER_WORDS[n.toLowerCase()] || Number(n)) === levels ? m
      : `${/^[a-z]/.test(n) ? word.toLowerCase() : word}${gap}${levels === 1 ? lv.replace(/s$/i, '') : (lv.endsWith('s') || lv.endsWith('S') ? lv : lv + 's')}`)
}

export function checkPlan(plan, templates, { prices = null } = {}) {
  const hold = reason => ({ ok: false, reason })
  if (!plan || plan.hold) return hold(plan?.hold || 'No reading of the request')
  const tpl = templates.find(t => t.id === plan.templateId)
  if (!tpl) return hold('No quote template matches this request')
  const byKey = new Map(tpl.lines.map(l => [`${l.code}|${l.description}`.toLowerCase(), l]))
  const byCode = new Map(tpl.lines.filter(l => l.code).map(l => [l.code.toLowerCase(), l]))
  const lines = []
  const flags = []
  const levels = levelCount(plan.levels || plan.procedure)
  for (const l of plan.lines || []) {
    const from = byKey.get(`${l.code || ''}|${l.description || ''}`.toLowerCase()) || (l.code && byCode.get(String(l.code).toLowerCase()))
    if (!from) return hold(`A line not in the "${tpl.title || tpl.number}" template was proposed: ${l.description || l.code}`)
    const quantity = Number(l.quantity)
    if (!(quantity > 0)) continue
    // Boost never attracts the discount (Brent, 13 Dec 2026), whatever the
    // template carries; every other distributor's product gets 20%.
    // The quote as it is in Xero (Brent, 16 Dec 2026: amended there by hand)
    // keeps its own prices, discounts and wording.
    const discount = tpl.current ? Number(from.discount) || 0 : isBoostLine(from) ? 0 : (from.discount || (distributorsOnQuote([from]).length ? DISCOUNT : 0))
    let unitPrice = Number(from.unitPrice)
    if (prices && !tpl.current) {
      const lp = listPrice(from.code, prices)
      if (lp.found) {
        unitPrice = lp.price
        // A template code written a character off the list (AB00955-xxxxx) is
        // priced quietly - Brent, 8 Dec 2026: "just ignore that".
      } else flags.push({ code: from.code || '', description: from.description || '', price: unitPrice,
        reason: lp.ambiguous ? 'several prices on the price list for this code — template price used' : 'not on the price list — template price used' })
    }
    lines.push({ code: from.code, description: tpl.current ? from.description : withLevels(from.description, levels), quantity, unitPrice, discount })
  }
  if (!lines.length) return hold('No lines left after matching the template')
  return { ok: true, template: tpl, lines, flags }
}

const PROMPT = `You prepare self-funding (uninsured) implant quotes for TechnoMed, a surgical implant distributor in Tasmania.
Below is a quote request from a neurosurgery practice (CNS), then TechnoMed's quote TEMPLATES (id, title, summary, lines).
Choose the ONE template that best fits the operation, surgeon and number of levels. Copy its lines exactly (code and description unchanged).
You may change a quantity only where the levels differ from the template (e.g. two-level fixation needs more screws than one-level), and you may drop a line the operation clearly does not need. Never add a line that is not in the chosen template.
Reply with JSON only:
{"templateId":"", "surgeon":"", "patient":"", "surgeryDate":"", "procedure":"", "levels":"", "system":"", "lines":[{"code":"","description":"","quantity":0}], "why":"", "hold":"", "requesterName":"", "differences":[]}
- patient: the patient's name exactly as written in the request ("" if none).
- surgeryDate: the day of the operation as YYYY-MM-DD if the request names it, else "". The request is about an operation coming up: a day without a year ("next Tuesday 15 December") is the next such day after TODAY.
- surgeon: the operating surgeon, as written in the request. Surgeons are often named by first name: Imogen is Ibbett, Nova is Thani, Ankush is Gupta, Jens is JPW ("Imogen is booking a case" means Ibbett is operating). The person who signs the request (e.g. Kathy) is the practice's booking officer, never the surgeon; if it does not say, the surgeon the chosen template is for (its title or summary names them, e.g. "Thani Diplomat" → Thani); "" only if neither says.
- If a BOOKING ON TECHNOMED'S CALENDAR is given, it is this patient's case: take the surgeon, procedure, levels and system from it wherever the request does not say. Do not hold for anything the booking answers.
- hold: a short reason if no template fits well enough to quote safely; otherwise "".
- Quantities follow the operation: a pedicle screw fixation needs two screws per vertebra instrumented (T9-T11 is three vertebrae, two levels → 6 screws), with a set screw per screw and two rods. If the request asks for a different number than the operation needs, quote what the operation needs and say so in differences.
- requesterName: the first name the request is signed with (e.g. "Kathy"), else "".
- differences: short sentences addressed to the requester, one for each place the quote differs from what the request asked (e.g. "You asked for 4 Diplomat screws; a T9–T11 fixation is two levels and needs 6, so we have quoted 6."). [] when none.
- If an INSTRUCTION FROM TECHNOMED is given, follow it — it overrides the request.`

/** The booking's facts as lines the reader can use, or ''. */
export function bookingNote(b) {
  if (!b) return ''
  return ['BOOKING ON TECHNOMED\'S CALENDAR FOR THIS PATIENT (use it for whatever the request leaves out)',
    `Date: ${b.date || ''}`, `Surgeon: ${b.surgeon || ''}`, `Hospital: ${b.hospital || ''}`,
    `Procedure: ${b.procedure || ''}`, `Kit: ${b.kit || ''}`].join('\n')
}

async function plan(request, templates, booking = null, instruction = '') {
  const list = templates.map(t => ({ id: t.id, title: t.title, summary: t.summary, lines: t.lines.map(l => ({ code: l.code, description: l.description, quantity: l.quantity })) }))
  const reply = await askClaude({
    feature: 'self-funding-quote',
    whenUnavailable: 'The quote request could not be read automatically — make the quote by hand.',
    timeoutMs: 40000,
    request: {
      model: MODEL, max_tokens: 3000, thinking: { type: 'adaptive' },
      messages: [{ role: 'user', content: `TODAY: ${todayStr()}\n\nREQUEST\nFrom: ${request.from}\nSubject: ${request.subject}\n\n${request.text}\n\n${bookingNote(booking)}\n\n${instruction ? `INSTRUCTION FROM TECHNOMED (overrides the request)\n${String(instruction).slice(0, 1000)}\n\n` : ''}TEMPLATES\n${JSON.stringify(list).slice(0, 60000)}\n\n${PROMPT}` }]
    }
  })
  const text = reply.content.filter(b => b.type === 'text').map(b => b.text).join('')
  try { return JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] || '{}') } catch { return {} }
}

export function quoteSummary(p) {
  return [`Surgeon: ${p.surgeon || 'TBC'}`, `Patient: ${p.patient || 'TBC'}`, `Date: ${p.date || 'TBC'}`,
    `Procedure: ${p.procedure || 'TBC'}${p.levels ? ` (${p.levels})` : ''}`, `Kit/System: ${p.system || 'TBC'}`].join('\n')
}

async function save(id, entry) {
  await redisSetBody(KEY(id), JSON.stringify({ ...entry, at: new Date().toISOString() }))
  await redis('LPUSH', LOG, id).catch(() => {})
  await redis('LTRIM', LOG, '0', '199').catch(() => {})
}

export async function quoteRecords(ids = []) {
  if (!ids.length) return {}
  const got = await redis('MGET', ...ids.map(KEY)).catch(() => [])
  const out = {}
  ids.forEach((id, i) => { try { if (got?.[i]) out[id] = JSON.parse(got[i]) } catch { /* none */ } })
  return out
}

export async function forgetQuoteRequest(id) { await redis('DEL', KEY(id)) }

/**
 * A quote already in Xero for this patient — made by hand, or before the
 * portal did this. The patient's surname in its title, summary or reference
 * is enough: a duplicate draft is worse than a request left to a person.
 */
export function alreadyQuoted(patient, quotes = []) {
  const surname = String(patient || '').trim().split(/\s+/).pop()
  if (!surname || surname.length < 3) return null
  const re = new RegExp(`\\b${surname.replace(/[^A-Za-z'-]/g, '')}\\b`, 'i')
  return quotes.find(q => q.status !== 'DELETED' && re.test(`${q.title} ${q.summary} ${q.reference}`)) || null
}

/**
 * Surgeon / Patient / Procedure as written on the quote itself. The quote a
 * person checked and sent from Xero is the truth; what the portal read from
 * the request email is only its first guess (Lewis, 5 Nov 2026: the email did
 * not name the surgeon, the quote did, and Signus were told "TBC").
 */
export function fromSummary(summary = '', { date = false } = {}) {
  const out = {}
  for (const [key, label] of [['surgeon', 'surgeon'], ['patient', 'patient'], ['procedure', 'procedure'], ...(date ? [['date', 'date']] : [])]) {
    const m = new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, 'im').exec(String(summary))
    const v = m?.[1].trim()
    if (v && !/^(tbc|tba|to be confirmed|unknown)$/i.test(v)) out[key] = v
  }
  return out
}

/** Step 2 for one drafted quote: once sent, file it and tell the distributors. */
// `persist` saves progress as each step lands: the record of who had the
// heads-up used to be written only at the end, so one failed email meant the
// distributors before it were emailed again on the next pass.
async function followUp(id, rec, persist = async () => {}) {
  const q = await getQuote(rec.quoteId)
  if (!q) return { ...rec, status: 'gone', reason: 'The quote is no longer in Xero' }
  if (!SENT.has(q.status)) return rec
  let next = { ...rec, ...fromSummary(q.summary), quoteNumber: q.number, sentSeen: rec.sentSeen || new Date().toISOString() }
  const pdf = await quotePdf(q.id)
  if (!next.filed && dropboxConfigured()) {
    next = await fileInCaseFolder(next, q, pdf)
    await persist(next)
  }
  return notifyDistributors(id, next, q, pdf, persist)
}

/** The quote's PDF into the patient's case folder (or the self-funding folder). */
async function fileInCaseFolder(rec, q, pdf) {
  const next = { ...rec }
  {
    const date = next.surgeryDate || fromSummary(q.summary, { date: true }).date
    let folder = quoteFolder(next.surgeon)
    const plan = quoteCaseFolder({ ...next, date })
    if (plan) {
      const existing = await caseFoldersOnDay({ surgeonSurname: plan.surgeonSurname, monthFolder: plan.monthFolder, folderName: plan.built }).catch(() => [])
      const caseFolder = quoteCaseFolder({ ...next, date }, existing)
      folder = caseFolder.path
      if (!existing.length) await redis('SET', QUOTE_FOLDER_KEY(caseFolder.folderName), q.number).catch(() => {})
      next.caseFolder = caseFolder.folderName
    }
    await ensureFolder(folder)
    const path = `${folder}/${quoteFileName(next.patient, q.number)}`
    await uploadFile(path, Buffer.from(pdf, 'base64'))
    next.filed = true
    next.filedPath = path
    await rememberQuoteFile(q.number, path)
  }
  return next
}

async function notifyDistributors(id, next, q, pdf, persist) {
  const keys = distributorsOnQuote(q.lines)
  const done = new Set(next.notified || [])
  // A second heads-up for the same request is an amended quote, whichever
  // path sends it (Brent, 9 Dec 2026: Signus were not told it was amended).
  const toldBefore = key => redis('GET', `quote:headsup:${id}:${key}`).then(v => Boolean(v)).catch(() => false)
  for (const key of keys) {
    if (done.has(key)) continue
    const amendedForThem = Boolean(next.amended) || await toldBefore(key)
    const d = DISTRIBUTORS[key]
    const surname = String(next.patient || '').trim().split(/\s+/).pop() || 'patient'
    const lines = [`Hi ${d.name} team,`, '',
      amendedForThem
        ? `Just a heads up — we have sent CNS the attached amended quote (${q.number}) for a self-funding patient. It replaces the one we sent earlier.`
        : 'Just a heads up — we have sent CNS the attached quote for a self-funding patient.', '',
      `Surgeon: ${next.surgeon || 'TBC'}`, `Patient: ${surname}`, `Procedure: ${next.procedure || 'TBC'}`, `Date: ${next.surgeryDate || fromSummary(q.summary, { date: true }).date || 'to be confirmed'}`, '',
      key === 'device_boost'
        ? 'No discount applies to Boost. We will mark the usage SELF FUNDING and attach the quote when the case goes ahead.'
        : 'Our standing 20% self-funding discount has been applied to your products. We will mark the usage SELF FUNDING and attach the quote when the case goes ahead.']
    await sendBookingNotice({
      to: d.to, subject: `${amendedForThem ? 'Amended self-funding quote' : 'Self-funding quote sent'} — ${surname}${next.surgeon ? ` · ${next.surgeon}` : ''}`,
      text: lines.join('\n'), html: lines.map(l => (l ? `<p style="margin:0 0 6px">${escapeHtml(l)}</p>` : '')).join(''),
      sender: SENDER, caseId: `quote:${q.number}`, label: `Self-funding quote ${q.number} → ${d.name}`, badge: 'Self-funding quote',
      attachments: [{ filename: quoteFileName(next.patient, q.number), content: pdf, content_type: 'application/pdf' }]
    })
    await redis('SET', `quote:headsup:${id}:${key}`, q.number, 'EX', String(400 * 86400)).catch(() => {})
    done.add(key)
    next = { ...next, notified: [...done] }
    await persist(next)
  }
  next.notified = [...done]
  next.status = 'sent'
  return next
}

// Where each sent quote was filed, by its number, so the booking's Self
// funding chip can open it (Brent, 8 Dec 2026).
const FILE_KEY = number => `quote:file:${String(number || '').toUpperCase()}`
export const QUOTE_NUMBER = /^QU-?\d{2,8}$/i
async function rememberQuoteFile(number, path) {
  if (QUOTE_NUMBER.test(String(number || '')) && path) await redis('SET', FILE_KEY(number), path)
}
export async function quoteFilePath(number) {
  if (!QUOTE_NUMBER.test(String(number || ''))) return null
  const path = await redis('GET', FILE_KEY(number))
  // Only a quote this portal filed: in a self-funding quotes folder, or in a
  // case folder under its own name ("… Self Funding Quote QU0509.pdf").
  return typeof path === 'string' && (/self[\s-]*funding quotes?\//i.test(path) || /self funding quote qu-?\d+\.pdf$/i.test(path)) && /\.pdf$/i.test(path) ? path : null
}

/**
 * The quote PDF to go with a usage (Brent, 16 Dec 2026: Freshney's usage went
 * without QU-0508 — it was sent on 4 Dec, before the portal noted where each
 * quote PDF is filed, and the path it worked out afterwards did not open).
 * The PDF the portal filed first; if that cannot be found or read, the quote
 * itself from Xero by its number — only a quote Xero has as sent. Base64, or
 * null.
 */
export async function quotePdfForUsage(number, deps = {}) {
  const want = String(number || '').toUpperCase()
  if (!QUOTE_NUMBER.test(want)) return null
  const d = {
    filedPath: quoteFilePath, download: p => downloadFile(p, { portalFiled: true }),
    quotes: () => quotesFor(CUSTOMER), pdf: quotePdf, log: (...a) => console.error(...a), ...deps
  }
  try {
    const path = await d.filedPath(want)
    if (path) return Buffer.from(await d.download(path)).toString('base64')
  } catch (err) { d.log('filed quote not read, asking Xero:', err.message) }
  const bare = n => String(n || '').toUpperCase().replace(/-/g, '')
  const q = (await d.quotes()).find(x => bare(x.number) === bare(want) && SENT.has(x.status))
  return q ? d.pdf(q.id) : null
}

/**
 * Every self-funding usage keeps its quote in its own case folder (Brent,
 * 16 Dec 2026: "The quote is not in Dropbox. Find it in Xero and put it in
 * Dropbox" — Freshney's QU-0508 had never been filed where the portal could
 * open it). For each recent usage whose booking named a quote, once: the PDF
 * (the filed copy, else Xero) goes into the usage's case folder as
 * "{Surname} Self Funding Quote QU0508.pdf", never over a file, and becomes
 * the copy the portal opens for that quote. A few a pass.
 */
const USAGE_FILED = id => `quote:usagefiled:${id}`
export async function fileQuotesWithUsages(deps = {}) {
  const d = {
    records: () => getUsageRecordsBulk(300), done: id => redis('GET', USAGE_FILED(id)),
    markDone: (id, path) => redis('SET', USAGE_FILED(id), path), filedPath: quoteFilePath,
    pdf: n => quotePdfForUsage(n), upload: (path, buf) => uploadFile(path, buf, { keep: true }),
    remember: rememberQuoteFile, max: 3, ...deps
  }
  const filed = []
  const wanted = (await d.records()).filter(r => r && !r.removed && r.dropboxPath && QUOTE_NUMBER.test(String(r.selfFundingQuote || '')))
  for (const r of wanted) {
    if (filed.length >= d.max) break
    if (await d.done(r.id)) continue
    const number = String(r.selfFundingQuote).toUpperCase()
    const folder = String(r.dropboxPath).replace(/\/+$/, '')
    const target = `${folder}/${quoteFileName(r.patientSurname, number)}`
    const known = await d.filedPath(number)
    if (known && known.startsWith(`${folder}/`)) { await d.markDone(r.id, known); continue }
    const pdf = await d.pdf(number)
    if (!pdf) continue
    await d.upload(target, Buffer.from(pdf, 'base64'))
    await d.remember(number, target)
    await d.markDone(r.id, target)
    filed.push({ usage: r.id, quote: number })
  }
  return filed
}

// A sent quote marks its booking "Self funding: QU-0492" (Toni via Brent,
// 8 Dec 2026). Looked for on each pass until found, for about three weeks —
// the quote is often sent before the case is booked.
export const MARK_TRIES = 40
async function markBooking(r, rec) {
  if (rec.status !== 'sent' || rec.booking || (rec.markTries || 0) >= MARK_TRIES || !rec.quoteNumber) return null
  const next = { ...rec, markTries: (rec.markTries || 0) + 1 }
  if (rec.filed && !rec.filedPath) {
    next.filedPath = `${quoteFolder(rec.surgeon)}/${quoteFileName(rec.patient, rec.quoteNumber)}`
    await rememberQuoteFile(rec.quoteNumber, next.filedPath)
  }
  const booking = await bookingFor({ patient: rec.patient }, r)
  if (booking?.eventId) {
    const marked = await markSelfFunding({ eventId: booking.eventId, quoteNumber: rec.quoteNumber })
    if (marked.updated || marked.reason === 'already on the booking') next.booking = { date: booking.date, at: new Date().toISOString() }
  }
  return next
}

/** One pass: draft new requests, follow up sent ones. Locked; each step once. */
const ddmmyyyy = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d.split('-').reverse().join('/') : ''

/**
 * The surgery day for the quote's Date line (Brent, 8 Dec 2026: "Why is the
 * date for the quote next year when the patient is having surgery next week" -
 * the case was not booked yet, so the line said TBC and the only date on the
 * quote was its 30-day expiry). The booking's day, else the day the request
 * names, if it is today or within the next year; else ''.
 */
export function surgeryDay(p = {}, booking = null, today = todayStr()) {
  const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))
  if (booking && ok(booking.date)) return ddmmyyyy(booking.date)
  const d = String(p.surgeryDate || '')
  if (!ok(d) || d < today) return ''
  const limit = toDateStr(addCivilDays(parseDateStr(today), 366))
  return d <= limit ? ddmmyyyy(d) : ''
}

/**
 * The words a booking might be under, best first: the surname of the name the
 * reader gave ("Testa, Anna" and "Anna Testa" both), then its other words,
 * then capitalised words of the subject. Titles and short words left out.
 */
export function surnameCandidates(patient = '', subject = '') {
  const NOT = /^(mr|mrs|ms|miss|dr|pt|patient|uninsured|self|funding|funded|quote|quotation|request|urgent|for|re|fw|fwd|the|and|cns|surgery|surgical|implant|implants|please|thanks|thank|quotes|booking|bookings|case|patients)$/i
  const words = t => String(t || '').split(/[^A-Za-z'-]+/).filter(w => w.length >= 3 && !NOT.test(w))
  const name = String(patient || '').trim()
  const first = name.includes(',') ? words(name.split(',')[0]) : words(name).reverse()
  const rest = words(subject).filter(w => /^[A-Z]/.test(w))
  return [...new Set([...first, ...words(name), ...rest].map(w => w.toLowerCase()))].slice(0, 6)
}

/**
 * Whether a booking found by name can be this request's case: it is a case
 * (a surgeon or an operation on it), and on the day the request names, if it
 * names one (Brent, 8 Dec 2026: a quote for next Tuesday took a booking in
 * March from a first name).
 */
export function bookingFits(b, p = {}) {
  if (!b || !(b.surgeon || b.procedure)) return false
  const day = String(p.surgeryDate || '')
  return !/^\d{4}-\d{2}-\d{2}$/.test(day) || b.date === day
}

// Every name looked up at once, the first that fits taken in order (Brent,
// 8 Dec 2026: "Why is it taking so long" - one after another took seconds each).
async function bookingFor(p, r) {
  const names = surnameCandidates(p.patient, r.subject)
  const found = await Promise.all(names.map(surname =>
    findUpcomingBooking({ patientSurname: surname, from: todayStr(), day: p.surgeryDate }).catch(() => null)))
  return found.find(b => bookingFits(b, p)) || null
}

/** The surgeon only when the portal knows them ("Imogen" is Ibbett); a name
 * it does not know is left for a person to fill in. */
export const knownSurgeonOrBlank = name => normaliseSurgeon(String(name || ''), { near: false }) || ''

export async function autoQuotes({ max = 2, by = 'automatic', first = '' } = {}) {
  // Try again waits for a pass already running (opening Invoices starts one),
  // rather than coming back with nothing done.
  let got = await redis('SET', LOCK, by, 'NX', 'EX', '90')
  for (let i = 0; got !== 'OK' && first && i < 12; i++) {
    await new Promise(r => setTimeout(r, 2500))
    got = await redis('SET', LOCK, by, 'NX', 'EX', '90')
  }
  if (got !== 'OK') return { skipped: 'already running' }
  try {
    const { requests } = await listQuoteRequests()
    const records = await quoteRecords(requests.map(r => r.id))
    const drafted = []; const held = []; const followed = []; const failed = []

    // 2 — follow up anything drafted and not yet fully done.
    for (const r of first ? [] : requests) { // Try again does only its own request
      const rec = records[r.id]
      if (!rec || !['drafted', 'sent'].includes(rec.status) || rec.complete) continue
      try {
        const next = await followUp(r.id, rec, progress => save(r.id, progress))
        // A record followed up before (sent from the portal) is finished too.
        if (next !== rec || isComplete(next)) {
          next.complete = isComplete(next)
          await save(r.id, next)
          if (next.status === 'sent' && rec.status !== 'sent') followed.push({ quote: next.quoteNumber, notified: next.notified })
        }
      } catch (err) { failed.push({ request: r.id, error: err.message }) }
    }

    // 2b — put the quote on its booking.
    const marked = []
    const now = first ? {} : await quoteRecords(requests.map(r => r.id))
    for (const r of first ? [] : requests) {
      const rec = now[r.id]
      if (!rec) continue
      try {
        const next = await markBooking(r, rec)
        if (next) { await save(r.id, next); if (next.booking) marked.push({ quote: next.quoteNumber, date: next.booking.date }) }
      } catch (err) { failed.push({ request: r.id, error: err.message }) }
    }

    // 2c — each self-funding usage gets its quote in its own case folder.
    let usageQuotes = []
    if (!first && dropboxConfigured()) {
      usageQuotes = await fileQuotesWithUsages().catch(err => { failed.push({ request: 'usage quotes', error: err.message }); return [] })
    }

    // 1 — draft new requests.
    const todo = requests.filter(r => !records[r.id])
      .sort((a, b) => (b.id === first) - (a.id === first)).slice(0, max)
    if (todo.length) {
      const templates = await quoteTemplates()
      const contact = (await findContacts(CUSTOMER)).find(c => c.name.toLowerCase() === CUSTOMER.toLowerCase())
      const existing = await quotesFor(CUSTOMER).catch(() => [])
      const list = await priceList().catch(err => { console.log('price list unavailable', err.message); return null })
      for (const r of todo) {
        try {
          if (!templates.length) { held.push({ request: r.id, reason: 'No quote templates found in Xero' }); await save(r.id, { status: 'held', reason: 'No quote templates found in Xero' }); continue }
          if (!contact) { held.push({ request: r.id, reason: `No Xero contact named ${CUSTOMER}` }); await save(r.id, { status: 'held', reason: `No Xero contact named ${CUSTOMER}` }); continue }
          let p = await plan(r, templates)
          // Not enough in the email? The calendar may already have the case
          // (Brent, 3 Dec 2026: "The portal has the booking in … so
          // it knows the information it is asking for").
          const booking = await bookingFor(p, r)
          if (booking && (p.hold || !p.surgeon || !p.procedure || !checkPlan(p, templates).ok)) {
            p = { ...(await plan(r, templates, booking)), fromBooking: true }
          }
          p.date = p.date || surgeryDay(p, booking)
          const before = alreadyQuoted(p.patient, existing)
          if (before) { await save(r.id, { status: 'already', reason: `Already quoted in Xero: ${before.number}`, quoteNumber: before.number }); continue }
          const checked = checkPlan(p, templates, { prices: list?.rows || null })
          if (!checked.ok) { held.push({ request: r.id, reason: checked.reason }); await save(r.id, { status: 'held', reason: checked.reason, why: p.why || '', booking: booking ? booking.date : 'none' }); continue }
          const today = todayStr()
          const made = await createDraftQuote({
            contactId: contact.id, title: checked.template.title || 'Self-funding quote',
            reference: [p.procedure, p.levels].filter(Boolean).join(' ').slice(0, 250) || r.subject,
            summary: quoteSummary(p), date: today, expiryDate: toDateStr(addCivilDays(parseDateStr(today), 30)),
            lines: checked.lines
          })
          drafted.push({ request: r.id, quote: made.number, total: made.total })
          // Two requests for the same patient in one pass (Shelley's email to
          // bookings@ and to Brent) must not both be drafted.
          existing.push({ number: made.number, status: 'DRAFT', title: checked.template.title || '', summary: quoteSummary(p), reference: p.patient || '' })
          await save(r.id, { status: 'drafted', quoteId: made.id, quoteNumber: made.number, template: checked.template.title,
            patient: p.patient || '', surgeon: p.surgeon || '', fromBooking: Boolean(p.fromBooking), procedure: [p.procedure, p.levels].filter(Boolean).join(' '), notified: [],
            priceList: list?.file || '', flags: list ? checked.flags : [{ reason: 'Price list could not be read — every price is from the template' }] })
        } catch (err) {
          if (err.code === 'permission') throw err
          failed.push({ request: r.id, error: err.message })
        }
      }
    }
    console.log('quote auto', JSON.stringify({ drafted: drafted.length, held: held.length, followed: followed.length, failed: failed.length }))
    return { drafted, held, followed, marked, usageQuotes, failed }
  } finally {
    await redis('DEL', LOCK).catch(() => {})
  }
}


// ─── Prepare a quote by hand, and reply to the requester (Brent, 8 Dec 2026) ──
// "I want a quote generated from Kathy's email request. She says 4 diplomat
// screws, but the quote should be a 2 level Pedicle screw fixation so 6 screws
// … make it in the portal so I can generate the quote and also send an
// editable reply to her when the quote is sent."
//
//  quote-plan   the portal's reading of one request (optionally with an
//               instruction), checked against the templates and the price
//               list, with a drafted reply. Nothing saved.
//  quote-draft  the lines a person settled on — still only that template's
//               lines, at list prices — as a DRAFT quote in Xero, and the reply
//               kept on the record.
//  quote-reply  once the quote is SENT in Xero, the reply goes to whoever sent
//               the request (from the mailbox, never from the screen), in
//               their thread, from Brent, bookings@ copied, the quote attached.
//               Once.

async function requestById(id) {
  const { requests } = await listQuoteRequests()
  const r = requests.find(x => x.id === id)
  if (!r) throw Object.assign(new Error('That request is no longer in bookings@ or brenton@'), { code: 'missing' })
  return r
}

/** The reply's first draft: a greeting, the quote, what differs, a question. */
export function replyDraft({ requesterName = '', patient = '', quoteNumber = '', differences = [] } = {}) {
  const surname = String(patient || '').trim().split(/\s+/).pop()
  const lines = [`Hi ${requesterName || 'there'},`, '',
    `Thanks for the quote request${surname ? ` for ${surname}` : ''}. The quote${quoteNumber ? ` (${quoteNumber})` : ''} has been sent through and is attached.`]
  const diff = (differences || []).map(d => String(d || '').trim()).filter(Boolean)
  if (diff.length) lines.push('', ...diff, '', 'Please let me know if that is not right and I will amend it.')
  return lines.join('\n')
}

const withLock = async (by, fn) => {
  let got = await redis('SET', LOCK, by, 'NX', 'EX', '90')
  for (let i = 0; got !== 'OK' && i < 12; i++) {
    await new Promise(r => setTimeout(r, 2500))
    got = await redis('SET', LOCK, by, 'NX', 'EX', '90')
  }
  if (got !== 'OK') throw Object.assign(new Error('The portal is reading quote requests right now — try again in a minute'), { code: 'busy' })
  try { return await fn() } finally { await redis('DEL', LOCK).catch(() => {}) }
}

// One reading, never two (Brent, 8 Dec 2026: the screen said "Load failed" -
// reading the request, then again with the booking, ran past the function's
// time). The booking is looked for first, by the name already read or the
// subject, each look capped, so the reader is asked once.
const within = (ms, promise) => Promise.race([promise, new Promise(r => setTimeout(() => r(null), ms))])

/** Each template's lines as the quote would price them, for the picker. */
export function pricedTemplates(templates, prices) {
  return templates.map(t => {
    const checked = checkPlan({ templateId: t.id, lines: t.lines }, templates, { prices })
    return { id: t.id, title: t.label || t.title || t.number, lines: checked.ok ? checked.lines : [] }
  })
}

/**
 * The quote as Xero has it now, as a template of its own (Brent, 16 Dec 2026:
 * "I have amended the quote in xero … it keeps wanting to default back to 3
 * level fixation with PLIF"). Amending starts from it, not from a template.
 */
export function currentAsTemplate(q) {
  if (!q?.id) return null
  return { id: `current:${q.id}`, title: q.title || 'Self-funding quote', label: `As it is in Xero now (${q.number})`, number: q.number, current: true, lines: q.lines || [] }
}

export async function planQuote(id, { instruction = '', amend = false } = {}) {
  const [r, found, list, records] = await Promise.all([
    requestById(id), quoteTemplates(), priceList().catch(() => null), quoteRecords([id]).catch(() => ({}))
  ])
  const rec = records[id] || {}
  const current = amend && rec.quoteId ? currentAsTemplate(await getQuote(rec.quoteId).catch(() => null)) : null
  const templates = current ? [current, ...found] : found
  if (!templates.length) throw new Error('No quote templates found in Xero')
  let booking = await within(8000, bookingFor({ patient: rec.patient || '' }, r).catch(() => null))
  const p = { ...(await plan(r, templates, booking, instruction)), fromBooking: Boolean(booking) }
  if (booking && !bookingFits(booking, p)) { booking = null; p.fromBooking = false }
  if (!booking && p.patient) booking = await within(8000, bookingFor(p, r).catch(() => null))
  p.surgeon = knownSurgeonOrBlank(p.surgeon) || (booking?.surgeon || '')
  p.date = p.date || surgeryDay(p, booking)
  const checked = current
    ? checkPlan({ templateId: current.id, lines: current.lines }, templates)
    : checkPlan(p, templates, { prices: list?.rows || null })
  return {
    request: { id: r.id, subject: r.subject, from: r.from, receivedAt: r.receivedAt, text: r.text },
    reading: { patient: p.patient || rec.patient || '', surgeon: p.surgeon || '', procedure: p.procedure || '', levels: p.levels || '', system: p.system || '', date: p.date || '', why: p.why || '' },
    templateId: checked.ok ? checked.template.id : (p.templateId || ''),
    template: checked.ok ? (checked.template.label || checked.template.title) : '',
    lines: checked.ok ? checked.lines : [],
    flags: checked.ok ? checked.flags : [],
    hold: checked.ok ? '' : checked.reason,
    templates: pricedTemplates(templates, list?.rows || null),
    booking: booking ? { date: booking.date, surgeon: booking.surgeon, procedure: booking.procedure } : null,
    reply: replyDraft({ requesterName: p.requesterName, patient: p.patient, differences: p.differences }),
    priceList: list?.file || ''
  }
}

export async function draftQuoteFromPlan(id, { templateId, lines = [], reading = {}, reply = '', confirmDuplicate = false, amend = false }, by = 'portal') {
  const r = await requestById(id)
  return withLock(by, async () => {
    // A draft the portal already made for this request is redone in place
    // while it is still a draft — never a second quote.
    const existingRec = (await quoteRecords([id]))[id]
    const redo = existingRec?.quoteId && ['drafted', 'sent'].includes(existingRec.status) ? existingRec : null
    const templates = await quoteTemplates()
    if (redo && String(templateId || '') === `current:${redo.quoteId}`) {
      const current = currentAsTemplate(await getQuote(redo.quoteId))
      if (current) templates.unshift(current)
    }
    const contact = (await findContacts(CUSTOMER)).find(c => c.name.toLowerCase() === CUSTOMER.toLowerCase())
    if (!contact) throw new Error(`No Xero contact named ${CUSTOMER}`)
    const p = {
      templateId, lines: (lines || []).map(l => ({ code: String(l.code || ''), description: String(l.description || ''), quantity: Number(l.quantity) || 0 })),
      patient: String(reading.patient || '').slice(0, 80), surgeon: String(reading.surgeon || '').slice(0, 60),
      procedure: String(reading.procedure || '').slice(0, 200), levels: String(reading.levels || '').slice(0, 60),
      system: String(reading.system || '').slice(0, 80), date: String(reading.date || '').slice(0, 20)
    }
    if (!confirmDuplicate && !redo) {
      const before = alreadyQuoted(p.patient, await quotesFor(CUSTOMER).catch(() => []))
      if (before) throw Object.assign(new Error(`There is already a quote for ${p.patient} in Xero: ${before.number}`), { code: 'duplicate', existing: before.number })
    }
    const list = await priceList().catch(() => null)
    const checked = checkPlan(p, templates, { prices: list?.rows || null })
    if (!checked.ok) throw new Error(checked.reason)
    const today = todayStr()
    const fields = {
      contactId: contact.id, title: checked.template.title || 'Self-funding quote',
      reference: [p.procedure, p.levels].filter(Boolean).join(' ').slice(0, 250) || r.subject,
      summary: quoteSummary(p), date: today, expiryDate: toDateStr(addCivilDays(parseDateStr(today), 30)),
      lines: checked.lines
    }
    // Amending a quote already sent (Brent, 9 Dec 2026): the same quote,
    // changed in Xero, then sent again with the reply, filed over the old PDF
    // and the distributors told it was amended.
    const amending = Boolean(amend && redo && redo.status === 'sent')
    const made = redo ? await updateDraftQuote({ quoteId: redo.quoteId, ...fields, allowSent: amending }) : await createDraftQuote(fields)
    const rec = { ...(redo || {}), status: 'drafted', quoteId: made.id, quoteNumber: made.number, template: checked.template.title,
      patient: p.patient, surgeon: p.surgeon, procedure: [p.procedure, p.levels].filter(Boolean).join(' '), surgeryDate: p.date, notified: [],
      priceList: list?.file || '', flags: list ? checked.flags : [{ reason: 'Price list could not be read — every price is from the template' }],
      by, prepared: true, ...(redo ? { redoneAt: new Date().toISOString() } : {}),
      ...(amending ? { amended: (redo.amended || 0) + 1, amendedAt: new Date().toISOString(), filed: false, complete: false } : {}),
      // Renumbered by Xero: the booking's Self funding line is written again.
      ...(redo && redo.quoteNumber && made.number && made.number !== redo.quoteNumber ? { booking: null, markTries: 0, replaces: redo.quoteNumber } : {}),
      reply: { text: String(reply || '').slice(0, 4000), status: 'waiting' } }
    await save(id, rec)
    return { quote: made, record: rec }
  })
}

/**
 * Send the quote from the portal (Brent, 8 Dec 2026: "I rather the idea of the
 * portal sending the email to Kathy as long as a copy goes to bookings@ … the
 * quote being saved to Dropbox and the calendar updated"). Marks the quote
 * Sent in Xero (Xero emails nobody), sends the reply with the PDF to whoever
 * asked, bookings@ copied, then at once: files it in the case folder, tells the
 * distributors, flags the booking. A failure after the email is left for the
 * next pass, which does the same steps.
 */
/**
 * Xero's copy of a sent quote filed again over the portal's copies (Brent,
 * 16 Dec 2026: amended in Xero, "readd it to the dropbox folder"). Nothing is
 * changed in Xero and nobody is emailed. Every copy the portal filed — the
 * record's, and the one the quote number opens (the usage's case folder) — is
 * written over; with none, it is filed as a new quote would be.
 */
export async function refileQuote(id, deps = {}) {
  const d = { records: quoteRecords, quote: getQuote, pdf: quotePdf, filedPath: quoteFilePath,
    upload: (path, buf) => uploadFile(path, buf), remember: rememberQuoteFile, save, ...deps }
  const rec = (await d.records([id]))[id]
  if (!rec?.quoteId) throw new Error('There is no quote for this request')
  const q = await d.quote(rec.quoteId)
  if (!q) throw new Error('The quote is no longer in Xero')
  if (!SENT.has(q.status)) throw Object.assign(new Error('Only a sent quote is filed — send it first'), { code: 'not-sent' })
  const pdf = Buffer.from(await d.pdf(q.id), 'base64')
  const paths = [...new Set([rec.filedPath, await d.filedPath(q.number), rec.quoteNumber && rec.quoteNumber !== q.number ? await d.filedPath(rec.quoteNumber) : ''].filter(Boolean))]
  let next = { ...rec, quoteNumber: q.number }
  if (paths.length) {
    for (const path of paths) await d.upload(path, pdf)
    await d.remember(q.number, paths[paths.length - 1])
    next = { ...next, filed: true, filedPath: next.filedPath || paths[0] }
  } else {
    if (!dropboxConfigured()) throw new Error('Dropbox is not connected')
    next = await fileInCaseFolder({ ...next, filed: false }, q, pdf.toString('base64'))
  }
  next = { ...next, refiledAt: new Date().toISOString(), refiled: paths.length ? paths : [next.filedPath] }
  await d.save(id, next)
  return { record: next, files: next.refiled }
}

/** A quote is finished once it is sent and filed (or there is no Dropbox). */
export function isComplete(rec) {
  return rec?.status === 'sent' && Boolean(rec.filed || !dropboxConfigured())
}

export async function sendQuoteToRequester(id, text, by = 'portal') {
  const rec = (await quoteRecords([id]))[id]
  if (!rec?.quoteId) throw new Error('Draft the quote first')
  if (rec.reply?.status === 'sent') throw Object.assign(new Error('The quote has already been sent'), { code: 'duplicate' })
  const q = await getQuote(rec.quoteId)
  if (!q) throw new Error('The quote is no longer in Xero')
  if (q.status === 'DRAFT') await markQuoteSent(q)
  else if (!SENT.has(q.status)) throw new Error(`${q.number} is ${String(q.status).toLowerCase()} in Xero`)
  let next = await sendQuoteReply(id, text, by)
  try {
    next = await withLock(by, async () => {
      let n = await followUp(id, next, async step => save(id, step))
      // Done once sent and filed, so it leaves the waiting list (Brent, 9 Dec 2026).
      n = { ...n, complete: isComplete(n) }
      await save(id, n)
      const marked = await markBooking(await requestById(id), n).catch(() => null)
      if (marked) { n = marked; await save(id, n) }
      return n
    })
  } catch (err) {
    next = { ...next, followUpError: err.message }
  }
  return next
}

/** Keep an edited reply on the record, before it is sent. */
export async function saveQuoteReply(id, text) {
  const rec = (await quoteRecords([id]))[id]
  if (!rec?.quoteId) throw new Error('Draft the quote first')
  if (rec.reply?.status === 'sent') throw Object.assign(new Error('The reply has already been sent'), { code: 'duplicate' })
  const next = { ...rec, reply: { ...(rec.reply || {}), text: String(text || '').slice(0, 4000), status: 'waiting' } }
  await save(id, next)
  return next
}

/** The address in a From header: "Kathy" <k@x> → k@x. */
export function addressOf(from = '') {
  const m = /<([^>]+)>/.exec(String(from)) || /([^\s<>"]+@[^\s<>"]+)/.exec(String(from))
  return m ? m[1].trim().toLowerCase() : ''
}

export async function sendQuoteReply(id, text, by = 'portal') {
  const rec = (await quoteRecords([id]))[id]
  if (!rec?.quoteId) throw new Error('Draft the quote first')
  if (rec.reply?.status === 'sent') throw Object.assign(new Error('The reply has already been sent'), { code: 'duplicate' })
  const q = await getQuote(rec.quoteId)
  if (!q) throw new Error('The quote is no longer in Xero')
  if (!SENT.has(q.status)) throw Object.assign(new Error(`Send ${q.number} from Xero first — it is still ${String(q.status).toLowerCase()}`), { code: 'not-sent' })
  const r = await requestById(id)
  const to = addressOf(r.from)
  if (!to) throw new Error('Could not read who sent the request')
  const body = String(text ?? rec.reply?.text ?? '').trim()
  if (!body) throw new Error('Write the reply first')
  const claim = await redis('SET', `quote:reply:${id}${rec.amended ? `:${rec.amended}` : ''}`, by, 'NX', 'EX', '120')
  if (claim !== 'OK') throw Object.assign(new Error('The reply is being sent'), { code: 'duplicate' })
  try {
    const pdf = await quotePdf(q.id)
    const subject = /^re:/i.test(r.subject || '') ? r.subject : `Re: ${r.subject || 'Quote request'}`
    await sendBookingNotice({
      to: [to], subject, text: body, sender: SENDER, caseId: `quote:${q.number}`,
      label: `Quote reply ${q.number} → CNS`, badge: 'Self-funding quote',
      attachments: [{ filename: quoteFileName(rec.patient, q.number), content: pdf, content_type: 'application/pdf' }],
      headers: r.messageId ? { 'In-Reply-To': r.messageId, References: r.messageId } : undefined
    })
    const next = { ...rec, reply: { text: body, status: 'sent', sentAt: new Date().toISOString(), by, to } }
    await save(id, next)
    return next
  } catch (err) {
    await redis('DEL', `quote:reply:${id}${rec.amended ? `:${rec.amended}` : ''}`).catch(() => {})
    throw err
  }
}
