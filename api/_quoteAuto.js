import { redis, redisSetBody } from './_redis.js'
import { askClaude } from './_anthropic.js'
import { listQuoteRequests } from './_quoteRequests.js'
import { quoteTemplates, quotesFor, findContacts, createDraftQuote, getQuote, quotePdf } from './_xeroAccounting.js'
import { DISTRIBUTORS, detectDistributor, distributorsForKit } from './_distributors.js'
import { ensureFolder, uploadFile, dropboxConfigured } from './_dropbox.js'
import { sendBookingNotice, escapeHtml } from './_email.js'
import { priceList, listPrice } from './_priceList.js'
import { findUpcomingBooking, markSelfFunding } from './_googleCalendar.js'
import { todayStr, addCivilDays, parseDateStr, toDateStr } from '../src/clinicalPlan/week.js'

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

export function quoteFileName(patient, number) {
  return `${clean(patient) || 'Patient'} Self Funding Quote ${String(number || '').replace(/-/g, '')}.pdf`.replace(/\s+\./, '.')
}

/** Every distributor with a product on the quote, from what each line says. */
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
export function checkPlan(plan, templates, { prices = null } = {}) {
  const hold = reason => ({ ok: false, reason })
  if (!plan || plan.hold) return hold(plan?.hold || 'No reading of the request')
  const tpl = templates.find(t => t.id === plan.templateId)
  if (!tpl) return hold('No quote template matches this request')
  const byKey = new Map(tpl.lines.map(l => [`${l.code}|${l.description}`.toLowerCase(), l]))
  const byCode = new Map(tpl.lines.filter(l => l.code).map(l => [l.code.toLowerCase(), l]))
  const lines = []
  const flags = []
  for (const l of plan.lines || []) {
    const from = byKey.get(`${l.code || ''}|${l.description || ''}`.toLowerCase()) || (l.code && byCode.get(String(l.code).toLowerCase()))
    if (!from) return hold(`A line not in the "${tpl.title || tpl.number}" template was proposed: ${l.description || l.code}`)
    const quantity = Number(l.quantity)
    if (!(quantity > 0)) continue
    const discount = from.discount || (distributorsOnQuote([from]).length ? DISCOUNT : 0)
    let unitPrice = Number(from.unitPrice)
    if (prices) {
      const lp = listPrice(from.code, prices)
      if (lp.found) {
        unitPrice = lp.price
        if (lp.near) flags.push({ code: from.code || '', description: from.description || '', price: unitPrice,
          reason: `priced from the list, where the code is written ${lp.near.replace(/[0-9]{3,}$/, m => m.replace(/./g, 'x'))} — correct the template's code in Xero` })
      } else flags.push({ code: from.code || '', description: from.description || '', price: unitPrice,
        reason: lp.ambiguous ? 'several prices on the price list for this code — template price used' : 'not on the price list — template price used' })
    }
    lines.push({ code: from.code, description: from.description, quantity, unitPrice, discount })
  }
  if (!lines.length) return hold('No lines left after matching the template')
  return { ok: true, template: tpl, lines, flags }
}

const PROMPT = `You prepare self-funding (uninsured) implant quotes for TechnoMed, a surgical implant distributor in Tasmania.
Below is a quote request from a neurosurgery practice (CNS), then TechnoMed's quote TEMPLATES (id, title, summary, lines).
Choose the ONE template that best fits the operation, surgeon and number of levels. Copy its lines exactly (code and description unchanged).
You may change a quantity only where the levels differ from the template (e.g. two-level fixation needs more screws than one-level), and you may drop a line the operation clearly does not need. Never add a line that is not in the chosen template.
Reply with JSON only:
{"templateId":"", "surgeon":"", "patient":"", "surgeryDate":"", "procedure":"", "levels":"", "system":"", "lines":[{"code":"","description":"","quantity":0}], "why":"", "hold":""}
- patient: the patient's name exactly as written in the request ("" if none).
- surgeryDate: the day of the operation as YYYY-MM-DD if the request names it, else "".
- surgeon: as written in the request; if it does not say, the surgeon the chosen template is for (its title or summary names them, e.g. "Thani Diplomat" → Thani); "" only if neither says.
- If a BOOKING ON TECHNOMED'S CALENDAR is given, it is this patient's case: take the surgeon, procedure, levels and system from it wherever the request does not say. Do not hold for anything the booking answers.
- hold: a short reason if no template fits well enough to quote safely; otherwise "".`

/** The booking's facts as lines the reader can use, or ''. */
export function bookingNote(b) {
  if (!b) return ''
  return ['BOOKING ON TECHNOMED\'S CALENDAR FOR THIS PATIENT (use it for whatever the request leaves out)',
    `Date: ${b.date || ''}`, `Surgeon: ${b.surgeon || ''}`, `Hospital: ${b.hospital || ''}`,
    `Procedure: ${b.procedure || ''}`, `Kit: ${b.kit || ''}`].join('\n')
}

