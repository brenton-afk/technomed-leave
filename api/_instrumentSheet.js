// ─── The instrument projects sheet, server side (Brent, 10 Dec 2026) ────────
// "Rationalise all the projects currently outstanding for MAC Surgical into a
// separate page within the portal. An interactive sheet built off the
// spreadsheet we had previously, and pull all data from items I have sent
// recently to projects@technomed."
//
// Served by api/meetings/agent.js?action=instruments (no new function):
//   GET  op=access            200 for Brent and Ben, a plain 404 for anyone else
//   GET  op=sheet             the Engineering tasks and projects, and the
//                             suggestions from projects@ still waiting
//   POST op=check             read projects@ now (also the morning cron)
//   POST op=apply  {id}       a suggestion written to its row (or a new row)
//   POST op=dismiss {id}      a suggestion put away
//   POST op=add    {task, …}  a new row on the Instrument projects board
// Cells are written through the ordinary task PATCH (action=task), which
// takes `instrument` and `expect` for the sheet — one set of data.
//
// projects@ is read with the portal's read-only Gmail grant; nothing is sent,
// labelled or marked. Each email is read once (its message id is kept), and
// what Claude makes of it waits as a suggestion until somebody taps Apply.

import { redis, redisSetBody, getWorklistItem, saveWorklistItem, getProject } from './_redis.js'
import { listThreadsOf, threadMetaOf, readMessageHeadline } from './_gmail.js'
import { askClaude } from './_anthropic.js'
import { applyProjectSeeds } from './_projectSeeds.js'
import { ENGINEERING_COLUMNS } from './_projectSeeds.js'
import { visibleTo, hiddenProjectIdsFor } from './_privateBoard.js'
import { STAFF } from '../src/staffConfig.js'
import { normaliseProject, movedTo, statusFor, withComment, GENERAL } from '../src/projects/model.js'
import { cleanInstrument, mergedInstrument, cleanSuggestion, isEngineering } from '../src/projects/instrumentSheet.js'
import { readFileRecords, fileCounts, syncFiles, filesFor, changeFile, openLink, thumb, uploadToProject } from './_instrumentFiles.js'

export const DEFAULT_SHEET_USERS = 'brenton@technomed.com.au,ben@technomed.com.au,erin@technomed.com.au'
export const PROJECTS_MAILBOX = process.env.PROJECTS_MAILBOX || 'projects@technomed.com.au'
const INBOX_KEY = 'instruments:inbox'
const LOCK_KEY = 'instruments:inbox:lock'
const SEEN_KEEP = 600
const SUGGESTIONS_KEEP = 120
// Everything up to here was read by hand into the 10 Dec 2026 seed
// (api/_projectSeeds.js, INSTRUMENT_UPDATE): the first check starts after it.
export const READ_FROM = '2026-12-10T06:00:00.000Z'
const MODEL = process.env.INSTRUMENT_INBOX_MODEL || 'claude-sonnet-5-5'
const BEN = 'Ben Cassidy'

/** Brent and Ben, unless INSTRUMENT_SHEET_USERS says otherwise. */
export function mayUseInstrumentSheet(email, env = process.env) {
  const list = String(env?.INSTRUMENT_SHEET_USERS || DEFAULT_SHEET_USERS)
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  return Boolean(email) && list.includes(String(email).trim().toLowerCase())
}

// ─── Reading the board in few calls ──────────────────────────────────────────

async function mgetRows(ids, keyOf) {
  const out = []
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    if (!chunk.length) continue
    const raws = (await redis('mget', ...chunk.map(keyOf))) || []
    for (const raw of raws) {
      if (!raw) continue
      try { out.push(JSON.parse(raw)) } catch { /* one unreadable row costs one row */ }
    }
  }
  return out
}

