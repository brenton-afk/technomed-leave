import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { Page, Header, Banner, BandLogo, BandMark } from '../design/Shell.jsx'
import { colour, text, space, radius } from '../design/tokens.js'
import { useLiveRefresh, useToday, useReturn, WEEK_POLL_MS } from '../liveRefresh.js'
import { dueOnDay } from '../projects/model.js'
import { matchCase } from '../voice/command.js'
import {
  fetchWeekPlan, readCachedPlan, readPrefs, writePrefs, planSignature
} from '../clinicalPlan/provider.js'
import { useOnline } from '../online.js'
import { firstNameFor } from '../staffConfig.js'
import {
  resolveDefaultWeek, weekWindowFor, todayStr, parseDateStr, toDateStr,
  addCivilDays, civilWeekday, weekdayName, formatWeekRange, formatWeekRangeShort, formatStamp
} from '../clinicalPlan/week.js'
import {
  accentForCase, accentTextForCase, washFor, withAlpha, inkOn
} from '../clinicalPlan/theme.js'
import { isNotAKit, screwSystemsFirst } from '../clinicalPlan/systems.js'
import { varioguideFor } from '../clinicalPlan/brainlabBilling.js'
import { implantQuestion } from '../clinicalPlan/deduceKit.js'
import { useIsDesktop } from '../design/viewport.js'
import { IconCopy } from '../design/icons.jsx'
import { caseSummaryText, copyText } from '../clinicalPlan/caseSummary.js'
import EditBooking, { prefetchBooking } from './cases/EditBooking.jsx'
import NewBooking from './cases/NewBooking.jsx'
import NewTask from './cases/NewTask.jsx'
import TeamSheet, { TeamButton, TeamFaces, WeekTeam, TEAM_LABEL_WIDTH } from './cases/TeamSheet.jsx'
import BookingChooser from './cases/BookingChooser.jsx'
import { otherItemsWorthListing } from '../clinicalPlan/whosWhere.js'
import ListOrder from './cases/ListOrder.jsx'
import BookingQueue from './cases/BookingQueue.jsx'
import CaseSearch, { SearchButton } from './cases/CaseSearch.jsx'
import UsageView from './cases/UsageView.jsx'
import { saveScanKind } from './scan/ScanKind.jsx'
import ListPlace from './cases/ListPlace.jsx'
import TeamLeaderStrip from './cases/TeamLeaderStrip.jsx'
import { weekOf, withinWeek } from '../clinicalPlan/teamLeader.js'
import { describeListPlace } from '../clinicalPlan/listPlace.js'
import { isOrthopaedic } from '../clinicalPlan/colours.js'
import { suggestSupply } from '../clinicalPlan/inventory.js'
import { stagesOf } from '../clinicalPlan/stages.js'
import { preferencesFor } from '../clinicalPlan/preferences.js'
import { GuideView } from './TheatreGuides.jsx'
import { NOT_REQUIRED_LABEL } from '../clinicalPlan/attendance.js'
import TaskSheet from './cases/TaskSheet.jsx'
import { InSituProvider, InSituFlag, useInSitu, inSituTag } from './cases/InSitu.jsx'
import { withCarried } from '../clinicalPlan/tasks.js'

// ─── The week ─────────────────────────────────────────────────────────────────
// One view of the bookings calendar, replacing the two that overlapped.
//
// There used to be a Calendar and a Case plan, built at different times for
// different reasons, and by the end most of both screens was the same thing
// twice. The Calendar navigated well and showed everything the calendar holds;
// the Case plan read a case properly — operation, system, supply, kit — and knew
// about the week as a whole. Neither was complete on its own, and keeping both
// meant every improvement had to be made in two places or the two would drift,
// which is exactly how the calendar view ended up not refreshing for a month
// while the plan did.
//
// So: the plan's reading of a case, the calendar's day-by-day navigation, and
// the booking notes that neither of them used to show.

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday',
  'Saturday', 'Sunday']

/** 5 → 5th, 22 → 22nd. The way the date is said out loud. */

// The In situ? chip carries its own white ground, so its red reads on any
// surgeon's colour (Brent, 9 Nov 2026).
const IN_SITU_CHIP = { color: colour.danger, background: colour.surface }

// "RHH kit? Ask" (Brent, 10 Dec 2026): a Calvary case put on RHH's trauma kit
// before the portal knew to ask, or waiting for the answer. Edit booking asks
// the question. Only for a day not yet gone.
const RHH_ASK_CHIP = { color: colour.warning, background: colour.warningSoft, border: `1.5px solid ${colour.warningLine}` }
function rhhKitAskFor(surgicalCase, date) {
  const list = surgicalCase?.rhhKitAsk
  if (!list?.length || surgicalCase.cancelled) return null
  if (date && date < todayStr()) return null
  return list
}

// What is in situ stays on the booking's tag, not as a box at the top of the
// day (Brent, 17 Nov 2026: "too much going on at the top … leave it in the
// booking until we can set up the Dropbox search"). The flag still travels in
// the plan, so the tag can be looked up.
const shownFlags = flags => (flags || []).filter(f => f.kind !== 'inSitu')
// Brent, 27 Nov 2026: "Put the Ben late start and Ben on call into the teams
// page somewhere easily accessible" — notes about people's hours and on-call
// sit in the Team sheet, not above the day's cases.
const TEAM_NOTE_KINDS = new Set(['recurringStaffing', 'onCall'])
export const teamNotes = flags => shownFlags(flags).filter(f => TEAM_NOTE_KINDS.has(f.kind))
const caseFlags = (flags, hideTeamNotes) => shownFlags(flags).filter(f => !hideTeamNotes || !TEAM_NOTE_KINDS.has(f.kind))

/** The case card's in-situ tag, from the looked-up answer (cases/InSitu.jsx). */
function InSituTagText({ id }) {
  const { answers } = useInSitu()
  return <span data-in-situ-tag>{inSituTag(answers[id])}</span>
}

function ordinal(n) {
  const teen = n % 100
  if (teen >= 11 && teen <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

const dayNum = day => parseDateStr(day).day
const monthOf = day => MONTHS[parseDateStr(day).month - 1]
const shiftDay = (day, by) => toDateStr(addCivilDays(parseDateStr(day), by))

/** The tone a non-case item is drawn in. */
// The small header controls. One definition, so they cannot drift apart.
// 44px, which is Apple's minimum tap target and not a round number chosen for
// looks. These were 2px of padding around a 19px glyph — about 23 by 22 — and
// reported as "the arrows to cycle through the weeks are very small". They are
// also the most-used control on the screen.
const TAP = 44

// The band's controls, raised a hair off the navy: a hairline of light on the
// top edge and a soft shadow under — solid, never see-through (Brent, 6 Nov
// 2026: "overhaul it to make it look slick").
const RAISED = 'inset 0 1px 0 rgba(255,255,255,0.10), 0 2px 6px rgba(0,0,0,0.28)'

const arrowStyle = {
  width: TAP,
  height: TAP,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: radius.pill,
  border: 'none',
  background: colour.navySoft,
  boxShadow: RAISED,
  color: 'white',
  // Glyphs, but the type scale is closed and a closed scale with exceptions in
  // it is not closed.
  ...text('title'),
  lineHeight: 1,
  cursor: 'pointer',
  padding: 0
}

/**
 * Day or week, as a segmented control rather than a button that changes its own
 * label.
 *
 * The old one read "Day" when you were in week view and "Week" when you were in
 * day view — it named the destination, not the state — so there was no way to
 * tell which you were looking at without reading the list below. Two segments
 * with one lit says where you are and where you can go at the same time, and
 * costs no more room beside the title.
 */
const SPAN_LABELS = { day: 'Day', week: 'Week', lists: 'Lists' }

function SpanToggle({ span, onChange, options = ['day', 'week', 'lists'] }) {
  return (
    <div role="tablist" aria-label="How much of the week to show"
      style={{
        display: 'flex', flexShrink: 0, padding: 3, gap: 2,
        background: colour.navyDeep, borderRadius: radius.pill
      }}>
      {options.map(id => {
        const on = span === id
        return (
          <button key={id} role="tab" aria-selected={on}
            onClick={() => onChange(id)}
            style={{
              // Short of 44 because it sits beside the title rather than in the
              // run of controls, and making it that tall would push the week
              // itself further down the screen than the toggle is worth.
              minWidth: 46, height: 34, border: 'none', borderRadius: radius.pill,
              background: on ? 'white' : 'transparent',
              color: on ? colour.navy : 'rgba(255,255,255,0.82)',
              ...text('bodyStrong'), cursor: 'pointer'
            }}>
            {SPAN_LABELS[id]}
          </button>
        )
      })}
    </div>
  )
}

const KIND_TONE = {
  leave: { bg: colour.warningSoft, ink: colour.warning },
  hours: { bg: colour.accentSoft, ink: colour.accentDeep },
  meeting: { bg: colour.lineSoft, ink: colour.inkMuted },
  reminder: { bg: colour.dangerSoft, ink: colour.danger },
  other: { bg: colour.lineSoft, ink: colour.inkFaint }
}

/**
 * Every system on a case, each with where its kit is coming from.
 *
 * "Pt Bannister for KT Medical doesn't say whether it was consignment or loan.
 * Those labels must be on every booking in every entry in the app."
 *
 * They were missing wherever nobody had typed them, which is most bookings —
 * the field is free text and "Kit: KT Lonestar" is a perfectly natural thing
 * to write. An absent label reads exactly like a decision nobody has made, so
 * the two cases that needed chasing looked identical to the dozen that did
 * not.
 *
 * So where it is not recorded the app works it out, from the inventory it
 * already holds: Lonestar and Dakota are consigned at RHH, Mariner at Calvary
 * is a distributor set, Athlet at Calvary is a tray we move ourselves.
 *
 * A worked-out answer is marked with a question mark and drawn quietly. It is
 * a reading of stock that was dictated once and goes stale — a set gets
 * consigned, a floating kit is reassigned — and a guess dressed as an answer
 * is how a wrong one survives to the morning of the case.
 *
 * Nothing at all for a case we are not attending: there is no kit to bring,
 * and a supply prompt on one is noise standing next to the cases that need it.
 */
/**
 * A job on a day, with a tap to say it is done.
 *
 * "These reminders are important and need to be really easy to add to the day
 * so everyone can see them."
 *
 * Tomato, because colours.js already calls that one "General alerts" and no
 * surgeon owns it — a task in a surgeon's colour reads as that surgeon having
 * a case. Loud on purpose: the whole problem is that these get forgotten.
 *
 * A finished task is no longer drawn here (see openTasks); the record of who
 * did it stays on the calendar event and in the task sheet.
 */
/**
 * Only what is still to do (Brent, 6 Nov 2026: "if they're done they're done
 * and gone, they're just taking up valuable space on the page"). A ticked task
 * stays in Google and on the Projects page; the Cases page is for the day ahead.
 */
export const openTasks = tasks => (tasks || []).filter(t => t.suggested || !t.done)
export const undoneDue = due => (due || []).filter(t => t.status !== 'done')

/**
 * Only kit on the Cases page (Brent, 17 Nov 2026: "only show things that are
 * related to kit movements in that space. Things that are projects should stay
 * in the My To Do list"): a move, a tray to get back, a restock, the portal's
 * own dispatch suggestions, and any other task that names a kit. Project items
 * are not drawn here at all.
 */
//
// A "Something else" job keeps its words in `thing`, so naming a kit used to be
// enough to show it — Ben's "Look at new drill guide and reengineering the fixed
// drill" sat on everyone's Cases page as an overdue job (Brent, 25 Nov 2026:
// "an ongoing project … does not need to be visible to everyone"). One of those
// shows only when it moves something.
const MOVES_SOMETHING = /\b(?:move|moving|transfer|send|sending|take|drop(?:\s+off)?|pick\s+up|collect|courier|deliver|bring|return|get(?:\s+\w+){1,4}\s+back)\b/i
export const isKitTask = t => Boolean(t && (t.suggested || ['move', 'return', 'restock'].includes(t.kind)
  || (t.kind !== 'other' && t.thing)
  || (t.kind === 'other' && MOVES_SOMETHING.test(`${t.thing || ''} ${t.what || ''}`))))
export const kitJobs = tasks => openTasks(tasks).filter(isKitTask)

/** "Mon 3 Nov", for a job carried over from that day. */
function carriedDay(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return 'earlier'
  return `${weekdayName(date).slice(0, 3)} ${dayNum(date)} ${monthOf(date).slice(0, 3)}`
}

function TaskRow({ task, onDone, compact }) {
  const done = Boolean(task.done)
  // Worked out from the bookings, not yet a task anyone has added (dispatch.js):
  // dashed, and a tap opens Add a task with it filled in.
  if (task.suggested) {
    return (
      <button type="button" onClick={() => onDone?.(task)} data-suggested="true"
        aria-label={`${task.what} — for ${task.forCase}. Add it as a task`}
        style={{
          display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
          padding: compact ? '4px 7px' : `6px ${space.sm}px`, marginBottom: 4,
          borderRadius: radius.control, background: colour.warningSoft,
          border: `1.5px dashed ${colour.warningLine}`,
          ...text('micro'), textTransform: 'none', letterSpacing: 0, lineHeight: 1.35,
          color: colour.ink, fontWeight: 600
        }}>
        <span aria-hidden="true" style={{ marginRight: 6 }}>⇢</span>
        {task.what}
        <span style={{ fontWeight: 400, color: colour.inkMuted }}> · for {task.forCase} · tap to add</span>
      </button>
    )
  }
  return (
    <button type="button"
      onClick={() => onDone?.(task, !done)}
      aria-pressed={done}
      aria-label={`${task.what}${done ? ' — done' : ''} — open`}
      style={{
        display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
        padding: compact ? '4px 7px' : `6px ${space.sm}px`, marginBottom: 4,
        borderRadius: radius.control,
        background: done ? colour.surface : 'rgba(213,0,0,0.10)',
        border: `1px solid ${done ? colour.line : 'rgba(213,0,0,0.38)'}`,
        ...text('micro'), textTransform: 'none', letterSpacing: 0, lineHeight: 1.35,
        color: done ? colour.inkFaint : colour.ink,
        fontWeight: done ? 400 : 600,
        ...(done ? { textDecoration: 'line-through' } : {})
      }}>
      <span aria-hidden="true" style={{ marginRight: 6 }}>{done ? '✓' : '☐'}</span>
      {task.what}
      {task.who && !done && (
        <span style={{ fontWeight: 400, color: colour.inkMuted }}> · {task.who}</span>
      )}
      {/* Carried over from an earlier day and still not done. */}
      {task.carried && !done && (
        <span data-carried style={{ fontWeight: 700, color: colour.danger }}> · overdue, was {carriedDay(task.date)}</span>
      )}
      {done && task.doneBy && (
        <span style={{ fontWeight: 400 }}> · {task.doneBy}</span>
      )}
    </button>
  )
}

/**
 * A project task that falls due on this day.
 *
 * "Anything due today appears on the Cases day view alongside the bookings, so
 * the portal is one place you look each morning."
 *
 * Deliberately not the same row as a kit task. Those are jobs attached to the
 * day itself — move a tray, restock — and they are drawn in red because they
 * have to happen before the list starts. This is somebody's to-do item that
 * happens to fall today, which is a quieter thing: it should be visible on the
 * morning view and must not shout over a tray that has to be at Calvary by
 * eight.
 */
function DueRow({ task, today, onDone, compact }) {
  const done = task.status === 'done'
  const late = !done && task.due_date && today && task.due_date < today
  return (
    <button type="button"
      onClick={() => onDone?.(task)}
      aria-label={`${task.task}${done ? ' — done' : ''} — open`}
      style={{
        display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
        padding: compact ? '4px 7px' : `6px ${space.sm}px`, marginBottom: 4,
        borderRadius: radius.control, background: colour.surface,
        border: `1px solid ${late ? colour.dangerLine : colour.line}`,
        ...text('micro'), textTransform: 'none', letterSpacing: 0, lineHeight: 1.35,
        color: done ? colour.inkFaint : colour.ink, fontWeight: done ? 400 : 600,
        ...(done ? { textDecoration: 'line-through' } : {})
      }}>
      <span aria-hidden="true" style={{ marginRight: 6 }}>{done ? '✓' : '☐'}</span>
      {task.task}
      <span style={{ fontWeight: 400, color: colour.inkMuted }}>
        {done && task.doneBy ? ` · ${task.doneBy}`
          : task.assignee && task.assignee !== 'Unassigned' ? ` · ${task.assignee}` : ''}
        {late ? ' · overdue' : ''}
      </span>
    </button>
  )
}

/**
 * The navigation platform, written rather than badged.
 *
 * "Remove the AIRO badge from all AIRO bookings — just have AIRO listed in the
 * notes for all pedicle screw cases, PLIF, TLIF, PSF, C1/2 fixations, Reform
 * lateral mass cases, max fax post-op spins, etc (all the previous rules)."
 *
 * The rules are unchanged and two were added — C1/2 and the max fax spins were
 * never detected at all. What changed is how the answer is shown.
 *
 * A badge is for something exceptional, and a badge that appears on most of a
 * week stops being read. AIRO is on every pedicle screw case we do, which is
 * most of the spine list, so the pill was decorating the ordinary. As a line of
 * notes it sits with the other things somebody needs to know about the case and
 * takes no more room than it is worth.
 *
 * Still derived, never stored: the app works it out from the operation every
 * time, so a booking whose procedure is corrected gets the right answer without
 * anybody editing a second field.
 */
function NavigationNote({ surgicalCase, ink, compact }) {
  if (!surgicalCase?.navigation) return null
  return (
    <span style={{
      ...text(compact ? 'micro' : 'caption'), display: 'block',
      textTransform: 'none', letterSpacing: 0, lineHeight: 1.35,
      marginTop: 2, color: ink.muted, fontWeight: 600
    }}>{surgicalCase.navigationNotUsed
      ? <span data-nav-not-used><s>{surgicalCase.navigation}</s> · not used</span>
      : surgicalCase.navigation}</span>
  )
}

/**
 * What goes where the surname goes.
 *
 * "There was a booking for Monday that was entered without a patient name as
 * it wasn't yet confirmed. The portal missed it."
 *
 * It now reaches the week with no name on it, and a card with a blank at the
 * front reads as one that failed to load. This says what is actually true:
 * the slot is booked and the name has not come through yet. The kit, the
 * surgeon and the hospital are all there, which is the part that has to be
 * organised before Monday.
 */
function patientLabel(surgicalCase) {
  // The first name rides along only when the surname repeats that week
  // (Brent, 21 Dec 2026) — "Example, Sam", as the tracker.
  if (surgicalCase?.patient && surgicalCase.firstName) return `${surgicalCase.patient}, ${surgicalCase.firstName}`
  return surgicalCase?.patient || (surgicalCase?.awaitingName ? 'Name to come' : '')
}

/**
 * A staged case, one row a stage (Brent, 27 Nov 2026: Power — Stage 1 a Life
 * Healthcare ALIF we are not needed for, Stage 2 ours). The stage that is not
 * ours is greyed and says whose it is; ours is in the card's own ink. Same
 * rows on the phone card and the week column.
 */
export function Stages({ stages, ink, compact = false }) {
  return (
    <span data-case-stages style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {stages.map(s => (
        <span key={s.n} data-stage={s.n} data-stage-ours={s.ours ? 'yes' : 'no'} style={{
          ...text(compact ? 'micro' : 'body'), display: 'flex', gap: 6, alignItems: 'baseline',
          textTransform: 'none', letterSpacing: 0, lineHeight: 1.35,
          color: s.ours ? ink.ink : ink.muted,
          fontWeight: s.ours ? 600 : 400
        }}>
          <span style={{
            ...text('micro'), fontWeight: 700, flex: 'none', padding: '0 5px', borderRadius: 4,
            border: `1px solid ${s.ours ? ink.ink : ink.muted}`, opacity: s.ours ? 1 : 0.8
          }}>Stage {s.n}</span>
          <span style={{ minWidth: 0, wordBreak: 'break-word' }}>
            {s.text}
            {!s.ours && <span style={{ fontStyle: 'italic' }}>{' — '}{s.by ? `${s.by}, ` : ''}not us</span>}
          </span>
        </span>
      ))}
    </span>
  )
}

export function suppliesFor(surgicalCase) {
  if (!surgicalCase || surgicalCase.cancelled || surgicalCase.notRequired) return null
  // "No usage" tapped on the booking (Brent, 1 Dec 2026): the card says so in
  // place of the systems that were booked but not used.
  // AIRO still beside it when it was used (Brent, 1 Dec 2026: "clear that there
  // were no implants, but also that AIRO was used").
  if (surgicalCase.noImplantsUsed) {
    const nav = surgicalCase.navigation && !surgicalCase.navigationNotUsed
      ? [{ system: /airo/i.test(surgicalCase.navigation) ? 'AIRO' : surgicalCase.navigation, navigation: true }] : []
    return [{ system: 'No implants used', navigation: true, noImplants: true }, ...nav]
  }
  // Navigation is not something anybody supplies. The badge says AIRO; a line
  // underneath reading "AIRO (Distributor Loan?)" says a tray is being chased
  // that nobody has ever ordered.
  // Except Calvary's Varioguide 2.0 (Brent, 23 Nov 2026: "should be listed
  // like a system"): it is the kit for a needle biopsy there, so it gets a
  // chip — no supply, it is consigned — even when the booking was typed before
  // the kit line was filled in.
  // RHH's is Varioguide 1.0 (Brent, 23 Nov 2026).
  const vario = e => /vario\s*guide/i.test(String(e?.system || ''))
  const kitLine = (surgicalCase.supplies || []).map(e => e?.system || '').join(' / ')
  const named = varioguideFor({ hospital: surgicalCase.hospital, procedure: surgicalCase.operation || '', kit: kitLine })
  // The pedicle screw system first (Brent, 18 Dec 2026).
  const entries = screwSystemsFirst(surgicalCase.supplies || [])
    .filter(e => e?.system && (vario(e) || (!e.navigation && !isNotAKit(e.system))))
    .map(e => (vario(e) ? { ...e, system: named || e.system, navigation: true } : e))
  if (!entries.some(vario) && named) entries.push({ system: named, navigation: true })
  if (!entries.length) return null

  return entries.map(entry => {
    if (entry.supply || entry.navigation) return { ...entry, inferred: false }
    // The day-aware guess when the week worked one out: the second Dakota at
    // Calvary is the office's loan kit, not a second consignment set.
    const guess = entry.suggested || suggestSupply(entry.system, surgicalCase.hospital)
    return { ...entry, supply: guess, inferred: Boolean(guess) }
  })
}

/**
 * A case, in full.
 *
 * Everything the booking says, in one place: who, what, with which system, how
 * it is supplied, what extra kit, and whatever the team wrote in the notes.
 */
// ── Memoised ──
//
// Same reason as the values inside it: a card whose booking has not changed
// should not be drawn again. Every one of these redrew whenever anything on
// the screen moved — a sheet opening, a notice appearing — and each redraw
// re-parsed the kit line. The callbacks below are all useCallback or
// setState, so this actually holds.
/** Up and down arrows: where a case is on the list. */
function ListOrderIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4" />
    </svg>
  )
}

