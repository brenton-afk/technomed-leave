import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useBackLayer } from '../../backButton.js'
import { Page, Header, Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, face } from '../../design/tokens.js'
import { useIsDesktop } from '../../design/viewport.js'
import { STAFF } from '../../staffConfig.js'
import { todayISO, formatDate } from '../projects/shared.js'
import Agenda, { agendaSections } from '../projects/Agenda.jsx'
import LiveMeeting from '../projects/LiveMeeting.jsx'
import SavedAgendas, { SavedOne } from '../projects/SavedAgendas.jsx'
import MeetingReport from '../projects/MeetingReport.jsx'
import { meetingReport } from '../../projects/report.js'
import { actionsOf, openMeetingActions, savedAgendaFor, agendaPreview, dateBadge } from '../../meetings/model.js'

// ─── Meetings (Brent, 7 Dec 2026) ────────────────────────────────────────────
// "Complete the projects and meetings overhaul" — mock-ups 1, 2 and 5 of
// claude.ai/artifact/b5c407b5-5f10-477f-b88d-76ac6857d85f. Office → Meetings:
// the next meeting first (its agenda, Open agenda, Start the meeting), the
// meetings that have been held below with how many of their actions are done,
// and each meeting a page of its own — Agenda · Minutes · Actions · Report.
// A meeting's actions are tasks on the projects page (sourceMeetingId): ticked
// here or there, both say so. On a computer the list and the meeting sit side
// by side (mock-up 5).

const long = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Australia/Hobart' }) : '')
const first = n => String(n || '').trim().split(/\s+/)[0] || ''