/** Every Engineering project and its tasks — lrange + mget, twice. */
export async function readSheet(email, deps = {}) {
  const r = deps.redis || redis
  const [taskIds, projectIds] = await Promise.all([
    r('lrange', 'worklist:all', '0', '-1'),
    r('lrange', 'project:all', '0', '-1')
  ])
  const [items, stored] = deps.mget
    ? await Promise.all([deps.mget(taskIds || [], id => `worklist:${id}`), deps.mget(projectIds || [], id => `project:${id}`)])
    : await Promise.all([mgetRows([...new Set(taskIds || [])], id => `worklist:${id}`), mgetRows([...new Set(projectIds || [])], id => `project:${id}`)])
  const seen = visibleTo(email, { projects: stored.map(normaliseProject).filter(Boolean), items })
  const projects = seen.projects.filter(isEngineering).filter(p => !p.archived)
  const ids = new Set(projects.map(p => p.id))
  return { projects, items: seen.items.filter(t => t && ids.has(String(t.projectId || ''))) }
}

/** The morning pass: every instrument project's clear Dropbox matches attached (18 Dec 2026). */
export async function syncInstrumentFiles(deps = {}) {
  const { items } = await readSheet('', deps)
  const out = await syncFiles(items.filter(t => !t.archived), { fresh: true, by: 'portal' }, deps)
  return { added: out.added || 0, busy: Boolean(out.busy) }
}

// ─── The inbox record ────────────────────────────────────────────────────────

async function readInbox(r = redis) {
  try {
    const raw = await r('get', INBOX_KEY)
    const v = raw ? JSON.parse(raw) : {}
    return { lastRead: v.lastRead || '', seen: Array.isArray(v.seen) ? v.seen : [], suggestions: Array.isArray(v.suggestions) ? v.suggestions : [] }
  } catch {
    return { lastRead: '', seen: [], suggestions: [] }
  }
}

async function writeInbox(inbox, setBody = redisSetBody) {
  await setBody(INBOX_KEY, JSON.stringify({
    lastRead: inbox.lastRead,
    seen: inbox.seen.slice(-SEEN_KEEP),
    suggestions: inbox.suggestions.slice(-SUGGESTIONS_KEEP)
  }))
}

