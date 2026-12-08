import React, { useMemo } from 'react'
import { useBackLayer } from '../../backButton.js'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, statusTint } from '../../design/tokens.js'
import { whosWhere, WHO_KINDS } from '../../clinicalPlan/whosWhere.js'
import { weekdayName, parseDateStr } from '../../clinicalPlan/week.js'
import WhosWhere from './WhosWhere.jsx'

// ─── The Team button and sheet (option B, Brent 25 Nov 2026) ────────────────
// "Have a cases page that is literally just cases": who's where, the day's kit
// jobs, + Task and the Inbox moved off the Cases page into one sheet, opened
// from a button on the band that shows a few faces and a count of what is
// waiting (kit jobs + bookings in the Inbox), so nothing is hidden.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDay = date => {
  const d = parseDateStr(date)
  return `${weekdayName(date).slice(0, 3)} ${d.day} ${MONTHS[d.month - 1]}`
}

/**
 * Who's where for one day of the week, as small faces (Brent, 27 Nov 2026:
 * the week view — the desktop's columns and the phone's week list — still
 * drew the old leave / training / on-call chips; phone and desktop must say
 * the same thing). Tapping opens the Team sheet for that day.
 */
export function TeamFaces({ date, days = [], away = [], entries = [], notes = 0, onClick }) {
  const day = days.find(d => d.date === date)
  const rows = useMemo(
    () => whosWhere({ date, day, away, entries }).filter(r => r.kind),
    [date, day, away, entries])
  // Always drawn, with an Edit pill, so every day can be opened — on a
  // desktop the week is the only view (Brent, 28 Nov 2026: "there's no way to
  // edit the team entries on a specific day").
  const label = rows.map(r => `${r.person.firstName} ${r.where || r.short || r.kind}`).join(', ')
  return (
    <button type="button" data-team-faces={date} onClick={() => onClick?.(date)}
      aria-label={`Team on ${shortDay(date)}${label ? `: ${label}` : ''}`}
      title={label}
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 3, width: '100%',
        background: 'none', border: 'none', padding: 0, margin: '4px 0 2px', cursor: 'pointer'
      }}>
      {rows.map(r => {
        const tint = statusTint[r.kind] || statusTint.office
        return (
          <span key={r.person.email} data-team-face={r.person.firstName} data-status={r.kind} style={{
            display: 'inline-flex', alignItems: 'center', gap: 3, boxSizing: 'border-box',
            border: `1.5px solid ${tint.ring}`, background: tint.soft, color: tint.ink,
            borderRadius: radius.pill, padding: '1px 6px 1px 2px', ...text('micro'), letterSpacing: 0
          }}>
            <span aria-hidden="true" style={{
              width: 18, height: 18, borderRadius: 9, background: tint.ring, color: 'white',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...text('micro'), letterSpacing: 0, lineHeight: 1
            }}>{r.initials}</span>
            {r.person.firstName} · {r.short || r.kind}
          </span>
        )
      })}
      {notes > 0 && (
        <span data-team-faces-notes style={{
          ...text('micro'), letterSpacing: 0, color: colour.warning, background: colour.warningSoft,
          border: `1px solid ${colour.warningLine}`, borderRadius: radius.pill, padding: '1px 6px'
        }}>{notes} {notes === 1 ? 'note' : 'notes'}</span>
      )}
      <span data-team-faces-edit style={{
        ...text('micro'), letterSpacing: 0, color: colour.accentDeep, background: colour.surface,
        border: `1px dashed ${colour.inkFainter}`, borderRadius: radius.pill, padding: '1px 8px'
      }}>{rows.length ? 'Edit' : '+ Team'}</span>
    </button>
  )
}

/**
 * The whole team for the week, as one strip over the desktop's columns
 * (option B of the week rework, Brent 29 Nov 2026: "This page is so busy and
 * messy now"). A column per day, lined up with the case columns below it by
 * the same `columns` template; a row per person with a status on any day of
 * the week, in the same order every day so a person reads across. Each
 * column is one button (`data-team-faces`) opening that day's Team sheet,
 * so any day — empty ones too — can still be edited.
 */
export const TEAM_LABEL_WIDTH = 64

