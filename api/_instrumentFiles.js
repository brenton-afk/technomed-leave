// ─── Files on the instrument projects (Brent, 18 Dec 2026) ──────────────────
// "Automatically allocate files like drawings and pictures to the projects as
// we go along … It needs to be super easy to upload a file to the projects
// page so we can keep track of everything in one place."
//
// Files are linked where they are in Dropbox (FILE_ROOTS), never copied.
// The folders are read at most every 15 minutes (instruments:dbx), and each
// project's list kept in one hash (instruments:files, field = task id):
// { files: [{path, name, size, auto, by, at}], hidden: [path] }. A file a
// person takes off goes on `hidden`, so the automatic pass never puts it back.
// Uploads go into the project's own folder under Instrument Production.
// Rules in src/projects/instrumentFiles.js.

import { redis, redisSetBody } from './_redis.js'
import { listFilesUnder, uploadFile, uploadSessionStart, uploadSessionAppend, uploadSessionFinish, temporaryLink, thumbnail } from './_dropbox.js'
import { FILE_ROOTS, allocate, uploadFolderFor, safeFileName, mergeFiles } from '../src/projects/instrumentFiles.js'

const FILES = 'instruments:files'
const CATALOGUE = 'instruments:dbx'
const LOCK = 'instruments:files:lock'
const FRESH_MS = 15 * 60 * 1000
export const PART_MAX = 2 * 1024 * 1024 + 1024
const low = p => String(p || '').toLowerCase()
const underRoots = p => FILE_ROOTS.some(r => low(p).startsWith(low(r) + '/'))

function parse(raw, fallback) { try { return raw ? JSON.parse(raw) : fallback } catch { return fallback } }

export async function readFileRecords(r = redis) {
  const flat = (await r('hgetall', FILES)) || []
  const out = {}
  if (Array.isArray(flat)) for (let i = 0; i < flat.length; i += 2) out[flat[i]] = parse(flat[i + 1], {})
  else for (const [k, v] of Object.entries(flat)) out[k] = parse(v, {})
  return out
}
async function writeRecord(id, record, r = redis) {
  await r('hset', FILES, id, JSON.stringify({ files: (record.files || []).slice(0, 400), hidden: (record.hidden || []).slice(-400) }))
}

/** The Dropbox catalogue, read again when older than 15 minutes (or asked). */
export async function fileCatalogue({ fresh = false } = {}, deps = {}) {
  const r = deps.redis || redis
  const kept = parse(await r('get', CATALOGUE), null)
  if (kept && !fresh && Date.now() - Date.parse(kept.at || 0) < FRESH_MS) return kept
  const list = deps.listFilesUnder || listFilesUnder
  const files = []
  for (const root of FILE_ROOTS) {
    try { files.push(...await list(root, { max: 3000 })) } catch (err) { if (kept) return kept; throw err }
  }
  const out = { at: new Date().toISOString(), files: files.map(f => ({ path: f.path, name: f.name, size: f.size || 0, modified: f.modified || null })) }
  await (deps.setBody || redisSetBody)(CATALOGUE, JSON.stringify(out))
  return out
}

/**
 * The automatic pass: every project's clear matches attached, never one a
 * person took off. One at a time (a 60s lock). Returns the records.
 */
export async function syncFiles(tasks, { fresh = false, by = 'portal' } = {}, deps = {}) {
  const r = deps.redis || redis
  const records = await readFileRecords(r)
  const got = await r('set', LOCK, '1', 'NX', 'EX', '60')
  if (!got) return { records, busy: true }
  try {
    const cat = await fileCatalogue({ fresh }, deps)
    const plan = allocate(tasks, cat.files)
    const at = new Date().toISOString()
    const byPath = new Map(cat.files.map(f => [low(f.path), f]))
    let added = 0
    for (const t of tasks) {
      const rec = records[t.id] || { files: [], hidden: [] }
      const have = new Set([...(rec.files || []).map(f => low(f.path)), ...(rec.hidden || []).map(low)])
      const fresh = (plan[t.id]?.auto || []).filter(p => !have.has(low(p)))
      if (!fresh.length) continue
      rec.files = [...(rec.files || []), ...fresh.map(p => { const f = byPath.get(low(p)) || {}; return { path: p, name: f.name || p.split('/').pop(), size: f.size || 0, auto: true, by, at } })]
      records[t.id] = rec
      added += fresh.length
      await writeRecord(t.id, rec, r)
    }
    return { records, added, catalogueAt: cat.at }
  } finally {
    await r('del', LOCK).catch(() => {})
  }
}