const nameOnly = from => String(from || '').replace(/<[^>]*>/g, '').replace(/"/g, '').trim().slice(0, 80) || 'Someone'

// ─── Reading one email against the rows ──────────────────────────────────────

export function suggestionPrompt({ rows, email }) {
  const list = rows.map(r => `- id ${r.id}: ${r.task} [status ${r.column}]${r.nextAction ? ` — next: ${r.nextAction}` : ''}`).join('\n')
  const columns = ENGINEERING_COLUMNS.map(c => `${c.key} (${c.label})`).join(', ')
  return `You keep TechnoMed's instrument projects register up to date. TechnoMed is a Tasmanian surgical device distributor; MAC Surgical (Cody, Michael) and others make custom instruments for it, for hospitals (RHH, Calvary) and companies (Brainlab, SIGNUS, Life Healthcare, Paragon).

The open projects:
${list || '(none)'}

Pipeline statuses: ${columns}.

An email in the projects@ mailbox:
From: ${email.from}
Date: ${email.receivedAt}
Subject: ${email.subject}
${String(email.text || '').slice(0, 6000)}

Decide what this email changes. Answer with JSON only, one object:
- {"kind": "update", "taskId": "<id from the list>", "column": "<status key or empty>", "instrument": {"nextAction": "...", "theirQuote": "...", "ourQuote": "...", "ourPo": "...", "artg": "...", "leadTime": "...", "maker": "...", "customer": "..."}, "note": "one short sentence of what happened"}
- {"kind": "new", "title": "short name of a new instrument project", "column": "<status key>", "instrument": {...}, "note": "..."}
- {"kind": "none"} when it is not about an instrument project or says nothing new.
Rules: only facts in the email; leave out any field it does not give; never include prices, phone numbers or email addresses; their quote is the maker's quote number (e.g. QUOTE0012712), our quote is TechnoMed's (QU0502), our PO is TechnoMed's (PO-0147); keep nextAction under 25 words, saying who does what next.`
}

function parseJson(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  try { return JSON.parse(m[0]) } catch { return null }
}

/** Claude's reading of one email, cleaned — or null for "nothing here". */
export async function readOneEmail({ rows, email }, deps = {}) {
  const ask = deps.ask || askClaude
  const reply = await ask({
    feature: 'instrument-inbox',
    whenUnavailable: 'projects@ could not be read right now — try Check projects@ now again shortly.',
    timeoutMs: 30000,
    request: { model: MODEL, max_tokens: 700, messages: [{ role: 'user', content: suggestionPrompt({ rows, email }) }] }
  })
  const text = (reply?.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
  const raw = parseJson(text)
  if (!raw || raw.kind === 'none') return null
  return cleanSuggestion(raw, { taskIds: rows.map(r => r.id), columns: ENGINEERING_COLUMNS })
}

/**
 * Read projects@ for threads with a message not seen yet, newest last, at
 * most `max` per run and only until `deadline`. Never throws for one email;
 * an email whose reading failed is left unseen and tried next time.
 */
export async function checkProjectsInbox({ by = '', max = 8, deadlineMs = 45000, days = 14 } = {}, deps = {}) {
  const r = deps.redis || redis
  const started = Date.now()
  if ((await r('set', LOCK_KEY, '1', 'NX', 'EX', '120')) !== 'OK') return { busy: true }
  try {
    const listThreads = deps.listThreads || listThreadsOf
    const threadMeta = deps.threadMeta || threadMetaOf
    const readMessage = deps.readMessage || readMessageHeadline
    const inbox = await readInbox(r)
    const seen = new Set(inbox.seen)
    const since = inbox.lastRead || READ_FROM

    const threadIds = await listThreads(PROJECTS_MAILBOX, `newer_than:${days}d -in:drafts`, { max: 40 })
    const fresh = []
    for (const id of threadIds) {
      if (Date.now() - started > deadlineMs) break
      const msgs = await threadMeta(PROJECTS_MAILBOX, id).catch(() => [])
      const last = msgs[msgs.length - 1]
      if (!last || seen.has(last.id)) continue
      if (!last.at || last.at <= READ_FROM) { seen.add(last.id); continue } // in the seed already
      fresh.push({ threadId: id, ...last })
    }
    fresh.sort((a, b) => String(a.at).localeCompare(String(b.at)))

    const { items, projects } = await (deps.readSheet || readSheet)('', deps)
    const instr = projects.find(p => p.id === 'prj-instruments')
    const rows = items.filter(t => t.status !== 'done').map(t => ({
      id: t.id, task: t.task, column: t.column || '', nextAction: cleanInstrument(t.instrument).nextAction || ''
    }))

    const added = []
    let read = 0
    let failed = 0
    for (const m of fresh) {
      if (read >= max || Date.now() - started > deadlineMs) break
      read += 1
      try {
        const email = await readMessage(PROJECTS_MAILBOX, m.id)
        const s = await readOneEmail({ rows, email }, deps)
        seen.add(m.id)
        if (s) {
          added.push({
            id: `sg-${m.id}`, messageId: m.id, threadId: m.threadId,
            from: nameOnly(email.from), subject: String(email.subject || '').slice(0, 200),
            at: email.receivedAt || m.at || '', ...s,
            ...(s.column && instr && !instr.columns.some(c => c.key === s.column) ? { column: '' } : {}),
            status: 'waiting'
          })
        }
      } catch (err) {
        failed += 1
        console.error('projects@ suggestion failed:', err.message)
      }
    }

    // Written onto a fresh read, so an Apply tapped meanwhile is not undone.
    const now = await readInbox(r)
    const known = new Set(now.suggestions.map(x => x.id))
    const merged = {
      lastRead: new Date().toISOString(),
      seen: [...new Set([...now.seen, ...seen])],
      suggestions: [...now.suggestions, ...added.filter(a => !known.has(a.id))]
    }
    await writeInbox(merged, deps.setBody)
    return { read, added: added.length, failed, waiting: fresh.length - read, since, by }
  } finally {
    await r('del', LOCK_KEY).catch(() => {})
  }
}

// ─── Apply / dismiss ─────────────────────────────────────────────────────────

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
const dayOf = iso => {
  if (!iso) return today()
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date(iso)) } catch { return today() }
}

