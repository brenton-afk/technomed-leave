// ─── Policies and procedures (Brent, 1 Dec 2026) ─────────────────────────────
// "A resources section in the portal to store documents like policies and
// procedures so they are easily accessible and centralised in one place."
// Me → Policies & procedures reads Dropbox /Admin/Policies and Procedures,
// where the office already keeps them — linked where they are, never copied.
// Each top folder is a section; Superseded and template folders are left out;
// a PDF and a Word copy of the same name are one document (the PDF). Brent
// keeps the folder as staff should see it (he files what Erin sends); admins
// can add a document from the portal. Pure rules are exported for the tests.

import { redis, redisSetBody } from './_redis.js'
import { listFilesUnder } from './_dropbox.js'

export const POLICY_ROOT = '/Admin/Policies and Procedures'
const CACHE_KEY = 'policies:catalogue:v2'
const CACHE_MS = 30 * 60 * 1000
export const GENERAL = 'General'

const lower = s => String(s || '').toLowerCase()
// Folders whose contents are not current: superseded copies, master templates,
// archives. A word anywhere in the path below the root is enough.
const HIDDEN = /(^|\/)(superseded|archived?|old versions?|master templates?[^/]*)(\/|$)/i
// Kept in the policies folder but not a policy: the ACAN anti-slavery
// supplier record (SUP21-…). Brent, 13 Dec 2026: "remove the SUP file from
// the portal not from Dropbox".
const NOT_POLICIES = /(^|\/)acan\b[^/]*(\/|$)|(^|\/)sup\d{2}-\d+[^/]*$/i

const PREFER = ['pdf', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'txt', 'csv']
const extOf = name => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()
const stem = name => String(name).replace(/\.[a-z0-9]+$/i, '')

/** The path below the root, or null when the file is not under it. */
export function below(path, root = POLICY_ROOT) {
  const p = String(path || '')
  if (lower(p).startsWith(lower(root) + '/')) return p.slice(root.length + 1)
  return null
}

/**
 * Sections of current documents from Dropbox's file list. Pure.
 * Returns [{ section, docs: [{ name, title, path, rev, modified, size, folder, also }] }].
 */
export function arrangePolicies(files = [], root = POLICY_ROOT) {
  const groups = new Map()
  for (const f of files) {
    const rel = below(f.path, root)
    if (!rel || HIDDEN.test(rel) || NOT_POLICIES.test(rel) || /^~\$|^\./.test(f.name)) continue
    const parts = rel.split('/')
    const section = parts.length > 1 ? parts[0] : GENERAL
    const folder = parts.length > 2 ? parts.slice(1, -1).join(' / ') : ''
    const key = `${lower(section)}|${lower(folder)}|${lower(stem(f.name))}`
    const rank = PREFER.indexOf(extOf(f.name))
    const doc = { name: f.name, title: stem(f.name), path: f.path, rev: f.rev || '', modified: f.modified || null, size: f.size || 0, folder, rank: rank < 0 ? 99 : rank }
    if (!groups.has(section)) groups.set(section, new Map())
    const g = groups.get(section)
    const had = g.get(key)
    if (!had) g.set(key, { ...doc, also: [] })
    else if (doc.rank < had.rank) g.set(key, { ...doc, also: [{ name: had.name, path: had.path, rev: had.rev }, ...had.also] })
    else had.also.push({ name: doc.name, path: doc.path, rev: doc.rev })
  }
  return [...groups.entries()]
    .map(([section, g]) => ({
      section,
      docs: [...g.values()].map(({ rank, ...d }) => d)
        .sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title))
    }))
    .sort((a, b) => (a.section === GENERAL) - (b.section === GENERAL) || a.section.localeCompare(b.section))
}

/** Every path the list offers (documents and their other copies) — the only ones opened. */
export function openable(path, sections) {
  const p = lower(path)
  return sections.some(s => s.docs.some(d => lower(d.path) === p || d.also.some(a => lower(a.path) === p)))
}

/** Where an uploaded document goes: a section's folder (or the root for General). Pure. */
export function uploadPath({ section, filename }, root = POLICY_ROOT) {
  const name = String(filename || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150)
  if (!name || !/\.[a-z0-9]{2,5}$/i.test(name)) throw Object.assign(new Error('That file has no name the portal can keep'), { status: 400 })
  const sec = String(section || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (HIDDEN.test(sec)) throw Object.assign(new Error('Choose a section staff can see'), { status: 400 })
  return !sec || sec === GENERAL ? `${root}/${name}` : `${root}/${sec}/${name}`
}

/** The sections, from a cached read unless `fresh`. */
export async function policyCatalogue({ fresh = false } = {}, deps = { redis, redisSetBody, listFilesUnder }) {
  if (!fresh) {
    const raw = await deps.redis('get', CACHE_KEY).catch(() => null)
    if (raw) {
      try {
        const held = JSON.parse(raw)
        if (Date.now() - Date.parse(held.readAt) < CACHE_MS) return held
      } catch { /* read again */ }
    }
  }
  const sections = arrangePolicies(await deps.listFilesUnder(POLICY_ROOT))
  const value = { sections, readAt: new Date().toISOString() }
  // Through the body: the list is too long for Upstash's URL form.
  await deps.redisSetBody(CACHE_KEY, JSON.stringify(value)).catch(() => {})
  return value
}