/** One project's files and what else in Dropbox looks like it. */
export async function filesFor(task, tasks, deps = {}) {
  const r = deps.redis || redis
  const records = await readFileRecords(r)
  const rec = records[task.id] || {}
  const cat = await fileCatalogue({}, deps).catch(() => ({ files: [] }))
  const files = mergeFiles(rec, cat.files)
  const attached = new Set([...files.map(f => low(f.path)), ...(rec.hidden || []).map(low)])
  const plan = allocate(tasks, cat.files)
  const byPath = new Map(cat.files.map(f => [low(f.path), f]))
  const suggest = [...(plan[task.id]?.auto || []), ...(plan[task.id]?.suggest || [])]
    .filter(p => !attached.has(low(p))).map(p => byPath.get(low(p))).filter(Boolean).slice(0, 30)
  return { files, suggest, folder: uploadFolderFor(task, files), catalogueAt: cat.at || '' }
}

export const fileCounts = records => Object.fromEntries(Object.entries(records).map(([id, rec]) => {
  const hidden = new Set((rec.hidden || []).map(low))
  return [id, (rec.files || []).filter(f => !hidden.has(low(f.path))).length]
}).filter(([, n]) => n > 0))

/** Attach a file the catalogue holds, or take one off. */
export async function changeFile(task, { path, attach }, { by = '' } = {}, deps = {}) {
  const r = deps.redis || redis
  if (!underRoots(path)) return { status: 400, error: 'That file is not in the instrument folders' }
  const records = await readFileRecords(r)
  const rec = records[task.id] || { files: [], hidden: [] }
  if (attach) {
    const cat = await fileCatalogue({}, deps).catch(() => ({ files: [] }))
    const f = cat.files.find(x => low(x.path) === low(path))
    if (!f) return { status: 404, error: 'That file is not in Dropbox any more' }
    rec.hidden = (rec.hidden || []).filter(p => low(p) !== low(path))
    if (!(rec.files || []).some(x => low(x.path) === low(path))) rec.files = [...(rec.files || []), { path: f.path, name: f.name, size: f.size, auto: false, by, at: new Date().toISOString() }]
  } else {
    rec.files = (rec.files || []).filter(x => low(x.path) !== low(path))
    if (!(rec.hidden || []).some(p => low(p) === low(path))) rec.hidden = [...(rec.hidden || []), path]
  }
  await writeRecord(task.id, rec, r)
  return { ok: true }
}

/** Only a file on this project's list is opened. */
export async function isOnProject(task, path, deps = {}) {
  const records = await readFileRecords(deps.redis || redis)
  const rec = records[task.id] || {}
  const hidden = new Set((rec.hidden || []).map(low))
  return (rec.files || []).some(f => low(f.path) === low(path) && !hidden.has(low(path)))
}

export async function openLink(task, path, deps = {}) {
  if (!await isOnProject(task, path, deps)) return { status: 404, error: 'That file is not on this project' }
  return { ...(await (deps.temporaryLink || temporaryLink)(path)), path }
}
export async function thumb(task, path, deps = {}) {
  if (!await isOnProject(task, path, deps)) return null
  return (deps.thumbnail || thumbnail)(path, { size: 'w256h256' })
}

/**
 * An upload into the project's folder (whole, or the last of its pieces), kept
 * beside anything of the same name, and put on the project's list at once.
 */
export async function uploadToProject(task, tasks, body, { by = '' } = {}, deps = {}) {
  const r = deps.redis || redis
  const piece = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : null
  if (!piece || piece.length > PART_MAX + 1024 * 1024) return { status: 400, error: 'Upload the file again' }
  const session = String(body.session || '')
  if (session && !/^[A-Za-z0-9_\-:.]{6,200}$/.test(session)) return { status: 400, error: 'Upload the file again' }
  if (body.piece && !body.last) {
    const offset = Number(body.offset) || 0
    if (!session) return { session: await (deps.uploadSessionStart || uploadSessionStart)(piece), offset: piece.length }
    await (deps.uploadSessionAppend || uploadSessionAppend)(session, offset, piece)
    return { session, offset: offset + piece.length }
  }
  const records = await readFileRecords(r)
  const rec = records[task.id] || { files: [], hidden: [] }
  const path = `${uploadFolderFor(task, mergeFiles(rec))}/${safeFileName(body.filename)}`
  const up = session
    ? await (deps.uploadSessionFinish || uploadSessionFinish)(session, Number(body.offset) || 0, piece, path, { keep: true })
    : await (deps.uploadFile || uploadFile)(path, piece, { keep: true })
  const saved = up?.path_display || path
  const at = new Date().toISOString()
  const file = { path: saved, name: saved.split('/').pop(), size: up?.size || piece.length, auto: false, by, at, uploaded: true }
  rec.files = [...(rec.files || []).filter(x => low(x.path) !== low(saved)), file]
  await writeRecord(task.id, rec, r)
  // The catalogue learns it at once, so the next reading does not have to wait.
  const cat = parse(await r('get', CATALOGUE), null)
  if (cat) await (deps.setBody || redisSetBody)(CATALOGUE, JSON.stringify({ ...cat, files: [...cat.files, { path: saved, name: file.name, size: file.size, modified: at }] }))
  return { file }
}