/** A suggestion written to the board. Returns { item } or { error, status }. */
export async function applySuggestion(id, session, deps = {}) {
  const r = deps.redis || redis
  const getItem = deps.getItem || getWorklistItem
  const saveItem = deps.saveItem || saveWorklistItem
  const getProj = deps.getProject || getProject
  const inbox = await readInbox(r)
  const s = inbox.suggestions.find(x => x.id === id)
  if (!s) return { status: 404, error: 'That suggestion is not there' }
  if (s.status !== 'waiting') return { status: 409, error: 'That suggestion was already dealt with' }
  if ((await r('set', `instruments:applying:${id}`, '1', 'NX', 'EX', '60')) !== 'OK') return { status: 409, error: 'Already being applied' }

  const by = session?.name || session?.email || ''
  const at = new Date().toISOString()
  const lastUpdate = dayOf(s.at)
  const comment = `From projects@ — ${s.from}, "${s.subject}" (${lastUpdate}): ${s.note || 'see the email'}`.slice(0, 1900)
  let item
  try {
    if (s.kind === 'update') {
      const stored = await getItem(s.taskId)
      const hidden = deps.hidden || await hiddenProjectIdsFor(session?.email)
      if (!stored || stored.archived || hidden.has(String(stored.projectId || ''))) return { status: 404, error: 'That row is not there any more' }
      const project = stored.projectId ? normaliseProject(await getProj(stored.projectId)) : GENERAL
      let next = { ...stored, instrument: mergedInstrument(stored.instrument, { ...s.instrument, lastUpdate }) }
      if (s.column && project?.columns?.some(c => c.key === s.column)) next = movedTo(next, s.column, project, at)
      next = withComment(next, { text: comment, by, at })
      item = { ...next, updatedAt: at }
    } else {
      const project = normaliseProject(await getProj('prj-instruments'))
      if (!project) return { status: 404, error: 'The Instrument projects board is not there' }
      const column = project.columns.some(c => c.key === s.column) ? s.column : project.columns[0].key
      item = withComment({
        id: `instr-mail-${Date.now().toString(36)}`,
        task: s.title,
        assignee: BEN,
        priority: 'normal',
        due_date: '',
        notes: s.note || '',
        projectId: 'prj-instruments',
        column,
        status: statusFor(column, project),
        instrument: cleanInstrument({ ...s.instrument, lastUpdate }),
        source: 'projects@',
        createdAt: at,
        updatedAt: at
      }, { text: comment, by, at })
    }
    await saveItem(item)
    const now = await readInbox(r)
    now.suggestions = now.suggestions.map(x => x.id === id ? { ...x, status: 'applied', actedBy: by, actedAt: at, taskId: item.id } : x)
    await writeInbox(now, deps.setBody)
    return { item }
  } finally {
    await r('del', `instruments:applying:${id}`).catch(() => {})
  }
}

export async function dismissSuggestion(id, session, deps = {}) {
  const r = deps.redis || redis
  const inbox = await readInbox(r)
  if (!inbox.suggestions.some(x => x.id === id)) return { status: 404, error: 'That suggestion is not there' }
  inbox.suggestions = inbox.suggestions.map(x => x.id === id && x.status === 'waiting'
    ? { ...x, status: 'dismissed', actedBy: session?.name || session?.email || '', actedAt: new Date().toISOString() } : x)
  await writeInbox(inbox, deps.setBody)
  return { ok: true }
}

// ─── The route ───────────────────────────────────────────────────────────────