const iconButton = ink => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
  minWidth: 40, minHeight: 34, padding: '0 8px', cursor: 'pointer',
  border: 'none', borderRadius: radius.pill, background: 'none', color: ink.ink
})

const weekAction = ink => ({
  flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 3,
  minHeight: 28, padding: '2px 4px', cursor: 'pointer', border: 'none', background: 'none',
  ...text('micro'), textTransform: 'none', color: ink.faint
})

/**
 * Copies the whole case — hospital and day included, which the card itself
 * leaves out — as the same text the booking's summary gives. "The smaller view
 * in the weekly/daily overview section does not contain all the details (ie
 * hospital/date of procedure) so text cannot be copied from there either."
 * — Toni, 4 Nov 2026.
 */
function CopyCase({ surgicalCase, date, ink, style, label = 'Copy details', iconOnly = false }) {
  const [done, setDone] = useState('')
  useEffect(() => {
    if (!done) return undefined
    const t = setTimeout(() => setDone(''), 2000)
    return () => clearTimeout(t)
  }, [done])
  return (
    <button type="button" aria-label={`Copy the details of ${surgicalCase.patient || surgicalCase.surgeon || 'this case'}`}
      onClick={async () => setDone((await copyText(caseSummaryText({ ...surgicalCase, date }))) ? 'Copied' : 'Could not copy')}
      style={style}>
      <IconCopy size={iconOnly ? 18 : 14} colour={ink.ink} />{iconOnly ? (done ? ` ${done}` : '') : ` ${done || label}`}
    </button>
  )
}

// The case card's finish (Brent, 6 Nov 2026). The sheen is white light over
// the surgeon's colour, never a second colour, so the colour still means whose.
const CARD_RADIUS = 14
const CARD_SHEEN = 'linear-gradient(155deg, rgba(255,255,255,0.24) 0%, rgba(255,255,255,0.06) 38%, rgba(0,0,0,0) 60%, rgba(0,0,0,0.05) 100%)'
const CARD_SHADOW = '0 1px 2px rgba(4,39,70,0.10), 0 6px 18px rgba(4,39,70,0.12)'
/** A chip on the card: lighter than the fill on a dark ink, a veil of the ink on a white one. */
/** "Consignment" is the long word on most cards; the rest are short already. */
const cardSupply = supply => String(supply || '').replace(/\bConsignment\b/i, 'Cons')
/** "1st on the list · morning" → "1st · morning" on the card; the sheet says it in full. */
const shortPlace = headline => String(headline || '').replace(/ on the list\b/, '')
const chipOn = ink => ink.ink === '#ffffff' ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.42)'

