// ─── Files Claude hands to Dropbox through the portal (Brent, 24 Nov 2026) ──
// "I want you to put the device price list into Dropbox." Claude's own Dropbox
// tools write plain text only, so a spreadsheet cannot go straight in. Claude
// writes a delivery note instead — a .json text file in /Admin/Claude Inbox
// holding the file as base64, where it goes, its SHA-256, and the content hash
// of the file it replaces — and the portal, which holds a full Dropbox
// connection, writes the real file.
//
// Narrow on purpose: only into ALLOWED folders, never the usage tree; the bytes
// must match the SHA-256; and a file being replaced must still be exactly the
// one Claude started from (`replaces` = its Dropbox content_hash), so somebody's
// later edit is never overwritten — that delivery is refused and left in place.
// Dropbox keeps the replaced version in its history. The note is deleted once
// delivered. Runs before the price list is read (Read it again, nightly cron).

import { createHash } from 'node:crypto'
import ExcelJS from 'exceljs'
import { redis } from './_redis.js'
import { listFolder, downloadFile, uploadFile, fileMetadata, deletePath } from './_dropbox.js'
import { attachmentByName } from './_gmail.js'

export const INBOX = '/Admin/Claude Inbox'
// /Distributors/ for reference documents (ARTG certificates, techniques) —
// Brent, 30 Nov 2026: "Hunt … for the missing documentation" and file it.
// /Admin/Policies and Procedures/ for the policies Brent approved
// (13 Dec 2026: "I'm happy with the drafts") — the portal's Policies page.
export const ALLOWED = ['/admin/accounts/', '/distributors/', '/admin/policies and procedures/']
// A public document a maker publishes (a surgical technique) is fetched from
// these hosts only, over https, and must still match its SHA-256.
export const URL_HOSTS = ['orthofix.com', 'www.orthofix.com', 'corp.orthofix.com', 'thespinemarketgroup.com']
const LOG = 'dropbox:inbox:log'

const OPS = new Set(['appendRows', 'replaceInFormulas', 'setCell', 'autoFilter'])

/**
 * Checks a delivery note. Returns { error } or { path, bytes, replaces } for a
 * whole file, or { path, edits, replaces } for edits to a workbook already
 * there (kind 'edit' — a few lines, not 360k characters of base64). Pure.
 */
export function readDelivery(json) {
  let d
  try { d = typeof json === 'string' ? JSON.parse(json) : json } catch { return { error: 'not JSON' } }
  const path = String(d?.path || '')
  if (!path.startsWith('/') || path.includes('..') || path.includes('\\')) return { error: 'bad path' }
  const lower = path.toLowerCase()
  if (!ALLOWED.some(a => lower.startsWith(a))) return { error: 'path not allowed' }
  if (lower.startsWith('/all surgeon usage')) return { error: 'path not allowed' }
  if (d?.kind === 'edit') {
    if (!/\.xlsx$/i.test(path)) return { error: 'edits are for .xlsx only' }
    if (!d.replaces) return { error: 'an edit must say which version it edits' }
    const edits = Array.isArray(d.edits) ? d.edits : []
    if (!edits.length || edits.some(e => !OPS.has(e?.op) || !e.sheet)) return { error: 'bad edits' }
    return { path, edits, replaces: String(d.replaces) }
  }
  // A file too big to type into a note is fetched from an email it is attached
  // to, in one of our own mailboxes; the checksum still has to match.
  if (d?.gmail) {
    const { mailbox, messageId, filename } = d.gmail
    if (!/^[^@\s]+@technomed\.com\.au$/i.test(String(mailbox || ''))) return { error: 'bad mailbox' }
    if (!messageId || !filename) return { error: 'bad gmail source' }
    if (!/^[0-9a-f]{64}$/i.test(String(d.sha256 || ''))) return { error: 'checksum missing' }
    return { path, gmail: { mailbox: String(mailbox), messageId: String(messageId), filename: String(filename) },
      sha256: String(d.sha256).toLowerCase(), replaces: d?.replaces ? String(d.replaces) : null }
  }
  if (d?.url) {
    let u
    try { u = new URL(String(d.url)) } catch { return { error: 'bad url' } }
    if (u.protocol !== 'https:' || !URL_HOSTS.includes(u.hostname)) return { error: 'url not allowed' }
    if (!/^[0-9a-f]{64}$/i.test(String(d.sha256 || ''))) return { error: 'checksum missing' }
    return { path, url: u.href, sha256: String(d.sha256).toLowerCase(), replaces: d?.replaces ? String(d.replaces) : null }
  }
  const bytes = Buffer.from(String(d?.base64 || ''), 'base64')
  if (!bytes.length) return { error: 'empty file' }
  const sha = createHash('sha256').update(bytes).digest('hex')
  if (sha !== String(d?.sha256 || '').toLowerCase()) return { error: 'checksum does not match' }
  return { path, bytes, replaces: d?.replaces ? String(d.replaces) : null }
}

