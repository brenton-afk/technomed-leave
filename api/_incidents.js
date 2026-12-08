// ─── Incident reports (Brent, 1 Dec 2026) ────────────────────────────────────
// The store and the send behind Me → Incidents. The screen and the rules
// (what may be stored, the report written from the taps) are in
// src/incidents/model.js. Every report is kept here whether or not it is sent;
// sending is a person's tap on the report they have read, and recipients come
// only from Admin → Supplier notices, never from the request.

import { redis, redisSetBody, getUsageRecord } from './_redis.js'
import { getNoticeSettings } from './_bookingNotices.js'
import { CLINICAL_TEAM_CC } from './_distributors.js'
import { uploadFile, downloadFile, dropboxConfigured } from './_dropbox.js'
import { buildUsageWorkbook } from './_usageExcel.js'
import { sendIncidentEmail } from './_email.js'
import { STAFF } from '../src/staffConfig.js'
import { cleanIncident, INCIDENT_DISTRIBUTORS, incidentDistributorOf, KINDS, longDate } from '../src/incidents/model.js'

const INDEX = 'incidents:index'
const LIST_MAX = 200
// Brent keeps the incident log; he is copied on every report that goes out.
export const INCIDENT_LOG = 'brenton@technomed.com.au'
const PHOTO_ROOT = '/Admin/Incidents'
const MAX_PHOTOS = 6
const MAX_PHOTO_BYTES = 2.5 * 1024 * 1024

const key = id => `incident:${id}`
const lower = s => String(s || '').toLowerCase()