const CaseCard = React.memo(function CaseCard({ surgicalCase, date, onOpen, busy, onSetPlace }) {
  const off = Boolean(surgicalCase.cancelled)
  // Told about, not attending. Drawn back like a cancelled case rather than
  // struck through — it is still going ahead, just without us.
  const spare = Boolean(surgicalCase.notRequired) && !off
  // Solid, with the writing on top — the same treatment as the week column.
  //
  // This card kept the pale wash when the week went solid, on the reasoning
  // that it carries more text. That was a judgement nobody asked for and it
  // left the phone with the bug the week had just lost: Sage and Basil are 20
  // apart at full strength and about 6 once paled, so Thani and Gupta still
  // looked alike here.
  //
  // The two views are one thing seen at two sizes. They differ in how much
  // fits, not in what a colour means — see the parity test in wash.test.js,
  // which fails if one is changed without the other.
  const fill = off ? colour.surface : accentForCase(surgicalCase)
  const ink = off
    ? { ink: colour.inkFaint, muted: colour.inkFaint, faint: colour.inkFainter, line: colour.line }
    : inkOn(fill)
  const place = describeListPlace(surgicalCase.listPlace)

  // ── Worked out once per card ──
  //
  // "It's really laggy at the moment."
  //
  // Each of these reads the booking text with a pattern — the kit line is
  // parsed, the operation is scanned for ACDF and its cousins, the surgeon's
  // preferences are looked up — and each was called twice in the body of this
  // card: once to decide whether to draw the line, once to draw it. Across a
  // week of cases that is several hundred parses on every keystroke, scroll
  // and poll, for an answer that cannot change unless the booking does.
  const label = useMemo(() => patientLabel(surgicalCase), [surgicalCase])
  const supplies = useMemo(() => suppliesFor(surgicalCase), [surgicalCase])
  const stages = useMemo(() => stagesOf(surgicalCase), [surgicalCase])
  const question = useMemo(() => implantQuestion(surgicalCase), [surgicalCase])

  return (
    <div data-case-card data-case-id={surgicalCase.id}
      style={{
        display: 'flex', width: '100%', gap: 0, padding: 0, alignItems: 'stretch',
        backgroundColor: fill, border: `1px solid ${off ? colour.line : 'transparent'}`,
        // A face lift (Brent, 6 Nov 2026: "a bit basic … make it look nice
        // and slick"): the surgeon's colour still fills the card — that is
        // what it means — under a soft sheen from the top left and a shadow
        // that lifts it off the page.
        backgroundImage: off ? 'none' : CARD_SHEEN,
        boxShadow: off ? 'none' : CARD_SHADOW,
        borderRadius: CARD_RADIUS, marginBottom: 6, overflow: 'hidden',
        opacity: busy ? 0.55 : spare ? 0.72 : 1, transition: 'opacity 120ms'
      }}>


      {/* The case, and the one control that is not the case. They are siblings
          rather than nested: a button inside a button is invalid, and a browser
          is entitled not to deliver the tap to the inner one — which is exactly
          what happened. The chip did nothing on a phone while doing the right
          thing in the tests, because jsdom dispatches straight to the element
          and a real browser hit-tests first. */}
      <span style={{
        flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column',
        // Compact (Brent, 9 Nov 2026: "still pretty busy … could the tiles be
        // any smaller?" — approved from a before/after mock-up).
        alignItems: 'flex-start', padding: `7px ${space.md}px 2px`
      }}>
      <button type="button" onClick={() => onOpen?.(surgicalCase)}
        style={{
          padding: 0, width: '100%', minWidth: 0,
          textAlign: 'left', background: 'none', border: 'none', font: 'inherit',
          cursor: onOpen ? 'pointer' : 'default'
        }}>
        {/* The patient leads, large; the surgeon is a tag beside it. */}
        <span style={{ display: 'flex', alignItems: 'center', gap: space.sm, width: '100%' }}>
          <span style={{
            ...text('heading'), color: ink.ink, flex: 1, minWidth: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            ...(off ? { textDecoration: 'line-through' } : {})
          }}>
            {label}
          </span>
          {surgicalCase.surgeon && (
            <span style={{
              ...text('micro'), letterSpacing: '0.6px', textTransform: 'uppercase', flexShrink: 0,
              padding: '3px 9px', borderRadius: radius.pill,
              background: chipOn(ink), color: ink.ink,
              ...(off ? { textDecoration: 'line-through' } : {})
            }}>{surgicalCase.surgeon}</span>
          )}
        </span>

        {(off || spare || surgicalCase.navigation || surgicalCase.selfFunding
          || isOrthopaedic(surgicalCase.surgeon)) && (
          <span style={{ display: 'flex', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
            {off && (
              <span style={{
                padding: '1px 7px', borderRadius: radius.pill,
                border: `1px solid ${ink.line}`, color: ink.faint,
                ...text('micro'), textTransform: 'uppercase'
              }}>Cancelled</span>
            )}
            {/* First, and the only strong colour on the card when it applies.
                One of these used to read as an ordinary case with a BRAINLAB
                badge — which everywhere else means we are there with
                navigation — and the fact that nobody needs to go was a line of
                grey text under the kit. The most important thing on the card
                was the quietest thing on it. */}
            {spare && (
              <span style={{
                padding: '1px 7px', borderRadius: radius.pill,
                background: ink.line, color: ink.ink,
                ...text('micro'), textTransform: 'uppercase'
              }}>{NOT_REQUIRED_LABEL}</span>
            )}
            {/* Written at the front of the title, where it used to be swallowed
                into whatever parsed next — the card showed "FUNDING" sitting in
                front of the surname. It is a badge now, said in full. */}
            {surgicalCase.selfFunding && !off && (
              <span style={{
                padding: '1px 7px', borderRadius: radius.pill,
                background: ink.line, color: ink.ink,
                border: `1px solid ${ink.line}`,
                ...text('micro'), textTransform: 'uppercase'
              }} data-self-funding>{surgicalCase.selfFundingQuote ? `Self funding · ${surgicalCase.selfFundingQuote}` : 'Self funding'}</span>
            )}
            {/* Navigation has its own marker rather than the bar's colour. It
                used to take the bar, which meant an Ibbett case using the AIRO
                scanner was not drawn as an Ibbett case at all — two facts
                fighting over one colour, and the surgeon losing. Both are
                readable at once now. */}
            {/* A different service, said in a word as well as in a colour.
                The week is read by somebody carrying spine trays, and an
                orthopaedic case is different kit, a different theatre and a
                different set of people. */}
            {isOrthopaedic(surgicalCase.surgeon) && !off && (
              <span style={{
                ...text('micro'), textTransform: 'uppercase', letterSpacing: '0.4px',
                borderRadius: radius.pill, padding: '1px 7px', fontWeight: 700,
                background: ink.line,
                color: ink.ink
              }}>Orthopaedic</span>
            )}


          </span>
        )}

        {/* The operation leads: "C5/6 ACDF" says more about a case than the
            implant system does. */}
        {stages ? <Stages stages={stages} ink={ink} /> : surgicalCase.operation && (
          <span style={{
            ...text('body'), fontWeight: 600, color: ink.ink, lineHeight: 1.4,
            // One line. It is the thing that tells two of a surgeon's cases
            // apart at a glance, and the glance is all this tile is for —
            // the whole of it is a tap away inside the booking.
            display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical',
            overflow: 'hidden', wordBreak: 'break-word'
          }}>
            {surgicalCase.operation}
          </span>
        )}

        {/* Each system, and where its kit is coming from.
            
            On every booking, including the ones nobody has labelled — those
            carry a worked-out answer with a question mark after it. One line
            per system, because a case is often two systems with different
            answers and one line for both said the wrong thing about one. */}
        {supplies && (
          <span style={{ ...text('caption'), display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, color: ink.muted }}>
            {supplies.map(entry => (
              <span key={entry.system} style={{
                display: 'inline-block',
                padding: '1px 8px', borderRadius: 7, background: chipOn(ink)
              }}>
                {/* "The name of the system should be what is in bold, rather
                    than the Loan/Consignment word." The system is what somebody
                    is looking for when they scan a card — where it comes from
                    is the next question, not the first. */}
                <span style={{ fontWeight: 700, color: ink.ink }}>{entry.system}</span>
                {entry.navigation ? null : entry.supply ? (
                  <span style={{
                    fontWeight: 400,
                    color: entry.inferred ? ink.faint : ink.muted
                  }}>
                    {' · '}{cardSupply(entry.supply)}{entry.inferred ? '?' : ''}
                  </span>
                ) : null}
                {!entry.navigation && entry.loanImplants ? (
                  <span data-loan-implants style={{ fontWeight: 700, color: ink.ink }}> + loan implants</span>
                ) : null}
                {entry.navigation || entry.supply ? null : entry.loanImplants ? null : (
                  <span style={{ color: ink.ink, fontWeight: 700 }}> (supply?)</span>
                )}
                {entry.note && <span style={{ color: ink.muted }}> ({entry.note})</span>}
              </span>
            ))}
          </span>
        )}

        {/* The operation says implants are going in and the booking names no
            kit. Asked, never filled in: a wrong answer written in as fact is
            a tray from Melbourne that nobody can use, found in the theatre. */}
        {question && (
          <span style={{
            ...text('caption'), display: 'block',
            color: ink.ink, fontWeight: 700
          }}>
            {question.asked}
          </span>
        )}

        {surgicalCase.kit && (
          <span style={{ ...text('caption'), display: 'block', color: ink.muted }}>
            Kit: {surgicalCase.kit}
          </span>
        )}

        {/* On a panel of its own rather than in the card's own ink.
        
        It was the same colour as everything else at 82% strength, which
        on a mid-green is barely there — reported as hardly showing up on
        the green surgeon bookings. A panel of the ink at low opacity
        lifts the name off whatever colour is behind it, and works the
        same on Banana as on Grape because it is made from the ink that
        was already chosen to be readable on that fill.
        
        It also separates the rep from the kit above it at a glance,
        which is the other thing the line is for. */}
        {/* Where we are on the hospital's list. After the kit, because the kit
            is what has to be found and this is what decides when: "the order
            of the information should be patient/surgeon, then the operation
            description, then the system and loan/consignment, then the
            information about where it is on the list". */}
        {/* Who is ahead of us is not on the card (Brent, 23 Nov 2026: "This
            extra info re: list doesn't need to appear here. It is fine to just
            be in the list tab") — the place pill on the footer row and the ⇅
            list view carry it. */}

        {surgicalCase.unread && (
          <span style={{ ...text('caption'), display: 'block', color: ink.muted }}>
            {surgicalCase.unread}
          </span>
        )}

        {/* What the team wrote that no field has a name for. This is the part
            neither old screen showed, and it is often the reason a case moved. */}
        {/* ── What the tile deliberately leaves out ──
            
            "It might be better to have slightly less information on view when
            you look at it in the portal view (a bit like the Google Calendar
            view) but still be able to go into each booking and get the extra
            info... the goal is to be able to see the blocks of bookings on
            the phone view more easily."
            
            Gone from here and kept inside the booking: the navigation
            platform, which reads AIRO on every pedicle screw case and so said
            the same thing on most of a week; the free notes, which are the
            longest thing on a card and the least often why you are looking;
            and the preference card, which is a thing you open rather than a
            thing you read.
            
            What stays is what changes the next thing somebody does: who the
            case is and whose it is, one line of the operation, what is going
            in and where it comes from, where we are on the list, whether it
            is off, whether a kit has been named at all, and who went. The
            desktop column keeps everything — "the desktop view can stay
            consistent because you have a bigger screen". cardParity.test.js
            holds both halves of that. */}

        {/* Last, which is where it belongs: "entered by Brent and the rep who
            attended at the bottom once that's added". Who was in the theatre is
            read after the day has been understood, not before it.

            On a panel of the card's own ink, because at 82% of the ink colour
            it was barely there on a mid-green — reported as hardly showing up
            on the green surgeon bookings. The panel lifts the name off whatever
            is behind it and works the same on Banana as on Grape, being made
            from the ink already chosen to be readable on that fill. */}
      </button>

        {/* The card shows the case; its two actions are a row of icons at the
            foot (Brent, 4 Nov 2026: "It's pretty busy"). The list order, once
            set, still reads as words beside its icon. */}
        {/* One footer row: who went (or is planned) on the left, the card's
            two actions on the right. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 3, width: '100%' }}>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {/* The list place, ETBS and In situ?, on the footer row rather than a
              row of their own (compact card, Brent 9 Nov 2026). */}
          {place?.headline && !off && <span style={{
            ...text('caption'), fontWeight: 700, color: ink.ink,
            display: 'inline-flex', alignItems: 'center',
            padding: '0 8px', borderRadius: radius.pill,
            border: `1.5px solid ${ink.ink}`
          }}>{shortPlace(place.headline)}</span>}
          {surgicalCase.etbs && !off && <span data-etbs style={{
            ...text('caption'), fontWeight: 700, color: ink.ink,
            display: 'inline-flex', alignItems: 'center',
            padding: '0 8px', borderRadius: radius.pill,
            border: `1.5px solid ${ink.ink}`
          }}>ETBS</span>}
          {surgicalCase.inSitu && !off && <span data-in-situ style={{
            ...text('caption'), fontWeight: 700, ...IN_SITU_CHIP,
            display: 'inline-flex', alignItems: 'center',
            padding: '0 8px', borderRadius: radius.pill,
            border: `1.5px solid ${IN_SITU_CHIP.color}`
          }}><InSituTagText id={surgicalCase.id} /></span>}
          {rhhKitAskFor(surgicalCase, date) && !off && <span data-rhh-kit-ask
            title={`${rhhKitAskFor(surgicalCase, date).join(' + ')}: a Distributor loan kit, or borrow the RHH kit? Open the booking to answer.`}
            style={{
              ...text('caption'), fontWeight: 700, ...RHH_ASK_CHIP,
              display: 'inline-flex', alignItems: 'center',
              padding: '0 8px', borderRadius: radius.pill
            }}>RHH kit? Ask</span>}
          {surgicalCase.inSituNote && !off && <span data-in-situ-note style={{
            ...text('caption'), fontWeight: 700, ...IN_SITU_CHIP,
            display: 'inline-flex', alignItems: 'center',
            padding: '0 8px', borderRadius: radius.pill,
            border: `1.5px solid ${IN_SITU_CHIP.color}`
          }}>{surgicalCase.inSituNote}</span>}
          {surgicalCase.rep && (
            <span style={{
              ...text('caption'), display: 'inline-block',
              padding: '1px 8px', borderRadius: radius.pill,
              background: chipOn(ink), color: ink.ink, fontWeight: 700
            }}>
              {/* The name in its own element, so it can be read — and found —
                  as a name rather than as part of a sentence. */}
              Rep: <strong style={{ fontWeight: 700 }}>{surgicalCase.rep}</strong>
            </span>
          )}
          {/* Who the team leader allocated, until somebody records who went —
              then "Rep" says it. Outlined, not filled, because it is a plan. */}
          {!surgicalCase.rep && surgicalCase.planned?.length > 0 && (
            <span style={{
              ...text('caption'), display: 'inline-block',
              padding: '0 8px', borderRadius: radius.pill,
              border: `1px solid ${ink.line}`, color: ink.ink
            }}>
              Planned: <strong style={{ fontWeight: 700, }}>{surgicalCase.planned.join(' + ')}</strong>
            </span>
          )}
          </span>
          {onSetPlace && !off && (
            <button type="button"
              aria-label={`Set where ${label} is on the list`}
              onClick={() => onSetPlace(surgicalCase)}
              style={iconButton(ink)}>
              <ListOrderIcon />
            </button>
          )}
          <CopyCase surgicalCase={surgicalCase} date={date} ink={ink} iconOnly style={iconButton(ink)} />
        </div>
      </span>

    </div>
  )
})

/** One arrow. Disabled at the ends, so the list cannot be pushed off itself. */

/** Leave, hours, a meeting, a reminder — quieter than a case, and labelled. */
function ItemRow({ item }) {
  const tone = KIND_TONE[item.kind] || KIND_TONE.other
  // Washed in its own calendar colour, like the cases above it, so leave and
  // kit jobs and on-call read as the same kind of object seen at a glance.
  const hex = item.colourHex
  return (
    <div style={{
      display: 'flex', gap: 0, marginBottom: 6, overflow: 'hidden',
      background: hex ? withAlpha(hex, 0.09) : 'transparent',
      border: `1px solid ${hex ? withAlpha(hex, 0.3) : colour.lineSoft}`,
      borderRadius: radius.control
    }}>
      <span aria-hidden="true"
        style={{ width: 3, background: hex || colour.line, flexShrink: 0 }} />
      <span style={{ padding: `${space.xs}px ${space.sm}px`, flex: 1, minWidth: 0 }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
          <span style={{ ...text('body'), color: colour.ink }}>{item.title || item.text}</span>
          <span style={{
            ...text('micro'), textTransform: 'uppercase', flexShrink: 0,
            background: tone.bg, color: tone.ink,
            borderRadius: radius.pill, padding: '2px 7px'
          }}>{item.kindLabel || 'Other'}</span>
        </span>
        {item.time && (
          <span style={{ ...text('caption'), display: 'block', color: colour.inkFaint }}>{item.time}</span>
        )}
      </span>
    </div>
  )
}

/**
 * Adding a booking, as a row rather than a floating button.
 *
 * It was a circle pinned to the bottom corner, and it got lost: it was
 * positioned against a container that scrolls, so it drifted off with the
 * content. Fixing it to the viewport would have worked and would have left it
 * floating over the last case of a long list, which is the usual complaint with
 * that pattern.
 *
 * A row cannot drift and cannot cover anything. It also knows which day it sits
 * under, so the sheet opens already set to that date — one fewer thing to choose
 * for the booking somebody is most likely making.
 */
/**
 * A booking, a task, the inbox — one row (Brent, 4 Nov 2026: "It's pretty
 * busy"). The booking button still names the day it adds to, for a screen
 * reader and for the test that holds it to that.
 */
/** + Booking: on the day's line in day view, above the week otherwise. */
function AddBooking({ day, onAdd, inline = false, stacked = false }) {
  const when = day ? `${weekdayName(day)} ${dayNum(day)} ${monthOf(day)}` : ''
  // In the desktop week's left gutter, under the team names (option B,
  // 29 Nov 2026): a narrow tile, "+" over "Booking".
  if (stacked) {
    return (
      <button type="button" data-add-booking-gutter onClick={() => onAdd(day)} aria-label={when ? `Add a booking to ${when}` : 'Add a booking'}
        style={{
          width: '100%', minHeight: 64, borderRadius: radius.control, cursor: 'pointer',
          border: `1px solid ${colour.accent}`, background: colour.accentSoft, color: colour.accentDeep,
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
          ...text('caption'), fontWeight: 700, padding: 0
        }}>
        <span aria-hidden="true" style={{ ...text('title'), lineHeight: 1 }}>+</span>
        Booking
      </button>
    )
  }
  return (
    <button type="button" onClick={() => onAdd(day)} aria-label={when ? `Add a booking to ${when}` : 'Add a booking'}
      style={{
        minHeight: inline ? 36 : 44, flexShrink: 0, borderRadius: inline ? radius.pill : radius.control, cursor: 'pointer',
        ...text(inline ? 'caption' : 'bodyStrong'), fontWeight: 700, padding: `0 ${space.md}px`, whiteSpace: 'nowrap',
        border: `1px solid ${colour.accent}`, background: colour.accentSoft, color: colour.accentDeep,
        marginBottom: inline ? 0 : space.md, alignSelf: 'flex-start'
      }}>
      + Booking
    </button>
  )
}

function Heading({ children }) {
  return (
    <div style={{
      ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint,
      margin: `${space.lg}px 0 ${space.sm}px`
    }}>{children}</div>
  )
}

/**
 * A supply, short enough for a 200px column.
 *
 * "Distributor Loan" is three times the width of a week column's worth of
 * patience. The full words stay on the phone card, where there is room for
 * them; here the distinction that has to survive is which of the four it is,
 * and "TM" against "RHH" against "dist" carries that in a quarter of the
 * space — three different people doing three different jobs.
 */
function shortSupply(supply) {
  if (!supply) return null
  if (/^consign/i.test(supply)) return 'cons'
  if (/^tm\b/i.test(supply)) return 'TM loan'
  if (/^rhh/i.test(supply)) return 'RHH loan'
  if (/^distributor/i.test(supply)) return 'dist loan'
  return supply.toLowerCase()
}

/**
 * One case in a week column.
 *
 * Not the full card. A week column is about 200px wide and the phone's card
 * is built for 360 — dropped into one it wrapped to a word a line, and a
 * fortnight of "Re do transphenoidal Rathkes/pituitary abscess with drain"
 * came out as a vertical stack of single words.
 *
 * So: who, what, and the one thing that changes your morning. The rest is a
 * click away in the booking itself.
 *
 * The arrows and the list-order chip are here because the desktop has no day
 * view to send anybody to any more. They are the controls the week is actually
 * worked with, so they have to live on the view that is on the screen.
 */
// ── Memoised ──
//
// Same reason as the values inside it: a card whose booking has not changed
// should not be drawn again. Every one of these redrew whenever anything on
// the screen moved — a sheet opening, a notice appearing — and each redraw
// re-parsed the kit line. The callbacks below are all useCallback or
// setState, so this actually holds.
const WeekCase = React.memo(function WeekCase({ surgicalCase, date, onOpen, onSetPlace, onPreferences, hasPreferences }) {
  const off = Boolean(surgicalCase.cancelled)
  const spare = Boolean(surgicalCase.notRequired) && !off
  const place = describeListPlace(surgicalCase.listPlace)

  // Solid, like a Google Calendar entry, with the writing on top.
  //
  // The week used to pale every colour to about 90% lightness, which is what
  // made Sage and Basil indistinguishable: paling moves every hue towards the
  // same near-white, so two greens 20 apart at full strength ended up about 6
  // apart on the card. Thani and Gupta have a case on the same list most
  // weeks, and telling them apart at a glance is most of what the colour is
  // for.
  //
  // The phone card keeps the pale wash. It carries far more text per card —
  // operation, kit, supply, notes — and a column of solid blocks there reads
  // as a stack of buttons rather than a list of cases.
  const fill = off ? colour.surface : accentForCase(surgicalCase)
  const ink = off
    ? { ink: colour.inkFaint, muted: colour.inkFaint, faint: colour.inkFainter, line: colour.line }
    : inkOn(fill)

  // ── Worked out once per card ──
  //
  // "It's really laggy at the moment."
  //
  // Each of these reads the booking text with a pattern — the kit line is
  // parsed, the operation is scanned for ACDF and its cousins, the surgeon's
  // preferences are looked up — and each was called twice in the body of this
  // card: once to decide whether to draw the line, once to draw it. Across a
  // week of cases that is several hundred parses on every keystroke, scroll
  // and poll, for an answer that cannot change unless the booking does.
  const label = useMemo(() => patientLabel(surgicalCase), [surgicalCase])
  const supplies = useMemo(() => suppliesFor(surgicalCase), [surgicalCase])
  const stages = useMemo(() => stagesOf(surgicalCase), [surgicalCase])
  const question = useMemo(() => implantQuestion(surgicalCase), [surgicalCase])

  return (
    // A div, not a button. The arrows and the chip are buttons in their own
    // right, and a button inside a button is invalid HTML that browsers
    // resolve by dropping one — which is how a control looks perfectly fine
    // and does nothing at all.
    <div data-week-case={surgicalCase.id} data-case-id={surgicalCase.id} style={{
      marginBottom: 4, borderRadius: radius.control, overflow: 'hidden',
      border: `1px solid ${off ? colour.line : 'transparent'}`,
      background: fill,
      opacity: off ? 0.55 : spare ? 0.72 : 1
    }}>
    <div style={{ display: 'flex', gap: 7, alignItems: 'stretch' }}>
      {/* Six, not three. The wash behind it has to stay pale enough to carry
          dark text, and two close accents — Sage against Basil — survive best
          at full strength, so the full-strength part of the card has to be
          wide enough to actually read. */}
      <span aria-hidden="true" style={{
        width: 6, flexShrink: 0,
        background: off ? colour.inkFainter : accentForCase(surgicalCase)
      }} />
      <button type="button" onClick={() => onOpen?.(surgicalCase)}
        style={{
          minWidth: 0, flex: 1, textAlign: 'left', cursor: 'pointer',
          border: 'none', background: 'none', padding: '6px 8px'
        }}>
        <span style={{
          ...text('caption'), fontWeight: 700, display: 'block', color: ink.ink,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          ...(off ? { textDecoration: 'line-through' } : {})
        }}>
          {label}
          <span style={{ color: ink.faint, fontWeight: 400 }}> · </span>
          <span style={{ color: ink.ink }}>
            {surgicalCase.surgeon}
          </span>
        </span>

        {/* Two lines at most. A week is read by scanning down a column, and a
            case that takes nine lines stops the column being scannable. */}
        {stages ? <Stages stages={stages} ink={ink} compact /> : surgicalCase.operation && (
          <span style={{
            ...text('micro'), display: '-webkit-box', WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical', overflow: 'hidden', textTransform: 'none',
            fontWeight: 400, letterSpacing: 0, color: ink.muted, lineHeight: 1.35
          }}>{surgicalCase.operation}</span>
        )}

        {/* What is going in, and where it is coming from.
            
            The column had the patient, the surgeon and the operation and not
            the system — so the one view that shows a whole week at once could
            not answer "what am I packing for Thursday", which is most of why
            somebody opens a week the day before.
            
            Above the rep on purpose: the kit decides what goes in the car,
            and who is taking it is the next question after that. */}
        {!off && supplies?.map(entry => (
          <span key={entry.system} style={{
            ...text('micro'), display: 'block', textTransform: 'none',
            letterSpacing: 0, lineHeight: 1.35, color: ink.ink,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
          }}>
            <strong style={{ fontWeight: 700 }}>{entry.system}</strong>
            {entry.navigation ? null : entry.supply ? (
              <span style={{
                fontWeight: 400, color: entry.inferred ? ink.faint : ink.muted
              }}>
                {' '}{shortSupply(entry.supply)}{entry.inferred ? '?' : ''}
              </span>
            ) : null}
            {!entry.navigation && entry.loanImplants ? (
              <span data-loan-implants style={{ fontWeight: 700 }}> + loan implants</span>
            ) : null}
            {entry.navigation || entry.supply ? null : entry.loanImplants ? null : (
              <span style={{ color: ink.ink, fontWeight: 700 }}> supply?</span>
            )}
            {entry.note && <span style={{ color: ink.muted }}> · {entry.note}</span>}
          </span>
        ))}

        {!off && rhhKitAskFor(surgicalCase, date) && (
          <span data-rhh-kit-ask style={{
            ...text('micro'), display: 'inline-block', textTransform: 'none',
            letterSpacing: 0, lineHeight: 1.35, fontWeight: 700, ...RHH_ASK_CHIP,
            padding: '0 6px', borderRadius: radius.pill, marginTop: 2
          }}>RHH kit? Ask</span>
        )}

        {/* The same question as the phone card. Implants are going in and the
            booking has not said what. */}
        {!off && question && (
          <span style={{
            ...text('micro'), display: 'block', textTransform: 'none',
            letterSpacing: 0, lineHeight: 1.35, color: ink.ink, fontWeight: 700,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
          }}>
            {question.asked}
          </span>
        )}

        {/* Where we are on the hospital's list. Below the kit, as on the phone:
            "patient/surgeon, then the operation description, then the system
            and loan/consignment, then the information about where it is on the
            list". It used to sit second here and fourth there, which is the
            kind of drift the parity rule exists to stop and did not, because
            that rule asked whether both cards carried a thing and never
            whether they carried it in the same order. */}
        {(place?.headline || surgicalCase.etbs || surgicalCase.inSitu || surgicalCase.inSituNote) && (
          <span style={{
            ...text('micro'), display: 'block', textTransform: 'none',
            fontWeight: 700, color: ink.ink
          }}>{[place?.headline, surgicalCase.etbs ? 'ETBS' : ''].filter(Boolean).join(' · ')}
            {surgicalCase.inSitu && <>{place?.headline || surgicalCase.etbs ? ' · ' : ''}<InSituTagText id={surgicalCase.id} /></>}
            {surgicalCase.inSituNote && <span data-in-situ-note>{place?.headline || surgicalCase.etbs || surgicalCase.inSitu ? ' · ' : ''}{surgicalCase.inSituNote}</span>}</span>
        )}

        {!off && <NavigationNote surgicalCase={surgicalCase} ink={ink} compact />}

        {/* Who is on it. The phone card has carried this all along and the
            column did not, so the one view that shows the whole week at once
            was the one that could not answer "who has got Thursday". It goes
            last and in the accent colour, which is where the eye lands after
            the patient and the operation.

            Not clamped and not truncated: a rep's name is one short word, and
            an ellipsis through "Aimee" would save nothing. */}
        {/* The same panel as the phone card. On a 200px column against a
            solid green it was the least readable thing on the card. */}
        {surgicalCase.rep && !off && (
          <span style={{
            ...text('micro'), display: 'inline-flex', alignItems: 'center',
            textTransform: 'none', letterSpacing: 0, marginTop: 2,
            padding: '1px 7px', borderRadius: radius.pill,
            background: ink.line, color: ink.ink, fontWeight: 700
          }}>
            {/* The name in its own element, so it can be read — and found —
                as a name rather than as part of a sentence. */}
            Rep: <strong style={{ fontWeight: 700 }}>{surgicalCase.rep}</strong>
          </span>
        )}

        {(off || spare) && (
          <span style={{
            ...text('micro'), display: 'block', color: ink.faint
          }}>{off ? 'Cancelled' : 'Not needed'}</span>
        )}
      </button>

      {/* Narrow on purpose. The phone card's 40px thumb target would be a
          fifth of a week column, and this one is driven with a mouse. */}
    </div>

      {/* One row of three, not three rows (Brent, 4 Nov 2026). */}
      <div style={{ display: 'flex', alignItems: 'center', borderTop: `1px solid ${ink.line}` }}>
        {onPreferences && !off && hasPreferences?.(surgicalCase) && (
          <button type="button"
            aria-label={`Preferences for ${surgicalCase.surgeon || 'this case'}`}
            onClick={() => onPreferences(surgicalCase)}
            style={weekAction(ink)}>★</button>
        )}
        {onSetPlace && !off && (
          <button type="button"
            aria-label={`Set where ${label} is on the list`}
            onClick={() => onSetPlace(surgicalCase)}
            style={{ ...weekAction(ink), color: place ? ink.ink : ink.faint, fontWeight: place ? 700 : 400 }}>
            {/* The icon only: the place is already written in the card above
                it, and repeating it here wrapped onto three lines in a week
                column (Brent, 29 Nov 2026). */}
            <ListOrderIcon size={14} />
          </button>
        )}
        <CopyCase surgicalCase={surgicalCase} date={date} ink={ink} iconOnly style={weekAction(ink)} />
      </div>
    </div>
  )
})

/**
 * The week as seven columns, for a desktop.
 *
 * A phone can only read a week as a list, so that is what this was everywhere
 * — including on a 27in screen, where the same week became a very long scroll
 * of phone-width cards with most of the glass empty beside them.
 *
 * Side by side, a week reads the way a calendar reads: Thursday being heavy
 * and Tuesday being empty is visible without scrolling, which is most of what
 * somebody opens the week to find out.
 *
 * What is deliberately *not* in a column: the team leader, which is the same
 * answer seven times and is already on the strip above; the "move a case with
 * the arrows" instruction, which appeared once per hospital per day and was
 * the single noisiest thing on the screen; and the reorder arrows themselves,
 * which belong in the day view where there is room to use them.
 */
/**
 * The week's column widths, shared by the team strip and the case columns so
 * the two line up. A weekend day with nothing booked is half width (option B,
 * Brent 29 Nov 2026) — two empty full-width columns were most of the glass.
 * minmax(0, …), not 1fr: without it a long operation name pushes its column
 * wider and the week stops being a grid.
 */
export function weekColumns(days = []) {
  return days.map(day => {
    const weekend = [0, 6].includes(new Date(`${day.date}T00:00:00Z`).getUTCDay())
    const booked = (day.casesByHospital || []).some(g => (g.cases || []).length)
    return `minmax(0, ${weekend && !booked ? '0.5fr' : '1fr'})`
  }).join(' ')
}

function WeekGrid({ plan, today, onOpen, onSetPlace, onPreferences, hasPreferences, onTaskDone, dueFor, onDueDone, leaderChip, onPickDay, teamStrip, gutter }) {
  const columns = weekColumns(plan.days || [])
  return (
    <>
    {/* Who's where for the whole week, once, over the columns — not a row of
        pills in every column (option B, Brent 29 Nov 2026). */}
    {teamStrip && teamStrip(columns)}
    {/* A left gutter as wide as the team strip's names column and padding,
        so each case column sits under its day in the strip; + Booking lives
        in it. */}
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: space.sm, paddingRight: teamStrip ? space.sm + 1 : 0 }}>
    {teamStrip && (
      <div style={{ width: 1 + space.sm + TEAM_LABEL_WIDTH, boxSizing: 'border-box', flexShrink: 0, paddingLeft: space.sm, position: 'sticky', top: space.sm }}>{gutter}</div>
    )}
    <div data-week-grid style={{
      flex: 1, minWidth: 0,
      display: 'grid',
      gridTemplateColumns: columns,
      gap: space.sm,
      alignItems: 'start'
    }}>
      {(plan.days || []).map(day => (
        <WeekColumn key={day.date} day={day} today={today} onOpen={onOpen}
          onSetPlace={onSetPlace} onPreferences={onPreferences} leaderChip={leaderChip} onPickDay={onPickDay}
          hasPreferences={hasPreferences} onTaskDone={onTaskDone}
          due={dueFor(day.date)} onDueDone={onDueDone} />
      ))}
    </div>
    </div>
    </>
  )
}

/**
 * One day of the week grid.
 *
 * Its own component because each column keeps its own running order while the
 * calendar catches up, and a hook cannot be called inside a map.
 */
function WeekColumn({ day, today, onOpen, onSetPlace, onPreferences, hasPreferences, onTaskDone, due, onDueDone, leaderChip, onPickDay, teamFaces }) {
  const isToday = day.date === today
        const weekend = [0, 6].includes(new Date(`${day.date}T00:00:00Z`).getUTCDay())
        const groups = day.casesByHospital || []
        const everythingElse = [...(day.nonSurgeonItems || []), ...(day.otherRollup || [])]
        void everythingElse
        // Every flag the phone shows, in the same order and the same two tones
        // (8 Nov 2026: the desktop showed only the red ones — the two must
        // never differ). Leave, away, training, hours and on call are in the
        // day's who's-where faces and its Team sheet now, as on a phone
        // (Brent, 27 Nov 2026).
        const away = []
        const alerts = caseFlags(day.flags, true)
        const danger = f => ['clinicalAlert', 'kitTask', 'inSitu'].includes(f.kind)

  return (
          // Named so a test can count seven of them. The grid is a grid by its
          // CSS, and jsdom has no layout to ask.
          <div data-week-column={day.date} style={{
            background: weekend ? 'transparent' : colour.surface,
            border: `1px solid ${isToday ? colour.accent : colour.line}`,
            borderRadius: radius.card, overflow: 'hidden'
          }}>
            <div style={{
              padding: '7px 9px',
              borderBottom: `1px solid ${colour.line}`,
              background: isToday ? colour.accentSoft : 'transparent'
            }}>
              {/* The column's date is the day picker on a desktop: the strip
                  that repeated these seven dates above has gone. */}
              <button type="button" onClick={() => onPickDay?.(day.date)}
                aria-label={`${weekdayName(day.date)} ${dayNum(day.date)} ${monthOf(day.date)}`}
                style={{ display: 'block', background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                <span style={{
                  ...text('micro'), display: 'block',
                  color: isToday ? colour.accentDeep : colour.inkFaint
                }}>{weekdayName(day.date)}</span>
                <span style={{
                  ...text('bodyStrong'), display: 'block',
                  color: isToday ? colour.accentDeep : colour.ink
                }}>{dayNum(day.date)} {monthOf(day.date).slice(0, 3)}</span>
              </button>
              {leaderChip && <div style={{ marginTop: 4 }}>{leaderChip(day.date)}</div>}
              {teamFaces && teamFaces(day)}
            </div>

            <div style={{ padding: 7 }}>
              {/* The things that change the day, first and briefly. */}
              {alerts.map((flag, i) => flag.inSituCase ? <InSituFlag key={i} flag={flag} compact /> : (
                <div key={i} data-day-flag={flag.kind} style={{
                  ...text('micro'), textTransform: 'none', fontWeight: 600,
                  lineHeight: 1.35,
                  color: danger(flag) ? colour.danger : colour.warning,
                  background: danger(flag) ? colour.dangerSoft : colour.warningSoft,
                  border: `1px solid ${danger(flag) ? colour.dangerLine : colour.warningLine}`, borderRadius: radius.control,
                  padding: '5px 7px', marginBottom: 4
                }}>{flag.text}</div>
              ))}

              {away.map((item, i) => (
                <div key={i} style={{
                  ...text('micro'), textTransform: 'none', lineHeight: 1.35,
                  color: colour.ink, background: colour.warningSoft,
                  border: `1px solid ${colour.warningLine}`, borderRadius: radius.control,
                  padding: '4px 7px', marginBottom: 4
                }}>{item.title || item.text}</div>
              ))}

              {/* Kit to move, trays to get back, things to restock. Above the
                  cases, because a job that has to happen before the list
                  starts is the thing somebody needs to see first. */}
              {kitJobs(day.tasks).map(task => (
                <TaskRow key={task.id} task={task} onDone={onTaskDone} compact />
              ))}
              {/* Project items stay in My To Do (Brent, 17 Nov 2026). */}

              {groups.map(group => {
                // The order the list will run in, and whether it is worth
                // numbering: one case at a hospital has no running order.
                return (
                <div key={group.hospital} style={{ marginBottom: 6 }}>
                  <div style={{
                    ...text('micro'), color: colour.inkFaint, margin: '6px 0 3px'
                  }}>
                    {group.hospital === 'CALVARY LENAH VALLEY' ? 'CALVARY' : group.hospital}
                    {' · '}{group.cases.length}
                  </div>
                  {group.cases.map(c => (
                    <WeekCase key={c.id} surgicalCase={c} date={day.date} onOpen={onOpen}
                      onSetPlace={onSetPlace}
                      onPreferences={onPreferences}
                      hasPreferences={hasPreferences} />
                  ))}
                </div>
                )
              })}

              {!groups.length && !away.length && !alerts.length && (
                <div style={{
                  ...text('micro'), textTransform: 'none', color: colour.inkFainter,
                  padding: '10px 0', textAlign: 'center'
                }}>—</div>
              )}
            </div>
          </div>
  )
}

/**
 * One day, whole: cases by hospital, then everything else.
 *
 * When `onReorder` is given, the cases in each hospital can be moved up and down
 * into the order that hospital's list will actually run in. That order is the
 * calendar's order — moving a case here moves the calendar entry — so there is
 * one running order and everybody is reading it.
 */

function DayPanel({ day, onOpen, onSetPlace, leader, onPreferences, hasPreferences, onTaskDone, due, today, onDueDone, hideAway, hideKitJobs, hideOthers }) {
  const groups = day.casesByHospital || []
  const everythingElse = [...(day.nonSurgeonItems || []), ...(day.otherRollup || [])]
  // Who is away is read before the list, not after it. It changes who covers
  // what, and it was sitting under the cases where you had to scroll past a
  // whole day's theatre list to find it.
  const away = everythingElse.filter(item => item.kind === 'leave')
  const others = everythingElse.filter(item => item.kind !== 'leave')
  const attention = day.needsAttention || []
  // Said once, at the top of the page, by the strip that can also change it.
  //
  // "The team leader notation is doubled up at the top of the page — there's a
  // spot to amend the team leader and then the actual team leader is listed a
  // second time. Just have the one option/tab that allows you to adjust, and
  // also informs you."
  //
  // It used to be here as well, on the grounds that the strip answers it for
  // the week and this answered it for the day. On the day that is on screen
  // those are the same sentence twice, a few centimetres apart — and the one
  // that can be acted on is the other one.
  const empty = !groups.length && (hideOthers || !others.length) && !away.length
    && !attention.length && !caseFlags(day.flags, hideOthers).length && (hideKitJobs || !kitJobs(day.tasks).length)

  return (
    <>
      {/* First on the day, as on the desktop column (8 Nov 2026): who is not
          there at the start, alerts, kit on the move. */}
      {/* Kit on the move is drawn like an alert on purpose. It is a thing
          somebody has to physically do, on that day, and it used to sit at the
          foot of the page under "Also on" — below the cases, which is where a
          task goes to be forgotten. */}
      {caseFlags(day.flags, hideOthers).length > 0 && (
        <div style={{ marginBottom: space.sm }}>
          {caseFlags(day.flags, hideOthers).map((flag, i) => flag.inSituCase ? <InSituFlag key={i} flag={flag} /> : (
            <Banner key={i}
              tone={['clinicalAlert', 'kitTask'].includes(flag.kind) ? 'danger' : 'warning'}>
              {flag.text}
            </Banner>
          ))}
        </div>
      )}

      {away.length > 0 && !hideAway && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: space.sm
        }}>
          {away.map((item, i) => (
            <span key={i} style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: colour.warningSoft, border: `1px solid ${colour.warningLine}`,
              borderRadius: radius.pill, padding: `4px ${space.md}px`,
              ...text('bodyStrong'), color: colour.ink
            }}>
              {/* The title already reads "Ben - ANNUAL LEAVE", so the kind
                  label the row form carries would only say it twice. */}
              {item.title || item.text}
            </span>
          ))}
        </div>
      )}

      {/* Kit to move, trays to get back, things to restock. Above the cases,
          because a job that has to happen before the list starts is the thing
          somebody needs to see first. Same component as the week column, so
          the two cannot drift apart. */}
      {/* In the Team sheet instead on the day view (option B, 25 Nov 2026). */}
      {!hideKitJobs && kitJobs(day.tasks).map(task => (
        <TaskRow key={task.id} task={task} onDone={onTaskDone} />
      ))}
      {/* Project items stay in My To Do (Brent, 17 Nov 2026). */}

      {groups.map(group => {
        const cases = group.cases
        return (
          <div key={group.hospital}>
            <Heading>{group.hospital} · {cases.length} case{cases.length === 1 ? '' : 's'}</Heading>
            {cases.map(c => (
              <CaseCard key={c.id} surgicalCase={c} date={day.date} onOpen={onOpen}
                onSetPlace={onSetPlace} />
            ))}
          </div>
        )
      })}

      {attention.length > 0 && (
        <>
          <Heading>Needs a look</Heading>
          {attention.map(item => (
            <Banner key={item.id} tone="warning">
              <strong>{item.text}</strong><br />{item.reason}
            </Banner>
          ))}
        </>
      )}

      {/* In the Team sheet on the day view (Brent, 25 Nov 2026: "Cases is just cases"). */}
      {!hideOthers && others.length > 0 && (
        <>
          <Heading>{groups.length ? 'Also on' : 'On today'}</Heading>
          {others.map((item, i) => <ItemRow key={i} item={item} />)}
        </>
      )}

      {empty && (
        <div style={{ textAlign: 'center', padding: `${space.xl}px ${space.md}px` }}>
          <div style={{ ...text('bodyStrong'), color: colour.ink }}>Nothing booked</div>
          <div style={{ ...text('caption'), color: colour.inkFaint }}>
            This day is clear in the calendar.
          </div>
        </div>
      )}
    </>
  )
}