async function fetchPublic(url) {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000) }).catch(() => null)
  if (!r?.ok) return null
  return Buffer.from(await r.arrayBuffer())
}

/** Delivers every note in the inbox. Returns what happened to each. */
export async function deliverInbox() {
  const { entries, missing } = await listFolder(INBOX).catch(() => ({ entries: [], missing: true }))
  if (missing) return []
  const out = []
  for (const e of entries.filter(x => x.kind === 'file' && /\.json$/i.test(x.name))) {
    const notePath = `${INBOX}/${e.name}`
    try {
      const d = readDelivery((await downloadFile(notePath)).toString('utf8'))
      if (d.error) { out.push({ note: e.name, error: d.error }); continue }
      if (d.replaces) {
        const now = await fileMetadata(d.path)
        if (now && now.content_hash !== d.replaces) {
          out.push({ note: e.name, error: 'the file has changed since — not replaced' })
          continue
        }
      }
      let bytes = d.bytes
      if (d.edits) bytes = await editWorkbook(await downloadFile(d.path), d.edits)
      if (d.gmail || d.url) {
        bytes = d.gmail
          ? await attachmentByName(d.gmail.mailbox, d.gmail.messageId, d.gmail.filename)
          : await fetchPublic(d.url)
        if (!bytes) { out.push({ note: e.name, error: d.gmail ? 'attachment not found' : 'download failed' }); continue }
        if (createHash('sha256').update(bytes).digest('hex') !== d.sha256) {
          out.push({ note: e.name, error: 'checksum does not match' })
          continue
        }
      }
      await uploadFile(d.path, bytes)
      await deletePath(notePath)
      out.push({ note: e.name, delivered: d.path })
    } catch (err) {
      out.push({ note: e.name, error: err.message })
    }
  }
  if (out.length) {
    await redis('lpush', LOG, JSON.stringify({ at: new Date().toISOString(), out })).catch(() => {})
    await redis('ltrim', LOG, '0', '49').catch(() => {})
  }
  return out
}

/**
 * Applies edits to a workbook and returns its bytes. exceljs keeps Toni's
 * workbook as it is (checked cell by cell, 24 Nov 2026: values, formulas,
 * formats, fills, widths, filters). appendRows copies the last row's style;
 * a string starting "=" is a formula.
 */
export async function editWorkbook(buffer, edits) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  for (const e of edits) {
    const ws = wb.getWorksheet(e.sheet)
    if (!ws) throw new Error(`no sheet ${e.sheet}`)
    if (e.op === 'appendRows') {
      // After the last row with anything in it — counted once, then stepped,
      // since a row only counts once it holds a value.
      let n = 0
      ws.eachRow({ includeEmpty: false }, (r, i) => { if (i > n) n = i })
      const last = ws.getRow(n)
      for (const cells of e.rows || []) {
        n += 1
        const row = ws.getRow(n)
        cells.forEach((v, i) => {
          const c = row.getCell(i + 1)
          c.value = typeof v === 'string' && v.startsWith('=') ? { formula: v.slice(1) } : v
          c.style = JSON.parse(JSON.stringify(last.getCell(i + 1).style || {}))
        })
        if (last.height) row.height = last.height
        row.commit()
      }
    } else if (e.op === 'replaceInFormulas') {
      ws.eachRow(row => row.eachCell(c => {
        const f = c.value && typeof c.value === 'object' && c.value.formula
        if (f && (!e.contains || f.includes(e.contains)) && f.includes(e.find)) {
          c.value = { formula: f.split(e.find).join(e.replace) }
        }
      }))
    } else if (e.op === 'setCell') {
      ws.getCell(e.cell).value = e.value
    } else if (e.op === 'autoFilter') {
      ws.autoFilter = e.ref
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
