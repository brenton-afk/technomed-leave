// ─── The instrument projects sheet (Brent, 10 Dec 2026) ─────────────────────
// "Rationalise all the projects currently outstanding for MAC Surgical into a
// separate page within the portal. An interactive sheet built off the
// spreadsheet we had previously."
//
// One set of data: every row is a task on an Engineering project (the
// Instrument projects board, `prj-instruments`, and any other Engineering
// project), read and written through the same task routes as the board. What
// the register had and a task does not — the customer, the maker, the quote
// and PO numbers, ARTG / TGA, lead time, the next action and the date of the
// last update — lives on the task as `instrument`, cleaned to these keys only.
//
// Pure: shared by the server (cleaning, the 409 check, the suggestions from
// projects@) and the screen (rows, filters, sorting, the spreadsheet).

import { columnOf, normaliseProject, othersOn } from './model.js'

/** The sheet-only fields, as the register named them. */
export const INSTRUMENT_FIELDS = [
  { key: 'customer', label: 'Customer', max: 120 },
  { key: 'maker', label: 'Maker / supplier', max: 120 },
  { key: 'nextAction', label: 'Next action', max: 500 },
  { key: 'theirQuote', label: 'Their quote #', max: 80 },
  { key: 'ourQuote', label: 'Our quote #', max: 80 },
  { key: 'ourPo', label: 'Our PO #', max: 80 },
  { key: 'artg', label: 'ARTG / TGA', max: 160 },
  { key: 'leadTime', label: 'Lead time', max: 80 },
  { key: 'lastUpdate', label: 'Last update', max: 10, date: true }
]
const FIELD_KEYS = INSTRUMENT_FIELDS.map(f => f.key)
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * `instrument` as it may be stored: known keys only, strings, trimmed and cut
 * to length, a real day for the last update. Anything else is dropped — the
 * request body is never stored as it came.
 */
export function cleanInstrument(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const f of INSTRUMENT_FIELDS) {
    const v = raw[f.key]
    if (v === undefined || v === null) continue
    if (typeof v !== 'string' && typeof v !== 'number') continue
    const s = String(v).replace(/\s+/g, ' ').trim().slice(0, f.max)
    if (!s) continue
    if (f.date && (!DAY.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)))) continue
    out[f.key] = s
  }
  return out
}

/** Merge a change into a task's instrument fields; '' clears one. */
export function mergedInstrument(current, change) {
  const next = { ...cleanInstrument(current) }
  if (!change || typeof change !== 'object') return next
  for (const key of FIELD_KEYS) {
    if (!(key in change)) continue
    const one = cleanInstrument({ [key]: change[key] })
    if (one[key]) next[key] = one[key]
    else delete next[key]
  }
  return next
}

// ─── The sheet's columns ─────────────────────────────────────────────────────

/** What the sheet shows, left to right — and the register's own order. */
export const SHEET_COLUMNS = [
  { key: 'task', label: 'Project / item', kind: 'text', width: 260 },
  { key: 'customer', label: 'Customer', kind: 'text', width: 150 },
  { key: 'maker', label: 'Maker / supplier', kind: 'text', width: 140 },
  { key: 'column', label: 'Status', kind: 'status', width: 160 },
  { key: 'assignee', label: 'Lead', kind: 'person', width: 120 },
  { key: 'nextAction', label: 'Next action', kind: 'text', width: 300, long: true },
  { key: 'theirQuote', label: 'Their quote #', kind: 'text', width: 120 },
  { key: 'ourQuote', label: 'Our quote #', kind: 'text', width: 110 },
  { key: 'ourPo', label: 'Our PO #', kind: 'text', width: 100 },
  { key: 'artg', label: 'ARTG / TGA', kind: 'text', width: 170 },
  { key: 'leadTime', label: 'Lead time', kind: 'text', width: 110 },
  { key: 'due_date', label: 'Due', kind: 'date', width: 120 },
  { key: 'lastUpdate', label: 'Last update', kind: 'date', width: 120 },
  { key: 'priority', label: 'Priority', kind: 'priority', width: 100 }
]