/** The plan with only the cases this person is planned for or attended. */
export function onlyMine(plan, name) {
  const isMine = c => (c.planned || []).includes(name)
    || String(c.rep || '').split('/').map(s => s.trim()).includes(name)
  return {
    ...plan,
    days: (plan.days || []).map(day => ({
      ...day,
      casesByHospital: (day.casesByHospital || [])
        .map(group => ({ ...group, cases: (group.cases || []).filter(isMine) }))
        .filter(group => group.cases.length)
    }))
  }
}

/**
 * Who is on call that day, on the day itself (Brent, 5 Dec 2026: "The on call
 * person for a weekend should appear in the cases page (you shouldn't need to
 * tap the day or the team tab to see who is on call"). Tapping opens the
 * on-call roster and swaps.
 */
function OnCallChip({ name, onOpen }) {
  return (
    <button type="button" data-on-call-chip onClick={onOpen}
      aria-label={`On call: ${name}. Open on-call swaps`}
      style={{
        display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 4, padding: '3px 9px',
        maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', textAlign: 'left',
        borderRadius: 14, border: `1px solid ${colour.accent}`,
        background: colour.accentSoft, color: colour.accentDeep, cursor: 'pointer',
        ...text('caption'), fontWeight: 700
      }}>
      {/* A half-width weekend column wraps the name under, never cuts it off
          (Brent, 9 Dec 2026: "On call: Mat" clipped on Sat and Sun). */}
      <span style={{ whiteSpace: 'nowrap' }}><span aria-hidden="true">☎</span> On call:</span>{' '}
      {/* A cover ("Mat · Brent 10–4") breaks between the people, each kept
          whole, so it stays inside a half-width column (Brent, 10 Dec 2026). */}
      <span data-on-call-name style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        {String(name).split(' · ').map((part, i, all) => (
          <React.Fragment key={i}>
            <span style={{ whiteSpace: 'nowrap' }}>{part}{i < all.length - 1 ? ' ·' : ''}</span>
            {i < all.length - 1 ? ' ' : ''}
          </React.Fragment>
        ))}
      </span>
    </button>
  )
}

