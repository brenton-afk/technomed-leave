import { handleUpload } from '@vercel/blob/client'
import { del } from '@vercel/blob'
import { readTrayList } from '../_trayLists.js'
import { dropboxConfigured, ensureFolder, uploadFile } from '../_dropbox.js'
import { agendaSuggestions } from '../../src/projects/agendaSuggest.js'
import { liveAgenda } from '../../src/projects/agendaLive.js'
import { applyProjectSeeds } from '../_projectSeeds.js'
import { mayUseInstrumentSheet, handleInstruments } from '../_instrumentSheet.js'
import { conflictOn, mergedInstrument, fieldValue, historyEntry, HISTORY_KEEP } from '../../src/projects/instrumentSheet.js'
import { STAFF, isSameStaff } from '../../src/staffConfig.js'
import {
  saveMeeting, getMeeting, getAllMeetings, updateMeetingStatus,
  saveWorklistItem, getWorklist, getWorklistItem, updateWorklistItem, deleteWorklistItem,
  saveProject, getProject, getProjects, redis, redisSetBody
} from '../_redis.js'
import { sendMeetingSummaryEmail } from '../_email.js'
import { requireSession, getSession } from '../_auth.js'
import { flagRepeats } from '../_worklistMatch.js'
import { settleWorklistItem } from '../_taskDone.js'
import { visibleTo, hiddenProjectIdsFor, canSeePrivate } from '../_privateBoard.js'
import {
  getAgenda, saveAgenda, canEditAgenda, agendaActions, newAgendaFor, isWelcome, isGeneral, isNextMeeting,
  freezeAgenda, blankAfter, storeSavedAgenda, listSavedAgendas, getSavedAgenda
} from '../_agenda.js'
import { meetingReport } from '../../src/projects/report.js'
import { readActionList } from '../_actionItems.js'
import { askClaude } from '../_anthropic.js'
import { transcribe, VOCABULARY } from '../_readDictatedBooking.js'
import {
  getLive, startLive, addStretch, settleSuggestion, claimSuggestion, releaseSuggestion, endLive, forScreen,
  startFinal, advanceFinal, retryReview
} from '../_liveMeeting.js'
import {
  GENERAL, newProject, normaliseProject, movedTo, withComment,
  archived, restored, blockedFromArchiving,
  renamedColumn, addedColumn, removedColumn, DIVISIONS
} from '../../src/projects/model.js'

// Everything for the meeting note taker lives in this one function, routed
// by ?action=. Vercel's Hobby plan caps a deployment at 12 serverless
// functions, and this app was already close to that — one file with
// internal routing (same pattern as api/auth/pin.js) keeps the new feature
// to a single function instead of six.

// ─── Who may reach any of this ───────────────────────────────────────────────
// None of it was behind a session. Meeting recordings, the transcripts made
// from them and the shared worklist were readable, writable and deletable by
// anyone who knew the URL — and a meeting is where the business says the things
// it does not write down anywhere else.
//
// The upload handshake is the one that cannot use the header. @vercel/blob's
// `upload()` builds its own request, so the session travels in `clientPayload`
// instead, which is the field that exists for exactly this and is checked
// before a token is handed out. Every other action is an ordinary fetch and
// carries the header.

export default async function handler(req, res) {
  const action = req.query.action

  if (action === 'blob-upload') return handleBlobUpload(req, res)

  const session = await requireSession(req, res)
  if (!session) return

  if (action === 'start-transcription') return handleStartTranscription(req, res)
  if (action === 'status') return handleStatus(req, res)
  if (action === 'analyze') return handleAnalyze(req, res, session)
  if (action === 'finalize') return handleFinalize(req, res)
  if (action === 'worklist') return handleWorklist(req, res, session)
  // "Could she dump a transcript from a meeting into that section and have the
  // Claude agent build out a task and action list?" The extraction already
  // takes raw text, so pasting needs nothing here. A file does: this turns one
  // into text and hands it to the same analyse step.
  if (action === 'read-file') return handleReadFile(req, res)
  // And a task that came from nobody's meeting — the thing agreed in the car.
  if (action === 'add-task') return handleAddTask(req, res, session)
  // The kit room's tray lists: read here because this function already takes
  // big uploads and has the time a long PDF needs. See api/_trayLists.js.
  if (action === 'tray-read') return handleTrayRead(req, res, session)
  if (action === 'tray-keep') return handleTrayKeep(req, res, session)
  if (action === 'tray-photo') return handleTrayPhoto(req, res, session)

  // ── The project page ──
  // "We want it similar to monday.com as a true project page." A project owns
  // its tasks, names its own columns and knows how far through it is. Routed
  // here rather than in a function of its own because this file already owns
  // the worklist, and a project is what the worklist grew into.
  if (action === 'board') { req.session = session; return handleBoard(req, res, session) }
  if (action === 'project') return handleProject(req, res, session)
  if (action === 'column') return handleColumn(req, res, session)
  if (action === 'task') return handleTask(req, res, session)
  // The instrument projects sheet (Brent, 10 Dec 2026) — Brent and Ben only.
  if (action === 'instruments') return handleInstruments(req, res, session)
  // The meetings whose action items went to the team, for the meeting report.
  if (action === 'meetings') return handleMeetings(req, res)
  if (action === 'meeting') return handleOneMeeting(req, res)
  // The next meeting's agenda: everyone reads it, Erin writes it.
  if (action === 'agenda') return handleAgenda(req, res, session)
  if (action === 'agenda-setup') return handleAgendaSetup(req, res, session)
  if (action === 'agenda-save') return handleAgendaSave(req, res, session)
  if (action === 'agendas') return handleSavedAgendas(req, res)
  // The live meeting: what is said becomes suggestions; a tap puts one on the board.
  if (action === 'live') return handleLive(req, res, session)
  if (action === 'live-say') return handleLiveSay(req, res, session)
  if (action === 'live-act') return handleLiveAct(req, res, session)
  // The end of the meeting: the whole recording (or a pasted transcript) read at once.
  if (action === 'live-final') return handleLiveFinal(req, res, session)

  return res.status(400).json({ error: 'Unknown or missing action' })
}