export const PRIORITIES = ['urgent', 'normal', 'low']
const TASK_FIELDS = new Set(['task', 'column', 'assignee', 'due_date', 'priority', 'alsoAssigned'])

/** One cell's value on a stored task, as the sheet compares it. */
export function fieldValue(task, field, project) {
  if (!task) return ''
  if (field === 'column') return project ? columnOf(task, project) : String(task.column || '')
  if (field === 'alsoAssigned') return othersOn(task).join(', ')
  if (TASK_FIELDS.has(field)) return String(task[field] ?? '')
  if (FIELD_KEYS.includes(field)) return String(task.instrument?.[field] ?? '')
  return ''
}

/**
 * The first cell somebody else changed since it was shown, or null.
 * `expect` is { field: valueSeen } — only the cells being written are checked,
 * so two people editing two cells of one row never trip over each other.
 */
export function conflictOn(task, expect, project) {
  if (!expect || typeof expect !== 'object') return null
  for (const [field, seen] of Object.entries(expect)) {
    if (!TASK_FIELDS.has(field) && !FIELD_KEYS.includes(field)) continue
    const now = fieldValue(task, field, project)
    if (now !== String(seen ?? '')) return { field, seen: String(seen ?? ''), now }
  }
  return null
}

/** A line for the row's history: who changed which cell, from what to what. */
export function historyEntry({ field, from, to, by, at }) {
  return {
    field: String(field || '').slice(0, 30),
    from: String(from ?? '').slice(0, 200),
    to: String(to ?? '').slice(0, 200),
    by: String(by || '').slice(0, 60),
    at: String(at || '')
  }
}
export const HISTORY_KEEP = 30

// ─── Rows ────────────────────────────────────────────────────────────────────

/** Is this an Engineering project — the sheet's own? */
export const isEngineering = project => Boolean(project) && (project.division === 'Engineering' || project.id === 'prj-instruments')

/**
 * The sheet's rows: every task on an Engineering project that is not
 * archived, each with its project and the cells the sheet shows.
 */
export function sheetRows(items = [], projects = []) {
  const byId = new Map(projects.map(normaliseProject).filter(Boolean).filter(isEngineering).map(p => [p.id, p]))
  return items
    .filter(t => t && !t.archived && byId.has(String(t.projectId || '')))
    .map(t => {
      const project = byId.get(String(t.projectId))
      const column = columnOf(t, project)
      const col = project.columns.find(c => c.key === column)
      return {
        id: t.id,
        task: t,
        project,
        column,
        status: col?.label || column,
        done: Boolean(col?.done) || t.status === 'done',
        instrument: cleanInstrument(t.instrument)
      }
    })
}

/** The value a row sorts and searches by, for one sheet column. */
export function rowValue(row, key) {
  if (key === 'column') return row.status
  if (key === 'assignee') return [row.task.assignee, ...othersOn(row.task)].filter(Boolean).join(' ')
  if (TASK_FIELDS.has(key)) return String(row.task[key] ?? '')
  return String(row.instrument?.[key] ?? '')
}

/** MAC Surgical's: the maker says MAC, else the notes do ("Maker: MAC"). */
export function isMac(row) {
  const maker = String(row?.instrument?.maker || '')
  if (maker) return /\bMAC\b|mac\s*surgical/i.test(maker)
  return /maker:\s*MAC\b|mac\s*surgical/i.test(String(row?.task?.notes || ''))
}

export const isOverdue = (row, today) => !row.done && Boolean(row.task.due_date) && String(row.task.due_date) < String(today)

/** Every word of the search somewhere in the row. */
export function matchesSearch(row, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [row.task.task, row.task.notes, row.status, row.project?.name,
    ...SHEET_COLUMNS.map(c => rowValue(row, c.key))].join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}