export default function CaseWeek({ user, promptBanner, spoken, onSpokenDone, onNavigate = () => {} }) {
  // A week in columns on a desktop, a list on a phone — different shapes of
  // screen, different right answer.
  const desktop = useIsDesktop()
  // The booking being edited, if any. Tapping a case opens the sheet; the sheet
  // loads it fresh from the calendar rather than editing what is on screen.
  const [editing, setEditing] = useState(null)
  // A booking starts loading as a finger lands on its card, so the sheet has
  // it by the time the tap ends (Brent, 11 Nov 2026: speed).
  useEffect(() => {
    const early = e => {
      const card = e.target?.closest?.('[data-case-id]')
      if (card?.dataset.caseId) prefetchBooking(card.dataset.caseId, user?.token)
    }
    document.addEventListener('pointerdown', early, true)
    return () => document.removeEventListener('pointerdown', early, true)
  }, [user?.token])
  // The search sheet. A result opens the same edit sheet a card does.
  const [searching, setSearching] = useState(false)
  const [viewingUsage, setViewingUsage] = useState(null) // a usage opened from search
  // The day whose team leader sheet is open from the band's "leading" tile.
  // The day the sheet should open on, or null when it is closed.
  const [adding, setAdding] = useState(null)
  // + Booking asks how first: type it, say it, or check the inbox (Brent, 25 Nov 2026).
  const [choosing, setChoosing] = useState(null)
  const [addStart, setAddStart] = useState('type')
  // Fields from a booking spoken at the mic, applied when the form opens.
  const [spokenBooking, setSpokenBooking] = useState(null)
  // The day a task is being added to, or null. Separate from `adding` so that
  // opening one does not look like opening the other.
  const [addingTask, setAddingTask] = useState(null)
  // The Team sheet (option B, Brent 25 Nov 2026): who's where, kit jobs, + Task, Inbox.
  const [teamOpen, setTeamOpen] = useState(false)
  // A tapped task opens rather than ticking itself. See cases/TaskSheet.jsx.
  const [openTask, setOpenTask] = useState(null)
  const prefs = useMemo(() => readPrefs(), [])
  const [chosenSpan, setSpan] = useState(
    ['week', 'lists'].includes(prefs.caseSpan) ? prefs.caseSpan : 'day')
  // A desktop has one view: the week, laid out in columns. The day view was
  // built for a phone, where a week cannot fit across the glass — on a laptop
  // it is the same information in a narrower strip with six-sevenths of the
  // screen empty beside it, and nobody chose it twice.
  //
  // Forced rather than defaulted, so a phone preference carried over in
  // localStorage cannot land somebody on a view the desktop no longer offers.
  // A desktop has no day view — see above — but the lists are as much a
  // desktop view as a phone one: two hospitals side by side is what a wide
  // screen is for.
  const span = desktop
    ? (chosenSpan === 'lists' ? 'lists' : 'week')
    : chosenSpan
  // Always this week, never where you were last time. The app is opened to find
  // out what is on now; restoring a week somebody scrolled to yesterday means
  // the first thing it shows is wrong, and quietly so.
  const [window_, setWindow] = useState(() => resolveDefaultWeek())
  const [selectedDay, setSelectedDay] = useState(() => todayStr())
  // Today, kept current rather than worked out once at mount — see useToday.
  const today = useToday()

  // ── What is due, off the project board ──
  //
  // "Anything due today appears on the Cases day view alongside the bookings,
  // so the portal is one place you look each morning."
  //
  // Fetched separately from the plan and allowed to fail quietly: the week is
  // the point of this screen, and a worklist that will not load must not take
  // the theatre lists with it.
  const [worklist, setWorklist] = useState([])
  // The cache for the week being shown, which is always the week containing
  // today. It used to consult prefs.weekStart — a preference nothing has ever
  // written — so the branch was dead and the fallback did all the work.
  const [fullPlan, setPlan] = useState(
    () => readCachedPlan(resolveDefaultWeek().startDate)?.plan || null)
  // "My cases" (Task 10): only the cases this person is planned for or went
  // to. Everything else on the day — leave, reminders — stays, because it is
  // still the day they are working in.
  const me = firstNameFor(user?.email)
  // Only ever the week on screen (Brent, 6 Nov 2026: "the portal says nothing
  // booked when there is"). Stepping to another week kept drawing the last
  // week's plan until the new one arrived — on hospital 5G, seconds of every
  // day reading "Nothing booked", and for good if the fetch failed. The saved
  // copy of the new week stands in while it loads; with none, it says Loading.
  const basePlan = useMemo(() => {
    if (fullPlan?.weekStart === window_.startDate) return fullPlan
    return readCachedPlan(window_.startDate)?.plan || null
  }, [fullPlan, window_])
  // Day jobs nobody ticked on an earlier day, shown again on today (Brent,
  // 10 Nov 2026: "they should carry over if not completed"). Read from the
  // calendar every minute like the week; only today's column gets them.
  const [carried, setCarried] = useState([])
  const loadCarried = useCallback(async () => {
    try {
      const res = await fetch('/api/calendar/today?action=opentasks', {
        headers: user?.token ? { Authorization: `Bearer ${user.token}` } : {}
      })
      if (!res.ok) return
      const data = await res.json()
      setCarried(Array.isArray(data.tasks) ? data.tasks : [])
    } catch { /* offline: today shows its own jobs, as before */ }
  }, [user])
  useLiveRefresh(loadCarried, [loadCarried])
  const weekPlan = useMemo(() => {
    if (!basePlan || !carried.length || !(basePlan.days || []).some(d => d.date === today)) return basePlan
    return { ...basePlan, days: basePlan.days.map(d => d.date === today ? { ...d, tasks: withCarried(d.tasks, carried) } : d) }
  }, [basePlan, carried, today])
  // "Mine" came off the header (Brent, 6 Nov 2026: "I don't think it helps").
  const plan = weekPlan
  const [status, setStatus] = useState('loading')
  const [stale, setStale] = useState(false)
  const [checkedAt, setCheckedAt] = useState(null)
  // When the plan on screen was actually fetched. Not the same as checkedAt:
  // a check that failed and fell back to the saved plan is a check at 9:40
  // showing data from 7:15, and the banner used to say 9:40.
  const [dataFrom, setDataFrom] = useState(null)
  const online = useOnline()
  const [notice, setNotice] = useState('')
  // The case whose place on the hospital's list is being recorded.
  const [placing, setPlacing] = useState(null)
  // The guides, so a booking can be matched to one. Fetched once: it is a
  // short static list and the match happens on every card.
  const [guides, setGuides] = useState([])
  // What the preferences button opened, if anything.
  const [reading, setReading] = useState(null)
  // Who is team leader for the week on screen. Held here rather than inside
  // the strip, because the days below need it too — it belongs in the list
  // alongside "Brent on call", which is the same kind of fact.
  const [leader, setLeader] = useState(null)
  // Sub-calendars the week could not read. Leave lives on one of them, and an
  // unreadable leave calendar is indistinguishable from an empty one.
  const [sourceErrors, setSourceErrors] = useState([])
  const signature = useRef('')

  const token = user?.token

  const load = useCallback(async (win, { quiet = false } = {}) => {
    if (!quiet) setStatus('loading')
    try {
      const result = await fetchWeekPlan(win, { token, force: quiet })
      setCheckedAt(Date.now())
      setDataFrom(result.fromCache && result.cachedAt ? result.cachedAt : Date.now())
      setSourceErrors(result.sourceErrors || [])
      setStale(Boolean(result.error))
      // Replaced only when something visible changed, so a poll does not rebuild
      // the page every minute and lose the reader's place.
      const next = planSignature(result.plan)
      if (next !== signature.current) {
        signature.current = next
        setPlan(result.plan)
      }
      setStatus('ready')
    } catch {
      if (!quiet) setStatus('error')
      setStale(true)
    }
  }, [token])

  const loadWorklist = useCallback(async () => {
    if (!token) return
    try {
      const res = await fetch('/api/meetings/agent?action=board', {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      setWorklist(Array.isArray(data.items) ? data.items : [])
    } catch {
      // The week still draws. A missing to-do list is a smaller problem than
      // a blank screen on the morning of a list.
    }
  }, [token])

  useEffect(() => { loadWorklist() }, [loadWorklist])

  useEffect(() => { load(window_) }, [window_, load])
  useLiveRefresh(useCallback(() => load(window_, { quiet: true }), [window_, load]), [window_, load], { every: WEEK_POLL_MS })
  // Who's where (option B, Brent 25 Nov 2026): the portal's own status
  // entries for the week, polled like the week itself.
  const [statusEntries, setStatusEntries] = useState([])
  const loadStatuses = useCallback(async () => {
    try {
      const res = await fetch(`/api/calendar/today?action=away&from=${window_.startDate}&to=${window_.endDate}`, {
        headers: user?.token ? { Authorization: `Bearer ${user.token}` } : {}
      })
      if (!res.ok) return
      const data = await res.json()
      setStatusEntries(Array.isArray(data.entries) ? data.entries : [])
    } catch { /* offline: the strip reads the plan alone */ }
  }, [user, window_])
  useLiveRefresh(loadStatuses, [loadStatuses])

  /**
   * Writes the day's running order to the calendar.
   *
   * The hospital rings about four o'clock the afternoon before with the order
   * the list will run in. This is where that goes: the team leader moves the
   * cases into it, the calendar entries follow into one-hour blocks in the same
   * sequence, and everyone with the app open can see whether we are first up.
   */
  useEffect(() => {
    let live = true
    fetch('/api/guides', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(r => r.json())
      .then(data => { if (live) setGuides(data.guides || []) })
      // A booking without a matching guide still offers the surgeon's card,
      // and a failure here is not worth saying anything about.
      .catch(() => {})
    return () => { live = false }
  }, [token])

  /**
   * Opens the preference card for a booking.
   *
   * One tap where there is one answer. Where the booking names both a surgeon
   * with a card and a system with a guide, the surgeon's card wins and the
   * guide is offered from inside it — the question at the bench is nearly
   * always "how does this one like it set up".
   */
  const hasPreferences = useCallback(
    surgicalCase => preferencesFor(surgicalCase, guides).any, [guides])

  const openPreferences = useCallback(surgicalCase => {
    const found = preferencesFor(surgicalCase, guides)
    if (!found.any) return
    if (found.surgeon) {
      const card = guides.find(g => g.slug === 'surgeon-preferences')
      if (card) { setReading({ guide: card, focus: found.surgeon.anchor }); return }
    }
    if (found.guide) setReading({ guide: found.guide, focus: null })
  }, [guides])

  /**
   * Records where one case sits on the hospital's list.
   *
   * Written onto the booking, so it reads the same in Google as it does here.
   * The day re-packs around it afterwards, which is why the plan is reloaded
   * rather than patched in place.
   */
  const setListPlace = useCallback(async (eventId, place) => {
    const res = await fetch('/api/calendar/today?action=listplace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ eventId, place })
    })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'That did not save')
    await load(window_, { quiet: true })
  }, [token, load, window_])

  const leaderWeek = weekOf(window_.startDate)

  const loadLeader = useCallback(async () => {
    if (!leaderWeek) return
    try {
      const res = await fetch(`/api/calendar/today?action=leader&week=${leaderWeek}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })
      if (!res.ok) return
      const data = await res.json()
      // Both halves: who is on, and whether that is the rota or a cover.
      // Each weekday's leader on its own (byDay): turns run Friday to Thursday,
      // so the Friday on screen already belongs to the next one.
      setLeader(data.leader || data.days || data.byDay
        ? { ...(data.leader || {}), source: data.source, rostered: data.rostered, days: data.days || {}, byDay: data.byDay || {} }
        : null)
    } catch {
      // A rota that will not load is not worth an error on the week view. The
      // cases underneath are what somebody came for.
    }
  }, [leaderWeek, token])

  useEffect(() => { loadLeader() }, [loadLeader])
  // And kept current like the week itself (Brent, 8 Nov 2026: "there cannot be
  // discrepancies between the desktop and phone versions"). It was fetched once
  // per week shown, so a change made on the desktop never reached a phone that
  // already had the week open. Now: every minute while in view, and the moment
  // the app is looked at again.
  useLiveRefresh(loadLeader, [loadLeader])

  // A whole turn (Friday to Thursday): the one `from` falls in.
  const setTeamLeader = useCallback(async (email, from) => {
    await fetch(`/api/calendar/today?action=leader&week=${leaderWeek}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ email, from })
    })
    await loadLeader()
  }, [leaderWeek, token, loadLeader])

  // One day changed, over the week's leader (Brent, 4 Nov 2026).
  const setDayLeader = useCallback(async (day, email) => {
    await fetch(`/api/calendar/today?action=leader&week=${leaderWeek}&day=${day}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ email })
    })
    await loadLeader()
  }, [leaderWeek, token, loadLeader])

  /** The chip under a weekday's date: that day's leader, the week's otherwise. */
  const leaderChip = (day, { sheetOnly = false, onSheetClose } = {}) => {
    const weekday = civilWeekday(parseDateStr(day)) <= 5
    // A weekend has no leader chip, but it does have who is on call (Brent,
    // 5 Dec 2026: Saturday showed nothing) — so no early return here.
    // That day's leader, and the turn it sits in — worked out per day by the
    // server, because Monday to Thursday and Friday are different turns.
    const mine = leader?.byDay?.[day]
    const own = mine ? (mine.source === 'day' ? mine : null) : leader?.days?.[day]
    const turn = mine?.turnLeader || (leader?.email ? leader : null)
    const onCallName = sheetOnly ? null : (plan?.days || []).find(d => d.date === day)?.onCall
    const strip = !weekday && !sheetOnly ? null : (
      <TeamLeaderStrip day={day}
        leader={own ? { ...own, source: 'day' } : turn}
        weekLeader={turn}
        away={plan?.away || []}
        onChange={email => setDayLeader(day, email)}
        onChangeWeek={email => setTeamLeader(email, day)}
        week={window_.startDate}
        today={today}
        hour={new Date().getHours()}
        sheetOnly={sheetOnly}
        onSheetClose={onSheetClose}
        onOpenGuide={onNavigate ? () => onNavigate({ tab: 'cases', sub: 'teamlead' }) : undefined} />
    )
    if (!onCallName) return strip
    if (!strip) return <OnCallChip name={onCallName} onOpen={() => onNavigate({ tab: 'me', sub: 'oncall' })} />
    return (
      <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {strip}
        <OnCallChip name={onCallName} onOpen={() => onNavigate({ tab: 'me', sub: 'oncall' })} />
      </span>
    )
  }

  const remember = next => writePrefs({ ...readPrefs(), ...next })

  // The week as the Word document that gets emailed round. Loaded on demand —
  // the builder is large and most visits never export.
  async function downloadDocx() {
    setNotice('')
    try {
      const [{ buildPlanDocx }, { DOCX_FILENAME }] = await Promise.all([
        import('../clinicalPlan/exportDocx.js'),
        import('../clinicalPlan/exportMeta.js')
      ])
      const url = URL.createObjectURL(await buildPlanDocx(plan))
      const a = document.createElement('a')
      a.href = url
      a.download = DOCX_FILENAME
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setNotice(`Word export failed (${err.message}).`)
    }
  }

  const days = window_.days
  // The selected day has to be inside the week on screen, or stepping back a
  // week would leave the day view showing a day that is not in it.
  const activeDay = days.includes(selectedDay) ? selectedDay : days[0]

  /**
   * The project tasks that belong on a given day of this week.
   *
   * On today that includes what is overdue — a task due on Friday does not
   * stop being due because it is Monday, and the morning view is exactly where
   * somebody should meet it again. On any other day it is only what falls on
   * it, or today's backlog would appear in all seven columns at once and bury
   * the one that matters.
   */
  const dueFor = useCallback(
    day => dueOnDay(day, worklist, today), [worklist, today])

  /**
   * Ticked off from here rather than from the project board.
   *
   * Straight to done: the point of putting these on the morning view is that
   * somebody can clear them without leaving the week, and a tap that opened
   * another screen would defeat it. On screen first, server after, and the
   * worklist is reloaded so a refusal corrects itself.
   */
  /**
   * A command spoken at the mic that needed the week to make sense of it.
   *
   * Resolved here rather than on the server because the app is already holding
   * the cases, and the server would have to fetch the whole week again to work
   * out which booking "we're second tomorrow" is about.
   *
   * A booking opens the form filled in. A list order is applied to the one case
   * it matches — and refuses where it matches none or two, because a running
   * order put on the wrong case moves the wrong team to the wrong hospital at
   * half past seven.
   */
  useEffect(() => {
    if (!spoken || !plan) return
    const command = spoken.command

    if (command.intent === 'booking') {
      setAdding(spoken.booking?.fields?.date || activeDay)
      setSpokenBooking(spoken.booking?.fields || null)
      onSpokenDone?.()
      return
    }

    if (command.intent !== 'listOrder') { onSpokenDone?.(); return }

    const { match, why } = matchCase(plan, command.listOrder)
    if (!match) {
      setNotice(why || 'Could not tell which case that was for.')
      onSpokenDone?.()
      return
    }

    const { position, session, from, ahead } = command.listOrder
    ;(async () => {
      try {
        const res = await fetch('/api/calendar/today?action=listplace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            eventId: match.id,
            place: { position, session, from, ahead }
          })
        })
        const body = await res.json()
        if (body.error) throw new Error(body.error)
        setNotice(`List order set for ${match.patient || match.surgeon}.`)
        await load(window_, { quiet: true })
      } catch (err) {
        setNotice(err.message || 'That list order did not save.')
      }
      onSpokenDone?.()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spoken, plan])

  // Opened first, like a calendar task — a tap used to tick it and take it
  // off the day in one go. See cases/TaskSheet.jsx.
  const markDueDone = useCallback(async (task, done) => {
    try {
      const res = await fetch('/api/meetings/agent?action=task', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: task.id, done })
      })
      if (!res.ok) return null
      const data = await res.json()
      if (data.item) setWorklist(items => items.map(it => (it.id === task.id ? data.item : it)))
      return { ok: true, copies: data.calendar || [], projectItems: [] }
    } catch {
      await loadWorklist()
      return null
    }
  }, [token, loadWorklist])
  const [openDue, setOpenDue] = useState(null)
  const openDueSheet = useCallback(task => setOpenDue(task), [])
  const dayPlan = (plan?.days || []).find(d => d.date === activeDay)

  function goWeek(by) {
    const next = weekWindowFor(shiftDay(window_.startDate, by * 7))
    setWindow(next)
    setSelectedDay(next.days.includes(today) ? today : next.days[0])
  }

  function pickDay(day) {
    setSelectedDay(day)
    if (desktop) return
    // "The list order view needs to correspond immediately to whatever day you
    // click on." It does now, by showing that day — so tapping a date while in
    // Lists must not also jump to the Day view, which is where it used to go
    // and why the list appeared not to respond.
    if (span === 'lists') return
    setSpan('day')
    remember({ caseSpan: 'day' })
  }

  /**
   * The week containing today, and today selected in it.
   *
   * Not resolveDefaultWeek(). That answers a different question — "which week
   * should the app open on" — and from Friday onwards it answers next week, on
   * purpose, because that is the one being planned. Using it here meant that
   * from Friday to Sunday the button labelled "Back to today" set the window to
   * the week it was already showing, failed to find today in it, and fell back
   * to the first day: next Monday. It had done that every weekend since the
   * roll-forward was added.
   */
  function goToday() {
    setWindow(weekWindowFor(today))
    setSelectedDay(today)
  }

  /**
   * Whether you are already looking at today — which is a different question
   * in each view, and asking the week's one in both is the other half of why
   * this button did nothing.
   *
   * In the week view, today is on screen if the week contains it. In the day
   * view only one day is on screen, so being in the right week is not being on
   * the right day: standing on Monday of this week, the app decided you were
   * already here, hid the label, and did nothing when the button was pressed.
   */
  const atToday = span === 'day' ? activeDay === today : window_.days.includes(today)

  /**
   * Back to how the app opens.
   *
   * resolveDefaultWeek() and not goToday(), deliberately: this is the app
   * being picked up again, and it should land where it lands when it is
   * launched — including the roll-forward to next week from Friday, which is
   * the week being planned. Two different answers to "where does the app
   * start" would be two things to explain.
   */
  const backToDefault = useCallback(() => {
    setWindow(resolveDefaultWeek())
    setSelectedDay(todayStr())
  }, [])

  // Midnight. The date changed under an open screen, so follow it.
  const lastDay = useRef(today)
  useEffect(() => {
    if (lastDay.current === today) return
    lastDay.current = today
    backToDefault()
  }, [today, backToDefault])

  // And the morning: picked up again after a real absence.
  useReturn(backToDefault)

  // How many bookings are waiting to be confirmed. Only the count is fetched
  // here — the cards themselves are read when the queue is opened, so the week
  // view does not carry patient detail it never shows.
  const [queueCount, setQueueCount] = useState(0)
  const [showQueue, setShowQueue] = useState(false)

  /**
   * Ticks a task off, or puts it back.
   *
   * One tap on the task itself, because a tick-box beside it would be a second
   * target on a row that is already small on a phone, and there is nothing else
   * tapping a task could reasonably mean.
   *
   * The week is read again afterwards rather than the row being changed in
   * place: the task lives on the calendar, several people are looking at the
   * same day, and the answer to "is this done" should come from there.
   */
  const markTaskDone = useCallback(async (task, done) => {
    if (!task?.id) return
    try {
      const res = await fetch('/api/calendar/today?action=taskdone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` },
        body: JSON.stringify({ eventId: task.id, done })
      })
      if (!res.ok) return null
      const data = await res.json()
      await Promise.all([load(window_, { quiet: true }), loadCarried()])
      return data
    } catch {
      // A tick that did not save leaves the task where it was, which is the
      // safe direction: somebody sees it still outstanding and taps again.
      return null
    }
  }, [user, load, window_, loadCarried])
  // A suggested dispatch opens Add a task, filled in; a real task, its sheet.
  const [taskPreset, setTaskPreset] = useState(null)
  const openTaskSheet = useCallback(task => {
    if (task?.suggested) { setTaskPreset(task); setAddingTask(task.date); return }
    setOpenTask(task)
  }, [])

  const countQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/calendar/today?action=queue', {
        headers: user?.token ? { Authorization: `Bearer ${user.token}` } : {}
      })
      if (!res.ok) return
      const data = await res.json()
      setQueueCount(data.count || 0)
    } catch {
      // A queue that cannot be counted is not worth interrupting the week for.
    }
  }, [user])

  useEffect(() => { countQueue() }, [countQueue])

  // The band's greeting (desktop).
  const hour = Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
  const greeting = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}${me ? `, ${me}` : ''} · ${weekdayName(today)} ${dayNum(today)} ${monthOf(today)}`
  const caseCount = day => (day?.casesByHospital || []).reduce(
    (n, g) => n + g.cases.filter(c => !c.cancelled).length, 0)

  // Each day of the week view: its who's-where faces, opening that day's
  // Team sheet (Brent, 27 Nov 2026 — the same on a phone and a desktop).
  const teamFaces = day => plan ? (
    <TeamFaces date={day.date} days={plan.days || []} away={plan.away || []}
      entries={statusEntries}
      notes={teamNotes(day.flags).length + otherItemsWorthListing([...(day.nonSurgeonItems || []), ...(day.otherRollup || [])]).length}
      onClick={d => setTeamOpen(d)} />
  ) : null
  const teamStrip = columns => plan ? (
    <WeekTeam days={plan.days || []} away={plan.away || []} entries={statusEntries}
      columns={columns}
      notesFor={day => teamNotes(day.flags).length + otherItemsWorthListing([...(day.nonSurgeonItems || []), ...(day.otherRollup || [])]).length}
      onClick={d => setTeamOpen(d)} />
  ) : null
  const teamDate = typeof teamOpen === 'string' ? teamOpen : activeDay
  const teamDay = (plan?.days || []).find(d => d.date === teamDate)

  // The Team button (option B, Brent 25 Nov 2026): faces of who's where, and
  // a count of kit jobs and bookings waiting in the Inbox.
  const teamButton = plan ? (
    <TeamButton date={activeDay} days={plan.days || []} away={plan.away || []}
      entries={statusEntries} onClick={() => setTeamOpen(true)}
      waiting={kitJobs(dayPlan?.tasks).length + queueCount} />
  ) : null

  return (
    <InSituProvider plan={plan} token={user?.token}>
    <Page
      // tm-wide turns off the reading measure. A measure is right for a screen
      // of prose and wrong for a week in columns — capping it is exactly what
      // leaves the gaps either side of the content.
      // Only the week. A single day stretched across a 27in screen is a row
      // of 2000px-wide cards, which is a worse answer than the bands.
      className={desktop && span === 'week' ? 'tm-wide' : ''}
      style={{ display: 'flex', flexDirection: 'column' }}>
      {/* No "This week" eyebrow any more: it said the same thing as the week
          range two rows below it, and the top of the screen had four things
          competing before the week itself appeared. */}
      {/* No summary line under the title any more ("It's pretty busy") — each
          day says its own count — and the header stays pinned, so the week
          arrows are always in reach however far down the week is scrolled. */}
      {/* Desktop: the wordmark over the field of the logo's tiles. Phone: just
          the tile mark — the scattered tiles were too busy there (Brent,
          6 Nov 2026). */}
      <Header title="Cases" compact sticky art={desktop ? true : 'subtle'}
        // On a phone the Team button sits beside the mark: the title row has
        // no room for it beside the search and Day/Week/Lists at 360px.
        logo={desktop ? <BandLogo height={40} /> : (
          <div style={{ display: 'flex', alignItems: 'center', gap: space.md }}>
            <BandMark size={40} />
            {teamButton}
          </div>
        )}
        eyebrow={desktop ? greeting : undefined}
        right={(
          <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
            {desktop && teamButton}
            <SearchButton onClick={() => setSearching(true)} />
            <SpanToggle span={span}
              options={desktop ? ['week', 'lists'] : ['day', 'week', 'lists']}
              onChange={next => { setSpan(next); remember({ caseSpan: next }) }} />
          </div>
        )}>

        {/* Moving between weeks is the most-used control here and was the
            smallest thing on the screen. Three items now, not four — the
            Day/Week pair moved up beside the title — so the range has room to
            be read and the arrows have room to be hit. */}
        {/* No glance line on a phone any more (Brent, 25 Nov 2026: "The Team
            leader is written twice. The date is written twice"). The strip
            says the day; the line under it says the count and who leads. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
          <button onClick={() => goWeek(-1)} aria-label="Previous week" style={arrowStyle}>‹</button>
          <button onClick={goToday}
            aria-label={atToday ? 'Showing today' : 'Back to today'}
            style={{
              flex: 1, minWidth: 0, height: TAP, padding: `0 ${space.sm}px`,
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center',
              borderRadius: radius.pill, cursor: 'pointer',
              ...text('heading'), color: 'white',
              // Nothing to go back to when you are already here, so it stops
              // looking like a button.
              border: `1px solid ${atToday ? 'transparent' : 'rgba(255,255,255,0.28)'}`,
              background: atToday ? 'transparent' : 'rgba(255,255,255,0.10)'
            }}>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
              {formatWeekRangeShort(window_.startDate, window_.endDate, today)}
            </span>
            {/* Tapping the range to come back was an affordance nobody could
                see. It only appears when there is somewhere to go back to. */}
            {!atToday && (
              <span style={{ ...text('micro'), color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase' }}>
                Back to today
              </span>
            )}
          </button>
          <button onClick={() => goWeek(1)} aria-label="Next week" style={arrowStyle}>›</button>
        </div>

        {/* Just the days. The count badges under each date went with the
            "Cases each day" label that had to explain them — the week below
            says how busy a day is by being long, and a number in a circle was
            a second, smaller way of saying the same thing. */}
        {/* Not on the desktop week: the seven columns below are headed by
            their dates, and the strip was saying the same seven dates again
            (Brent, 4 Nov 2026). On a phone it is how a day is picked. */}
        {!(desktop && span === 'week') && (
        // Solid and above the band's tiles (Brent, 6 Nov 2026: "don't have
        // them encroaching on to the days and dates tab").
        <div data-day-strip style={{ position: 'relative', zIndex: 1, background: colour.navyDeep, borderRadius: '16px 16px 0 0', padding: '6px 6px 8px', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 2 }}>
            {days.map(day => {
              const on = day === activeDay
              const isToday = day === today
              const at = parseDateStr(day)
              const weekday = civilWeekday(at) - 1
              return (
                <button key={day} onClick={() => pickDay(day)}
                  aria-label={`${weekdayName(day)} ${dayNum(day)} ${monthOf(day)}`}
                  aria-current={on ? 'date' : undefined}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    padding: '6px 2px 7px', border: 'none', cursor: 'pointer',
                    borderRadius: 12,
                    // The chosen day is a solid teal tile, not a tint and an
                    // underline — one clear "you are here".
                    background: on ? colour.accent : 'transparent',
                    boxShadow: on ? '0 3px 10px rgba(24,154,133,0.45)' : 'none'
                  }}>
                  {/* The whole name where there is room for it. Seven columns
                      of "Wednesday" do not fit across a phone. */}
                  <span style={{
                    ...text('micro'), textTransform: 'none',
                    whiteSpace: 'nowrap', overflow: 'hidden',
                    color: on ? 'rgba(255,255,255,0.85)' : isToday ? colour.accent : 'rgba(255,255,255,0.55)'
                  }}>{desktop ? DAY_NAMES[weekday] : DAY_LABELS[weekday]}</span>
                  <span style={{
                    ...text('bodyStrong'), marginTop: 1,
                    color: on ? 'white' : isToday ? colour.accent : 'white'
                  }}>{ordinal(dayNum(day))}</span>
                </button>
              )
            })}
          </div>
        </div>
        )}
      </Header>

      {/* tm-measure keeps the week in one column on a wide screen while the
          page and the header behind it reach both edges — see index.css. */}
      <div className="tm-measure"
        style={{
          flex: 1, overflowY: 'auto', overflowX: 'hidden',
          // Wider gutters on a big screen so the week is not glued to the
          // glass, and the phone's 16px where 16px is most of the width.
          padding: desktop ? `${space.md}px ${space.xl}px 100px` : `${space.md}px ${space.md}px 100px`
        }}>
        {promptBanner}
        {notice && <Banner tone="danger">{notice}</Banner>}
        {(stale || (!online && dataFrom)) && (
          <Banner tone="warning">
            {online ? 'Not updating' : 'Offline'}
            {dataFrom
              ? ` — showing data from ${formatStamp(new Date(dataFrom).toISOString())}`
              : ' — showing the last plan that loaded'}
            {checkedAt && dataFrom && checkedAt - dataFrom > 60 * 1000
              ? ` · last tried ${formatStamp(new Date(checkedAt).toISOString())}` : ''}
          </Banner>
        )}
        {status === 'loading' && !plan && (
          <div style={{ textAlign: 'center', padding: space.xl, color: colour.inkFaint }}>Loading…</div>
        )}
        {status === 'error' && !plan && (
          <div style={{ textAlign: 'center', padding: space.xl, color: colour.inkFaint }}>
            This week could not be loaded — it is not that nothing is booked.{' '}
            <button type="button" onClick={() => load(window_)} style={{
              background: 'none', border: 'none', color: colour.accent, cursor: 'pointer', ...text('caption'), padding: 0
            }}>Try again</button>
          </div>
        )}

        {sourceErrors.map(({ source, error, shareWith }) => (
          <Banner key={source} tone="warning">
            <strong>
              {source === 'leave'
                ? 'Leave is not showing this week.'
                : `The ${source} calendar could not be read.`}
            </strong>
            <br />
            {source === 'leave'
              ? 'Nobody will appear as on leave even if they are.'
              : error}
            {shareWith && (
              <>
                <br /><br />
                In Google Calendar, open{' '}
                {source === 'leave' ? 'Staff Leave' : 'the calendar'} → Settings and sharing →
                Share with specific people, and add:
                {/* Selectable, because this is meant to be copied on a phone. */}
                <span style={{
                  display: 'block', marginTop: 4, wordBreak: 'break-all',
                  userSelect: 'text', WebkitUserSelect: 'text', fontWeight: 600
                }}>{shareWith}</span>
                with “See all event details”.
              </>
            )}
          </Banner>
        ))}

        {/* One row for the three ways in — a booking, a task, the inbox —
            instead of three full-width bars above the cases. The team leader
            is no longer a bar here: it sits under each day's date. */}
        {/* Cases is just cases (option B, Brent 25 Nov 2026): + Task and the
            Inbox are in the Team sheet; + Booking sits on the day's line, and
            above the week in week view. */}
        {span !== 'day' && !(desktop && span === 'week') && <AddBooking day={activeDay} onAdd={setChoosing} />}

        {plan && span === 'day' && (
          <>
            {/* One line: the strip above already picked the day, so this
                only says which, how busy, and who is leading it. */}
            {/* The date and its count stacked, the leader chip beside them:
                in one wrapping row the chip fell onto a line of its own on a
                phone and left a gap above the day (Brent, 6 Nov 2026). */}
            <div style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* The date only on a desktop: on a phone the day strip above
                    already says it (Brent, 25 Nov 2026: "The date is written
                    twice"). */}
                {desktop && (
                <div style={{ ...text('heading'), color: colour.ink }}>
                  {activeDay === today ? 'Today' : weekdayName(activeDay)} {dayNum(activeDay)} {monthOf(activeDay).slice(0, 3)}
                </div>
                )}
                {dayPlan?.caseCountLine && (
                  <div style={{ ...text('caption'), color: colour.inkFaint }}>{dayPlan.caseCountLine}</div>
                )}
              </div>
              {desktop && <span style={{ flexShrink: 0 }}>{leaderChip(activeDay)}</span>}
              <AddBooking day={activeDay} onAdd={setChoosing} inline />
            </div>
            {/* On a phone the chips get a row of their own under the count —
                squeezed beside it, "4 cases — 1 RHH, 3 Calvary" broke one word
                a line (Brent, 7 Dec 2026). */}
            {!desktop && <div data-day-chips style={{ marginBottom: space.md }}>{leaderChip(activeDay)}</div>}
            {dayPlan
              ? <DayPanel day={dayPlan} onOpen={setEditing} hideAway hideKitJobs hideOthers
                  due={dueFor(activeDay)} today={today} onDueDone={openDueSheet}
                  onSetPlace={setPlacing} leader={leader}
                  onPreferences={openPreferences}
                  hasPreferences={hasPreferences}
                  onTaskDone={openTaskSheet} />
              : <div style={{ ...text('caption'), color: colour.inkFaint }}>Nothing booked.</div>}
          </>
        )}


        {/* Seven columns on a desktop, the familiar list on a phone. A week
            read side by side shows which day is heavy without scrolling, which
            is most of what somebody opens the week for. */}
        {plan && span === 'week' && desktop && (
          <WeekGrid
            dueFor={dueFor} onDueDone={openDueSheet}
            plan={plan}
            today={today}
            leaderChip={leaderChip}
            teamStrip={teamStrip}
            gutter={<AddBooking day={activeDay} onAdd={setChoosing} stacked />}
            onPickDay={pickDay}
            onOpen={setEditing}
            onSetPlace={setPlacing}
            onPreferences={openPreferences}
            hasPreferences={hasPreferences}
            onTaskDone={openTaskSheet} />
        )}

        {plan && span === 'week' && !desktop && (plan.days || []).map(day => (
          // Named like the desktop's columns (data-week-column), so a check
          // can compare the two day by day.
          <div key={day.date} data-week-day={day.date} style={{ marginBottom: space.xl }}>
            <button onClick={() => pickDay(day.date)}
              style={{
                display: 'block', width: '100%', textAlign: 'left', background: 'none',
                border: 'none', padding: 0, cursor: 'pointer', marginBottom: space.xs
              }}>
              <span style={{
                ...text('heading'),
                color: day.date === today ? colour.accentDeep : colour.ink
              }}>
                {day.date === today ? 'Today' : weekdayName(day.date)} {dayNum(day.date)} {monthOf(day.date)}
              </span>
              {day.caseCountLine && (
                <span style={{ ...text('caption'), display: 'block', color: colour.inkFaint }}>
                  {day.caseCountLine}
                </span>
              )}
            </button>
            <div style={{ marginBottom: space.sm }}>{leaderChip(day.date)}{teamFaces(day)}</div>
            {/* Orderable here too. The running order is always set for a day
                that is not today — the hospital rings about four o'clock about
                tomorrow — and the week is where anybody looks ahead. Having to
                find the day first, in a view that had no arrows, meant the one
                thing this was built for was the awkward one. */}
            <DayPanel day={day} onOpen={setEditing} hideAway hideOthers
              due={dueFor(day.date)} today={today} onDueDone={openDueSheet}
              onSetPlace={setPlacing} leader={leader}
              onPreferences={openPreferences}
              hasPreferences={hasPreferences}
              onTaskDone={openTaskSheet} />
          </div>
        ))}

        {plan && (
          <button onClick={downloadDocx} aria-label="Download the week as Word"
            style={{
              ...text('caption'), color: colour.inkFaint, background: 'none',
              border: `1px solid ${colour.line}`, borderRadius: radius.control,
              padding: `${space.xs}px ${space.md}px`, cursor: 'pointer',
              marginTop: space.lg
            }}>
            Download the week as Word
          </button>
        )}

        {/* The week's own notes and key flags, which only the plan used to
            carry. `notes` is one sentence, not a list — assuming otherwise
            crashed the week view outright. */}
        {/* The theatre lists, as the hospitals run them. Grouped by the thing
            that genuinely runs in sequence — one surgeon's list, in one
            theatre, in one session — because a flat 1,2,3 across two hospitals
            is our ordering and not theirs, which is why the numbers came off
            the cards in the first place. */}
        {plan && span === 'lists' && (
          // The day on a phone, the week on a desktop — which is the split the
          // rest of this screen already makes, and for the same reason. A
          // desktop has no day view at all ("not really useful on a desktop")
          // because the glass holds all seven; a phone holds one, and tapping
          // Wednesday there has to put Wednesday on the screen.
          <>
            {/* Who is on call shows here too (Brent, 7 Dec 2026: Lists on a
                Saturday showed nothing for Mat's weekend) — the day's chip on a
                phone, the week's on-call people on a desktop. */}
            {(() => {
              const names = desktop
                ? [...new Set((plan.days || []).map(d => d.onCall).filter(Boolean))]
                : [(plan.days || []).find(d => d.date === activeDay)?.onCall].filter(Boolean)
              if (!names.length) return null
              return (
                <div data-lists-on-call style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: space.sm }}>
                  {names.map(n => <OnCallChip key={n} name={n} onOpen={() => onNavigate?.({ tab: 'me', sub: 'oncall' })} />)}
                </div>
              )
            })()}
            <ListOrder plan={plan} today={today} day={desktop ? null : activeDay} />
          </>
        )}

        {plan && span === 'week' && (plan.notes || (plan.keyFlags || []).length > 0) && (
          <>
            <Heading>Notes for the week</Heading>
            {plan.notes && (
              <div style={{ ...text('body'), color: colour.inkMuted, marginBottom: space.sm }}>
                {plan.notes}
              </div>
            )}
            {(plan.keyFlags || []).map((flag, i) => (
              <div key={i} style={{ ...text('body'), color: colour.inkMuted, marginBottom: space.xs }}>
                <strong style={{ color: colour.ink }}>{flag.label}:</strong> {flag.text}
              </div>
            ))}
          </>
        )}
      </div>

      {reading && (
        <GuideView
          guide={reading.guide}
          user={user}
          focus={reading.focus}
          onClose={() => setReading(null)} />
      )}

      {placing && (
        <ListPlace
          surgicalCase={placing}
          onSave={place => setListPlace(placing.id, place)}
          onClose={() => setPlacing(null)} />
      )}

      {adding && (
        <NewBooking
          spoken={spokenBooking}
          user={user}
          date={adding}
          // What is already booked that day, so the sheet can tell when a
          // second case wants a kit there is only one of. Passed from the plan
          // already on screen rather than fetched again.
          alreadyBooked={((plan?.days || []).find(d => d.date === adding)?.casesByHospital || [])
            .flatMap(g => g.cases)
            .filter(c => !c.cancelled)}
          start={addStart}
          onClose={() => { setAdding(null); setSpokenBooking(null); setAddStart('type') }}
          onCreated={() => load(window_, { quiet: true })} />
      )}

      {openTask && (
        <TaskSheet task={openTask} onDone={markTaskDone} onClose={() => setOpenTask(null)} />
      )}
      {openDue && (
        <TaskSheet kind="Project task" onClose={() => setOpenDue(null)}
          task={{
            id: openDue.id, what: openDue.task, who: openDue.assignee !== 'Unassigned' ? openDue.assignee : '',
            note: openDue.notes, date: openDue.due_date, addedBy: openDue.sourceMeetingTitle ? `${openDue.sourceMeetingTitle} (meeting)` : '',
            done: openDue.status === 'done', doneBy: openDue.doneBy,
            doneOn: openDue.doneAt ? String(openDue.doneAt).slice(0, 10) : ''
          }}
          onDone={(t, done) => markDueDone(openDue, done)} />
      )}
      {addingTask && (
        <NewTask
          user={user}
          date={addingTask}
          days={weekPlan?.days || []}
          preset={taskPreset}
          onClose={() => { setAddingTask(null); setTaskPreset(null) }}
          onCreated={() => load(window_, { quiet: true })} />
      )}

      {teamOpen && plan && (
        <TeamSheet date={teamDate} days={plan.days || []} away={plan.away || []}
          entries={statusEntries} user={user}
          onChanged={() => { loadStatuses(); load(window_, { quiet: true }) }}
          jobs={kitJobs(teamDay?.tasks)}
          renderJob={task => <TaskRow task={task} onDone={t => { setTeamOpen(false); openTaskSheet(t) }} />}
          notes={teamNotes(teamDay?.flags)}
          also={otherItemsWorthListing([...(teamDay?.nonSurgeonItems || []), ...(teamDay?.otherRollup || [])])}
          renderItem={item => <ItemRow item={item} />}
          onInbox={() => { setTeamOpen(false); setShowQueue(true) }}
          queueCount={queueCount}
          onClose={() => setTeamOpen(false)} />
      )}
      {choosing && (
        <BookingChooser when={`${weekdayName(choosing)} ${dayNum(choosing)} ${monthOf(choosing)}`} queueCount={queueCount}
          onClose={() => setChoosing(null)}
          onPick={via => {
            const day = choosing
            setChoosing(null)
            if (via === 'inbox') { setShowQueue(true); return }
            setAddStart(via); setAdding(day)
          }} />
      )}
      {showQueue && (
        <BookingQueue
          user={user}
          onClose={() => { setShowQueue(false); countQueue() }}
          // A booking accepted here lands on the calendar, so the week has to be
          // read again for it to appear.
          onAccepted={() => { countQueue(); load(window_, { quiet: true }) }} />
      )}


      {searching && (
        <CaseSearch user={user}
          onClose={() => setSearching(false)}
          onOpen={result => {
            setSearching(false)
            if (result.type === 'task') openTaskSheet(result)
            else setEditing({ id: result.id })
          }}
          // Anything else in the portal: go where it lives.
          onOpenPortal={result => {
            setSearching(false)
            if (result.type === 'inbox') { setShowQueue(true); return }
            if (result.type === 'chat') { onNavigate({ tab: 'me', sub: 'messages' }); return }
            // A usage opens its own page — details, items and the filed
            // documents — never the scanner (Brent, 11 Dec 2026).
            if (result.type === 'usage' && result.id) { setViewingUsage(result.id); return }
            if (result.type === 'resupply' && result.usageId) { setViewingUsage(result.usageId); return }
            const scan = result.type === 'usage' ? 'usage' : result.type === 'resupply' ? 'resupply' : result.kind
            if (scan) saveScanKind(scan)
            if (result.type === 'screen') onNavigate(result.to)
            else if (scan) onNavigate({ tab: 'scan' })
            else if (result.type === 'kit' || result.type === 'trayline') onNavigate({ tab: 'kit', sub: 'kitroom' })
            else if (result.type === 'pref') onNavigate({ tab: 'kit', sub: 'guides' })
          }} />
      )}

      {viewingUsage && <UsageView id={viewingUsage} user={user} onClose={() => setViewingUsage(null)} />}

      {editing && (
        <EditBooking
          eventId={editing.id}
          user={user}
          // "The preferences button could be inside the booking itself." It
          // opens the guide reader on this page, so the sheet is handed the
          // same two functions the card used to carry.
          onPreferences={surgicalCase => { setEditing(null); openPreferences(surgicalCase) }}
          hasPreferences={hasPreferences}
          onClose={() => setEditing(null)}
          // Straight back to the calendar for the truth, rather than patching
          // what is on screen from the response: the plan derives a case from
          // the whole week, and a save can change how it groups.
          onSaved={() => load(window_, { quiet: true })} />
      )}
    </Page>
    </InSituProvider>
  )
}
