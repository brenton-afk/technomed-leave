import { searchMailboxOf, readMessageHeadline, readAttachment, sniffMediaType } from './_gmail.js'
import { askClaude } from './_anthropic.js'
import { redis } from './_redis.js'
import { findContacts, createDraftQuote } from './_xeroAccounting.js'
import { instrumentLines, sellPrice, DEFAULT_MARKUP, DEFAULT_FREIGHT, FREIGHT_TEXT } from '../src/invoiceLines.js'

// ─── Instrument quotes, read from the email (Brent, 9 Dec 2026) ─────────────
// "I'm not really interested in doing quotes manually and searching contacts
// … I want the portal to read the email and build the quote. 40% mark up is
// fine." Ben forwards the maker's price (MAC Surgical: "$595.00/each") with
// who asked ("Kylie has requested a quote"). The portal:
//   1. lists those emails in brenton@ (from Ben / projects@, about a quote);
//   2. reads one — the hospital, who it is for, each item with the maker's
//      price — finds the hospital in Xero itself, and works out the full name
//      and hospital of the person from who we have emailed by that first name;
//   3. prices it at cost + 40% plus $80 freight (Sydney to Hobart), and on one
//      tap drafts the quote in Xero. Nothing is sent from here.
// The maker's price stays on the record and the screen; only the quoted
// prices go to Xero.

export const INSTRUMENT_QUOTE_MAILBOX = process.env.INSTRUMENT_QUOTE_MAILBOX || 'brenton@technomed.com.au'
export const INSTRUMENT_QUOTE_QUERY = process.env.INSTRUMENT_QUOTE_QUERY
  || 'newer_than:45d {from:projects@technomed.com.au from:ben@technomed.com.au} {quote quotation quoted price}'
const MODEL = process.env.INSTRUMENT_QUOTE_MODEL || 'claude-opus-5'
const KEY = id => `instrquote:${id}`

// Who TechnoMed quotes instruments to, and how each is named in Xero. The
// email domain says which hospital a person works at.
export const CUSTOMERS = [
  { key: 'RHH', name: 'Royal Hobart Hospital', domains: ['ths.tas.gov.au', 'health.tas.gov.au'] },
  { key: 'CLV', name: 'Calvary Lenah Valley', domains: ['calvarycare.org.au'] },
  { key: 'CSJ', name: 'Calvary St Johns', domains: [] },
  { key: 'LGH', name: 'Launceston General Hospital', domains: [] },
  { key: 'NWRH', name: 'North West Regional Hospital', domains: [] }
]

/** The emails waiting, newest first, each with what was done about it. */
export async function listInstrumentQuoteEmails({ max = 20 } = {}, deps = {}) {
  const search = deps.search || searchMailboxOf
  const read = deps.read || readMessageHeadline
  const ids = await search(INSTRUMENT_QUOTE_MAILBOX, INSTRUMENT_QUOTE_QUERY, { max })
  const msgs = (await Promise.all(ids.map(id => read(INSTRUMENT_QUOTE_MAILBOX, id).catch(() => null)))).filter(Boolean)
  const found = msgs
    .filter(m => /\$\s?\d/.test(m.text || '') || (m.attachments || []).some(a => /\.pdf$/i.test(a.filename || '')))
    .map(m => ({ id: m.id, from: m.from, subject: m.subject, receivedAt: m.receivedAt }))
    .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)))
  const records = await recordsFor(found.map(r => r.id))
  for (const r of found) if (records[r.id]) r.done = records[r.id]
  return { emails: found }
}

async function recordsFor(ids) {
  if (!ids.length) return {}
  const values = await redis('mget', ...ids.map(KEY)).catch(() => [])
  const out = {}
  ids.forEach((id, i) => { try { if (values?.[i]) out[id] = JSON.parse(values[i]) } catch { /* skip */ } })
  return out
}

