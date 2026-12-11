import React, { useState, useEffect, useCallback } from 'react'
import { useBackLayer } from '../../backButton.js'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius } from '../../design/tokens.js'
import { STAFF } from '../../staffConfig.js'
import { weekOf, withinWeek } from '../../clinicalPlan/teamLeader.js'

// ─── Who is team leader this week ────────────────────────────────────────────
// It used to be a calendar entry somebody had to remember to move, so it
// drifted — Mat was showing as team leader through a week he spent on TOIL.
//
// Anyone on the team can change it. Not admin-only on purpose: the person who
// knows the rota has changed is usually the one it changed to, and making them
// ask somebody else is how a rota goes stale in the first place.
//
// It sits on the week, because that is the screen the duty leader lives on and
// the question "who is it this week" is asked while looking at the week.

/** 2026-11-06 → Fri 6 Nov. */
function longDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''))
  if (!m) return ''
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return `${names[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${shortDate(day)}`
}

/** 2026-10-19 → 19 Oct. The week, said the way somebody would say it. */
function shortDate(day) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''))
  return m ? `${Number(m[3])} ${months[Number(m[2]) - 1]}` : ''
}

// `day` (Brent, 4 Nov 2026): the same control as a small chip under one day's
// date — "a daily editable tab in the days (underneath the date)". The week's
// rota stays the default; the sheet changes this day only unless "Whole week"
// is chosen. `leader` is then that day's leader, `weekLeader` the week's.
// `sheetOnly` (Brent, 7 Nov 2026: "make the team leader tile at the top
// editable"): just the sheet, already open — for the "leading" tile in the
// Cases band — closed with `onSheetClose`.
// "11:30am–2:30pm" → "11:30–2:30pm" — short enough for the chip.
function shortTimes(t) {
  return String(t).replace(/(\d)(am|pm)\s*([–-])\s*(\d[^,]*?)(am|pm)/gi, (m, a, ap1, dash, b, ap2) => ap1.toLowerCase() === ap2.toLowerCase() ? `${a}${dash}${b}${ap2}` : m)
}