/**
 * The filters, as the chips set them: MAC Surgical only, a status, a lead,
 * waiting on maker, overdue, done shown or not, and the search.
 */
export function filterRows(rows, { mac, status, lead, waiting, overdue, showDone, q, today } = {}) {
  return rows.filter(r => (showDone || !r.done)
    && (!mac || isMac(r))
    && (!status || r.column === status)
    && (!lead || r.task.assignee === lead || othersOn(r.task).includes(lead))
    && (!waiting || r.column === 'maker' || /waiting on maker/i.test(r.status))
    && (!overdue || isOverdue(r, today))
    && matchesSearch(r, q))
}

const PRIORITY_RANK = { urgent: 0, normal: 1, low: 2 }

/**
 * Sorted by a column, up or down. Status sorts in pipeline order and priority
 * urgent first; blanks always last, whichever way.
 */
export function sortRows(rows, key = 'column', dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1
  const rank = r => {
    if (key === 'column') return r.project.columns.findIndex(c => c.key === r.column)
    if (key === 'priority') return PRIORITY_RANK[r.task.priority] ?? 1
    return null
  }
  return [...rows].sort((a, b) => {
    const ra = rank(a); const rb = rank(b)
    if (ra !== null && rb !== null && ra !== rb) return (ra - rb) * sign
    const va = rowValue(a, key); const vb = rowValue(b, key)
    if (ra === null) {
      if (!va && vb) return 1
      if (va && !vb) return -1
      const c = va.localeCompare(vb, 'en', { numeric: true, sensitivity: 'base' })
      if (c) return c * sign
    }
    return (PRIORITY_RANK[a.task.priority] ?? 1) - (PRIORITY_RANK[b.task.priority] ?? 1)
      || String(a.task.task).localeCompare(String(b.task.task))
  })
}

/** The spreadsheet's rows, in the register's layout. */
export function registerRows(rows) {
  return rows.map(r => ({
    'Project / item': r.task.task || '',
    Customer: r.instrument.customer || '',
    'Maker / supplier': r.instrument.maker || '',
    Status: r.status,
    Lead: r.task.assignee || '',
    'Also on it': othersOn(r.task).join(', '),
    Priority: r.task.priority || 'normal',
    'Next action': r.instrument.nextAction || '',
    'Their quote #': r.instrument.theirQuote || '',
    'Our quote #': r.instrument.ourQuote || '',
    'Our PO #': r.instrument.ourPo || '',
    'ARTG / TGA': r.instrument.artg || '',
    'Lead time': r.instrument.leadTime || '',
    Due: r.task.due_date || '',
    'Last update': r.instrument.lastUpdate || '',
    Project: r.project.name,
    Notes: r.task.notes || ''
  }))
}

// ─── Suggestions from projects@ ──────────────────────────────────────────────

/**
 * What the reader said about one email, kept only in these shapes: a row it
 * is about (one of the open rows offered) or a new project, a status from the
 * pipeline, instrument fields, and a short note. Nothing else is stored, and
 * an answer with nothing in it is no suggestion.
 */
export function cleanSuggestion(raw, { taskIds = [], columns = [] } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const kind = raw.kind === 'new' ? 'new' : raw.kind === 'update' ? 'update' : null
  if (!kind) return null
  const taskId = kind === 'update' && taskIds.includes(String(raw.taskId || '')) ? String(raw.taskId) : ''
  if (kind === 'update' && !taskId) return null
  const column = columns.some(c => c.key === raw.column) ? raw.column : ''
  const instrument = cleanInstrument(raw.instrument || raw)
  delete instrument.lastUpdate
  const note = String(raw.note || '').replace(/\s+/g, ' ').trim().slice(0, 400)
  const title = kind === 'new' ? String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  if (kind === 'new' && !title) return null
  if (kind === 'update' && !column && !note && !Object.keys(instrument).length) return null
  return { kind, taskId, title, column, instrument, note }
}