async function plan(request, templates, booking = null) {
  const list = templates.map(t => ({ id: t.id, title: t.title, summary: t.summary, lines: t.lines.map(l => ({ code: l.code, description: l.description, quantity: l.quantity })) }))
  const reply = await askClaude({
    feature: 'self-funding-quote',
    whenUnavailable: 'The quote request could not be read automatically — make the quote by hand.',
    timeoutMs: 40000,
    request: {
      model: MODEL, max_tokens: 3000, thinking: { type: 'adaptive' },
      messages: [{ role: 'user', content: `REQUEST\nFrom: ${request.from}\nSubject: ${request.subject}\n\n${request.text}\n\n${bookingNote(booking)}\n\nTEMPLATES\n${JSON.stringify(list).slice(0, 60000)}\n\n${PROMPT}` }]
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
export function fromSummary(summary = '') {
  const out = {}
  for (const [key, label] of [['surgeon', 'surgeon'], ['patient', 'patient'], ['procedure', 'procedure']]) {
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
    const folder = quoteFolder(next.surgeon)
    await ensureFolder(folder)
    const path = `${folder}/${quoteFileName(next.patient, q.number)}`
    await uploadFile(path, Buffer.from(pdf, 'base64'))
    next.filed = true
    next.filedPath = path
    await rememberQuoteFile(q.number, path)
    await persist(next)
  }
  const keys = distributorsOnQuote(q.lines)
  const done = new Set(next.notified || [])
  for (const key of keys) {
    if (done.has(key)) continue
    const d = DISTRIBUTORS[key]
    const surname = String(next.patient || '').trim().split(/\s+/).pop() || 'patient'
    const lines = [`Hi ${d.name} team,`, '',
      'Just a heads up — we have sent CNS the attached quote for a self-funding patient.', '',
      `Surgeon: ${next.surgeon || 'TBC'}`, `Patient: ${surname}`, `Procedure: ${next.procedure || 'TBC'}`, 'Date: to be confirmed', '',
      'Our standing 20% self-funding discount has been applied to your products. We will mark the usage SELF FUNDING and attach the quote when the case goes ahead.']
    await sendBookingNotice({
      to: d.to, subject: `Self-funding quote sent — ${surname}${next.surgeon ? ` · ${next.surgeon}` : ''}`,
      text: lines.join('\n'), html: lines.map(l => (l ? `<p style="margin:0 0 6px">${escapeHtml(l)}</p>` : '')).join(''),
      sender: SENDER, caseId: `quote:${q.number}`, label: `Self-funding quote ${q.number} → ${d.name}`, badge: 'Self-funding quote',
      attachments: [{ filename: quoteFileName(next.patient, q.number), content: pdf, content_type: 'application/pdf' }]
    })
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
  // Only a quote this portal filed, in a self-funding quotes folder.
  return typeof path === 'string' && /self[\s-]*funding quotes?/i.test(path) && /\.pdf$/i.test(path) ? path : null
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
 * The words a booking might be under, best first: the surname of the name the
 * reader gave ("Testa, Anna" and "Anna Testa" both), then its other words,
 * then capitalised words of the subject. Titles and short words left out.
 */
export function surnameCandidates(patient = '', subject = '') {
  const NOT = /^(mr|mrs|ms|miss|dr|pt|patient|uninsured|self|funding|funded|quote|quotation|request|urgent|for|re|fw|fwd|the|and|cns|surgery|surgical|implant|implants)$/i
  const words = t => String(t || '').split(/[^A-Za-z'-]+/).filter(w => w.length >= 3 && !NOT.test(w))
  const name = String(patient || '').trim()
  const first = name.includes(',') ? words(name.split(',')[0]) : words(name).reverse()
  const rest = words(subject).filter(w => /^[A-Z]/.test(w))
  return [...new Set([...first, ...words(name), ...rest].map(w => w.toLowerCase()))].slice(0, 6)
}

async function bookingFor(p, r) {
  for (const surname of surnameCandidates(p.patient, r.subject)) {
    const b = await findUpcomingBooking({ patientSurname: surname, from: todayStr(), day: p.surgeryDate }).catch(() => null)
    if (b) return b
  }
  return null
}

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
        if (next !== rec) {
          next.complete = next.status === 'sent' && (next.filed || !dropboxConfigured())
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
          if (booking) p.date = p.date || ddmmyyyy(booking.date)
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
    return { drafted, held, followed, marked, failed }
  } finally {
    await redis('DEL', LOCK).catch(() => {})
  }
}