// ─── Meetings, for the report (Brent, 11 Nov 2026) ─────────────────────────────
// "Erin … needs to be able to produce a report of all of the items that were
// completed and all of the items that are still outstanding." Only the
// meetings whose minutes were sent: those are the ones whose action items are
// on the worklist. The report itself is worked out on the phone from the
// worklist it already has (src/projects/report.js).
async function handleMeetings(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const meetings = (await getAllMeetings(60))
    .filter(m => m.status === 'sent')
    .map(m => ({ id: m.id, title: m.title || 'Meeting', date: m.date || String(m.createdAt || '').slice(0, 10),
      items: Array.isArray(m.actionItems) ? m.actionItems.length : 0 }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
  return res.status(200).json({ meetings })
}

/**
 * One filed meeting's minutes, for the meeting's own page (Meetings → a past
 * meeting → Minutes; Brent, 7 Dec 2026). Sent meetings only, as the list.
 */
async function handleOneMeeting(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const id = String(req.query.id || '')
  if (!/^[\w:-]{4,80}$/.test(id)) return res.status(400).json({ error: 'Which meeting?' })
  const m = await getMeeting(id)
  if (!m || m.status !== 'sent') return res.status(404).json({ error: 'That meeting could not be found' })
  return res.status(200).json({ meeting: {
    id: m.id, title: m.title || 'Meeting', date: m.date || String(m.createdAt || '').slice(0, 10),
    summary: String(m.summary || ''), transcript: String(m.transcript || ''), live: Boolean(m.live)
  } })
}

// ─── The live meeting (Brent, 11 Nov 2026) ────────────────────────────────────
// See src/projects/liveMeeting.js and api/_liveMeeting.js. Anyone signed in
// can open the panel, start or end the meeting, add a note and accept a
// suggestion — it is the room's screen. Ending files it as a meeting, so the
// meeting report counts what was agreed in it. No email is sent from here.

const firstNameOf = session => STAFF.find(s => s.email === session?.email)?.firstName || session?.name || ''

async function handleLive(req, res, session) {
  try {
    if (req.method === 'GET') {
      // Moves the end-of-meeting read on whenever any screen looks.
      const live = await advanceFinal({ removeAudio: url => (isOurBlob(url) ? del(url) : Promise.resolve()) }).catch(() => null) || await getLive()
      return res.status(200).json({ live: forScreen(live) })
    }
    if (req.method === 'POST') {
      let agenda = []
      try { agenda = ((await getAgenda())?.items || []).map(i => i.title).filter(Boolean) } catch { agenda = [] }
      const live = await startLive({ title: req.body?.title, by: firstNameOf(session), byEmail: session?.email, agenda })
      return res.status(200).json({ live: forScreen(live) })
    }
    if (req.method === 'DELETE') {
      const ended = await endLive()
      if (!ended) return res.status(404).json({ error: 'No meeting is live' })
      const accepted = (ended.suggestions || []).filter(s => s.status === 'accepted')
      const actionItems = accepted.filter(s => s.kind === 'new' && s.itemId).map(s => ({
        id: s.itemId, task: s.task, assignee: s.assignee, priority: s.priority || 'normal', due_date: s.due_date || '', notes: s.why || ''
      }))
      if (ended.final?.audioUrl && isOurBlob(ended.final.audioUrl)) await del(ended.final.audioUrl).catch(() => {})
      const counts = `${actionItems.length} new task${actionItems.length === 1 ? '' : 's'}, `
        + `${accepted.filter(s => s.kind === 'done').length} marked done, ${accepted.filter(s => s.kind === 'update').length} changed, `
        + `${accepted.filter(s => s.kind === 'note').length} progress note${accepted.filter(s => s.kind === 'note').length === 1 ? '' : 's'}.`
      const meeting = {
        id: ended.id, title: ended.title, date: ended.date, recordedByEmail: ended.startedByEmail || null,
        summary: ended.final?.summary ? `${ended.final.summary}\n\nOn the projects page: ${counts}` : `Live meeting: ${counts}`,
        transcript: ended.final?.transcript || (ended.lines || []).map(l => `${l.typed ? `${l.by} (typed)` : 'Room'}: ${l.text}`).join('\n'),
        actionItems, changes: accepted.filter(s => s.kind !== 'new'),
        status: 'sent', live: true, createdAt: ended.startedAt, endedAt: ended.endedAt
      }
      await saveMeeting(ended.id, meeting)
      return res.status(200).json({ ended: { id: ended.id, title: ended.title, summary: meeting.summary,
        waiting: (ended.suggestions || []).filter(s => s.status === 'waiting').length } })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    return res.status(err.code === 'busy' ? 409 : 500).json({ error: err.message })
  }
}

async function handleLiveSay(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { audio, contentType, text: typed } = req.body || {}
  const by = firstNameOf(session)
  try {
    let words = String(typed || '')
    if (audio) words = await transcribe(audio, contentType, STAFF.map(s => s.firstName).filter(Boolean))
    const result = await addStretch({ textIn: words, by, recording: Boolean(audio) })
    return res.status(200).json({ ...result, heard: words })
  } catch (err) {
    const status = err.code === 'none' ? 404 : err.code === 'busy' ? 409 : 400
    return res.status(status).json({ error: err.message })
  }
}

const isOurBlob = url => /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/meetings\//i.test(String(url || ''))

/** End of the meeting: read the whole recording, a pasted transcript, or what the stretches heard. */
async function handleLiveFinal(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { audioUrl, transcript, title, retry, date } = req.body || {}
  if (audioUrl && !isOurBlob(audioUrl)) return res.status(400).json({ error: 'That recording is not one of ours' })
  try {
    const live = retry
      ? await retryReview()
      : await startFinal({
        audioUrl: audioUrl || '', transcript: String(transcript || '').slice(0, 300000), title: String(title || '').slice(0, 120),
        date: String(date || ''), by: firstNameOf(session), byEmail: session?.email,
        vocabulary: [...VOCABULARY, ...STAFF.map(x => x.firstName).filter(Boolean), ...STAFF.map(x => x.name)]
      })
    return res.status(200).json({ live: forScreen(live) })
  } catch (err) {
    const status = err.code === 'none' ? 404 : err.code === 'empty' ? 400 : err.code === 'busy' ? 409 : 502
    return res.status(status).json({ error: err.message })
  }
}

async function handleLiveAct(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { id, decision, edits = {} } = req.body || {}
  const live = await getLive()
  if (!live) return res.status(404).json({ error: 'No meeting is live' })
  const s = (live.suggestions || []).find(x => x.id === id)
  if (!s) return res.status(404).json({ error: 'That suggestion is not there' })
  if (s.status !== 'waiting') return res.status(409).json({ error: `Already ${s.status === 'accepted' ? 'accepted' : 'skipped'} by ${s.decidedBy || 'someone'}` })
  if (!(await claimSuggestion(id))) return res.status(409).json({ error: 'Someone has just acted on this one' })
  const by = firstNameOf(session)

  try {
    if (decision === 'skip') {
      const settled = await settleSuggestion(id, { status: 'skipped', decidedBy: by, decidedAt: nowStamp() })
      return res.status(200).json({ suggestion: settled })
    }
    if (decision !== 'accept') { await releaseSuggestion(id); return res.status(400).json({ error: 'Accept or skip' }) }

    const validNames = new Set(STAFF.map(x => x.name))
    const assignee = edits.assignee !== undefined ? (validNames.has(edits.assignee) ? edits.assignee : 'Unassigned') : s.assignee
    const dueDate = edits.due_date !== undefined ? (/^\d{4}-\d{2}-\d{2}$/.test(edits.due_date) ? edits.due_date : '') : (s.due_date || '')
    const taskText = String(edits.task ?? s.task ?? '').trim().slice(0, 300)
    let patch = { status: 'accepted', decidedBy: by, decidedAt: nowStamp() }

    if (s.kind === 'new') {
      if (!taskText) { await releaseSuggestion(id); return res.status(400).json({ error: 'Say what the task is' }) }
      // The project it goes on: the one chosen on the card, else the reader's —
      // only one the meeting offered (never the private board: the meeting is
      // the room's screen) and that is still there.
      const wanted = String(edits.projectId !== undefined ? edits.projectId : (s.projectId || ''))
      let projectId = ''
      if (wanted && wanted !== GENERAL.id && (live.projects || []).some(p => p.id === wanted)) {
        const board = await getProject(wanted).catch(() => null)
        if (board && !board.archived) projectId = wanted
      }
      const item = {
        id: `${live.id}-${id}`, task: taskText, assignee: assignee || 'Unassigned',
        priority: ['urgent', 'normal', 'low'].includes(s.priority) ? s.priority : 'normal',
        due_date: dueDate, notes: s.why || '', status: 'open', source: 'live',
        sourceMeetingId: live.id, sourceMeetingTitle: live.title, sourceMeetingDate: live.date,
        addedByEmail: session?.email || null, createdAt: nowStamp(),
        ...(projectId ? { projectId } : {})
      }
      await saveWorklistItem(item)
      const projectName = projectId ? ((live.projects || []).find(p => p.id === projectId)?.name || s.project || '') : ''
      patch = { ...patch, itemId: item.id, task: item.task, assignee: item.assignee, due_date: item.due_date, projectId, project: projectName }
    } else {
      const item = await getWorklistItem(s.taskId)
      const hidden = await hiddenProjectIdsFor(session?.email)
      if (!item || hidden.has(String(item.projectId || ''))) {
        await settleSuggestion(id, { status: 'skipped', decidedBy: by, decidedAt: nowStamp(), note: 'That task is no longer there' })
        return res.status(404).json({ error: 'That task is no longer there' })
      }
      let next = { ...item }
      if (s.kind === 'done' && item.status !== 'done') {
        const board = item.projectId ? normaliseProject(await getProject(item.projectId)) : GENERAL
        const cols = board?.columns?.length ? board.columns : GENERAL.columns
        next = movedTo(next, (cols.find(c => c.done) || cols[cols.length - 1]).key, board || GENERAL, nowStamp())
        next = { ...next, doneAt: nowStamp(), doneBy: by, reopenTo: item.column || '' }
      }
      if (s.kind === 'update') {
        if (assignee) next.assignee = assignee
        if (dueDate) next.due_date = dueDate
        patch = { ...patch, assignee: next.assignee, due_date: next.due_date }
      }
      const noteText = s.kind === 'note' ? String(edits.note ?? s.note ?? '').trim().slice(0, 400) : ''
      if (s.kind === 'note' && !noteText) { await releaseSuggestion(id); return res.status(400).json({ error: 'Write the note' }) }
      if (s.kind === 'note') patch = { ...patch, note: noteText }
      const said = s.kind === 'note' ? noteText : `${s.kind === 'done' ? 'reported done' : 'changed'}${s.why ? ` — ${s.why}` : ''}`
      next = withComment({ ...next, updatedAt: nowStamp() }, { text: `From the meeting (${live.date}): ${said}`, by, at: nowStamp() })
      await saveWorklistItem(next)
      if (s.kind === 'done' && item.status !== 'done') {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
        await settleWorklistItem(next, by, today).catch(() => [])
      }
    }
    const settled = await settleSuggestion(id, patch)
    return res.status(200).json({ suggestion: settled })
  } catch (err) {
    await releaseSuggestion(id)
    return res.status(err.code === 'busy' ? 409 : 500).json({ error: err.message })
  }
}

// ─── The agenda (Brent, 11 Nov 2026) ───────────────────────────────────────────
// See api/_agenda.js. Read by everyone signed in; only Erin changes it, by
// tapping (Brent, 12 Nov 2026: the Claude chat was removed — "Get rid of the
// bot"). Tasks on the private board never reach it — it is read by all.

/**
 * What the agenda screen needs beside the agenda: the actions not yet done
 * since the last meeting, and the items Erin can tap on (each project with
 * open work, and the last agenda's items). The private board is left out.
 */
async function agendaExtras(agenda) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
  const until = agenda?.date && agenda.date < today ? agenda.date : today
  const [meetings, worklist, projects, previousRaw] = await Promise.all([
    getAllMeetings(60).catch(() => []), getWorklist(), getProjects().catch(() => null), redis('get', 'agenda:previous').catch(() => null)
  ])
  const hidden = projects ? new Set(projects.filter(p => p?.private).map(p => String(p.id))) : null
  const items = worklist.items.filter(t => (hidden ? !hidden.has(String(t.projectId || '')) : !t.projectId))
  const last = meetings.filter(m => m.status === 'sent' && (m.date || '') <= until)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
  let previous = null
  try { previous = previousRaw ? JSON.parse(previousRaw) : null } catch { previous = null }
  // Project items' task points as the projects page has them now (Brent,
  // 18 Nov 2026: a task updated in our own tasks updates the agenda).
  const live = liveAgenda(agenda, { projects: projects || [], tasks: items, today })
  return {
    agenda: live,
    actions: last ? agendaActions(meetingReport(items, last, { to: until, today })) : null,
    suggestions: agendaSuggestions({ projects: projects || [], tasks: items, previous, current: live, today })
  }
}

async function handleAgenda(req, res, session) {
  const canEdit = canEditAgenda(session?.email)
  if (req.method === 'GET') {
    const agenda = await getAgenda()
    const extras = await agendaExtras(agenda).catch(() => ({ actions: null, suggestions: [] }))
    return res.status(200).json({ agenda: extras.agenda || agenda, actions: extras.actions, suggestions: canEdit ? extras.suggestions : [], canEdit })
  }
  if (req.method !== 'PUT') return res.status(405).json({ error: 'Method not allowed' })
  if (!canEdit) return res.status(403).json({ error: 'Only Erin edits the agenda' })
  try {
    const by = STAFF.find(s => s.email === session?.email)?.firstName || ''
    const agenda = await saveAgenda(req.body?.agenda, { version: req.body?.version, by })
    const extras = await agendaExtras(agenda).catch(() => ({ actions: undefined, suggestions: undefined }))
    return res.status(200).json({ ...extras, agenda: extras.agenda || agenda })
  } catch (err) {
    if (err.code === 'conflict') return res.status(409).json({ error: err.message, agenda: err.current })
    return res.status(err.code === 'busy' ? 409 : 500).json({ error: err.message })
  }
}

/**
 * Erin's Save (Brent, 19 Nov 2026): the agenda as it reads now is kept as a
 * saved agenda, and a blank one is started for the next meeting. Refused if
 * the agenda changed on another device since it was shown (409).
 */
async function handleAgendaSave(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!canEditAgenda(session?.email)) return res.status(403).json({ error: 'Only Erin saves the agenda' })
  const current = await getAgenda()
  if (!current) return res.status(400).json({ error: 'There is no agenda to save' })
  if (Number(req.body?.version) !== Number(current.version)) {
    return res.status(409).json({ error: 'The agenda was changed on another device — it has been reloaded', agenda: current })
  }
  const by = STAFF.find(s => s.email === session?.email)?.firstName || ''
  try {
    const extras = await agendaExtras(current).catch(() => ({ agenda: current, actions: null }))
    const saved = await storeSavedAgenda(freezeAgenda(extras.agenda || current, extras.actions), { by, byEmail: session?.email })
    const agenda = await saveAgenda(blankAfter(current), { version: current.version, by })
    await redisSetBody('agenda:previous', JSON.stringify(current)).catch(() => {})
    const next = await agendaExtras(agenda).catch(() => ({ actions: null, suggestions: [] }))
    return res.status(200).json({ ...next, agenda: next.agenda || agenda, saved: { id: saved.id, title: saved.title, date: saved.date } })
  } catch (err) {
    return res.status(err.code === 'busy' || err.code === 'conflict' ? 409 : 500).json({ error: err.message })
  }
}

/** Saved agendas, for everyone signed in: the list, or one with ?id=. */
async function handleSavedAgendas(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  if (req.query.id) {
    const agenda = await getSavedAgenda(req.query.id)
    return agenda ? res.status(200).json({ agenda }) : res.status(404).json({ error: 'That agenda could not be found' })
  }
  return res.status(200).json({ agendas: await listSavedAgendas() })
}

/** Erin sets the next meeting's date and time; the agenda is made for it. */
async function handleAgendaSetup(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!canEditAgenda(session?.email)) return res.status(403).json({ error: 'Only Erin sets up the agenda' })
  const { date, time, location, chair, attendees, apologies } = req.body || {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return res.status(400).json({ error: 'Choose the date of the meeting' })
  try {
    const previous = await getAgenda()
    const by = STAFF.find(s => s.email === session?.email)?.firstName || ''
    // Only the standing items carry over; the last agenda's own items are
    // offered as taps (agendaSuggestions), so nothing stale is left on it.
    const standingOnly = previous ? { ...previous, items: (previous.items || []).filter(i => isWelcome(i.title) || isGeneral(i.title) || isNextMeeting(i.title)) } : null
    const fresh = newAgendaFor({ date, time, location, chair, attendees: attendees ?? previous?.attendees, apologies, previous: standingOnly })
    const agenda = await saveAgenda(fresh, { version: previous?.version || 0, by })
    if (previous) await redisSetBody('agenda:previous', JSON.stringify(previous)).catch(() => {})
    const extras = await agendaExtras(agenda).catch(() => ({ actions: null, suggestions: [] }))
    return res.status(200).json({ ...extras, agenda: extras.agenda || agenda })
  } catch (err) {
    return res.status(err.code === 'busy' || err.code === 'conflict' ? 409 : 500).json({ error: err.message })
  }
}


// ─── Direct-to-Blob upload token handshake ─────────────────

async function handleBlobUpload(req, res) {
  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        // The only place a session can be checked in this handshake: the SDK
        // builds its own request, so there is no header of ours on it. Throwing
        // here is what refuses the upload — handleUpload turns it into an error
        // response rather than issuing a token.
        let token = null
        try { token = JSON.parse(clientPayload || '{}').token } catch { token = null }
        const session = await getSession(token)
        if (!session) throw new Error('Not signed in, or your session has expired')

        // Tray lists for the kit room ride the same handshake: a hospital's
        // PDF runs to 7MB, past what a request body can carry.
        // Kit room documents (consignment agreements and the rest) too.
        if (String(pathname).startsWith('kitdocs/')) {
          return {
            allowedContentTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic',
              'application/msword', 'application/vnd.ms-excel', 'text/plain', 'text/csv',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/octet-stream'],
            addRandomSuffix: true,
            tokenPayload: JSON.stringify({ by: session.email })
          }
        }
        if (String(pathname).startsWith('traylists/')) {
          return {
            allowedContentTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
            addRandomSuffix: true,
            tokenPayload: JSON.stringify({ by: session.email })
          }
        }
        return {
          allowedContentTypes: ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/x-m4a'],
          addRandomSuffix: true,
          // Who recorded it, so an upload can be traced back to a person.
          tokenPayload: JSON.stringify({ by: session.email })
        }
      },
      onUploadCompleted: async ({ blob }) => {
        // No meeting content here on purpose — this is the one line that goes to
        // the platform log, and what was said in a meeting does not belong in it.
        console.log('Meeting audio uploaded:', blob.pathname)
      }
    })
    return res.status(200).json(jsonResponse)
  } catch (err) {
    console.error('blob-upload error:', err.message)
    return res.status(400).json({ error: err.message })
  }
}

