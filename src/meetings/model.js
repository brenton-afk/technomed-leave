// ─── Meetings, as their own section (Brent, 7 Dec 2026) ──────────────────────
// "Complete the projects and meetings overhaul" — mock-ups 1, 2, 3 and 5 of
// claude.ai/artifact/b5c407b5-5f10-477f-b88d-76ac6857d85f. A meeting's actions
// are tasks on the projects page carrying sourceMeetingId; nothing here keeps a
// second copy of them. Pure — the screens and the tests share it.
import { agendaSections } from '../pages/projects/Agenda.jsx'

const day = v => String(v || '').slice(0, 10)

/** One meeting's actions: still open (overdue first, then by due date) and done. */
export function actionsOf(items = [], meetingId, today = '') {
  const mine = (items || []).filter(t => t && meetingId && t.sourceMeetingId === meetingId && !(t.archived && t.status !== 'done'))
  const overdue = t => Boolean(t.due_date && today && t.due_date < today)
  const open = mine.filter(t => t.status !== 'done')
    .sort((a, b) => Number(overdue(b)) - Number(overdue(a)) || String(a.due_date || '9').localeCompare(String(b.due_date || '9')))
  const done = mine.filter(t => t.status === 'done')
    .sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')))
  return { open, done, total: open.length + done.length, overdue: open.filter(overdue).length }
}

/** Actions from every meeting still open — the "still open" tile. */
export function openMeetingActions(items = []) {
  return (items || []).filter(t => t && t.sourceMeetingId && t.status !== 'done' && !t.archived).length
}

/** The saved agenda for a meeting's day, if Erin saved one. */
export function savedAgendaFor(list = [], date = '') {
  const d = day(date)
  return d ? (list || []).find(a => day(a.date) === d) || null : null
}

/**
 * The next meeting's agenda in a few lines for its card: the item count, and
 * up to `max` rows — the outstanding actions with their overdue count, then
 * the items with a project's open task count.
 */
export function agendaPreview(agenda, actions, max = 3) {
  if (!agenda) return { count: 0, rows: [], more: 0 }
  const sections = agendaSections(agenda, actions)
  const rows = sections.map((s, i) => {
    if (s.kind === 'actions') {
      const late = (s.rows || []).filter(t => t.overdue).length
      return { n: i + 1, title: s.title, note: s.rows?.length ? `${s.rows.length} open${late ? ` · ${late} overdue` : ''}` : 'none outstanding', late: late > 0 }
    }
    const live = (s.live || []).length
    return { n: i + 1, title: s.title, note: live ? `${live} open task${live === 1 ? '' : 's'}` : (s.lead || ''), late: false }
  })
  // The standing Welcome first, then whatever says most: actions and projects.
  const telling = rows.filter((r, i) => i === 0 || /open|outstanding/.test(r.note))
  const shown = (telling.length >= max ? telling : [...telling, ...rows.filter(r => !telling.includes(r))]).slice(0, max)
    .sort((a, b) => a.n - b.n)
  return { count: sections.length, rows: shown, more: Math.max(0, sections.length - shown.length) }
}

/** "Mon 8 Dec" style parts for the date badge. */
export function dateBadge(date) {
  const d = day(date)
  if (!d) return null
  const at = new Date(`${d}T12:00:00Z`)
  const part = o => at.toLocaleDateString('en-AU', { timeZone: 'UTC', ...o })
  return { weekday: part({ weekday: 'short' }).toUpperCase(), day: String(at.getUTCDate()), month: part({ month: 'short' }).toUpperCase() }
}

/** A task's link back to its meeting, as its chip says it: "From the 24 Nov meeting". */
export function fromMeetingWords(task) {
  if (!task?.sourceMeetingId) return ''
  const d = day(task.sourceMeetingDate)
  if (!d) return `From ${task.sourceMeetingTitle || 'a meeting'}`
  const at = new Date(`${d}T12:00:00Z`)
  return `From the ${at.getUTCDate()} ${at.toLocaleDateString('en-AU', { timeZone: 'UTC', month: 'short' })} meeting`
}

/** Projects already on the next agenda, by id. */
export function projectsOnAgenda(agenda) {
  return new Set((agenda?.items || []).map(i => String(i.projectId || '')).filter(Boolean))
}