/** "Kylie" → the people of that first name we have emailed, with how often. */
export async function peopleNamed(first, deps = {}) {
  const name = String(first || '').trim().split(/\s+/)[0]
  if (!/^[A-Za-z][A-Za-z'-]{1,30}$/.test(name)) return []
  const search = deps.search || searchMailboxOf
  const read = deps.read || readMessageHeadline
  const ids = await search(INSTRUMENT_QUOTE_MAILBOX, `newer_than:365d {from:${name} to:${name} cc:${name}}`, { max: 25 }).catch(() => [])
  const msgs = (await Promise.all(ids.map(id => read(INSTRUMENT_QUOTE_MAILBOX, id).catch(() => null)))).filter(Boolean)
  return tallyPeople(name, msgs)
}

/** "A B <a@b>, c@d" → [{ display, email }]. */
export function addresses(field) {
  return String(field || '').split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(part => {
    const angle = /<([^>]+@[^>]+)>/.exec(part)
    const email = (angle ? angle[1] : (/[\w.+'-]+@[\w.-]+\.\w+/.exec(part) || [''])[0]).trim()
    const display = angle ? part.slice(0, angle.index).replace(/"/g, '').trim() : ''
    return { display, email }
  }).filter(a => a.email)
}

/** Every "Name <address>" in those emails whose name starts with the first name. */
export function tallyPeople(first, msgs = []) {
  const counts = new Map()
  for (const m of msgs) {
    for (const field of [m.from, m.to, m.cc]) {
      for (const { display, email } of addresses(field)) {
        const local = email.split('@')[0].toLowerCase()
        const named = display.trim().toLowerCase().startsWith(first.toLowerCase()) || local.startsWith(first.toLowerCase())
        if (!named || /technomed\.com\.au$/i.test(email)) continue
        const key = email.toLowerCase()
        const was = counts.get(key) || { email: key, name: display.trim() || nameFromAddress(key), count: 0 }
        was.count++
        if (!was.name.includes(' ') && display.trim().includes(' ')) was.name = display.trim()
        counts.set(key, was)
      }
    }
  }
  return [...counts.values()]
    .map(p => ({ ...p, customer: customerFor(p.email)?.name || '' }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
}

// kyliecampbell@… → "Kylie Campbell" can't be split by rule; the address is
// shown as it is and the reader settles the name.
const nameFromAddress = email => email.split('@')[0]
export const customerFor = email => CUSTOMERS.find(c => c.domains.some(d => String(email).toLowerCase().endsWith(`@${d}`) || String(email).toLowerCase().endsWith(`.${d}`)))

const PROMPT = ({ people }) => `This email was forwarded inside TechnoMed, a medical device distributor in Hobart. Someone at a hospital asked TechnoMed for a quote for instruments; the maker's price to TechnoMed is in the email (a supplier such as MAC Surgical).
Reply with JSON only:
{"customer": "", "attention": "", "requestedBy": "", "supplier": "", "leadTime": "", "reference": "",
 "items": [{"code": "", "description": "", "quantity": 0, "unitCost": 0}], "checks": [""]}
- customer: the hospital the quote is for — one of ${CUSTOMERS.map(c => `"${c.name}"`).join(', ')} — or "" if the email does not say. Decide by the person who asked (see the people below), not by a hospital named in a marking or an old order.
- attention: the full name of the person who asked for the quote, from the people below when one matches; else as the email names them.
- requestedBy: the first name as the email says it.
- items: what the hospital will be quoted. unitCost is the maker's price to TechnoMed for one, excluding GST, as a number; quantity from the email. Description written for the hospital: what it is and its key specification, no prices. Do not invent an item, code or price.
- reference: a short reference for the quote, e.g. "Cold Chisel TM00002".
- leadTime: the maker's lead time as written, or "".
- checks: anything to confirm before quoting — a marking or engraving naming another hospital than the customer, a price that is not clear, a quantity not given. Plain sentences; [] if none.
${people.length ? `People of that first name TechnoMed has emailed (address, name, how often, hospital by address):\n${people.map(p => `- ${p.email} · ${p.name} · ${p.count} · ${p.customer || 'unknown'}`).join('\n')}` : 'No one of that first name was found in the mailbox.'}`

/** The model's reading, typed; nothing it did not read. */
export function cleanReading(p = {}) {
  const num = v => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v) * 100) / 100 : null)
  const customer = CUSTOMERS.find(c => c.name.toLowerCase() === String(p.customer || '').trim().toLowerCase())?.name || ''
  return {
    customer,
    attention: String(p.attention || '').trim().slice(0, 80),
    requestedBy: String(p.requestedBy || '').trim().slice(0, 40),
    supplier: String(p.supplier || '').trim().slice(0, 80),
    leadTime: String(p.leadTime || '').trim().slice(0, 200),
    reference: String(p.reference || '').trim().slice(0, 100),
    items: (Array.isArray(p.items) ? p.items : [])
      .map(i => ({
        code: String(i?.code || '').trim().slice(0, 40),
        description: String(i?.description || '').trim().slice(0, 400),
        quantity: num(i?.quantity) || 1,
        cost: num(i?.unitCost)
      }))
      .filter(i => i.description || i.code),
    checks: (Array.isArray(p.checks) ? p.checks : []).map(c => String(c || '').trim()).filter(Boolean).slice(0, 6)
  }
}

/** The quote's Summary: who it is for, who makes it, the lead time. */
export function summaryFor(r = {}) {
  return [
    r.attention && `Attention: ${r.attention}`,
    r.supplier && `Manufactured in Australia by ${r.supplier}.`,
    r.leadTime && `Lead time: ${r.leadTime}`
  ].filter(Boolean).join('\n')
}

/** Read one email into a priced quote, with its hospital found in Xero. */
export async function readInstrumentQuote(id, deps = {}) {
  const read = deps.read || readMessageHeadline
  const ask = deps.ask || askClaude
  const contacts = deps.findContacts || findContacts
  const m = await read(INSTRUMENT_QUOTE_MAILBOX, id)
  const text = String(m.text || '').slice(0, 8000)
  // The first name of whoever asked — "Kylie has requested a quote".
  const first = (/\b([A-Z][a-z]{2,})\s+(?:has\s+)?(?:requested|asked|wants|would like|needs)\b/.exec(text) || [])[1] || ''
  const people = first ? await peopleNamed(first, deps).catch(() => []) : []
  const content = []
  for (const a of m.attachments || []) {
    if (!a.attachmentId || !/\.pdf$/i.test(a.filename || '')) continue
    const { data } = await (deps.attachment || readAttachment)(INSTRUMENT_QUOTE_MAILBOX, id, a.attachmentId)
    if (sniffMediaType(data, a.mediaType || '') === 'application/pdf') content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } })
  }
  content.push({ type: 'text', text: `Subject: ${m.subject}\nFrom: ${m.from}\n\n${text}` })
  content.push({ type: 'text', text: PROMPT({ people }) })
  const reply = await ask({
    feature: 'instrument-quote',
    whenUnavailable: 'The email could not be read just now — try again in a minute.',
    timeoutMs: 45000,
    request: { model: MODEL, max_tokens: 3000, thinking: { type: 'adaptive' }, messages: [{ role: 'user', content }] }
  })
  const out = reply.content.filter(b => b.type === 'text').map(b => b.text).join('')
  let parsed = {}
  try { parsed = JSON.parse(/\{[\s\S]*\}/.exec(out)?.[0] || '{}') } catch { parsed = {} }
  const reading = cleanReading(parsed)
  // The hospital, found in Xero by the portal — never a contact search for anyone.
  let found = []
  if (reading.customer) found = await contacts(reading.customer).catch(() => [])
  if (!found.length && reading.customer) found = await contacts(reading.customer.split(' ').slice(-2).join(' ')).catch(() => [])
  const exact = found.find(c => c.name.toLowerCase() === reading.customer.toLowerCase())
  return {
    email: { id, from: m.from, subject: m.subject, receivedAt: m.receivedAt },
    reading,
    contacts: exact ? [exact, ...found.filter(c => c !== exact)] : found,
    customers: CUSTOMERS.map(c => c.name),
    people,
    markup: DEFAULT_MARKUP, freight: DEFAULT_FREIGHT, freightText: FREIGHT_TEXT,
    summary: summaryFor(reading)
  }
}

/** Contacts for a hospital chosen on the screen (the reading had none). */
export async function contactsFor(customer, deps = {}) {
  const name = CUSTOMERS.find(c => c.name === customer)?.name
  if (!name) return []
  return (deps.findContacts || findContacts)(name).catch(() => [])
}

/** Draft the quote in Xero — once per email unless asked again. */
export async function draftInstrumentQuote(id, { contactId, items = [], markup = DEFAULT_MARKUP, freight = DEFAULT_FREIGHT, freightText = FREIGHT_TEXT, reference = '', summary = '', again = false }, by = 'portal', deps = {}) {
  if (!contactId) throw new Error('Choose the hospital')
  const before = (await recordsFor([id]))[id]
  if (before?.quoteNumber && !again) throw Object.assign(new Error(`${before.quoteNumber} was already drafted from this email`), { code: 'duplicate', existing: before.quoteNumber })
  const m = Number(markup)
  if (!(m >= 0 && m <= 200)) throw new Error('The margin must be 0 to 200%')
  const clean = (items || []).map(i => ({
    code: String(i.code || '').slice(0, 40), description: String(i.description || '').slice(0, 400),
    quantity: Number(i.quantity) || 0, cost: i.cost
  })).filter(i => i.description || i.code)
  if (!clean.length) throw new Error('Nothing to quote')
  for (const [n, i] of clean.entries()) {
    if (!(i.quantity > 0)) throw new Error(`Line ${n + 1} needs a quantity`)
    if (sellPrice(i.cost, m) === '') throw new Error(`Line ${n + 1} needs the maker's price`)
  }
  const lines = instrumentLines(clean, { markup: m, freight: Number(freight) || 0, freightText: String(freightText || FREIGHT_TEXT).slice(0, 100) })
  const today = new Date().toISOString().slice(0, 10)
  const expiry = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
  const quote = await (deps.createDraftQuote || createDraftQuote)({
    contactId, title: 'Instrument quote', reference: String(reference || '').slice(0, 250),
    summary: String(summary || '').slice(0, 3000), date: today, expiryDate: expiry,
    lines
  })
  const rec = { quoteId: quote.id, quoteNumber: quote.number, total: quote.total, markup: m, by, at: new Date().toISOString(),
    items: clean }
  await redis('SET', KEY(id), JSON.stringify(rec), 'EX', String(400 * 86400)).catch(() => {})
  return { quote, record: rec }
}