// ─── Kick off AssemblyAI transcription from a Blob URL ─────

async function handleStartTranscription(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { audioUrl } = req.body
  if (!audioUrl) return res.status(400).json({ error: 'audioUrl is required' })

  const apiKey = process.env.ASSEMBLYAI_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'ASSEMBLYAI_API_KEY not configured' })

  try {
    const transcriptRes = await fetch('https://api.assemblyai.com/v2/transcript', {
      method: 'POST',
      headers: { authorization: apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ audio_url: audioUrl, speaker_labels: true })
    })
    if (!transcriptRes.ok) {
      const errText = await transcriptRes.text()
      throw new Error(`AssemblyAI request failed (${transcriptRes.status}): ${errText}`)
    }
    const { id } = await transcriptRes.json()
    return res.status(200).json({ transcriptId: id })
  } catch (err) {
    console.error('start-transcription error:', err.message)
    return res.status(500).json({ error: err.message })
  }
}

// ─── Poll AssemblyAI transcription status ──────────────────

async function handleStatus(req, res) {
  const { id } = req.query
  if (!id) return res.status(400).json({ error: 'Missing transcript id' })

  const apiKey = process.env.ASSEMBLYAI_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'ASSEMBLYAI_API_KEY not configured' })

  try {
    const r = await fetch(`https://api.assemblyai.com/v2/transcript/${id}`, {
      headers: { authorization: apiKey }
    })
    const data = await r.json()

    if (data.status === 'error') return res.status(200).json({ status: 'error', error: data.error })
    if (data.status !== 'completed') return res.status(200).json({ status: data.status })

    const transcript = (data.utterances && data.utterances.length)
      ? data.utterances.map(u => `Speaker ${u.speaker}: ${u.text}`).join('\n')
      : data.text

    return res.status(200).json({ status: 'completed', transcript })
  } catch (err) {
    console.error('status error:', err.message)
    return res.status(500).json({ error: err.message })
  }
}