export function newIncidentId(now = Date.now()) {
  return `inc-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export async function getIncident(id, deps = { redis }) {
  if (!/^inc-[a-z0-9]+$/.test(String(id || ''))) return null
  const raw = await deps.redis('get', key(id))
  return raw ? JSON.parse(raw) : null
}

/** The newest first, as the list shows them. */
export async function listIncidents(deps = { redis }) {
  const ids = (await deps.redis('lrange', INDEX, 0, LIST_MAX - 1)) || []
  if (!ids.length) return []
  const rows = (await deps.redis('mget', ...ids.map(key))) || []
  return rows.filter(Boolean).map(r => JSON.parse(r)).map(i => ({
    id: i.id, kind: i.kind, title: i.report?.title || '', status: i.status,
    case: i.case, createdAt: i.createdAt, createdByName: i.createdByName,
    sentAt: i.sent?.at || null
  }))
}

/** Who may change a report: whoever started it, or an admin. Anyone signed in may read. */
// Admin is re-read from the roster, never trusted from the stored session.
export const mayEdit = (incident, session) =>
  !incident || lower(incident.createdBy) === lower(session?.email)
  || STAFF.some(s => s.isAdmin && lower(s.email) === lower(session?.email))

/** Photos as they arrive: JPEG or PNG, base64, each under the limit. */
function photoBuffers(photos = []) {
  return (Array.isArray(photos) ? photos : []).slice(0, MAX_PHOTOS).map((p, i) => {
    const m = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(String(p?.data || ''))
    if (!m) throw Object.assign(new Error('A photo could not be read — try adding it again'), { status: 400 })
    const buf = Buffer.from(m[2], 'base64')
    if (buf.length > MAX_PHOTO_BYTES) throw Object.assign(new Error('A photo is too large — under 2.5 MB each'), { status: 400 })
    const ext = m[1] === 'image/png' ? 'png' : 'jpg'
    return { buf, name: String(p.name || `photo-${i + 1}.${ext}`).replace(/[^\w .()-]/g, '').slice(0, 80) || `photo-${i + 1}.${ext}` }
  })
}

/**
 * Saves a report: the fields as cleaned, new photos filed in Dropbox at
 * /Admin/Incidents/{YYYY}/{id}/, photos the person took off left out.
 */
export async function saveIncident({ id, incident: raw, photos, removePhotos }, session, deps = { redis, redisSetBody, uploadFile, dropboxConfigured }) {
  const existing = id ? await getIncident(id, deps) : null
  if (id && !existing) throw Object.assign(new Error('That report was not found'), { status: 404 })
  if (!mayEdit(existing, session)) throw Object.assign(new Error('Only the person who started this report, or an admin, can change it'), { status: 403 })
  if (existing?.status === 'sent' && raw) {
    // A sent report stays as it went. Saving one again only adds photos or text
    // nobody asked for; refuse plainly.
    throw Object.assign(new Error('This report has been sent — it can no longer be changed'), { status: 409 })
  }
  const clean = cleanIncident(raw || existing || {})
  if (!clean.kind) throw Object.assign(new Error('Choose what happened first'), { status: 400 })
  const now = new Date().toISOString()
  const theId = existing?.id || newIncidentId()

  let kept = (existing?.photos || []).filter(p => !(removePhotos || []).includes(p.path))
  const fresh = photoBuffers(photos)
  if (fresh.length) {
    if (!deps.dropboxConfigured()) throw Object.assign(new Error('Dropbox is not connected, so photos cannot be kept'), { status: 503 })
    if (kept.length + fresh.length > MAX_PHOTOS) throw Object.assign(new Error(`Up to ${MAX_PHOTOS} photos a report`), { status: 400 })
    const year = now.slice(0, 4)
    for (const p of fresh) {
      const filed = await deps.uploadFile(`${PHOTO_ROOT}/${year}/${theId}/${p.name}`, p.buf, { keep: true })
      kept = [...kept, { path: filed?.path_display || `${PHOTO_ROOT}/${year}/${theId}/${p.name}`, name: p.name }]
    }
  }

  const record = {
    ...clean,
    id: theId,
    status: existing?.status || 'draft',
    photos: kept,
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || session.email,
    createdByName: existing?.createdByName || session.name || '',
    updatedAt: now,
    updatedBy: session.email,
    sent: existing?.sent || null
  }
  await deps.redisSetBody(key(theId), JSON.stringify(record))
  if (!existing) {
    await deps.redis('lpush', INDEX, theId)
    await deps.redis('ltrim', INDEX, 0, 999)
  }
  return record
}

/**
 * Who hears about it, worked out on the server from the saved report and the
 * contacts in Admin → Supplier notices. Pure.
 */
export function recipientsFor(incident, contacts = [], sender = '') {
  const byId = id => contacts.find(c => c.id === id)
  const to = [], cc = []
  let greeting = ''
  const dist = INCIDENT_DISTRIBUTORS.find(d => d.key === (incident.distributor || ''))
  const told = []
  if (incident.tell?.distributor !== false && dist) {
    const c = byId(dist.contact)
    if (c) { to.push(...(c.to || [])); cc.push(...(c.cc || [])); greeting = c.greeting || dist.name; told.push(dist.name) }
  }
  if (incident.tell?.hospital === true) {
    const h = String(incident.case?.hospital || '').toUpperCase()
    const c = byId(h === 'RHH' ? 'rhh_repairs' : h === 'CLV' ? 'calvary_repairs' : '')
    if (c) {
      (to.length ? cc : to).push(...(c.to || []))
      if (!greeting) greeting = c.greeting || ''
      told.push(h === 'RHH' ? 'RHH CSD' : 'Calvary CSSD')
    }
  }
  // The incident log and the clinical team on every one; the sender is From.
  const internal = [INCIDENT_LOG, ...CLINICAL_TEAM_CC]
  if (!to.length) to.push(INCIDENT_LOG)
  const seen = new Set(to.map(lower))
  const copies = []
  for (const a of [...cc, ...internal]) {
    if (!a || seen.has(lower(a)) || lower(a) === lower(sender)) continue
    seen.add(lower(a)); copies.push(a)
  }
  return { to, cc: copies, greeting: greeting || 'team', told }
}

/** The subject line: "Incident report – Mariner uniaxial screw – RHH, Atallah, Pt Berwick". */
export function incidentSubject(incident) {
  const c = incident.case || {}
  const where = [c.hospital, c.surgeonSurname, c.patientSurname && `Pt ${c.patientSurname}`].filter(Boolean).join(', ')
  return ['Incident report', incident.report?.title, where].filter(Boolean).join(' – ')
}

/** The attachments a report goes with, read now from Dropbox and the usage. */
async function attachmentsFor(incident, deps) {
  const files = [], missed = []
  for (const p of incident.photos || []) {
    try { files.push({ filename: p.name, content: (await deps.downloadFile(p.path)).toString('base64') }) }
    catch { missed.push(p.name) }
  }
  if (incident.caseId && (incident.attach?.scan || incident.attach?.sheet)) {
    const record = await deps.getUsageRecord(incident.caseId).catch(() => null)
    if (record) {
      const scanName = `${record.folderName}_Usage_Scan.pdf`
      if (incident.attach?.scan && record.dropboxPath && (record.filesSaved || []).includes(scanName)) {
        try {
          const pdf = await deps.downloadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${scanName}`, { portalFiled: true })
          files.push({ filename: scanName, content: pdf.toString('base64') })
        } catch { missed.push('the usage scan') }
      } else if (incident.attach?.scan) missed.push('the usage scan (not filed by the portal)')
      if (incident.attach?.sheet) {
        // That distributor's lines only, as its usage email had them.
        const dist = incident.distributor
        const items = (record.items || []).filter(i => !dist || incidentDistributorOf(i.distributorKey) === dist)
        if (items.length) {
          const xlsx = await deps.buildUsageWorkbook(record, items)
          files.push({ filename: `${record.folderName}_Usage_Sheet.xlsx`, content: Buffer.from(xlsx).toString('base64') })
        }
      }
    } else missed.push('the usage (case not found)')
  }
  return { files, missed }
}