export function WeekTeam({ days = [], away = [], entries = [], notesFor, columns, onClick }) {
  const byDay = useMemo(() => days.map(day => ({
    day, rows: whosWhere({ date: day.date, day, away, entries })
  })), [days, away, entries])
  // People with something to say on at least one day, in roster order.
  const people = useMemo(() => {
    const seen = new Set()
    for (const { rows } of byDay) for (const r of rows) if (r.kind) seen.add(r.person.email)
    return (byDay[0]?.rows || []).map(r => r.person).filter(p => seen.has(p.email))
  }, [byDay])
  const anyNotes = byDay.some(({ day }) => (notesFor ? notesFor(day) : 0) > 0)
  const cell = { boxSizing: 'border-box', height: 22, borderRadius: 6, padding: '0 6px', display: 'flex', alignItems: 'center', minWidth: 0, ...text('micro'), letterSpacing: 0, whiteSpace: 'nowrap', overflow: 'hidden' }
  return (
    <div data-week-team style={{
      display: 'grid', gridTemplateColumns: `${TEAM_LABEL_WIDTH}px ${columns}`, gap: space.sm, alignItems: 'stretch',
      background: colour.surface, border: `1px solid ${colour.line}`, borderRadius: radius.card,
      padding: space.sm, marginBottom: space.sm
    }}>
      {/* Names once, down the left (as in the mock-up), so a cell says only
          where — "RHH", "Office", "Training · MELB". */}
      <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {people.map(person => (
          <span key={person.email} style={{ ...cell, padding: 0, fontWeight: 700, color: colour.ink }}>{person.firstName}</span>
        ))}
        {!people.length && <span style={{ ...cell, padding: 0, color: colour.inkFaint }}>Team</span>}
        {anyNotes && <span style={{ ...cell, padding: 0, color: colour.inkFaint }}>Notes</span>}
      </div>
      {byDay.map(({ day, rows }) => {
        const shown = rows.filter(r => r.kind)
        const notes = notesFor ? notesFor(day) : 0
        const label = shown.map(r => `${r.person.firstName} ${r.where || r.short || r.kind}`).join(', ')
        return (
          <button key={day.date} type="button" data-team-faces={day.date} onClick={() => onClick?.(day.date)}
            aria-label={`Team on ${shortDay(day.date)}${label ? `: ${label}` : ''}`} title={label || 'Add who is where'}
            style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', borderRadius: 6 }}>
            {people.map((person, i) => {
              const r = rows.find(x => x.person.email === person.email)
              // A day with nobody on it says "+ Team" in its first cell, so
              // any day can still be opened to add someone.
              if (!r?.kind && !shown.length && i === 0) return <span key={person.email} data-team-faces-edit style={{ ...cell, color: colour.accentDeep, fontWeight: 600 }}>+ Team</span>
              if (!r?.kind) return <span key={person.email} style={{ ...cell, color: colour.inkFainter }}>—</span>
              const tint = statusTint[r.kind] || statusTint.office
              const tag = r.kind === 'theatre' || r.kind === 'training' ? (r.where || r.short) : (WHO_KINDS[r.kind]?.label || r.short)
              return (
                <span key={person.email} data-team-face={person.firstName} data-status={r.kind}
                  style={{ ...cell, background: tint.soft, color: tint.ink, fontWeight: 600 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tag}</span>
                </span>
              )
            })}
            {!shown.length && !people.length && (
              <span data-team-faces-edit style={{ ...cell, color: colour.accentDeep, fontWeight: 600 }}>+ Team</span>
            )}
            {anyNotes && (notes > 0 ? (
              <span data-team-faces-notes style={{ ...cell, color: colour.warning, background: colour.warningSoft, fontWeight: 600 }}>
                {notes} {notes === 1 ? 'note' : 'notes'}
              </span>
            ) : <span style={cell} />)}
          </button>
        )
      })}
    </div>
  )
}

/** The band's button: up to four faces of people with a status that day. */
export function TeamButton({ date, days = [], away = [], entries = [], waiting = 0, onClick }) {
  const day = days.find(d => d.date === date)
  const faces = useMemo(
    () => whosWhere({ date, day, away, entries }).filter(r => r.kind).slice(0, 4),
    [date, day, away, entries])
  return (
    <button type="button" data-team-button onClick={onClick}
      aria-label={`Team today${waiting ? ` — ${waiting} waiting` : ''}`}
      style={{
        position: 'relative', height: 36, flexShrink: 0, borderRadius: radius.pill, cursor: 'pointer',
        border: 'none', background: colour.navySoft, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10), 0 2px 6px rgba(0,0,0,0.28)',
        color: 'white', display: 'flex', alignItems: 'center', gap: 6, padding: `0 ${space.md}px 0 6px`
      }}>
      <span aria-hidden="true" style={{ display: 'flex', paddingRight: faces.length ? 6 : 0 }}>
        {faces.map(r => {
          const tint = statusTint[r.kind]
          return (
            <span key={r.person.email} style={{
              width: 24, height: 24, borderRadius: 12, boxSizing: 'border-box', marginRight: -6,
              border: `2px solid ${tint.ring}`, background: tint.soft, color: tint.ink,
              display: 'flex', alignItems: 'center', justifyContent: 'center', ...text('micro'), letterSpacing: 0
            }}>{r.initials}</span>
          )
        })}
      </span>
      <span style={{ ...text('caption'), fontWeight: 700 }}>Team</span>
      {waiting > 0 && (
        <span data-team-waiting style={{
          minWidth: 18, height: 18, borderRadius: 9, padding: '0 5px', boxSizing: 'border-box',
          background: colour.warning, color: 'white', ...text('micro'),
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>{waiting}</span>
      )}
    </button>
  )
}

/**
 * The sheet. `jobs` are the day's kit jobs, drawn by `renderJob` (CaseWeek's
 * own TaskRow, so they look and tick exactly as they did on the page).
 */
export default function TeamSheet({ date, days, away, entries, user, onChanged, jobs = [], renderJob, also = [], notes = [], renderItem, onInbox, queueCount = 0, onClose }) {
  useBackLayer(true, onClose)
  const button = { flex: 1, minHeight: 44, borderRadius: radius.control, cursor: 'pointer', ...text('bodyStrong'), fontWeight: 700, whiteSpace: 'nowrap' }
  return (
    <Overlay>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 2900, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Team" data-team-sheet className="tm-sheet"
          style={{
            background: colour.canvas, width: '100%', maxWidth: 520, maxHeight: '88%', overflowY: 'auto', overflowX: 'hidden',
            boxSizing: 'border-box', borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`, padding: space.lg
          }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginBottom: space.md }}>
            <h2 style={{ margin: 0, flex: 1, ...text('title'), color: colour.ink }}>Team · {shortDay(date)}</h2>
            <button type="button" onClick={onClose} aria-label="Close"
              style={{ width: 40, height: 40, borderRadius: 20, border: 'none', background: colour.surface, cursor: 'pointer', ...text('heading'), color: colour.ink }}>✕</button>
          </div>

          <WhosWhere date={date} days={days} away={away} entries={entries} user={user} onChanged={onChanged} />

          {/* Hours and on-call notes from the calendar — "Ben - LATE START",
              "Ben on Call 5:00pm Fri - 7:30am Mon" (Brent, 27 Nov 2026). */}
          {notes.length > 0 && (
            <div data-team-notes style={{ background: colour.warningSoft, border: `1px solid ${colour.warningLine}`, borderRadius: radius.card, padding: space.md, marginBottom: space.md }}>
              <div style={{ ...text('micro'), color: colour.inkFaint, marginBottom: space.sm }}>HOURS AND ON CALL</div>
              {notes.map((n, i) => <div key={i} style={{ ...text('body'), color: colour.ink, padding: `${space.xs}px 0` }}>{n.text}</div>)}
            </div>
          )}

          <div data-team-jobs style={{ background: colour.surface, border: `1px solid ${colour.line}`, borderRadius: radius.card, padding: space.md, marginBottom: space.md }}>
            <div style={{ ...text('micro'), color: colour.inkFaint, marginBottom: space.sm }}>KIT JOBS</div>
            {jobs.length
              ? jobs.map(job => <React.Fragment key={job.id}>{renderJob(job)}</React.Fragment>)
              : <div style={{ ...text('caption'), color: colour.inkFaint }}>No kit to move today.</div>}
          </div>

          {/* What else is on the calendar today — meetings, reminders, notes
              (moved off the Cases page, Brent 25 Nov 2026). */}
          {also.length > 0 && (
            <div data-team-also style={{ background: colour.surface, border: `1px solid ${colour.line}`, borderRadius: radius.card, padding: space.md, marginBottom: space.md }}>
              <div style={{ ...text('micro'), color: colour.inkFaint, marginBottom: space.sm }}>ALSO ON TODAY</div>
              {also.map((item, i) => <React.Fragment key={i}>{renderItem ? renderItem(item) : <div style={{ ...text('body') }}>{item.title || item.text}</div>}</React.Fragment>)}
            </div>
          )}

          {/* + Task is gone (Brent, 25 Nov 2026: tasks will come mostly from kit
              movement, not be typed in). */}
          <button type="button" onClick={onInbox} aria-label="Check the bookings inbox"
            style={{
              ...button, width: '100%',
              border: `1px solid ${queueCount > 0 ? colour.warningLine : colour.line}`,
              background: queueCount > 0 ? colour.warningSoft : colour.surface, color: colour.ink
            }}>
            Inbox{queueCount > 0 ? ` · ${queueCount}` : ''}
          </button>
        </div>
      </div>
    </Overlay>
  )
}