// ─── Claude analysis: summary + action items ───────────────

async function handleAnalyze(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { transcript, meetingTitle, meetingDate, recordedByEmail } = req.body
  if (!transcript || !transcript.trim()) {
    return res.status(400).json({ error: 'No transcript provided' })
  }

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not configured' })

  const staffNames = STAFF.map(s => s.name).join(', ')

  const prompt = `You are analysing an internal meeting transcript for TechnoMed, a Tasmanian medical device distribution company. The staff members who could be assigned action items are exactly these people: ${staffNames}.

Only ever put a name from that exact list in "assignee" — match spoken names, first names, or nicknames to the closest full name on the list. If no one is clearly responsible for an item, use "Unassigned".

Return ONLY a JSON object (no markdown fences, no preamble, no trailing text) with this exact shape:
{
  "summary": "a plain 2-4 sentence summary of what the meeting covered, in your own words",
  "actionItems": [
    {
      "task": "short imperative description of the action",
      "assignee": "a name from the staff list, or Unassigned",
      "priority": "urgent, normal, or low based on stated deadlines or emphasis",
      "due_date": "YYYY-MM-DD if stated or clearly implied, else empty string",
      "notes": "one short sentence of context, paraphrased in your own words"
    }
  ]
}

If the transcript has no clear action items, return an empty actionItems array.

Transcript:
"""
${transcript}
"""`

  try {
    const claudeData = await askClaude({
      feature: 'meeting-notes',
      whenUnavailable: 'The action list could not be built right now — the '
        + 'transcript is safe, try again shortly.',
      // Longer than the default twenty seconds: forty action items with a line
      // of context each is a legitimately slow answer, and cutting it short
      // would break a working feature to fix an error message.
      timeoutMs: 60000,
      request: {
        model: 'claude-sonnet-4-6',
        // Was 2,000, which is where "unterminated string in JSON at position
        // 6964" came from: a long action list is more than 2,000 tokens of
        // JSON and the answer stopped in the middle of a word. A meeting can
        // reasonably produce forty items with a line of context each, and the
        // cost of room that goes unused is nothing.
        max_tokens: 16000,
        messages: [{ role: 'user', content: prompt }]
      }
    })
    const textBlock = (claudeData.content || []).find(b => b.type === 'text')
    if (!textBlock) throw new Error('No text in Claude response')

    // Salvaged rather than parsed, so an answer that still runs out of room
    // one day costs the last item instead of all of them. See _actionItems.js.
    const parsed = readActionList(textBlock.text, { stopReason: claudeData.stop_reason })

    const validNames = new Set(STAFF.map(s => s.name))
    const actionItems = (parsed.actionItems || []).map(it => ({
      task: it.task || '',
      assignee: validNames.has(it.assignee) ? it.assignee : 'Unassigned',
      priority: ['urgent', 'normal', 'low'].includes(it.priority) ? it.priority : 'normal',
      due_date: it.due_date || '',
      notes: it.notes || ''
    }))

    // "The same action comes up at the weekly meeting three weeks running."
    //
    // Flagged against what is already open, never merged. Two tasks that read
    // alike are sometimes two different jobs, and a person reading both in two
    // seconds can tell where this cannot. See _worklistMatch.js.
    //
    // A failure here costs the flag, not the extraction: an action list that
    // arrives without the "haven't we said this" note is still the thing
    // somebody asked for.
    let flagged = actionItems
    try {
      const hidden = await hiddenProjectIdsFor(session?.email)
      flagged = flagRepeats(actionItems, (await getWorklist()).items.filter(t => !hidden.has(String(t.projectId || ''))))
    } catch (err) {
      console.error('repeat check skipped:', err.message)
    }

    const meetingId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const meeting = {
      id: meetingId,
      title: meetingTitle || 'Untitled meeting',
      date: meetingDate || new Date().toISOString().slice(0, 10),
      recordedByEmail: recordedByEmail || null,
      summary: parsed.summary || '',
      transcript,
      actionItems: flagged,
      status: 'draft',
      createdAt: new Date().toISOString()
    }
    await saveMeeting(meetingId, meeting)

    return res.status(200).json({
      meetingId,
      summary: meeting.summary,
      actionItems: flagged,
      // Said out loud. A list that is quietly shorter than the meeting is
      // worse than an error, because nobody goes looking for what is not
      // there.
      truncated: parsed.truncated || undefined
    })
  } catch (err) {
    console.error('analyze error:', err.message)
    return res.status(500).json({ error: err.message })
  }
}