export default function TeamLeaderStrip({ leader, away = [], onChange, week, today, hour, day, weekLeader, onChangeWeek, sheetOnly = false, onSheetClose, onOpenGuide }) {
  const monday = weekOf(week) || weekOf(today)
  const [openState, setOpenState] = useState(sheetOnly)
  const open = openState
  const setOpen = value => {
    setOpenState(value)
    if (!value && sheetOnly) onSheetClose?.()
  }
  useBackLayer(Boolean(open), () => setOpen(false))
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState('day')
  const forDay = Boolean(day) && scope === 'day'

  // Set as leader and on leave the same week. Two facts the app held at once
  // and never compared, which is how Mat was Spine Team Leader through a week
  // he spent on TOIL.
  //
  // On a day's chip, away means away *that day* (Toni, 8 Nov 2026: Ben showed
  // "On leave" on Tue 3, Wed 4 and Fri 13 because his leave ran Thu 5 – Mon 9;
  // the chip was asking "away at all this week?"). The week strip, with no
  // day, still asks about the week.
  // Away for part of a day (a timed entry, `hours`) is not away for the day
  // (Brent, 11 Dec 2026: a 12–2:30 meeting showed "Lead Mat Away"). The chip
  // gives the hours instead; on the week, only whole days count.
  const partOf = email => {
    if (!day) return ''
    const p = away.find(x => x.email === email && (x.days || []).includes(day))
    return p?.hours?.[day] || ''
  }
  const isAway = email => away.some(p => p.email === email
    && (!day || !Array.isArray(p.days) || p.days.includes(day))
    && !(day ? p.hours?.[day] : Array.isArray(p.days) && p.days.length && p.days.every(d => p.hours?.[d])))
  const leaderAway = leader?.email && isAway(leader.email)
  // "On leave", or "Away" / "RDO" for a training day or an RDO — not leave,
  // but not here either (Brent, 24 Nov 2026).
  const awayWord = email => {
    const p = away.find(x => x.email === email)
    const days = day ? [day] : (p?.days || [])
    const words = days.map(d => p?.why?.[d]).filter(Boolean)
    if (!words.length || words.includes('Leave')) return 'On leave'
    return words[0]
  }
  const awayPhrase = email => ({ 'On leave': 'on leave', RDO: 'on an RDO' })[awayWord(email)] || 'away'
  // Somebody other than whoever the standing rota names.
  const covering = leader?.source === 'set'
    && leader?.rostered && leader.rostered.email !== leader.email

  async function choose(email) {
    setBusy(true)
    setOpen(false)
    const change = day && scope === 'week' && onChangeWeek ? onChangeWeek : onChange
    await Promise.resolve(change(email)).catch(() => {})
    setBusy(false)
  }

  // Whether the week being looked at is the one running now. On a future week
  // the leader is an arrangement rather than a fact, and saying "Ben is team
  // leader" about next week would be a small lie.
  const thisWeek = monday === weekOf(today)
  const onDuty = thisWeek && withinWeek(today, hour)

  // "It shouldn't say 'Team leader, that week'. That doesn't make sense."
  //
  // It was trying to say "the leader of the week you are looking at, which is
  // not the week you are in" — a distinction worth drawing and not worth that
  // sentence. The week says which week instead, which is the thing a reader
  // actually wanted to know.
  const label = thisWeek ? 'Team leader' : `Team leader · w/c ${shortDate(monday)}`

  // "Team leader is listed at the top and gets missed, make it with a green
  // outline or similar to make it clear."
  //
  // It was a grey hairline the same as everything else on the page, which is
  // what made it furniture. Green where somebody is set, amber where they are
  // set and away — the warning still wins, because a leader on leave is the
  // state worth noticing above all the others.
  const tone = leaderAway
    ? { line: colour.warningLine, fill: colour.warningSoft }
    : leader
      ? { line: colour.accent, fill: colour.accentSoft }
      : { line: colour.line, fill: 'transparent' }

  const chip = day && (
    <button type="button" onClick={() => { setScope('day'); setOpen(true) }} disabled={busy}
      aria-label={`Team leader: ${leader?.firstName || leader?.name || 'nobody set'}. Change.`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer',
        minHeight: 32, padding: '0 10px', borderRadius: radius.pill,
        border: `1px solid ${leaderAway ? colour.warningLine : colour.line}`,
        background: leaderAway ? colour.warningSoft : colour.surface,
        ...text('caption'), color: colour.ink, opacity: busy ? 0.6 : 1, whiteSpace: 'nowrap'
      }}>
      <span style={{ color: colour.inkFaint }}>Lead</span>
      <strong>{leader?.firstName || leader?.name || '—'}</strong>
      {leaderAway && <span style={{ color: colour.warning, fontWeight: 700 }}>{awayWord(leader.email)}</span>}
      {!leaderAway && leader?.email && partOf(leader.email) && (
        <span data-leader-part-away style={{ color: colour.inkFaint }}>{`· out ${shortTimes(partOf(leader.email))}`}</span>
      )}
      <span aria-hidden="true" style={{ color: colour.inkFaint }}>✎</span>
    </button>
  )

  return (
    <>
      {sheetOnly ? null : chip || <button onClick={() => setOpen(true)} disabled={busy}
        // The word "Change" used to sit at the end of the row and carry this.
        // It became a chevron to match the other cards, so the button has to
        // say what it does somewhere a screen reader can reach.
        aria-label={`Team leader: ${leader?.firstName || leader?.name || 'nobody set'}. Change.`}
        style={{
          display: 'flex', alignItems: 'center', gap: space.sm, width: '100%',
          textAlign: 'left', cursor: 'pointer', marginBottom: space.md,
          // Matched to the bookings inbox below it. This used to be white on
          // navy because it sat in the header; on the page it has to be a
          // card like the other things you can open from here.
          background: tone.fill,
          // Two pixels, not one. A hairline in the accent colour reads as the
          // same grey card from arm's length, which is where this is read.
          border: `2px solid ${tone.line}`,
          borderRadius: radius.card, padding: space.sm,
          opacity: busy ? 0.6 : 1
        }}>
        <span style={{
          ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint
        }}>
          {label}
        </span>
        <span style={{ ...text('bodyStrong'), color: colour.ink, flex: 1, minWidth: 0 }}>
          {leader?.firstName || leader?.name || 'Nobody set'}
          {/* Said out loud, because "Brent is covering for Mat" and "it is
              Brent's turn" are different facts and the second is not true. */}
          {covering && (
            <span style={{ ...text('caption'), color: colour.inkFaint, fontWeight: 400 }}>
              {' '}covering for {leader.rostered.firstName}
            </span>
          )}
        </span>
        {/* Only while they are actually on. Outside Monday seven to Friday
            five the weekend belongs to the on-call rota, which is a different
            job and a different person. */}
        {leaderAway && (
          <span style={{
            ...text('micro'), textTransform: 'uppercase', color: colour.warning
          }}>{awayWord(leader.email)}</span>
        )}
        {onDuty && !leaderAway && (
          <span style={{
            ...text('micro'), textTransform: 'uppercase', color: colour.accent
          }}>On now</span>
        )}
        <span style={{ ...text('body'), color: colour.inkFaint }}>›</span>
      </button>}

      {open && (
        <Overlay>
          <div onClick={() => setOpen(false)} style={{
            position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 3000,
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center'
          }}>
            <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Team leader"
              className="tm-sheet"
              style={{
                background: colour.canvas, width: '100%', maxWidth: 460,
                borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`,
                display: 'flex', flexDirection: 'column'
              }}>
              <div style={{
                padding: `${space.md}px ${space.md}px ${space.sm}px`,
                borderBottom: `1px solid ${colour.line}`
              }}>
                {/* A way out without changing anything (Brent, 25 Nov 2026: "no option
                    to exit it without editing"). */}
                <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
                  <div style={{ ...text('heading'), color: colour.ink, flex: 1 }}>Team leader</div>
                  <button type="button" data-leader-close onClick={() => setOpen(false)} aria-label="Close without changing"
                    style={{ minHeight: 36, padding: `0 ${space.md}px`, borderRadius: radius.pill, border: `1px solid ${colour.line}`, background: colour.surface, cursor: 'pointer', ...text('bodyStrong'), color: colour.ink }}>
                    Close
                  </button>
                </div>
                {day && (
                  <div role="tablist" aria-label="Change it for" style={{ display: 'flex', gap: 4, margin: '6px 0' }}>
                    {[['day', 'This day only'], ['week', 'Their whole turn']].map(([id, label]) => (
                      <button key={id} type="button" role="tab" aria-selected={scope === id} onClick={() => setScope(id)}
                        style={{
                          flex: 1, minHeight: 36, cursor: 'pointer', borderRadius: radius.pill,
                          border: `1px solid ${scope === id ? colour.accent : colour.line}`,
                          background: scope === id ? colour.accentSoft : colour.surface,
                          ...text('caption'), fontWeight: 700, color: scope === id ? colour.accentDeep : colour.inkMuted
                        }}>{label}</button>
                    ))}
                  </div>
                )}
                <div style={{ ...text('caption'), color: colour.inkFaint }}>
                  {/* A turn runs Friday to Thursday: the handover is on the
                      Friday, so the new leader has the cases for the week
                      ahead in hand (Brent, 5 Nov 2026). */}
                  {forDay ? `${longDay(day)} · 7am to 5pm`
                    : weekLeader?.turn ? `${longDay(weekLeader.turn)} to ${longDay(weekLeader.ends)}`
                      : `Friday to Thursday`}
                  {day && (() => {
                    const wk = weekLeader
                    const cover = wk?.source === 'set' && wk?.rostered && wk.rostered.email !== wk.email
                    return cover ? <> · {wk.firstName} covering for {wk.rostered.firstName} this turn</> : null
                  })()}
                  {leader?.rostered && (
                    <> · rostered: <strong>{leader.rostered.firstName}</strong></>
                  )}
                </div>
              </div>

              <div style={{ padding: space.md, overflowY: 'auto', overflowX: 'hidden', flex: 1 }}>
                {leaderAway && (
                  <div style={{
                    background: colour.warningSoft, border: `1px solid ${colour.warningLine}`,
                    borderRadius: radius.control, padding: space.sm, marginBottom: space.sm,
                    ...text('caption'), color: colour.ink, lineHeight: 1.5
                  }}>
                    {leader.firstName} is {awayPhrase(leader.email)} this week. Somebody else needs it.
                  </div>
                )}

                {STAFF.filter(s => s.isClinicalTeam || s.division === 'Spine').map(person => {
                  const on = (forDay || !day ? leader : weekLeader)?.email === person.email
                  const unavailable = isAway(person.email)
                  return (
                    <button key={person.email} onClick={() => choose(person.email)}
                      // Not disabled. Somebody taking a day of their leave back
                      // to cover is a real thing, and an app that refuses it
                      // outright is an app people work around. It says so
                      // instead, which is what was missing.
                      style={{
                        display: 'flex', alignItems: 'center', gap: space.md, width: '100%',
                        textAlign: 'left', cursor: 'pointer', marginBottom: space.sm,
                        minHeight: 52, padding: `0 ${space.md}px`, borderRadius: radius.card,
                        border: `1.5px solid ${on ? colour.accent : colour.line}`,
                        background: on ? colour.accentSoft : colour.surface,
                        opacity: unavailable && !on ? 0.55 : 1
                      }}>
                      <span style={{ flex: 1, ...text('bodyStrong'), color: colour.ink }}>
                        {person.firstName}
                        <span style={{ ...text('caption'), color: colour.inkFaint, fontWeight: 400 }}>
                          {' · '}{unavailable ? `${awayPhrase(person.email)} ${day ? 'this day' : 'this week'}` : partOf(person.email) ? `out ${shortTimes(partOf(person.email))}` : person.role}
                        </span>
                      </span>
                      {on && <span style={{ ...text('bodyStrong'), color: colour.accentDeep }}>✓</span>}
                    </button>
                  )
                })}

                {/* Clearing a cover puts the rota back, rather than leaving
                    the week with nobody on it. A standing rota means there is
                    always an answer unless somebody says otherwise. */}
                <button onClick={() => choose(null)}
                  style={{
                    width: '100%', minHeight: 44, marginTop: space.sm, cursor: 'pointer',
                    borderRadius: radius.control, border: `1px solid ${colour.line}`,
                    background: 'transparent', ...text('caption'), color: colour.inkMuted
                  }}>
                  {forDay
                    ? `Back to the turn's leader${weekLeader?.firstName ? ` — ${weekLeader.firstName}` : ''}`
                    : (day ? weekLeader : leader)?.rostered
                      ? `Back to the roster — ${(day ? weekLeader : leader).rostered.firstName}`
                      : 'Nobody this turn'}
                </button>
                {/* The leader's playbook and run-sheet, with the cases it is
                    about (Brent, 12 Nov 2026 — it was under Kit). */}
                {onOpenGuide && (
                  <button data-open-leader-guide onClick={onOpenGuide}
                    style={{
                      width: '100%', minHeight: 44, marginTop: space.sm, cursor: 'pointer',
                      borderRadius: radius.control, border: `1px solid ${colour.accent}`,
                      background: colour.accentSoft, ...text('caption'), fontWeight: 700, color: colour.accentDeep
                    }}>
                    Team leader guide and run-sheet
                  </button>
                )}
              </div>
            </div>
          </div>
        </Overlay>
      )}
    </>
  )
}