/** Sends a saved report, once; `again` sends one already sent. */
export async function sendIncident(id, session, { again = false } = {}, deps = {
  redis, redisSetBody, getNoticeSettings, downloadFile, getUsageRecord, buildUsageWorkbook, sendIncidentEmail
}) {
  const incident = await getIncident(id, deps)
  if (!incident) throw Object.assign(new Error('That report was not found'), { status: 404 })
  if (!mayEdit(incident, session)) throw Object.assign(new Error('Only the person who started this report, or an admin, can send it'), { status: 403 })
  if (incident.status === 'sent' && !again) throw Object.assign(new Error('This report has already been sent'), { status: 409, sent: incident.sent })
  if (!String(incident.report?.text || '').trim()) throw Object.assign(new Error('The report is empty — write it before sending'), { status: 400 })

  const claim = await deps.redis('set', `incident:sending:${id}`, '1', 'NX', 'EX', 120)
  if (claim !== 'OK') throw Object.assign(new Error('This report is already being sent'), { status: 409 })
  try {
    const { contacts = [] } = await deps.getNoticeSettings()
    const { to, cc, greeting, told } = recipientsFor(incident, contacts, session.email)
    const { files, missed } = await attachmentsFor(incident, deps)
    const kind = KINDS.find(k => k.id === incident.kind)?.label || 'Incident'
    await deps.sendIncidentEmail({
      to, cc, greeting,
      subject: incidentSubject(incident),
      title: incident.report.title || kind,
      text: incident.report.text,
      attachments: files,
      sender: { name: session.name, email: session.email },
      incidentId: id,
      label: ['Incident report', told.join(' + ') || 'TechnoMed only', incident.case?.hospital, incident.case?.date ? longDate(incident.case.date) : ''].filter(Boolean).join(' · ')
    })
    const sent = { at: new Date().toISOString(), by: session.email, byName: session.name || '', to, cc, told, attached: files.map(f => f.filename), missed }
    const record = { ...incident, status: 'sent', sent, sends: [...(incident.sends || []), sent] }
    await deps.redisSetBody(key(id), JSON.stringify(record))
    return record
  } finally {
    await deps.redis('del', `incident:sending:${id}`).catch(() => {})
  }
}