// ─── Turning a dumped file into text ─────────────────────────
// Three kinds, and each is read the way this repo already reads that kind.
//
//   · .txt  — it is already text
//   · .pdf  — handed to Claude as a document, which is how
//             _readBookingDocument.js reads the ones that arrive by email.
//             No PDF parser is added for the same reason it was not added
//             there: the model reads a scanned page and a text one alike
//   · .docx — mammoth, which is the one thing here that needed a dependency.
//             A .docx is a zip of XML and unpacking it by hand is a parallel
//             implementation of something fiddly and well solved
//
// The text is not stored. It goes to the analyse step, which keeps it on the
// meeting record as the transcript — the same place a recorded meeting's words
// already live.

const READABLE = {
  'text/plain': 'txt',
  'text/markdown': 'txt',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
}

/** The kind, from the media type where there is one and the name otherwise. */
function kindOf(mediaType, filename) {
  const byType = READABLE[String(mediaType || '').toLowerCase()]
  if (byType) return byType
  const ext = /\.([a-z0-9]+)$/i.exec(String(filename || ''))?.[1]?.toLowerCase()
  if (ext === 'txt' || ext === 'md') return 'txt'
  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  return null
}

async function handleReadFile(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { filename, mediaType, data } = req.body || {}
  if (!data) return res.status(400).json({ error: 'No file was sent' })

  const kind = kindOf(mediaType, filename)
  if (!kind) {
    return res.status(400).json({
      error: 'That file type cannot be read here. Save it as .txt, .docx or '
        + '.pdf, or paste the text straight in.'
    })
  }

  try {
    if (kind === 'txt') {
      return res.status(200).json({ text: Buffer.from(data, 'base64').toString('utf8') })
    }

    if (kind === 'docx') {
      const { default: mammoth } = await import('mammoth')
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data, 'base64') })
      return res.status(200).json({ text: value || '' })
    }

    // A PDF, read by Claude rather than parsed. Asked for the words only:
    // anything it adds of its own becomes a task somebody is told to do.
    const body = await askClaude({
      feature: 'meeting-notes',
      whenUnavailable: 'That file could not be read right now — paste the text '
        + 'in instead, or try again shortly.',
      timeoutMs: 60000,
      request: {
        model: 'claude-sonnet-4-5',
        max_tokens: 8000,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'document',
              source: { type: 'base64', media_type: 'application/pdf', data }
            },
            {
              type: 'text',
              text: 'Return the text of this document, verbatim, as plain text. '
                + 'No summary, no commentary, no markdown fences. If it is a '
                + 'meeting transcript keep the speaker labels as they are.'
            }
          ]
        }]
      }
    })
    const text = (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
    return res.status(200).json({ text })
  } catch (err) {
    // No file content in the message: a meeting document is exactly the kind
    // of thing that must not reach a log.
    console.error('read-file error:', err.message)
    return res.status(500).json({ error: err.message })
  }
}

// ─── A task nobody held a meeting about ──────────────────────
// The thing agreed in the car, or the one Erin already knows about and does
// not need a model's help to write down. Straight to the worklist, because
// there is nothing to review: whoever typed it is the review.