export async function handleInstruments(req, res, session, deps = {}) {
  // A plain 404 for anyone else, the same as a route that is not there.
  if (!mayUseInstrumentSheet(session?.email, deps.env)) return res.status(404).json({ error: 'Not found' })
  const op = String(req.query?.op || req.body?.op || '')

  if (req.method === 'GET') {
    if (op === 'access') return res.status(200).json({ ok: true })
    if (op === 'sheet') {
      if (!process.env.VITEST || process.env.PROJECT_SEEDS === 'on') await applyProjectSeeds()
      const [{ projects, items }, inbox, records] = await Promise.all([readSheet(session?.email, deps), readInbox(deps.redis), readFileRecords(deps.redis).catch(() => ({}))])
      return res.status(200).json({
        projects, items, fileCounts: fileCounts(records),
        suggestions: inbox.suggestions.filter(s => s.status === 'waiting'),
        lastRead: inbox.lastRead,
        staff: STAFF.map(s => s.name),
        today: today()
      })
    }
    // Files on one project (Brent, 18 Dec 2026): its list, what else in
    // Dropbox looks like it, and a file opened or a picture's thumbnail.
    if (op === 'files' || op === 'link' || op === 'thumb') {
      const { items } = await readSheet(session?.email, deps)
      const task = items.find(t => t.id === String(req.query?.id || ''))
      if (!task) return res.status(404).json({ error: 'That project is not there' })
      try {
        if (op === 'files') return res.status(200).json(await filesFor(task, items.filter(t => !t.archived), deps))
        const path = String(req.query?.path || '')
        if (op === 'link') {
          const out = await openLink(task, path, deps)
          return out.error ? res.status(out.status).json({ error: out.error }) : res.status(200).json(out)
        }
        const img = await thumb(task, path, deps)
        if (!img) return res.status(404).json({ error: 'Not found' })
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Cache-Control', 'private, max-age=3600')
        return res.status(200).send(img)
      } catch (err) {
        return res.status(502).json({ error: err.message || 'Dropbox could not be reached' })
      }
    }
    return res.status(400).json({ error: 'Unknown op' })
  }

  if (req.method === 'POST') {
    const body = req.body || {}
    if (op === 'sync' || op === 'attach' || op === 'unlink' || op === 'upload') {
      const { items } = await readSheet(session?.email, deps)
      const live = items.filter(t => !t.archived)
      const by = session?.name || ''
      try {
        if (op === 'sync') {
          const out = await syncFiles(live, { fresh: Boolean(body.fresh), by: 'portal' }, deps)
          return res.status(200).json({ fileCounts: fileCounts(out.records), added: out.added || 0, busy: Boolean(out.busy) })
        }
        const task = live.find(t => t.id === String(body.id || ''))
        if (!task) return res.status(404).json({ error: 'That project is not there' })
        const out = op === 'upload'
          ? await uploadToProject(task, live, body, { by }, deps)
          : await changeFile(task, { path: String(body.path || ''), attach: op === 'attach' }, { by }, deps)
        if (out.error) return res.status(out.status || 400).json({ error: out.error })
        return res.status(200).json(out)
      } catch (err) {
        return res.status(502).json({ error: err.message || 'Dropbox could not be reached' })
      }
    }
    if (op === 'check') {
      try {
        const out = await checkProjectsInbox({ by: session?.name || '', deadlineMs: 50000 }, deps)
        if (out.busy) return res.status(409).json({ error: 'projects@ is being read already — give it a minute' })
        return res.status(200).json(out)
      } catch (err) {
        return res.status(502).json({ error: err.message || 'projects@ could not be read' })
      }
    }
    if (op === 'apply' || op === 'dismiss') {
      const out = op === 'apply' ? await applySuggestion(String(body.id || ''), session, deps) : await dismissSuggestion(String(body.id || ''), session, deps)
      if (out.error) return res.status(out.status || 400).json({ error: out.error })
      return res.status(200).json(out)
    }
    if (op === 'add') {
      const title = String(body.task || '').replace(/\s+/g, ' ').trim().slice(0, 300)
      if (!title) return res.status(400).json({ error: 'Give the project a name' })
      const project = normaliseProject(await (deps.getProject || getProject)('prj-instruments'))
      if (!project) return res.status(404).json({ error: 'The Instrument projects board is not there' })
      const names = new Set(STAFF.map(s => s.name))
      const at = new Date().toISOString()
      const column = project.columns[0].key
      const item = {
        id: `instr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        task: title,
        assignee: names.has(body.assignee) ? body.assignee : BEN,
        priority: 'normal',
        due_date: '',
        notes: '',
        projectId: 'prj-instruments',
        column,
        status: statusFor(column, project),
        instrument: cleanInstrument({ ...body.instrument, lastUpdate: today() }),
        source: 'sheet',
        addedBy: session?.name || '',
        createdAt: at,
        updatedAt: at
      }
      await (deps.saveItem || saveWorklistItem)(item)
      return res.status(200).json({ item })
    }
    return res.status(400).json({ error: 'Unknown op' })
  }
  return res.status(405).json({ error: 'Method not allowed' })
}