function Check({ on, onTick, label }) {
  return (
    <button type="button" onClick={onTick} aria-pressed={on} aria-label={label}
      style={{ width: 44, height: 44, flexShrink: 0, display: 'grid', placeItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', margin: '-10px -8px -10px -10px' }}>
      <span aria-hidden="true" style={{
        width: 24, height: 24, borderRadius: radius.pill, display: 'grid', placeItems: 'center',
        border: `2px solid ${on ? colour.accent : colour.inkFainter}`, background: on ? colour.accent : colour.surface, color: 'white', ...text('caption'), fontWeight: 800
      }}>{on ? '✓' : ''}</span>
    </button>
  )
}

function Bar({ fraction }) {
  return (
    <span aria-hidden="true" style={{ flex: 'none', width: 90, height: 6, borderRadius: 3, background: colour.line, overflow: 'hidden', display: 'flex' }}>
      <span style={{ width: `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`, background: colour.accent }} />
    </span>
  )
}

const card = { background: colour.surface, border: border.hairline, borderRadius: radius.card }
const label = { ...text('micro'), textTransform: 'uppercase', letterSpacing: '0.08em', color: colour.inkMuted, margin: `0 0 ${space.xs}px ${space.xs}px` }
const pill = on => ({ ...text('bodyStrong'), minHeight: 44, borderRadius: radius.control, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: `0 ${space.md}px`, ...(on ? face.primary : face.secondary) })

/** The next meeting, as its card (mock-up 1). */
function NextMeeting({ agenda, actions, onOpenAgenda, onStart, full }) {
  const badge = dateBadge(agenda?.date)
  const preview = agendaPreview(agenda, actions, full ? 99 : 3)
  const sections = full && agenda ? agendaSections(agenda, actions) : null
  return (
    <section data-next-meeting style={{ ...card, padding: space.md, display: 'flex', flexDirection: 'column', gap: space.md }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: space.md }}>
        <div aria-hidden="true" style={{ width: 52, flex: 'none', borderRadius: 12, background: colour.navy, color: '#fff', textAlign: 'center', padding: '6px 0' }}>
          <div style={{ ...text('micro'), fontWeight: 700, color: '#9fd9cf' }}>{badge?.weekday || '—'}</div>
          <div style={{ ...text('display'), lineHeight: 1.1 }}>{badge?.day || '?'}</div>
          <div style={{ ...text('micro'), color: '#c9e6e0' }}>{badge?.month || ''}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...text('micro'), textTransform: 'uppercase', letterSpacing: '0.08em', color: colour.accentDeep }}>Next meeting</div>
          <div style={{ ...text('heading'), color: colour.ink }}>{agenda?.title || 'Staff meeting'}</div>
          <div style={{ ...text('caption'), color: colour.inkFaint }}>
            {agenda?.date
              ? [agenda.time, agenda.location, agenda.chair && `Chair ${first(agenda.chair)}`].filter(Boolean).join(' · ') || long(agenda.date)
              : 'No date set yet — Erin sets it on the agenda'}
          </div>
          {full && (agenda?.attendees || agenda?.apologies) && (
            <div style={{ ...text('caption'), color: colour.inkFaint }}>
              {[agenda.attendees && `Attending ${agenda.attendees.split(/[,;\n]/).filter(s => s.trim()).length}`, agenda.apologies && `Apologies ${agenda.apologies}`].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
      </div>

      {agenda && !full && (
        <div data-agenda-preview style={{ background: colour.canvas, borderRadius: radius.control, padding: `${space.sm}px ${space.md}px` }}>
          <div style={{ ...text('micro'), fontWeight: 700, color: colour.inkMuted, marginBottom: 2 }}>AGENDA · {preview.count} ITEMS</div>
          {preview.rows.map(r => (
            <div key={r.n} style={{ ...text('body'), color: colour.ink }}>
              <span style={{ display: 'inline-block', width: 20, color: colour.inkFaint }}>{r.n}</span>{r.title}
              {r.note && <span style={{ color: r.late ? colour.warning : colour.inkFaint, fontWeight: r.late ? 600 : 400 }}> · {r.note}</span>}
            </div>
          ))}
          {preview.more > 0 && <div style={{ ...text('caption'), color: colour.inkFaint }}>+ {preview.more} more</div>}
        </div>
      )}

      {sections && (
        <div data-agenda-full style={{ display: 'flex', flexDirection: 'column', gap: space.xs }}>
          {sections.map((s, i) => (
            <div key={s.id || `s${i}`} style={{ display: 'flex', gap: space.sm, borderTop: i ? border.hairlineSoft : 'none', paddingTop: i ? space.xs : 0 }}>
              <span style={{ ...text('bodyStrong'), color: colour.accentDeep, minWidth: 22 }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ ...text('bodyStrong'), color: colour.ink }}>{s.title}{s.lead ? <span style={{ ...text('caption'), color: colour.inkFaint, fontWeight: 400 }}> · {s.lead}</span> : null}</div>
                {s.kind === 'actions'
                  ? (s.rows || []).map((t, j) => <div key={j} style={{ ...text('caption'), color: t.overdue ? colour.warning : colour.inkMuted }}>○ {t.task} — {first(t.assignee)}{t.overdue ? ', overdue' : ''}</div>)
                  : (s.points || []).map((p, j) => <div key={j} style={{ ...text('caption'), color: colour.inkMuted }}>• {p}</div>)}
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: space.sm }}>
        <button type="button" onClick={onOpenAgenda} data-open-agenda style={pill(false)}>Open agenda</button>
        <button type="button" onClick={onStart} data-open-live-meeting style={pill(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          Start the meeting
        </button>
      </div>
    </section>
  )
}

/** One held meeting (mock-up 2): Agenda · Minutes · Actions · Report. */
export function MeetingPage({ meeting, items, projects, saved, user, today, onTick, onAdded, onBack, onReport, inline }) {
  const [tab, setTab] = useState('actions')
  const [minutes, setMinutes] = useState(null)
  const [showTranscript, setShowTranscript] = useState(false)
  const [savedOne, setSavedOne] = useState(null)
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ task: '', assignee: 'Unassigned', due_date: '' })
  const headers = { Authorization: `Bearer ${user?.token || ''}` }
  const acts = actionsOf(items, meeting.id, today)
  const projectName = t => (projects || []).find(p => String(p.id) === String(t.projectId || ''))?.name || ''
  const savedMeta = savedAgendaFor(saved, meeting.date)

  useEffect(() => { setTab('actions'); setMinutes(null); setSavedOne(null); setShowTranscript(false) }, [meeting.id])
  useEffect(() => {
    if (tab === 'minutes' && minutes === null) {
      fetch(`/api/meetings/agent?action=meeting&id=${encodeURIComponent(meeting.id)}`, { headers })
        .then(r => r.json().then(b => (r.ok ? b.meeting : { error: b.error || 'Could not read the minutes' })))
        .then(setMinutes).catch(() => setMinutes({ error: 'Could not read the minutes' }))
    }
    if (tab === 'agenda' && savedMeta && !savedOne) {
      fetch(`/api/meetings/agent?action=agendas&id=${encodeURIComponent(savedMeta.id)}`, { headers })
        .then(r => r.json()).then(b => setSavedOne(b.agenda || { error: b.error || 'Could not read the agenda' }))
        .catch(() => setSavedOne({ error: 'Could not read the agenda' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, meeting.id, savedMeta?.id])

  async function addAction() {
    if (!draft.task.trim() || adding) return
    setAdding(true); setNote('')
    try {
      const res = await fetch('/api/meetings/agent?action=add-task', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ ...draft, priority: 'normal', meetingId: meeting.id, addedByEmail: user?.email || null })
      })
      const b = await res.json().catch(() => ({}))
      if (!res.ok || b.error) throw new Error(b.error || 'Could not add it')
      setDraft({ task: '', assignee: 'Unassigned', due_date: '' })
      setNote('Added — it is on the projects page too.')
      onAdded?.()
    } catch (err) { setNote(err.message) }
    setAdding(false)
  }

  const report = tab === 'report' ? meetingReport(items, meeting, { to: today, today }) : null
  const row = (t, i, done) => (
    <div key={t.id} data-meeting-action={t.id} style={{ display: 'flex', alignItems: 'flex-start', gap: space.md, padding: `${space.sm + 2}px ${space.md}px`, borderTop: i ? border.hairlineSoft : 'none' }}>
      <Check on={done} onTick={() => onTick(t, !done)} label={done ? `Not done: ${t.task}` : `Done: ${t.task}`} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ ...(done ? text('body') : text('bodyStrong')), color: done ? colour.inkFaint : colour.ink, textDecoration: done ? 'line-through' : 'none', overflowWrap: 'anywhere' }}>{t.task}</span>
        <span style={{ ...text('caption'), color: colour.inkFaint }}>
          {first(t.assignee) || 'Unassigned'}
          {done ? (t.doneAt ? ` · ${formatDate(String(t.doneAt).slice(0, 10))}` : '')
            : t.due_date ? <> · due {formatDate(t.due_date)}{t.due_date < today ? <span style={{ color: colour.warning, fontWeight: 600 }}> · overdue</span> : null}</> : ''}
        </span>
        {!done && projectName(t) && (
          <span style={{ alignSelf: 'flex-start', ...text('caption'), fontWeight: 600, color: colour.accentDeep, background: colour.accentSoft, borderRadius: radius.pill, padding: '3px 9px' }}>{projectName(t)}</span>
        )}
      </span>
    </div>
  )
  const field = { ...text('field'), padding: '8px 10px', border: border.hairline, borderRadius: radius.control, background: colour.surface, minWidth: 0 }

  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space.md }}>
      {tab === 'actions' && (<>
        <div style={{ ...text('caption'), color: colour.inkMuted }}>Every action agreed at this meeting is a task in Projects. Tick it here or there; both update.</div>
        {acts.total === 0 && <div style={{ ...text('body'), color: colour.inkFaint }}>No actions were recorded for this meeting.</div>}
        {acts.open.length > 0 && (
          <section>
            <h2 style={{ ...label, color: colour.warning }}>Still open · {acts.open.length}</h2>
            <div style={{ ...card, overflow: 'hidden' }}>{acts.open.map((t, i) => row(t, i, false))}</div>
          </section>
        )}
        {acts.done.length > 0 && (
          <section>
            <h2 style={{ ...label, color: colour.accentDeep }}>Done · {acts.done.length}</h2>
            <div style={{ ...card, overflow: 'hidden' }}>{acts.done.map((t, i) => row(t, i, true))}</div>
          </section>
        )}
        {acts.open.length > 0 && (
          <div style={{ ...text('caption'), color: colour.inkFaint }}>Open ones are on the next agenda by themselves, under Actions not yet completed.</div>
        )}
        <section data-add-action style={{ ...card, padding: space.md, display: 'flex', flexDirection: 'column', gap: space.sm }}>
          <div style={{ ...text('bodyStrong'), color: colour.ink }}>+ Add an action</div>
          <input value={draft.task} onChange={e => setDraft(d => ({ ...d, task: e.target.value }))} placeholder="What was agreed…" aria-label="Action"
            onKeyDown={e => { if (e.key === 'Enter') addAction() }} style={field} />
          {draft.task.trim() && (
            <div style={{ display: 'flex', gap: space.xs, flexWrap: 'wrap' }}>
              <select value={draft.assignee} aria-label="Who has it" onChange={e => setDraft(d => ({ ...d, assignee: e.target.value }))} style={{ ...field, flex: '1 1 140px' }}>
                <option value="Unassigned">Unassigned</option>
                {STAFF.map(p => <option key={p.email} value={p.name}>{p.name}</option>)}
              </select>
              <input type="date" value={draft.due_date} aria-label="Due" onChange={e => setDraft(d => ({ ...d, due_date: e.target.value }))} style={field} />
              <button type="button" onClick={addAction} disabled={adding} style={{ ...pill(true), minHeight: 40 }}>{adding ? 'Adding…' : 'Add'}</button>
            </div>
          )}
          {note && <div role="status" style={{ ...text('caption'), color: colour.accentDeep }}>{note}</div>}
        </section>
      </>)}

      {tab === 'agenda' && (
        !savedMeta ? <div style={{ ...text('body'), color: colour.inkFaint }}>No agenda was saved for this meeting. Erin saves one with Save agenda on the agenda.</div>
          : !savedOne ? <div style={{ ...text('body'), color: colour.inkFaint }}>Loading the agenda…</div>
            : savedOne.error ? <div role="alert" style={{ ...text('body'), color: colour.danger }}>{savedOne.error}</div>
              : <SavedOne agenda={savedOne} onNote={setNote} />
      )}

      {tab === 'minutes' && (
        minutes === null ? <div style={{ ...text('body'), color: colour.inkFaint }}>Loading the minutes…</div>
          : minutes.error ? <div role="alert" style={{ ...text('body'), color: colour.danger }}>{minutes.error}</div>
            : (
              <div data-meeting-minutes style={{ ...card, padding: space.md }}>
                <div style={{ ...text('body'), color: colour.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{minutes.summary || 'No summary was kept for this meeting.'}</div>
                {minutes.transcript && (
                  <div style={{ marginTop: space.md }}>
                    <button type="button" onClick={() => setShowTranscript(v => !v)} style={{ ...pill(false), minHeight: 38, display: 'inline-flex' }}>
                      {showTranscript ? 'Hide the transcript' : 'Show the transcript'}
                    </button>
                    {showTranscript && <div style={{ ...text('caption'), color: colour.inkMuted, whiteSpace: 'pre-wrap', marginTop: space.sm, overflowWrap: 'anywhere' }}>{minutes.transcript}</div>}
                  </div>
                )}
              </div>
            )
      )}

      {tab === 'report' && report && (
        <div data-meeting-page-report style={{ ...card, padding: space.md, display: 'flex', flexDirection: 'column', gap: space.sm }}>
          <div style={{ ...text('heading'), color: colour.ink }}>
            {report.totals.done} of {report.totals.items} done · {report.totals.open} outstanding
            {report.totals.overdue ? <span style={{ color: colour.warning }}> · {report.totals.overdue} overdue</span> : null}
          </div>
          <div style={{ ...text('caption'), color: colour.inkFaint }}>Since this meeting, to today — with what is still open from earlier meetings and other work finished.</div>
          {report.people.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {report.people.map(p => (
                <span key={p.name} style={{ ...text('caption'), padding: '4px 10px', borderRadius: radius.pill, background: colour.lineSoft, color: colour.ink }}>
                  {first(p.name)}: {p.done} done, {p.open} open{p.overdue ? ` (${p.overdue} overdue)` : ''}
                </span>
              ))}
            </div>
          )}
          <button type="button" onClick={() => onReport(meeting.id)} data-open-meeting-report style={{ ...pill(false), alignSelf: 'flex-start' }}>The full report — copy, Word or print</button>
        </div>
      )}
    </div>
  )

  const tabs = (
    <div role="tablist" aria-label="This meeting" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
      {[['agenda', 'Agenda'], ['minutes', 'Minutes'], ['actions', 'Actions'], ['report', 'Report']].map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} data-meeting-tab={k} onClick={() => setTab(k)}
          style={{ ...text('bodyStrong'), height: 42, border: 'none', background: 'transparent', cursor: 'pointer',
            color: inline ? (tab === k ? colour.ink : colour.inkFaint) : (tab === k ? '#fff' : '#a9b8c6'),
            borderBottom: `3px solid ${tab === k ? (inline ? colour.accent : colour.accent) : 'transparent'}` }}>{l}</button>
      ))}
    </div>
  )
  const heading = `${acts.done.length} of ${acts.total} action${acts.total === 1 ? '' : 's'} done`
  const eyebrow = `${long(meeting.date)} · ${meeting.title || 'Meeting'}`

  if (inline) {
    return (
      <div data-meeting-page={meeting.id} style={{ minWidth: 0 }}>
        <div style={{ ...card, padding: `${space.md}px ${space.md}px 0`, marginBottom: space.md }}>
          <div style={{ ...text('micro'), textTransform: 'uppercase', letterSpacing: '0.08em', color: colour.accentDeep }}>{eyebrow}</div>
          <div style={{ ...text('title'), color: colour.ink, marginBottom: space.sm }}>{heading}</div>
          <div style={{ borderTop: border.hairlineSoft }}>{tabs}</div>
        </div>
        {body}
      </div>
    )
  }
  return (
    <Overlay>
      <div role="dialog" aria-label={eyebrow} data-meeting-page={meeting.id} style={{ position: 'fixed', inset: 0, zIndex: 3200, background: colour.canvas, overflowY: 'auto', overflowX: 'hidden', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        <Header compact eyebrow={eyebrow} title={heading} onBack={onBack} art={false}>{tabs}</Header>
        <div style={{ padding: space.lg, maxWidth: 760, margin: '0 auto' }}>{body}</div>
      </div>
    </Overlay>
  )
}

export default function Meetings({ user, onBack, openMeeting = '' }) {
  const wide = useIsDesktop()
  const today = todayISO()
  const headers = { Authorization: `Bearer ${user?.token || ''}` }
  const [board, setBoard] = useState({ items: [], projects: [] })
  const [next, setNext] = useState(null) // { agenda, actions, canEdit }
  const [held, setHeld] = useState(null)
  const [saved, setSaved] = useState([])
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState(openMeeting || '')
  const [overlay, setOverlay] = useState('') // agenda | live | import | saved | report
  const [reportFrom, setReportFrom] = useState('')

  const get = useCallback(async q => {
    const r = await fetch(`/api/meetings/agent?action=${q}`, { headers })
    const b = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(b.error || 'Could not load the meetings')
    return b
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token])

  const load = useCallback(async () => {
    setError('')
    const [b, a, m, s] = await Promise.allSettled([get('board'), get('agenda'), get('meetings'), get('agendas')])
    if (b.status === 'fulfilled') setBoard({ items: b.value.items || [], projects: b.value.projects || [] })
    if (a.status === 'fulfilled') setNext(a.value)
    if (m.status === 'fulfilled') setHeld(m.value.meetings || [])
    else { setHeld(h => h || []); setError(m.reason?.message || 'Could not load the meetings') }
    if (s.status === 'fulfilled') setSaved(s.value.agendas || [])
  }, [get])
  useEffect(() => { load() }, [load])

  // On a phone a held meeting is a page on top, and back closes it.
  useBackLayer(Boolean(openId) && !wide, () => setOpenId(''))

  async function tick(task, done) {
    setBoard(b => ({ ...b, items: b.items.map(t => (t.id === task.id ? { ...t, status: done ? 'done' : 'open', doneAt: done ? new Date().toISOString() : null } : t)) }))
    try {
      const r = await fetch('/api/meetings/agent?action=task', { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: task.id, done }) })
      const out = await r.json().catch(() => ({}))
      if (!r.ok || out.error) throw new Error(out.error || 'That did not save')
      if (out.item) setBoard(b => ({ ...b, items: b.items.map(t => (t.id === task.id ? out.item : t)) }))
    } catch (err) { setError(err.message); load() }
  }

  const items = board.items
  const meetings = held || []
  const open = meetings.find(m => m.id === openId) || null
  const stillOpen = useMemo(() => openMeetingActions(items), [items])
  const closeOverlay = () => { setOverlay(''); load() }
  const showReport = id => { setReportFrom(id || ''); setOverlay('report') }

  const pastList = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: `0 ${space.xs}px` }}>
        <h2 style={{ ...label, margin: 0 }}>Past meetings</h2>
        <button type="button" onClick={() => setOverlay('import')} data-open-import-minutes
          style={{ ...text('caption'), fontWeight: 600, color: colour.accentDeep, background: 'none', border: 'none', cursor: 'pointer', minHeight: 32 }}>Import minutes</button>
      </div>
      {held === null && <div style={{ ...text('body'), color: colour.inkFaint, padding: space.sm }}>Loading…</div>}
      {held && meetings.length === 0 && <div style={{ ...card, ...text('body'), color: colour.inkFaint, padding: space.md }}>No meeting has been filed yet. A live meeting is filed when it ends; minutes from Jamie can be imported.</div>}
      {meetings.length > 0 && (
        <div style={{ ...card, overflow: 'hidden' }}>
          {meetings.map((m, i) => {
            const a = actionsOf(items, m.id, today)
            const on = wide && openId === m.id
            return (
              <button key={m.id} type="button" data-held-meeting={m.id} onClick={() => setOpenId(m.id)} aria-current={on || undefined}
                style={{ display: 'flex', alignItems: 'center', gap: space.md, width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none',
                  borderTop: i ? border.hairlineSoft : 'none', background: on ? colour.accentSoft : 'transparent', padding: `${space.sm + 2}px ${space.md}px`, color: colour.ink }}>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ ...text('bodyStrong') }}>{long(m.date)} · {m.title}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: space.sm, ...text('caption'), color: colour.inkFaint }}>
                    {a.total ? <><Bar fraction={a.done.length / a.total} />{a.done.length} of {a.total} actions done</> : 'No actions recorded'}
                  </span>
                </span>
                <span aria-hidden="true" style={{ color: colour.inkFainter }}>›</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )

  const tiles = (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: space.sm }}>
      <button type="button" onClick={() => showReport('')} data-open-actions-open style={{ ...card, padding: space.md, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ ...text('title'), color: stillOpen ? colour.warning : colour.accentDeep }}>{stillOpen}</span>
        <span style={{ ...text('bodyStrong'), color: colour.ink }}>Actions still open</span>
        <span style={{ ...text('caption'), color: colour.inkFaint }}>from all meetings</span>
      </button>
      <button type="button" onClick={() => setOverlay('saved')} data-open-saved-agendas style={{ ...card, padding: space.md, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ ...text('title'), color: colour.navy }}>{saved.length}</span>
        <span style={{ ...text('bodyStrong'), color: colour.ink }}>Saved agendas</span>
        <span style={{ ...text('caption'), color: colour.inkFaint }}>Word, print, copy</span>
      </button>
    </div>
  )

  const nextCard = (full = false) => (
    <NextMeeting agenda={next?.agenda} actions={next?.actions} full={full}
      onOpenAgenda={() => setOverlay('agenda')} onStart={() => setOverlay('live')} />
  )

  const page = m => (
    <MeetingPage meeting={m} items={items} projects={board.projects} saved={saved} user={user} today={today} inline={wide}
      onTick={tick} onAdded={load} onBack={() => setOpenId('')} onReport={showReport} />
  )

  return (
    <Page>
      <Header eyebrow="Staff meetings" title="Meetings" onBack={onBack} />
      <div className="tm-measure" style={{ padding: space.lg, display: 'flex', flexDirection: 'column', gap: space.lg }}>
        {error && <div role="alert" style={{ ...text('caption'), color: colour.danger, background: colour.dangerSoft, borderRadius: radius.control, padding: space.sm }}>{error}</div>}
        {wide ? (
          <div data-meetings-desktop style={{ display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr)', gap: space.lg, alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: space.lg }}>
              <section>
                <h2 style={label}>Coming up</h2>
                <button type="button" onClick={() => setOpenId('')} aria-current={!openId || undefined} data-coming-up
                  style={{ ...card, width: '100%', textAlign: 'left', cursor: 'pointer', padding: space.md, background: !openId ? colour.accentSoft : colour.surface }}>
                  <span style={{ ...text('bodyStrong'), color: colour.ink, display: 'block' }}>{next?.agenda?.date ? long(next.agenda.date) : 'Date not set'} · {next?.agenda?.title || 'Staff meeting'}</span>
                  <span style={{ ...text('caption'), color: colour.inkFaint }}>Agenda · {agendaPreview(next?.agenda, next?.actions).count} items</span>
                </button>
              </section>
              {pastList}
              {tiles}
            </div>
            <div style={{ minWidth: 0 }}>{open ? page(open) : nextCard(true)}</div>
          </div>
        ) : (<>
          {nextCard(false)}
          {pastList}
          {tiles}
        </>)}
      </div>

      {!wide && open && page(open)}
      {overlay === 'agenda' && <Agenda user={user} today={today} onClose={closeOverlay} />}
      {(overlay === 'live' || overlay === 'import') && <LiveMeeting user={user} startOn={overlay === 'import' ? 'import' : ''} onClose={closeOverlay} onChanged={load} />}
      {overlay === 'saved' && <SavedAgendas user={user} onClose={closeOverlay} />}
      {overlay === 'report' && <MeetingReport user={user} items={items} today={today} initialId={reportFrom} onClose={closeOverlay} />}
    </Page>
  )
}