async function handleAddTask(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { task, assignee, priority, due_date: dueDate, notes, addedByEmail, projectId, meetingId } = req.body || {}
  if (!String(task || '').trim()) return res.status(400).json({ error: 'Say what the task is' })
  // An action added on a meeting's own page belongs to that meeting
  // (Brent, 7 Dec 2026), so it counts on its Actions tab and in its report.
  let fromMeeting = null
  if (meetingId) {
    const m = /^[\w:-]{4,80}$/.test(String(meetingId)) ? await getMeeting(String(meetingId)) : null
    if (!m || m.status !== 'sent') return res.status(404).json({ error: 'That meeting could not be found' })
    fromMeeting = { sourceMeetingId: m.id, sourceMeetingTitle: m.title || 'Meeting', sourceMeetingDate: m.date || String(m.createdAt || '').slice(0, 10) }
  }
  if (projectId && (await hiddenProjectIdsFor(session?.email)).has(String(projectId))) {
    return res.status(404).json({ error: 'That project is not there' })
  }

  const validNames = new Set(STAFF.map(s => s.name))
  const item = {
    id: `typed-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    task: String(task).trim().slice(0, 300),
    assignee: validNames.has(assignee) ? assignee : 'Unassigned',
    priority: ['urgent', 'normal', 'low'].includes(priority) ? priority : 'normal',
    due_date: dueDate || '',
    notes: String(notes || '').trim().slice(0, 500),
    status: 'open',
    // Straight onto a project's board, where it was typed there. A project
    // that does not exist leaves it in General rather than nowhere.
    ...(projectId && projectId !== GENERAL.id && await getProject(String(projectId))
      ? { projectId: String(projectId) } : {}),
    // No meeting behind it. Said rather than left blank, so the board can show
    // where a task came from without having to guess from a missing field.
    source: fromMeeting ? 'meeting' : 'typed',
    ...(fromMeeting || {}),
    addedByEmail: addedByEmail || null,
    createdAt: new Date().toISOString()
  }

  try {
    await saveWorklistItem(item)
    return res.status(200).json({ ok: true, item })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}

// ─── Finalize: save to worklist + email everyone ───────────

async function handleFinalize(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { meetingId, actionItems } = req.body
  if (!meetingId || !Array.isArray(actionItems)) {
    return res.status(400).json({ error: 'meetingId and actionItems are required' })
  }

  const meeting = await getMeeting(meetingId)
  if (!meeting) return res.status(404).json({ error: 'Meeting not found' })
  // Minutes go to the team once. A second tap (or a retry after a slow reply)
  // emailed all nine people again and put every action item on the worklist
  // twice. The claim is let go only if nothing was written.
  if (meeting.status === 'sent') {
    return res.status(409).json({ error: 'These minutes have already been sent to the team.' })
  }
  const claim = `meeting:finalizing:${meetingId}`
  if (await redis('set', claim, '1', 'NX', 'EX', '2592000') !== 'OK') {
    return res.status(409).json({ error: 'These minutes are already being sent.' })
  }

  const stamped = actionItems.map((it, i) => ({
    id: `${meetingId}-${i}`,
    task: it.task,
    assignee: it.assignee || 'Unassigned',
    priority: ['urgent', 'normal', 'low'].includes(it.priority) ? it.priority : 'normal',
    due_date: it.due_date || '',
    notes: it.notes || '',
    status: 'open',
    sourceMeetingId: meetingId,
    sourceMeetingTitle: meeting.title,
    sourceMeetingDate: meeting.date,
    createdAt: new Date().toISOString()
  }))

  try {
    await Promise.all(stamped.map(item => saveWorklistItem(item)))
    await updateMeetingStatus(meetingId, 'sent', stamped)
  } catch (err) {
    await redis('del', claim).catch(() => {})
    throw err
  }

  const emailResults = []
  for (const staff of STAFF) {
    const myItems = stamped.filter(it => isSameStaff(it.assignee, staff))
    try {
      await sendMeetingSummaryEmail(staff, meeting, myItems)
      emailResults.push({ email: staff.email, sent: true })
    } catch (err) {
      console.error(`Email to ${staff.email} failed:`, err.message)
      emailResults.push({ email: staff.email, sent: false, error: err.message })
    }
  }

  return res.status(200).json({ success: true, itemCount: stamped.length, emailResults })
}

// ─── Worklist: list, update status, delete ─────────────────

async function handleWorklist(req, res, session) {
  if (req.method === 'GET') {
    const { items } = await getWorklist()
    const hidden = await hiddenProjectIdsFor(session?.email)
    return res.status(200).json({ items: items.filter(t => !hidden.has(String(t.projectId || ''))) })
  }
  // A task on the private board is not there for anyone else.
  if (req.method === 'PATCH' || req.method === 'DELETE') {
    const id = req.method === 'DELETE' ? req.query.id : req.body?.id
    const item = id ? await getWorklistItem(id).catch(() => null) : null
    if (item && (await hiddenProjectIdsFor(session?.email)).has(String(item.projectId || ''))) {
      return res.status(404).json({ error: 'That task is not there' })
    }
  }
  if (req.method === 'PATCH') {
    const { id, status } = req.body
    if (!id || !status) return res.status(400).json({ error: 'id and status are required' })
    // When it was finished, for the meeting report (Brent, 11 Nov 2026).
    const was = await getWorklistItem(id).catch(() => null)
    const stamp = status === 'done' && was?.status !== 'done'
      ? { doneAt: new Date().toISOString(), doneBy: STAFF.find(s => s.email === session?.email)?.firstName || '' }
      : status !== 'done' && was?.status === 'done' ? { doneAt: null, doneBy: null } : {}
    const updated = await updateWorklistItem(id, { status, ...stamp })
    // Ticked off on the project list: any copy of it on the calendar follows,
    // so the day view stops listing it. Best effort; the tick is saved.
    let calendar = []
    if (status === 'done') {
      const who = STAFF.find(s => s.email === session?.email)?.firstName || ''
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
      calendar = await settleWorklistItem(updated, who, today).catch(() => [])
    }
    return res.status(200).json({ item: updated, calendar })
  }
  if (req.method === 'DELETE') {
    const { id } = req.query
    if (!id) return res.status(400).json({ error: 'id is required' })
    await deleteWorklistItem(id)
    return res.status(200).json({ success: true })
  }
  return res.status(405).json({ error: 'Method not allowed' })
}


// ─── The project page ────────────────────────────────────────
// "Build the task/project section out to be more comprehensive. We want it
// similar to monday.com as a true project page."
//
// Four actions rather than one REST resource each, following this file's own
// pattern. The rules all live in _projects.js, which is pure and tested
// without a database; what is here is reading, writing and refusing.

const nowStamp = () => new Date().toISOString()

/** Everything a board needs, in one request. */
async function handleBoard(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  // Both at once on purpose: progress, counts and the "which column" question
  // all need the tasks and the projects together, and two round trips from a
  // phone on hospital wifi is the difference between instant and visibly slow.
  // Projects added from a conversation (api/_projectSeeds.js), once.
  if (!process.env.VITEST || process.env.PROJECT_SEEDS === 'on') await applyProjectSeeds()
  const [worklist, stored] = await Promise.all([getWorklist(), getProjects()])
  // The private board is left out for everyone but Brent and Erin.
  const seen = visibleTo(req.session?.email, { projects: stored.map(normaliseProject).filter(Boolean), items: worklist.items })
  const projects = seen.projects
  // `unreadable` travels with the board rather than being swallowed. A row
  // that cannot be read is somebody's task, and a board that quietly drops it
  // is worse than one that says so — it is also the only way anybody learns a
  // row needs repairing.
  return res.status(200).json({
    items: seen.items,
    unreadable: worklist.unreadable,
    projects,
    general: GENERAL,
    canPrivate: canSeePrivate(req.session?.email)
  })
}

/** A project created, edited, put away or brought back. */
async function handleProject(req, res, session) {
  const by = session?.name || session?.email || ''

  if (req.method === 'POST') {
    const { name, owner, due, colour, division, notes, private: wantPrivate } = req.body || {}
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Give the project a name' })
    if (wantPrivate && !canSeePrivate(session?.email)) return res.status(403).json({ error: 'Only Brent and Erin can make a private project' })
    const validNames = new Set(STAFF.map(s => s.name))
    const project = newProject({
      name: String(name).trim().slice(0, 120),
      owner: validNames.has(owner) ? owner : 'Unassigned',
      due: due || '',
      colour,
      division,
      notes: String(notes || '').trim().slice(0, 1000),
      private: Boolean(wantPrivate),
      by,
      at: nowStamp()
    })
    await saveProject(project)
    return res.status(200).json({ project })
  }

  if (req.method === 'PATCH') {
    const { id, name, owner, due, colour, division, notes, archive } = req.body || {}
    if (!id) return res.status(400).json({ error: 'id is required' })
    if (id === GENERAL.id) return res.status(400).json({ error: 'The General list cannot be changed' })

    const stored = await getProject(id)
    if (!stored || (stored.private && !canSeePrivate(session?.email))) return res.status(404).json({ error: 'That project is not there' })
    let project = normaliseProject(stored)
    if (req.body?.private !== undefined && canSeePrivate(session?.email)) project.private = Boolean(req.body.private)

    if (archive === true) {
      // Checked here and not only in the app: the warning on screen is a
      // courtesy, and this is the rule. Archiving takes a project's tasks off
      // everybody's board at once, including somebody else's "Mine" list.
      const why = blockedFromArchiving(project, (await getWorklist()).items)
      if (why) return res.status(400).json({ error: why })
      project = archived(project, { by, at: nowStamp() })
    } else if (archive === false) {
      project = restored(project)
    }

    if (name !== undefined) project.name = String(name).trim().slice(0, 120) || project.name
    if (owner !== undefined) {
      const validNames = new Set(STAFF.map(s => s.name))
      project.owner = validNames.has(owner) ? owner : 'Unassigned'
    }
    if (due !== undefined) project.due = due || ''
    if (colour !== undefined) project.colour = colour
    if (division !== undefined) project.division = DIVISIONS.includes(division) ? division : ''
    if (notes !== undefined) project.notes = String(notes).trim().slice(0, 1000)
    project.updatedAt = nowStamp()

    await saveProject(normaliseProject(project))
    return res.status(200).json({ project: normaliseProject(project) })
  }

  return res.status(405).json({ error: 'Method not allowed' })
}

/** A column added, renamed or removed — and whatever that did to the tasks. */
async function handleColumn(req, res, session) {
  const { id, key, label } = req.body || {}
  if (!id) return res.status(400).json({ error: 'id is required' })
  if (id === GENERAL.id) return res.status(400).json({ error: 'The General list keeps its columns' })

  const stored = await getProject(id)
  if (!stored || (stored.private && !canSeePrivate(session?.email))) return res.status(404).json({ error: 'That project is not there' })
  const project = normaliseProject(stored)

  try {
    if (req.method === 'POST') {
      const next = addedColumn(project, label)
      await saveProject(next)
      return res.status(200).json({ project: next })
    }

    if (req.method === 'PATCH') {
      const next = renamedColumn(project, key, label)
      await saveProject(next)
      return res.status(200).json({ project: next })
    }

    if (req.method === 'DELETE') {
      // The one board edit that can lose work, so the tasks that were in the
      // column are written back before the column goes. Order matters: a
      // project saved without the column while tasks still point at it is a
      // board that looks right and is not.
      const { items } = await getWorklist()
      const { project: next, moved } = removedColumn(project, key, items)
      await Promise.all(moved.map(t => saveWorklistItem(t)))
      await saveProject(next)
      return res.status(200).json({ project: next, moved: moved.length })
    }
  } catch (err) {
    return res.status(400).json({ error: err.message })
  }

  return res.status(405).json({ error: 'Method not allowed' })
}

/** A task moved, edited, commented on, archived or brought back. */
async function handleTask(req, res, session) {
  const by = session?.name || session?.email || ''

  if (req.method === 'POST') {
    // An update on the thread. Append-only: the value of "rang them 12 Oct" is
    // that it was written on the 12th and has not been tidied since.
    const { id, text } = req.body || {}
    if (!id) return res.status(400).json({ error: 'id is required' })
    const item = await getWorklistItem(id)
    if (!item || (await hiddenProjectIdsFor(session?.email)).has(String(item.projectId || ''))) {
      return res.status(404).json({ error: 'That task is not there' })
    }
    try {
      const updated = withComment(item, { text, by, at: nowStamp() })
      await saveWorklistItem(updated)
      return res.status(200).json({ item: updated })
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }
  }

  if (req.method === 'PATCH') {
    const { id, projectId, assignee, priority, due_date: dueDate, task, archive, done, alsoAssigned, instrument, expect } = req.body || {}
    let { column } = req.body || {}
    if (!id) return res.status(400).json({ error: 'id is required' })
    const item = await getWorklistItem(id)
    const hidden = await hiddenProjectIdsFor(session?.email)
    if (!item || hidden.has(String(item.projectId || ''))) return res.status(404).json({ error: 'That task is not there' })
    // The instrument sheet's own fields (api/_instrumentSheet.js): only the
    // people the sheet is open to may write them.
    if (instrument !== undefined && !mayUseInstrumentSheet(session?.email)) return res.status(404).json({ error: 'That task is not there' })
    // A cell written against the value it showed (the instrument sheet): if
    // somebody changed that cell meanwhile, nothing is written and the 409
    // carries the row as it now is — "Use theirs / Keep mine" on the screen.
    if (expect && typeof expect === 'object') {
      const boardNow = item.projectId ? normaliseProject(await getProject(item.projectId)) : GENERAL
      const clash = conflictOn(item, expect, boardNow || GENERAL)
      if (clash) return res.status(409).json({ error: 'Somebody changed this since you opened it', conflict: clash, item })
    }
    // Nor can a task be moved onto it by anyone else.
    if (projectId && hidden.has(String(projectId))) return res.status(404).json({ error: 'That project is not there' })
    // "Done" or "not done" from the day view, which knows nothing of a
    // project's own column names. Not done goes back where it was.
    if (done !== undefined) {
      const board = item.projectId ? normaliseProject(await getProject(item.projectId)) : GENERAL
      const cols = board?.columns?.length ? board.columns : GENERAL.columns
      column = done
        ? (cols.find(c => c.done) || cols[cols.length - 1]).key
        : (cols.find(c => c.key === item.reopenTo && !c.done) || cols[0]).key
    }

    let next = { ...item }
    if (projectId !== undefined) {
      // Moving a task between projects can strand it in a column the new
      // board has never heard of, so it starts at the beginning of the new
      // one. columnOf would cope, but a task silently in a column nobody can
      // see it in is worse than one visibly back at the start.
      next.projectId = projectId && projectId !== GENERAL.id ? String(projectId) : ''
      next.column = ''
    }

    const projectNow = next.projectId ? normaliseProject(await getProject(next.projectId)) : GENERAL
    if (column !== undefined) {
      try {
        next = movedTo(next, column, projectNow || GENERAL, nowStamp())
      } catch (err) {
        return res.status(400).json({ error: err.message })
      }
    }

    if (assignee !== undefined) {
      const validNames = new Set(STAFF.map(s => s.name))
      next.assignee = validNames.has(assignee) ? assignee : 'Unassigned'
    }
    // More than one person (Brent, 29 Nov 2026): the others beside the lead,
    // staff names only, never the lead twice.
    if (alsoAssigned !== undefined || assignee !== undefined) {
      const validNames = new Set(STAFF.map(s => s.name))
      const list = Array.isArray(alsoAssigned) ? alsoAssigned : (next.alsoAssigned || [])
      const others = [...new Set(list.map(String))].filter(n => validNames.has(n) && n !== next.assignee).slice(0, 10)
      if (others.length) next.alsoAssigned = others; else delete next.alsoAssigned
    }
    if (priority !== undefined) {
      next.priority = ['urgent', 'normal', 'low'].includes(priority) ? priority : next.priority
    }
    if (dueDate !== undefined) next.due_date = dueDate || ''
    if (task !== undefined && String(task).trim()) next.task = String(task).trim().slice(0, 300)
    if (archive === true) next = archived(next, { by, at: nowStamp() })
    if (archive === false) next = restored(next)
    if (instrument !== undefined) {
      const merged = mergedInstrument(item.instrument, instrument)
      if (Object.keys(merged).length) next.instrument = merged; else delete next.instrument
    }
    // A short history per row for the sheet: every cell it wrote, who and when.
    if (expect && typeof expect === 'object') {
      const boardAfter = next.projectId ? normaliseProject(await getProject(next.projectId)) : GENERAL
      const lines = Object.keys(expect)
        .map(field => ({ field, from: String(expect[field] ?? ''), to: fieldValue(next, field, boardAfter || GENERAL) }))
        .filter(l => l.from !== l.to)
        .map(l => historyEntry({ ...l, by, at: nowStamp() }))
      if (lines.length) next.sheetLog = [...(Array.isArray(item.sheetLog) ? item.sheetLog : []), ...lines].slice(-HISTORY_KEEP)
    }

    // Who finished it and when, so the day view can keep it on the day it was
    // done and say so; and where it was, so "not done" puts it back there.
    const becameDone = item.status !== 'done' && next.status === 'done'
    if (becameDone) {
      next = { ...next, doneAt: nowStamp(), doneBy: STAFF.find(s => s.email === session?.email)?.firstName || by, reopenTo: item.column || '' }
    }
    if (item.status === 'done' && next.status !== 'done') next = { ...next, doneAt: null, doneBy: null }

    // Saved whole rather than merged. updateWorklistItem spreads the stored
    // row under the changes, which would quietly put archivedBy and archivedAt
    // back on a task that had just been taken out of the archive.
    const updated = { ...next, updatedAt: nowStamp() }
    await saveWorklistItem(updated)
    // Its copies on the calendar follow (api/_taskDone.js). Best effort.
    let calendar = []
    if (becameDone) {
      const who = STAFF.find(s => s.email === session?.email)?.firstName || ''
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
      calendar = await settleWorklistItem(updated, who, today).catch(() => [])
    }
    return res.status(200).json({ item: updated, calendar })
  }

  if (req.method === 'DELETE') {
    // Still here, and still really deletes. The app archives now — this is for
    // the one somebody genuinely wants gone, and the app asks twice first.
    const { id } = req.query
    if (!id) return res.status(400).json({ error: 'id is required' })
    const gone = await getWorklistItem(id).catch(() => null)
    if (gone && (await hiddenProjectIdsFor(session?.email)).has(String(gone.projectId || ''))) {
      return res.status(404).json({ error: 'That task is not there' })
    }
    await deleteWorklistItem(id)
    return res.status(200).json({ success: true })
  }

  return res.status(405).json({ error: 'Method not allowed' })
}


// ─── Kit room: read an uploaded tray list ─────────────────────────────────────

async function handleTrayRead(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const staff = STAFF.find(s => s.email === session?.email)
  if (!staff) return res.status(403).json({ error: 'Sign in to upload tray lists' })
  const { url, text, images, data, filename, mediaType, hospital, kitName } = req.body || {}
  const fromOurStore = u => /^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/traylists\//i.test(String(u || ''))
  // Only our own upload store, never an address from anywhere else.
  if (url && !fromOurStore(url)) return res.status(400).json({ error: 'Upload the file again' })
  if (!url && typeof text !== 'string' && !Array.isArray(images) && typeof data !== 'string') {
    return res.status(400).json({ error: 'Upload the file again' })
  }

  let buffer = typeof data === 'string' ? Buffer.from(data, 'base64') : null
  if (url) {
    try {
      const got = await fetch(url)
      if (!got.ok) throw new Error(String(got.status))
      buffer = Buffer.from(await got.arrayBuffer())
    } catch {
      return res.status(400).json({ error: 'The upload could not be read back — try again' })
    }
  }

  // Read and keep at the same time: the Dropbox copy used to be made first,
  // and the reading waited for it.
  const [read, kept] = await Promise.all([
    readTrayList(buffer, String(filename || ''), String(mediaType || ''),
      typeof text === 'string' ? { text: text.slice(0, 200000) } : Array.isArray(images) ? { images } : {})
      .then(r => ({ r }), err => ({ err })),
    url ? keepTrayListOriginal(buffer, { url, filename, hospital, kitName }) : Promise.resolve({})
  ])
  if (read.err) return res.status(400).json({ error: read.err.message, ...kept })
  return res.status(200).json({ ...read.r, ...kept })
}

/** The original, into Dropbox beside our own lists. Never fatal. */
async function keepTrayListOriginal(buffer, { url, filename, hospital, kitName }) {
  let dropboxPath = ''
  let dropboxError = ''
  if (dropboxConfigured()) {
    try {
      const place = hospital === 'CLV' ? 'Calvary' : hospital === 'RHH' ? 'RHH' : 'TechnoMed'
      const safe = v => String(v || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
      const folder = `/Tray Lists/Hospital Copies/${place}`
      await ensureFolder(folder)
      dropboxPath = `${folder}/${safe(kitName) || 'Kit'} - ${safe(filename) || 'tray list'}`
      const saved = await uploadFile(dropboxPath, buffer)
      // Where Dropbox says it put it, which is what a person can go and find.
      if (saved?.path_display) dropboxPath = saved.path_display
    } catch (err) {
      dropboxPath = ''
      dropboxError = err.message || 'Not saved to Dropbox'
    }
  }
  if (url) { try { await del(url) } catch { /* expires anyway; nothing in it is patient data */ } }
  return { dropboxPath, dropboxError }
}

/**
 * Just the Dropbox copy, for a Word document whose words were already read on
 * the phone. Sent after the reading, so nobody waits for it.
 */
async function handleTrayKeep(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const staff = STAFF.find(s => s.email === session?.email)
  // Any member of staff (Brent, 11 Nov 2026: the kit room is everyone's).
  if (!staff) return res.status(403).json({ error: 'Not allowed' })
  const { url, data, filename, hospital, kitName } = req.body || {}
  const ours = /^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/traylists\//i.test(String(url || ''))
  if (!ours && typeof data !== 'string') return res.status(400).json({ error: 'Upload the file again' })
  try {
    let buffer
    if (typeof data === 'string') buffer = Buffer.from(data, 'base64')
    else {
      const got = await fetch(url)
      if (!got.ok) throw new Error(String(got.status))
      buffer = Buffer.from(await got.arrayBuffer())
    }
    return res.status(200).json(await keepTrayListOriginal(buffer, { url: ours ? url : '', filename, hospital, kitName }))
  } catch {
    return res.status(200).json({ dropboxPath: '', dropboxError: 'The original could not be saved to Dropbox' })
  }
}


/**
 * One tray's photograph, into Dropbox beside the lists:
 * /Tray Lists/Tray Photos/{kit}/{tray}.jpg. The portal shows it from there.
 */
async function handleTrayPhoto(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const staff = STAFF.find(s => s.email === session?.email)
  // Any member of staff (Brent, 11 Nov 2026: the kit room is everyone's).
  if (!staff) return res.status(403).json({ error: 'Not allowed' })
  // `itemName` for one item's picture (Brent, 11 Nov 2026: the check sheets'
  // item photos), filed in a folder per tray: {kit}/{tray}/{n code}.jpg.
  const { data, kitName, trayName, itemName } = req.body || {}
  if (typeof data !== 'string' || !data) return res.status(400).json({ error: 'No photo came through' })
  if (!dropboxConfigured()) return res.status(400).json({ error: 'Dropbox is not connected, so the photo cannot be kept' })
  const safe = v => String(v || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  try {
    const kitFolder = `/Tray Lists/Tray Photos/${safe(kitName) || 'Kit'}`
    const folder = itemName ? `${kitFolder}/${safe(trayName) || 'Tray'}` : kitFolder
    // Dropbox makes a missing parent on upload; the kit's folder is made
    // once by its tray photo, not forty times over.
    if (!itemName) await ensureFolder(folder)
    const path = itemName ? `${folder}/${safe(itemName) || 'Item'}.jpg` : `${folder}/${safe(trayName) || 'Tray'}.jpg`
    const saved = await uploadFile(path, Buffer.from(data, 'base64'))
    return res.status(200).json({ path, shown: saved?.path_display || path })
  } catch (err) {
    return res.status(400).json({ error: err.message || 'The photo was not saved' })
  }
}
