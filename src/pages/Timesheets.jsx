import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useBackLayer } from '../backButton.js'
import { useLiveRefresh } from '../liveRefresh.js'
import { Page, Header, Overlay } from '../design/Shell.jsx'
import { colour as tokenColour, text as typeToken } from '../design/tokens.js'
import { useIsDesktop } from '../design/viewport.js'
import { toilOverflow, overtimeOverflow, overtimeKeyOf, contractFor, fortnightBalance, spreadShortfall } from '../timesheetRules.js'
import { holidaysAmong } from '../publicHolidays.js'
import { workPatternFor } from '../staffConfig.js'
import { onCallAdHoc } from '../clinicalPlan/onCall.js'
import { TOIL_TAKEN, SPECIAL_TAKEN, earnsToil, specialLeaveTypeFor, specialTakenCheck, totalOf, toilTakenCheck } from '../timesheetLeave.js'


// Points at the shared tokens rather than redefining them, so this screen
// cannot drift from the rest of the app. Amber and purple stay local: here they
// are data categories (overtime, on-call), not decoration.
const NAVY = tokenColour.navy
const TEAL = tokenColour.accent
const BLUE = tokenColour.navySoft
const AMBER = '#f59e0b'
const PURPLE = '#8e24aa'
const MUTED = tokenColour.inkFaint
const shortDay = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const BORDER = tokenColour.line

const COLOURS = { navy: NAVY, teal: TEAL, blue: BLUE, amber: AMBER, purple: PURPLE }
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const STANDARD_DAY = 7.6

// ─── Helpers (mirror api/_timesheetValidate.js) ──────────────

function round2(n) { return Math.round(n * 100) / 100 }

/**
 * The on-call row with the roster laid in (Brent, 21 Dec 2026): every day the
 * person has not changed is the calendar's; their own days stand, 0 included.
 */
export function withRoster(entries, roster, own) {
  const mine = new Set(own || [])
  const row = Object.fromEntries(Object.entries(roster || {}).filter(([d, h]) => !mine.has(d) && Number(h) > 0))
  for (const d of mine) {
    if (entries?.on_call && d in entries.on_call) row[d] = entries.on_call[d]
    else row[d] = 0
  }
  const next = { ...entries }
  if (Object.keys(row).length) next.on_call = row
  else delete next.on_call
  return next
}

function computeTotals(entries, categories, days) {
  const byDay = {}, byCategory = {}
  let totalHours = 0, callouts = 0
  for (const cat of categories) {
    const cell = entries[cat.key] || {}
    let sum = 0
    for (const day of days) {
      const v = Number(cell[day] || 0)
      if (!v) continue
      sum += v
      // On-call is an allowance, not time worked — kept out of the hours (mirrors api/_timesheetValidate.js).
      if (cat.unit === 'hours' && cat.key !== 'on_call') { byDay[day] = (byDay[day] || 0) + v; totalHours += v }
    }
    if (sum) byCategory[cat.key] = round2(sum)
    if (cat.unit === 'count') callouts += sum
  }
  const weekHours = [0, 1].map(w => round2(days.slice(w * 7, w * 7 + 7).reduce((s, d) => s + (byDay[d] || 0), 0)))
  return { byDay, byCategory, totalHours: round2(totalHours), callouts: round2(callouts), weekHours }
}

function dayNumber(dateStr) { return Number(dateStr.slice(8, 10)) }
function isWeekend(index) { return index % 7 >= 5 }

// ─── Number pad ──────────────────────────────────────────────


/**
 * One cell of the grid.
 *
 * On a phone it is a button that opens the number pad: the cells are about
 * 40px wide and typing into one is worse than tapping a big keypad.
 *
 * On a desktop it is an input you type into. Toni enters a fortnight on a
 * laptop with a number pad under her hands and had to click a cell, click
 * seven digits and click save, for every one — which is slower than the paper
 * it replaced and was reported, fairly, as painful.
 *
 * Tab moves across the week, because the inputs are in day order in the
 * document. Enter moves down to the same day in the next category, which is
 * the other way somebody fills this in. Focusing selects what is there, so
 * typing replaces rather than appending to a number already in the box.
 */
/**
 * Over or under the fortnight, asked before submit (Brent, 14 Nov 2026).
 * Over: bank the extra as TOIL, or keep it as paid hours. Under: take TOIL to
 * make it up (up to the balance), or leave it short.
 */
function FortnightQuestion({ balance, choice, available, canOvertime, toilKinds = [], onBank, onOvertime, onTake, onShort }) {
  const btn = on => ({ flex: 1, padding: '11px 8px', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? TEAL : BORDER}`, background: on ? TEAL : 'white', color: on ? 'white' : NAVY })
  if (balance.kind === 'over') {
    return (
      <div data-fortnight-question="over" style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 14, marginBottom: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, marginBottom: 4 }}>You're {balance.hours}h over your {balance.limit}h fortnight</div>
        {/* Brent, 29 Nov 2026: "bank the hours as TOIL and this is the default
            option. Otherwise they must request approval for overtime from
            Erin". There is no "keep as paid hours". */}
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10, lineHeight: 1.45 }}>The extra is banked as TOIL{canOvertime ? ' unless you ask Erin to approve it as overtime instead' : ''}.</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {toilKinds.length > 1
            ? toilKinds.map((k, i) => (
              <button key={k.key} type="button" data-bank-toil={k.key} onClick={() => onBank(k.key)} style={btn(choice === `bank:${k.key}` || (!choice && i === 0))}>Bank {balance.hours}h as {k.short} TOIL</button>
            ))
            : <button type="button" data-bank-toil onClick={() => onBank(null)} style={btn(!choice || choice === 'bank')}>Bank {balance.hours}h as TOIL</button>}
          {canOvertime && <button type="button" data-claim-overtime onClick={onOvertime} style={{ ...btn(choice === 'overtime'), flexBasis: '100%' }}>Ask Erin to approve {balance.hours}h overtime</button>}
        </div>
        {choice === 'overtime' && (
          <div data-overtime-note style={{ fontSize: 12.5, color: MUTED, marginTop: 8, lineHeight: 1.45 }}>
            Sent to Erin as an overtime request (double time). She approves it when she approves your timesheet; if she doesn't, the hours are banked as TOIL.
          </div>
        )}
      </div>
    )
  }
  const canTake = available == null ? balance.hours : Math.max(0, Math.min(balance.hours, available))
  return (
    <div data-fortnight-question="under" style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 14, marginBottom: 12 }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, marginBottom: 4 }}>You're {balance.hours}h under your {balance.limit}h fortnight</div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10, lineHeight: 1.45 }}>
        {canTake > 0
          ? <>Take TOIL to make it up?{available != null ? ` You have ${available}h available.` : ''}</>
          : 'You have no TOIL available to make it up.'}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        {canTake > 0 && <button type="button" data-take-toil onClick={() => onTake(canTake)} style={btn(choice === 'take')}>Take {canTake}h TOIL</button>}
        <button type="button" data-leave-short onClick={onShort} style={btn(choice === 'short')}>Leave it short</button>
      </div>
    </div>
  )
}

function GridCell({ desktop, value, tint, weekend, onOpen, onSet, cellRef, onEnter, onMove }) {
  // What is being typed, which is not always a number yet.
  //
  // The bug this fixes: the cell showed `value`, and the parent turned every
  // keystroke into Number(raw) before handing it back. Type "7", then ".", and
  // the parent stored Number("7.") — which is 7 — so the point was wiped on
  // the very next render. 7.6 was unreachable, and a full day is 7.6 hours, so
  // the one number everybody needed most was the one that could not be typed.
  //
  // The draft holds the half-finished string while the cell has focus; the
  // parent still gets a number, so the fortnight's total keeps up as you type.
  //
  // Declared above the branch below, not after it. A hook that only runs on
  // one side of an early return changes the hook count when somebody drags a
  // window across 1024px, and React takes the page down for it.
  const [draft, setDraft] = useState(null)

  // A value that no longer agrees with the draft came from somewhere else —
  // an undo, or the standard-week fill — so the draft is stale and the cell
  // would otherwise keep showing a number that has already been taken back.
  // While typing, "7." and 7 agree, so this leaves the draft alone.
  useEffect(() => {
    if (draft !== null && Number(draft || 0) !== Number(value || 0)) setDraft(null)
    // Only when the stored value moves. Watching the draft would undo typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  if (!desktop) {
    return (
      <button onClick={onOpen}
        style={{
          padding: '11px 0', borderRadius: 8, cursor: 'pointer', fontSize: 14,
          fontWeight: value ? 700 : 400,
          background: value ? tint : (weekend ? 'rgba(4,39,70,0.035)' : 'white'),
          color: value ? 'white' : 'rgba(26,43,74,0.25)',
          border: value ? 'none' : `1px solid ${BORDER}`
        }}>
        {value ?? '·'}
      </button>
    )
  }

  return (
    <input
      ref={cellRef}
      type="text"
      inputMode="decimal"
      value={draft ?? (value ?? '')}
      onFocus={e => e.target.select()}
      onBlur={() => setDraft(null)}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); setDraft(null); onEnter?.() }
        // Arrows keep the number and move on (Brent, 15 Nov 2026: "the arrows
        // should act as enter and take you to the next cell").
        const dir = { ArrowRight: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up' }[e.key]
        if (dir && onMove) { e.preventDefault(); setDraft(null); onMove(dir) }
        if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
      }}
      onChange={e => {
        const raw = e.target.value.trim()
        if (raw === '') { setDraft(''); return onSet('') }
        // Anything that is not a number is simply not entered — no error, no
        // flash. A stray keystroke in a grid of boxes should do nothing.
        if (!/^\d*\.?\d*$/.test(raw)) return
        setDraft(raw)
        onSet(raw)
      }}
      style={{
        width: '100%', minHeight: 42, textAlign: 'center', boxSizing: 'border-box',
        padding: '0 2px', borderRadius: 8, fontSize: 16,
        fontWeight: value ? 700 : 400, fontFamily: 'inherit', outline: 'none',
        background: value ? tint : (weekend ? 'rgba(4,39,70,0.035)' : 'white'),
        color: value ? 'white' : NAVY,
        border: value ? `1px solid ${tint}` : `1px solid ${BORDER}`
      }} />
  )
}

function NumberPad({ cell, categories, onSet, onClose, onNext }) {
  const category = categories.find(c => c.key === cell.categoryKey)
  const [value, setValue] = useState(cell.value ? String(cell.value) : '')
  const isCount = category?.unit === 'count'

  const press = k => setValue(v => {
    if (k === '.') return v.includes('.') ? v : (v === '' ? '0.' : v + '.')
    if (v === '0') return k
    return (v + k).slice(0, 5)
  })

  const quick = isCount ? [1, 2, 3] : [STANDARD_DAY, 4, 8, 12]

  return (
    <Overlay>
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.55)', zIndex: 2000, display: 'flex', alignItems: 'flex-end' }}
      onClick={onClose}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: 'white', width: '100%', borderRadius: '18px 18px 0 0', padding: '18px 16px calc(18px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: NAVY }}>{category?.label}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>{DAY_NAMES[cell.dayIndex % 7]} {cell.day.slice(8, 10)}/{cell.day.slice(5, 7)}</div>
        </div>
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>
          {isCount ? 'Number of callouts' : 'Hours'}{category?.hint ? ` · ${category.hint}` : ''}
        </div>

        {/* Entered in one unit, paid in another. A call-in is counted; if its
            Xero pay item is set up in hours then entering 1 records one hour
            instead of one call-in, and the person short-changed is the one who
            got out of bed. The app cannot fix the pay item from here, so it
            says so where somebody is about to type the number. */}
        {category?.mismatch && (
          <div style={{
            background: '#fdecea', color: '#c0392b', border: '1px solid #f5c6cb',
            borderRadius: 10, padding: 10, fontSize: 12.5, lineHeight: 1.45,
            marginBottom: 12
          }}>
            ⚠ {category.mismatch}
          </div>
        )}

        {/* Xero takes this pay item only in the pay run, not on a timesheet. */}
        {category?.timesheetOk === false && (
          <div data-pay-run-only style={{ color: MUTED, fontSize: 12.5, lineHeight: 1.45, marginBottom: 12 }}>
            Recorded here and paid through the pay run — Xero does not take this pay item on a timesheet.
          </div>
        )}

        <div style={{ background: tokenColour.canvas, borderRadius: 12, padding: '16px 18px', marginBottom: 12, textAlign: 'right', fontSize: 32, fontWeight: 700, color: NAVY, minHeight: 64, boxSizing: 'border-box' }}>
          {value || '0'}<span style={{ fontSize: 16, color: MUTED, marginLeft: 6 }}>{isCount ? '' : 'h'}</span>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          {quick.map(q => (
            <button key={q} onClick={() => setValue(String(q))}
              style={{ flex: 1, padding: '9px 0', background: '#eef4f3', color: TEAL, border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
              {q}{isCount ? '' : 'h'}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', isCount ? '' : '.', '0', '⌫'].map((k, i) => (
            <button key={i} disabled={!k} onClick={() => k === '⌫' ? setValue(v => v.slice(0, -1)) : k && press(k)}
              style={{ padding: '16px 0', background: k ? 'white' : 'transparent', border: k ? `1px solid ${BORDER}` : 'none', borderRadius: 10, fontSize: 19, fontWeight: 600, color: NAVY, cursor: k ? 'pointer' : 'default' }}>
              {k}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button onClick={() => { onSet(0); onClose() }}
            style={{ flex: 1, padding: 14, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>
            Clear
          </button>
          <button onClick={() => { onSet(Number(value) || 0); onClose() }}
            style={{ flex: 2, padding: 14, background: onNext ? 'white' : TEAL, color: onNext ? TEAL : 'white', border: onNext ? `1px solid ${TEAL}` : 'none', borderRadius: 10, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
            Done
          </button>
          {/* Straight on to the next day, as the arrows do on a keyboard. */}
          {onNext && (
            <button data-pad-next onClick={() => { onSet(Number(value) || 0); onNext() }}
              style={{ flex: 2, padding: 14, background: TEAL, color: 'white', border: 'none', borderRadius: 10, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
              Next day ›
            </button>
          )}
        </div>
      </div>
    </div>
    </Overlay>
  )
}

// ─── On-call calculator ──────────────────────────────────────

function OnCallModal({ days, onApply, onClose }) {
  const [day, setDay] = useState(days[0])
  const [from, setFrom] = useState('17:00')
  const [to, setTo] = useState('07:00')

  const hours = useMemo(() => {
    const [fh, fm] = from.split(':').map(Number)
    const [th, tm] = to.split(':').map(Number)
    if ([fh, fm, th, tm].some(n => !Number.isFinite(n))) return 0
    let mins = (th * 60 + tm) - (fh * 60 + fm)
    if (mins <= 0) mins += 24 * 60 // crosses midnight
    return round2(mins / 60)
  }, [from, to])

  return (
    <Overlay>
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.55)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'white', borderRadius: 16, padding: 20, width: '100%', maxWidth: 380 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginBottom: 4 }}>On-call calculator</div>
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 16 }}>Overnight periods roll past midnight automatically.</div>
        <label style={{ fontSize: 12.5, fontWeight: 600, color: MUTED, textTransform: 'uppercase' }}>Night starting</label>
        <select value={day} onChange={e => setDay(e.target.value)} style={{ width: '100%', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 16, marginBottom: 12, background: 'white', color: NAVY }}>
          {days.map((d, i) => <option key={d} value={d}>{DAY_NAMES[i % 7]} {d.slice(8, 10)}/{d.slice(5, 7)}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          {[['From', from, setFrom], ['To', to, setTo]].map(([label, val, set]) => (
            <div key={label} style={{ flex: 1 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: MUTED, textTransform: 'uppercase' }}>{label}</label>
              <input type="time" value={val} onChange={e => set(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 16, boxSizing: 'border-box', color: NAVY }} />
            </div>
          ))}
        </div>
        <div style={{ background: '#f4eefa', color: PURPLE, borderRadius: 10, padding: '12px 14px', fontSize: 14, fontWeight: 700, textAlign: 'center', marginBottom: 14 }}>
          {hours} on-call hours
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 13, background: tokenColour.canvas, border: 'none', borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>Cancel</button>
          <button onClick={() => { onApply(day, hours); onClose() }} disabled={!hours}
            style={{ flex: 2, padding: 13, background: hours ? PURPLE : '#c8d2dc', color: 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: hours ? 'pointer' : 'default' }}>
            Add to timesheet
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  )
}

// ─── Toni's admin / scientific split ─────────────────────────

function SplitModal({ days, onApply, onClose }) {
  const [day, setDay] = useState(days[0])
  const [hours, setHours] = useState(String(STANDARD_DAY))
  const [pct, setPct] = useState(50)

  const total = Number(hours) || 0
  const admin = round2(total * pct / 100)
  const scientific = round2(total - admin)

  return (
    <Overlay>
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.55)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'white', borderRadius: 16, padding: 20, width: '100%', maxWidth: 380 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginBottom: 4 }}>Split a day</div>
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 16 }}>Divide the day between admin and scientific hours.</div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          <div style={{ flex: 2 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: MUTED, textTransform: 'uppercase' }}>Day</label>
            <select value={day} onChange={e => setDay(e.target.value)} style={{ width: '100%', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 16, background: 'white', color: NAVY }}>
              {days.map((d, i) => <option key={d} value={d}>{DAY_NAMES[i % 7]} {d.slice(8, 10)}/{d.slice(5, 7)}</option>)}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: MUTED, textTransform: 'uppercase' }}>Hours</label>
            <input type="number" step="0.1" value={hours} onChange={e => setHours(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 16, boxSizing: 'border-box', color: NAVY }} />
          </div>
        </div>
        <input type="range" min="0" max="100" step="5" value={pct} onChange={e => setPct(Number(e.target.value))}
          style={{ fontSize: 16, width: '100%', marginBottom: 8, accentColor: NAVY }} />
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <div style={{ flex: 1, background: '#eaeff4', color: NAVY, borderRadius: 10, padding: '11px 12px', textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.4px', opacity: 0.7 }}>Admin {pct}%</div>
            <div style={{ fontSize: 19, fontWeight: 700 }}>{admin}h</div>
          </div>
          <div style={{ flex: 1, background: '#eaf4fc', color: BLUE, borderRadius: 10, padding: '11px 12px', textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.4px', opacity: 0.7 }}>Scientific {100 - pct}%</div>
            <div style={{ fontSize: 19, fontWeight: 700 }}>{scientific}h</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 13, background: tokenColour.canvas, border: 'none', borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>Cancel</button>
          <button onClick={() => { onApply(day, admin, scientific); onClose() }} disabled={!total}
            style={{ flex: 2, padding: 13, background: total ? TEAL : '#c8d2dc', color: 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: total ? 'pointer' : 'default' }}>
            Apply split
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  )
}

// ─── Main ────────────────────────────────────────────────────

function shortRange(start, end) {
  const f = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${f(start)} – ${f(end)}`
}

export default function Timesheets({ user, onBack, actAs = null }) {
  // "Try it as…" (Brent, 15 Nov 2026): an admin opening someone else's
  // timesheet. Every request carries `as`; drafts are not saved.
  const asQ = actAs ? `&as=${encodeURIComponent(actAs)}` : ''
  // Whether this person is one payroll expects a timesheet from. An admin can
  // open the screen without being on it — to check it, or to sit with somebody
  // stuck on it — but submitting posts to Xero, so it is not theirs to press.
  const canSubmit = user?.staff?.hasTimesheets === true
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [categories, setCategories] = useState([])
  const [period, setPeriod] = useState(null)
  const [choices, setChoices] = useState([])
  const [entries, setEntries] = useState({})
  const [activeWeek, setActiveWeek] = useState(0)
  const [padCell, setPadCell] = useState(null)
  // Every desktop cell, so Enter can move down a column.
  const cellRefs = useRef({})
  // Typed cells on a desktop, a tapped number pad on a phone. Different
  // hardware, different right answer — see GridCell.
  const desktop = useIsDesktop()
  const [showOnCall, setShowOnCall] = useState(false)
  const [showSplit, setShowSplit] = useState(false)
  useBackLayer(Boolean(padCell), () => setPadCell(null))
  useBackLayer(showSplit, () => setShowSplit(false))
  const [callIns, setCallIns] = useState([])
  const [dismissedCallIns, setDismissedCallIns] = useState([])
  // How long each call-in ran, keyed by the calendar event. The allowance
  // covers five hours and double time starts after that, so the claim is not
  // complete without it.
  // The on-call weekends this fortnight, read off the calendar roster with the
  // hours already worked out. Offered rather than filled in: the roster gets
  // amended and the person filing is the one who knows whether it was them.
  const [onCall, setOnCall] = useState(null)
  const [onCallDone, setOnCallDone] = useState(false)
  // The on-call days the person changed themselves (Brent, 21 Dec 2026).
  // Every other day is the calendar's roster, read again every minute.
  const [onCallOwn, setOnCallOwnState] = useState([])
  const ownRef = useRef([])
  const setOnCallOwn = useCallback(list => { ownRef.current = list; setOnCallOwnState(list) }, [])
  // What this person has in the TOIL bank. Worked out by the app from the
  // timesheets it has filed and the TOIL leave it has sent to Xero, because
  // Xero accrues nothing from a timesheet line.
  const [toil, setToil] = useState(null)
  // Approved leave on the days of this period, from the leave store, so it
  // shows on the timesheet and the standard week does not claim it again.
  const [leaveDays, setLeaveDays] = useState({})
  // The leave on this fortnight by type — the portal's and Xero's own — shown
  // as rows on the grid (Brent, 12 Nov 2026), and what TOIL can be taken.
  const [periodLeave, setPeriodLeave] = useState({ rows: [], pending: [], total: 0, byDay: {} })
  const [toilRoom, setToilRoom] = useState(null)
  const [specialRoom, setSpecialRoom] = useState(null)
  // Every pay item, invented, so the whole screen can be looked at. Brent's own
  // Xero template has one rate on it, so without this the screen he checks is
  // not the screen anybody uses.
  const [demo, setDemo] = useState(false)
  const [savedAt, setSavedAt] = useState('')
  const [dryRunResult, setDryRunResult] = useState(null)
  const [stage, setStage] = useState('entry')
  const [submitted, setSubmitted] = useState(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState([])

  const authHeaders = useMemo(() => ({ Authorization: `Bearer ${user?.token || ''}` }), [user])

  // Re-reads when the demo switch moves, which is the only thing that
  // changes which pay items come back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { boot() }, [demo])

  // The roster again every minute while the timesheet is open and in view.
  useLiveRefresh(() => { if (period?.start && stage === 'entry' && !actAs) loadCallIns(period.start) }, [period?.start, stage, actAs])

  // The calendar's on-call roster and the call-ins it implies. Read when the
  // timesheet opens and again every minute it is in view, so a swap or cover
  // entered in the calendar reaches the timesheet (Brent, 21 Dec 2026: "the
  // portal as a single source of truth"). Days the person changed stay theirs.
  function loadCallIns(periodStart) {
    return fetch(`/api/timesheet/agent?action=callins&periodStart=${periodStart}${asQ}`, { headers: authHeaders })
      .then(r => r.json())
      .then(d => {
        if (d.error) return
        setCallIns(d.suggestions || [])
        setOnCall(d.onCall || null)
        if (d.onCall) setEntries(prev => withRoster(prev, d.onCall.byDay || {}, ownRef.current))
        // Logged on the server just now (Brent, 7 Nov 2026): put the same
        // call-ins on the grid on screen, which was read before they were.
        if (d.logged?.length) {
          setEntries(prev => {
            const row = { ...(prev.call_in || {}) }
            for (const c of d.logged) row[c.day] = (Number(row[c.day]) || 0) + 1
            return { ...prev, call_in: row }
          })
        }
      })
      .catch(() => {})
  }

  async function boot(periodStart) {
    setLoading(true); setError('')
    try {
      const res = await fetch(
        `/api/timesheet/agent?action=payitems${demo ? '&demo=1' : ''}${periodStart ? `&periodStart=${periodStart}` : ''}${asQ}`, { headers: authHeaders })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setCategories(data.categories)
      setPeriod(data.period)
      setChoices(data.choices || [])
      setEntries({}); setSavedAt(''); setOnCallOwn([])
      setCallIns([]); setOnCall(null); setLeaveDays({}); setToilRoom(null); setSpecialRoom(null)
      setPeriodLeave({ rows: [], pending: [], total: 0, byDay: {} })
      setStage('entry'); setDryRunResult(null); setSubmitted(null)

      const [draftRes, mineRes] = await Promise.all([
        fetch(`/api/timesheet/agent?action=draft&periodStart=${data.period.start}${asQ}`, { headers: authHeaders }).then(r => r.json()),
        fetch(`/api/timesheet/agent?action=mine${asQ}`, { headers: authHeaders }).then(r => r.json())
      ])
      const hasDraft = draftRes.draft?.periodStart === data.period.start
      if (hasDraft) {
        setEntries(draftRes.draft.entries || {})
        setSavedAt(draftRes.draft.savedAt || '')
        setOnCallOwn(Array.isArray(draftRes.draft.onCallOwn) ? draftRes.draft.onCallOwn : [])
      }
      setHistory(mineRes.records || [])

      loadCallIns(data.period.start)
      fetch(`/api/timesheet/agent?action=toil${asQ}`, { headers: authHeaders })
        .then(r => r.json()).then(d => setToil(d.me || null)).catch(() => {})
      fetch(`/api/timesheet/agent?action=leavedays&periodStart=${data.period.start}${asQ}`, { headers: authHeaders })
        .then(r => r.json()).then(d => {
          setLeaveDays(d.days || {})
          if (d.leave) setPeriodLeave(d.leave)
          setToilRoom(d.toil || null)
          setSpecialRoom(d.special || null)
        }).catch(() => {})
    } catch (err) {
      setError(err.message)
    }
    setLoading(false)
  }

  const days = period?.days || []
  const holidays = useMemo(() => holidaysAmong(days), [days])
  const totals = useMemo(() => computeTotals(entries, categories, days), [entries, categories, days])

  const alreadySubmitted = history.find(r => r.periodStart === period?.start && r.status !== 'rejected')
  const rejected = history.find(r => r.periodStart === period?.start && r.status === 'rejected')

  // ── Putting a wrong number back ──
  // Asked for after an entry went in the wrong box. Everything here is a grid
  // of near-identical cells and the whole thing is typed at speed, so landing
  // a 7.6 on the wrong day or the wrong row is the normal mistake, not the
  // rare one — and until now the only way back was to remember what had been
  // there and retype it.
  //
  // One step per cell, not per keystroke. Typing "7.6" fires setCell three
  // times, and an undo that walked back through "7." and "7" would take three
  // presses to undo one number.
  const past = useRef([])
  const lastTouched = useRef('')
  const [undoDepth, setUndoDepth] = useState(0)
  const entriesRef = useRef(entries)
  useEffect(() => { entriesRef.current = entries }, [entries])

  const remember = useCallback(key => {
    if (lastTouched.current === key) return   // same cell, still typing
    lastTouched.current = key
    past.current.push(entriesRef.current)
    // Deep enough to cover a bad run of entries, bounded so a long session
    // does not quietly accumulate a fortnight of snapshots.
    if (past.current.length > 40) past.current.shift()
    setUndoDepth(past.current.length)
  }, [])

  const undo = useCallback(() => {
    const previous = past.current.pop()
    setUndoDepth(past.current.length)
    // The next edit starts a new step, even if it is the cell just restored.
    lastTouched.current = ''
    if (previous) setEntries(previous)
  }, [])

  const setCell = useCallback((categoryKey, day, value) => {
    remember(`${categoryKey}|${day}`)
    if (categoryKey === 'on_call' && !ownRef.current.includes(day)) setOnCallOwn([...ownRef.current, day].sort())
    setEntries(prev => {
      const next = { ...prev, [categoryKey]: { ...(prev[categoryKey] || {}) } }
      // TOIL taken on a day comes off the ordinary hours already there — the
      // same hours cannot be worked and taken off.
      if (categoryKey === TOIL_TAKEN || categoryKey === SPECIAL_TAKEN) {
        const more = round2(Number(value || 0) - Number(prev[categoryKey]?.[day] || 0))
        const ordinaryKey = Object.keys(prev).find(k => k.startsWith('ordinary') && prev[k]?.[day])
        if (more > 0 && ordinaryKey) {
          const left = round2(Math.max(0, Number(prev[ordinaryKey][day]) - more))
          next[ordinaryKey] = { ...prev[ordinaryKey] }
          if (left > 0) next[ordinaryKey][day] = left
          else delete next[ordinaryKey][day]
          if (!Object.keys(next[ordinaryKey]).length) delete next[ordinaryKey]
        }
      }
      // An on-call day the person changes is theirs from then on — cleared
      // is kept as 0, so the roster does not put it back (21 Dec 2026).
      if (!value && categoryKey === 'on_call') next[categoryKey][day] = 0
      else if (!value) delete next[categoryKey][day]
      else next[categoryKey][day] = value
      if (!Object.keys(next[categoryKey]).length) delete next[categoryKey]
      return next
    })
  }, [remember, setOnCallOwn])

  function addToCell(categoryKey, day, delta) {
    const current = Number(entries[categoryKey]?.[day] || 0)
    setCell(categoryKey, day, round2(current + delta))
  }

  // The person's own week where they have one — Toni's is Mon, Wed and Thu at
  // 5.5 — and 7.6 Mon–Fri otherwise. Approved leave on a day comes off it:
  // that time is paid as leave, and claiming it as ordinary hours as well is
  // paying it twice. Erin's days change, so hers is left for her to enter.
  const pattern = workPatternFor(user?.email)
  const canFillWeek = pattern?.kind !== 'flexible'

  function fillStandardWeek(weekIndex) {
    const ordinary = categories.find(c => c.kind === 'ordinary')
    if (!ordinary || !canFillWeek) return
    const weekDays = days.slice(weekIndex * 7, weekIndex * 7 + 7)
    setEntries(prev => {
      const cell = { ...(prev[ordinary.key] || {}) }
      weekDays.forEach((d, i) => {
        const usual = pattern?.kind === 'fixed' ? Number(pattern.days[i] || 0) : (i < 5 ? STANDARD_DAY : 0)
        const off = Number(periodLeave.byDay?.[d] ?? leaveDays[d]?.hours ?? 0) + Number(prev[TOIL_TAKEN]?.[d] || 0) + Number(prev[SPECIAL_TAKEN]?.[d] || 0)
        const worked = round2(Math.max(0, usual - off))
        if (worked > 0) cell[d] = worked
        else if (usual > 0) delete cell[d]
      })
      return { ...prev, [ordinary.key]: cell }
    })
  }

  // Hours past a full-time contract, banked as TOIL on submit — shown here
  // first so nobody is surprised by their payslip. No per-day flag: "allow
  // staff to just enter the hours they worked". See src/timesheetRules.js.
  const takesToil = earnsToil(user?.email)
  const toilTaken = takesToil ? (entries[TOIL_TAKEN] || {}) : {}
  const toilTakenTotal = totalOf(toilTaken)
  // TOIL applied for and approved in advance (Brent, 14 Dec 2026): shown on
  // the TOIL taken row, read only, never as a leave row. Already in Xero.
  const advanceToil = periodLeave.toil?.byDay || {}
  const advanceToilTotal = round2(Number(periodLeave.toil?.total || 0))
  const toilCheck = toilTakenCheck({ taken: toilTakenTotal, balance: toilRoom?.balance ?? null, alreadyClaimed: toilRoom?.claimed || 0 })
  // Special leave (Brent, 28 Dec 2026): Erin's 6 days in place of public
  // holidays, typed here and sent to Xero as leave on approval.
  const takesSpecial = Boolean(specialLeaveTypeFor(user?.email))
  const specialTaken = takesSpecial ? (entries[SPECIAL_TAKEN] || {}) : {}
  const specialTotal = totalOf(specialTaken)
  const specialCheck = specialTakenCheck({ taken: specialTotal, balance: specialRoom?.balance ?? null, alreadyClaimed: specialRoom?.claimed || 0 })
  const takenOk = toilCheck.ok && specialCheck.ok
  const leaveTotal = round2(Number(periodLeave.total || 0) + toilTakenTotal + specialTotal)
  const overflow = useMemo(() => toilOverflow({
    entries, categories, days, contract: contractFor(user?.email),
    leaveHours: Number(periodLeave.total || 0) + toilTakenTotal + specialTotal
  }), [entries, categories, days, user?.email, periodLeave, toilTakenTotal, specialTotal])
  // Over or under the fortnight — asked on review (Brent, 14 Nov 2026).
  const [fortnightChoice, setFortnightChoice] = useState(null)
  const balance = useMemo(() => takesToil
    ? fortnightBalance({ entries, categories, contract: contractFor(user?.email), leaveHours: Number(periodLeave.total || 0) + specialTotal, toilTaken: toilTakenTotal })
    : { kind: 'none', hours: 0 }, [takesToil, entries, categories, user?.email, periodLeave, toilTakenTotal, specialTotal])
  const claimOvertime = balance.kind === 'over' && fortnightChoice === 'overtime'
  const canOvertime = !!overtimeKeyOf(categories)
  // Toni banks TOIL in admin or science, as she chooses (14 Nov 2026).
  const toilKinds = useMemo(() => categories
    .filter(c => c.key === 'toil_toni_admin' || c.key === 'toil_toni_scientific')
    .map(c => ({ key: c.key, short: c.key === 'toil_toni_admin' ? 'admin' : 'science' })), [categories])
  const toilInto = String(fortnightChoice || '').startsWith('bank:') ? fortnightChoice.slice(5) : null
  const overtime = useMemo(() => claimOvertime
    ? overtimeOverflow({ entries, categories, days, contract: contractFor(user?.email), leaveHours: Number(periodLeave.total || 0) + toilTakenTotal + specialTotal })
    : null, [claimOvertime, entries, categories, days, user?.email, periodLeave, toilTakenTotal, specialTotal])
  // Over: banked as TOIL unless overtime is asked for — no answer needed.
  const needsAnswer = balance.kind === 'under' && !fortnightChoice
  const banked = useMemo(() => toilInto
    ? toilOverflow({ entries, categories, days, contract: contractFor(user?.email), leaveHours: Number(periodLeave.total || 0) + toilTakenTotal + specialTotal, into: toilInto })
    : overflow, [toilInto, overflow, entries, categories, days, user?.email, periodLeave, toilTakenTotal, specialTotal])
  // Banked as TOIL by default; overtime only when asked for.
  const filed = overtime ? overtime.entries : banked.entries
  const filedTotals = useMemo(() => computeTotals(filed, categories, days), [filed, categories, days])

  async function saveDraft() {
    setBusy(true)
    try {
      const res = await fetch('/api/timesheet/agent?action=draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ periodStart: period.start, entries, onCallOwn })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSavedAt(data.savedAt)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  async function submit({ dryRun = false } = {}) {
    setBusy(true); setError(''); setDryRunResult(null)
    try {
      const res = await fetch('/api/timesheet/agent?action=submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ as: actAs || undefined, dryRun: dryRun || undefined, periodStart: period.start, entries: { ...filed, ...(takesToil && toilTakenTotal ? { [TOIL_TAKEN]: toilTaken } : {}), ...(specialTotal ? { [SPECIAL_TAKEN]: specialTaken } : {}) }, bankToil: !claimOvertime, overflowAs: claimOvertime ? 'overtime' : 'toil', toilInto: toilInto || undefined, onCallOwn })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      if (data.dryRun) { setDryRunResult(data); setBusy(false); return }
      setSubmitted(data.record)
      setStage('done')
      boot()
    } catch (err) {
      setError(err.message)
      if (!dryRun) setStage('entry')
    }
    setBusy(false)
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: MUTED, fontSize: 14 }}>Loading your timesheet…</div>

  if (error && !categories.length) {
    return (
      <div className="tm-measure" style={{ padding: 16 }}>
        <div style={{ background: '#fdecea', color: '#c0392b', padding: 14, borderRadius: 10, fontSize: 14, lineHeight: 1.5 }}>{error}</div>
        <button onClick={boot} style={{ width: '100%', marginTop: 12, padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>Try again</button>
      </div>
    )
  }

  // ── Confirmation ─────────────────────────────────────────
  if (stage === 'done' && submitted) {
    return (
      <div style={{ padding: '28px 16px 90px', textAlign: 'center' }}>
        <div style={{ width: 64, height: 64, borderRadius: 32, background: '#e6f4f2', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: 30, color: TEAL }}>✓</div>
        <div style={{ fontSize: 19, fontWeight: 700, color: NAVY, marginBottom: 6 }}>Timesheet submitted</div>
        <div style={{ fontSize: 14, color: MUTED, marginBottom: 20, lineHeight: 1.6 }}>
          {submitted.periodStart} to {submitted.periodEnd}<br />Brenton and Erin have been notified.
        </div>
        <div style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 16, textAlign: 'left', marginBottom: 14 }}>
          {[['Total hours', `${submitted.totals.totalHours}h`],
            ['Week 1', `${submitted.totals.weekHours[0]}h`],
            ['Week 2', `${submitted.totals.weekHours[1]}h`],
            ...(submitted.totals.callouts ? [['Call-ins', submitted.totals.callouts]] : [])].map(([l, v]) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid rgba(26,43,74,0.06)', fontSize: 14 }}>
              <span style={{ color: MUTED }}>{l}</span><strong style={{ color: NAVY }}>{v}</strong>
            </div>
          ))}
        </div>
        {submitted.warnings?.length > 0 && (
          <div style={{ background: '#fff8e6', color: '#8a5a00', padding: 12, borderRadius: 10, fontSize: 12.5, textAlign: 'left', marginBottom: 14, lineHeight: 1.5 }}>
            {submitted.warnings.map((w, i) => <div key={i}>· {w}</div>)}
          </div>
        )}
        <button onClick={() => { setStage('entry'); setSubmitted(null) }}
          style={{ width: '100%', padding: 14, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>
          Back to timesheets
        </button>
      </div>
    )
  }

  // ── Review before submit ─────────────────────────────────
  if (stage === 'review') {
    return (
      <div style={{ padding: '16px 16px 90px' }}>
        <div style={{ fontSize: 19, fontWeight: 700, color: NAVY, marginBottom: 4 }}>Review your timesheet</div>
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 16 }}>{period.start} to {period.end}</div>
        {error && <div style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12 }}>{error}</div>}

        <div style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 16, marginBottom: 12 }}>
          {categories.filter(c => filedTotals.byCategory[c.key]).map(c => (
            <div key={c.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid rgba(26,43,74,0.06)' }}>
              <span style={{ fontSize: 14, color: NAVY, display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: COLOURS[c.colour] || NAVY }} />{c.label}
              </span>
              <strong style={{ fontSize: 14, color: NAVY }}>{filedTotals.byCategory[c.key]}{c.unit === 'count' ? '' : 'h'}</strong>
            </div>
          ))}
          {/* Said only once they have chosen to bank it — before then, or for
              overtime or paid hours, it would be wrong. */}
          {banked.moved.length > 0 && !claimOvertime && (
            <div style={{ fontSize: 12.5, color: MUTED, padding: '8px 0' }}>
              Includes {banked.excess}h banked as TOIL.
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 11, marginTop: 4 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>Hours worked</span>
            <strong style={{ fontSize: 16, color: TEAL }}>{filedTotals.totalHours}h</strong>
          </div>
          {[...(periodLeave.rows || []).map(r => [r.label, r.total]), ...(toilTakenTotal + advanceToilTotal ? [['TOIL taken', round2(toilTakenTotal + advanceToilTotal)]] : []), ...(specialTotal ? [['Special leave', specialTotal]] : [])].map(([label, hours]) => (
            <div key={label} data-review-leave={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid rgba(26,43,74,0.06)' }}>
              <span style={{ fontSize: 14, color: NAVY }}>{label}</span>
              <strong style={{ fontSize: 14, color: NAVY }}>{hours}h</strong>
            </div>
          ))}
          {leaveTotal > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 9, borderTop: `1px solid ${BORDER}` }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>Worked + leave</span>
              <strong style={{ fontSize: 16, color: NAVY }}>{round2(filedTotals.totalHours + leaveTotal)}h</strong>
            </div>
          )}
          {leaveTotal > 0 && (
            <div style={{ fontSize: 12.5, color: MUTED, paddingTop: 6, lineHeight: 1.45 }}>
              Leave goes to Xero as leave, not on the timesheet{advanceToilTotal ? ` — ${advanceToilTotal}h of your TOIL taken was approved in advance and is already in Xero` : ''}{toilTakenTotal ? `${advanceToilTotal ? '; the other' : ' — your TOIL taken'} ${advanceToilTotal ? `${toilTakenTotal}h is` : 'is'} sent when Erin approves this` : ''}{specialTotal ? ' — special leave is sent when this timesheet is approved' : ''}.
            </div>
          )}
        </div>

        {!toilCheck.ok && (
          <div role="alert" style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12, lineHeight: 1.45 }}>{toilCheck.error}</div>
        )}
        {!specialCheck.ok && (
          <div role="alert" style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12, lineHeight: 1.45 }}>{specialCheck.error}</div>
        )}
        {/* Over or under the fortnight (Brent, 14 Nov 2026): asked here, and
            the answer goes to Xero — banked TOIL as a TOIL line on the
            timesheet, TOIL taken as a TOIL leave application on approval. */}
        {(balance.kind === 'over' || balance.kind === 'under') && (
          <FortnightQuestion balance={balance} choice={fortnightChoice}
            available={toilRoom?.available != null ? round2(Math.max(0, toilRoom.available - toilTakenTotal)) : null}
            toilKinds={toilKinds}
            onBank={key => setFortnightChoice(key ? `bank:${key}` : 'bank')}
            canOvertime={canOvertime}
            onOvertime={() => setFortnightChoice('overtime')}
            onShort={() => setFortnightChoice('short')}
            onTake={hours => {
              const add = spreadShortfall({ hours, email: user?.email, days, entries, categories, leaveByDay: { ...(periodLeave.byDay || {}), ...specialTaken }, taken: toilTaken })
              setEntries(prev => {
                const row = { ...(prev[TOIL_TAKEN] || {}) }
                for (const [d, h] of Object.entries(add)) row[d] = round2(Number(row[d] || 0) + h)
                return { ...prev, [TOIL_TAKEN]: row }
              })
              setFortnightChoice('take')
            }} />
        )}
        {actAs && (
          <div data-preview-actions style={{ marginBottom: 10 }}>
            <button data-dry-run onClick={() => submit({ dryRun: true })} disabled={busy || !takenOk || needsAnswer}
              style={{ width: '100%', padding: 14, background: (busy || needsAnswer) ? '#c8d2dc' : NAVY, color: 'white', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>
              {busy ? 'Checking…' : 'Dry run — show what Xero would get'}
            </button>
            <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.45 }}>A dry run sends nothing and saves nothing. "Submit for real" below files it for {user?.name?.split(' ')[0] || 'them'} in Xero, exactly as if they had.</div>
            {error && <div role="alert" style={{ background: '#fdecea', color: '#c0392b', padding: 10, borderRadius: 10, fontSize: 14, marginTop: 8 }}>{error}</div>}
            {dryRunResult && (
              <div data-dry-run-result style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 12, marginTop: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, marginBottom: 6 }}>✓ Passed every check</div>
                {dryRunResult.recorded && (
                  <div data-dry-run-recorded style={{ fontSize: 12.5, color: NAVY, paddingBottom: 6 }}>
                    Recorded in the portal: <strong>{dryRunResult.recorded.worked}h worked</strong>
                    {dryRunResult.recorded.contract ? ` (of a ${dryRunResult.recorded.contract}h fortnight)` : ''}.
                  </div>
                )}
                <div style={{ fontSize: 12.5, fontWeight: 700, color: NAVY, paddingTop: 4 }}>
                  {dryRunResult.lines.length
                    ? 'Xero would get:'
                    : 'Nothing goes to Xero.'}
                </div>
                {dryRunResult.lines.map(l => (
                  <div key={l.payItem} style={{ fontSize: 12.5, color: NAVY, padding: '5px 0', borderTop: `1px solid ${BORDER}` }}>
                    <strong>{l.payItem}</strong> — {l.total}
                    <div style={{ color: MUTED, fontSize: 12.5 }}>{l.units.map((u, i) => u ? `${DAY_NAMES[i % 7]} ${dayNumber(days[i])}: ${u}` : null).filter(Boolean).join(' · ')}</div>
                  </div>
                ))}
                {dryRunResult.toilTaken > 0 && <div style={{ fontSize: 12.5, color: NAVY, paddingTop: 5 }}>TOIL taken {dryRunResult.toilTaken}h — sent as TOIL leave when approved.</div>}
                {dryRunResult.specialTaken > 0 && <div style={{ fontSize: 12.5, color: NAVY, paddingTop: 5 }}>Special leave {dryRunResult.specialTaken}h — sent as special leave when approved.</div>}
                {dryRunResult.overtimeClaim && <div style={{ fontSize: 12.5, color: NAVY, paddingTop: 5 }}>Overtime claimed {dryRunResult.overtimeClaim.hours}h — Erin decides on approval.</div>}
                {(dryRunResult.notOnTimesheet || []).map(n => <div key={n.key} style={{ fontSize: 12.5, color: '#8a5a00', paddingTop: 5 }}>{n.label}: {n.total} — added in the pay run, not on the timesheet.</div>)}
                {(dryRunResult.warnings || []).map((w, i) => <div key={i} style={{ fontSize: 12.5, color: '#8a5a00', paddingTop: 5 }}>⚠ {w}</div>)}
              </div>
            )}
          </div>
        )}
        <button onClick={() => (!actAs || window.confirm(`Submit this timesheet for ${user?.name} to Xero for real?`)) && submit()} disabled={busy || !canSubmit || !takenOk || needsAnswer}
          style={{ width: '100%', padding: 16, background: (busy || !canSubmit || !takenOk || needsAnswer) ? '#c8d2dc' : TEAL, color: 'white', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: (busy || !canSubmit || !takenOk) ? 'default' : 'pointer', marginBottom: 10 }}>
          {busy ? 'Submitting to Xero…'
            : actAs ? `Submit for real for ${user?.name?.split(' ')[0] || 'them'}` : canSubmit ? 'Confirm and submit' : 'Not yours to submit'}
        </button>
        <button onClick={() => setStage('entry')} disabled={busy}
          style={{ width: '100%', padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>
          Keep editing
        </button>
      </div>
    )
  }

  // ── Entry grid ───────────────────────────────────────────
  const weekDays = days.slice(activeWeek * 7, activeWeek * 7 + 7)
  // Keyboard movement round the grid (15 Nov 2026). Enter and → go to the next
  // day, wrapping to the next row's Monday; ← back; ↑ ↓ change row. Only boxes
  // that take typing are stops — the roster and call-in buttons are skipped.
  function moveFrom(rowKey, day, dir) {
    const rows = [...categories.map(c => c.key), TOIL_TAKEN, SPECIAL_TAKEN]
      .filter(k => weekDays.some(d => cellRefs.current[`${k}|${d}`]))
    let r = rows.indexOf(rowKey), c = weekDays.indexOf(day)
    for (let step = 0; step < rows.length * 7; step++) {
      if (dir === 'right') { c++; if (c > 6) { c = 0; r++ } }
      else if (dir === 'left') { c--; if (c < 0) { c = 6; r-- } }
      else if (dir === 'down') r++
      else r--
      if (r < 0 || r >= rows.length) return
      const el = cellRefs.current[`${rows[r]}|${weekDays[c]}`]
      if (el) { el.focus(); return }
    }
  }
  // Leave rows sit straight after the last ordinary-hours row.
  const lastOrdinaryIndex = Math.max(0, categories.map(c => c.kind).lastIndexOf('ordinary'))
  // A logged call-in is shown only while it is on the grid: one somebody took
  // off stays off, and is not offered again either.
  const visibleCallIns = callIns.filter(c => !dismissedCallIns.includes(c.id)
    && (!c.auto || Number(entries.call_in?.[c.day] || 0) > 0))
  const callInCategory = categories.find(c => c.key === 'call_in')
  const callOutCategory = categories.find(c => c.key === 'call_out')
  const onCallCategory = categories.find(c => c.key === 'on_call')
  // A casual types her own on-call hours (April, 13 Dec 2026).
  const onCallTyped = onCallAdHoc(user?.email)
  const hasToniSplit = categories.some(c => c.key === 'ordinary_toni_admin') && categories.some(c => c.key === 'ordinary_toni_scientific')

  return (
    <Page>
      <Header
        eyebrow="Pay and time"
        title="Timesheet"
        subtitle={period ? `${period.start} to ${period.end}` : undefined}
        onBack={onBack}
      />
      <div className="tm-measure" style={{ padding: '14px 16px 0' }}>
        {choices.length > 1 && period && (
          <div data-period-choice style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            {choices.map((c, i) => {
              const on = c.start === period.start
              return (
                <button key={c.start} type="button" data-period-start={c.start} aria-pressed={on}
                  disabled={busy || loading}
                  onClick={() => { if (!on) boot(c.start) }}
                  style={{
                    flex: 1, minWidth: 0, padding: '10px 8px', borderRadius: 10, cursor: on ? 'default' : 'pointer',
                    border: `1.5px solid ${on ? 'var(--tm-accent)' : BORDER}`,
                    background: on ? 'rgba(42,181,160,0.10)' : '#fff', color: 'var(--tm-navy)', textAlign: 'center'
                  }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{i === 0 ? 'Last fortnight' : 'This fortnight'}</div>
                  <div style={{ fontSize: 12.5, color: MUTED }}>{shortRange(c.start, c.end)}</div>
                </button>
              )
            })}
          </div>
        )}
        {!canSubmit && (
          <div style={{
            background: 'rgba(4,39,70,0.05)', border: `1px solid ${BORDER}`,
            color: MUTED, padding: 12, borderRadius: 10, fontSize: 14,
            marginBottom: 12, lineHeight: 1.5
          }}>
            You are not on fortnightly timesheets, so this one will not be
            submitted. Everything else works — fill it in, open the drawers, try
            to break it. <strong style={{ color: NAVY }}>Confirm and submit</strong> is
            the only thing switched off.
          </div>
        )}
        {error && <div style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12 }}>{error}</div>}

        {alreadySubmitted && (
          <div style={{ background: '#e6f4f2', color: TEAL, padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12, lineHeight: 1.5 }}>
            {alreadySubmitted.status === 'submitted'
              ? <span data-resubmit-note>✓ This fortnight was submitted and is waiting for approval. <strong>Submit again</strong> to replace it — in the portal and in Xero.</span>
              : <>✓ This fortnight was already <strong>{alreadySubmitted.status}</strong>. Any changes here won't be sent — ask Erin or Brent to return it first.</>}
          </div>
        )}
        {rejected && (
          <div style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 14, marginBottom: 12, lineHeight: 1.5 }}>
            This fortnight was returned: <strong>{rejected.rejectionReason}</strong><br />Correct it below and resubmit.
          </div>
        )}

        {/* Shown to an admin only, because it is a tool for checking the
            screen rather than a feature of it. It announces loudly what it is:
            a timesheet full of invented pay items is exactly the thing that
            should never be mistaken for a real one. */}
        {user?.staff?.isAdmin && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 10, marginBottom: 12, padding: '9px 13px', borderRadius: 10,
            background: demo ? '#fff4e5' : 'transparent',
            border: `1px solid ${demo ? '#f0c187' : BORDER}`
          }}>
            <span style={{ fontSize: 12.5, color: demo ? '#8a5200' : MUTED, lineHeight: 1.45 }}>
              {demo
                ? 'Demo — made-up pay items so every part of the screen shows. Nothing here can be filed.'
                : 'Only seeing one pay item? Your Xero template has one.'}
            </span>
            <button onClick={() => setDemo(d => !d)}
              style={{
                flexShrink: 0, padding: '7px 12px', borderRadius: 8, cursor: 'pointer',
                border: `1px solid ${demo ? '#8a5200' : BORDER}`,
                background: 'transparent', fontSize: 12.5, fontWeight: 700,
                color: demo ? '#8a5200' : NAVY
              }}>
              {demo ? 'Show mine' : 'Show them all'}
            </button>
          </div>
        )}

        {/* The bank, where somebody can see it before deciding whether to
            claim more or take some back. It was only ever a number in Brent's
            head and a manual adjustment in Xero. */}
        {toil && ((toil.bank ?? toil.balance) !== 0 || toil.accrued !== 0) && (
          <div style={{
            background: '#e6f4f2', border: `1px solid rgba(42,181,160,0.3)`,
            borderRadius: 10, padding: '10px 13px', marginBottom: 12,
            display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10
          }}>
            <span style={{ fontSize: 12.5, color: NAVY }}>
              TOIL balance
              {toil.pending.accrued > 0 && (
                <span style={{ color: MUTED }}> · {toil.pending.accrued}h awaiting approval</span>
              )}
              {(toil.xeroParts || []).length > 1 && (
                <span style={{ display: 'block', color: MUTED, fontSize: 12.5 }}>
                  {toil.xeroParts.map(p => `${p.name} ${p.hours}h`).join(' · ')}
                </span>
              )}
            </span>
            <strong style={{ fontSize: 16, color: TEAL }}>{toil.bank ?? toil.balance}h</strong>
          </div>
        )}

        {Object.keys(holidays).length > 0 && (
          <div data-holiday-note style={{ background: 'rgba(24,154,133,0.08)', color: NAVY, borderRadius: 10, padding: '10px 12px', fontSize: 14, lineHeight: 1.45, marginBottom: 12 }}>
            {Object.entries(holidays).map(([d, n]) => `${n} (${dayNumber(d)})`).join(', ')} — a public holiday: enter your usual hours for the day if you normally work it.
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {[0, 1].map(w => (
            <button key={w} onClick={() => setActiveWeek(w)}
              style={{ flex: 1, padding: '9px 0', borderRadius: 20, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 700, background: activeWeek === w ? NAVY : 'rgba(4,39,70,0.07)', color: activeWeek === w ? 'white' : MUTED }}>
              Week {w + 1} · {totals.weekHours[w]}h
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 7, marginBottom: 12, flexWrap: 'wrap' }}>
          {canFillWeek && <button onClick={() => fillStandardWeek(activeWeek)}
            style={{ flex: '1 1 46%', padding: '10px 8px', background: 'white', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 12.5, fontWeight: 600, color: NAVY, cursor: 'pointer' }}>
            ⚡ {pattern ? 'My usual week' : 'Standard week'}
          </button>}
          {/* Only once there is something to undo. A permanently greyed button
              is a permanent invitation to wonder what it would have done. */}
          {undoDepth > 0 && (
            <button onClick={undo}
              style={{ flex: '1 1 100%', padding: '10px 8px', background: 'white', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 12.5, fontWeight: 600, color: MUTED, cursor: 'pointer' }}>
              ↩︎ Undo last change
            </button>
          )}
          {hasToniSplit && (
            <button onClick={() => setShowSplit(true)}
              style={{ flex: '1 1 100%', padding: '10px 8px', background: 'white', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 12.5, fontWeight: 600, color: TEAL, cursor: 'pointer' }}>
              ◑ Split admin / scientific
            </button>
          )}
        </div>

        {/* Leave already approved for days in this week. Shown so nobody
            enters ordinary hours for a day they were paid as leave. */}
        {(periodLeave.pending || []).length > 0 && (
          <div data-pending-leave style={{ background: 'rgba(4,39,70,0.05)', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '9px 13px', marginBottom: 8, fontSize: 12.5, color: MUTED, lineHeight: 1.45 }}>
            Waiting for approval, not counted yet: {periodLeave.pending.map(p => `${p.label} ${p.total}h`).join(' · ')}
          </div>
        )}
        {[...(periodLeave.notes || []), ...(periodLeave.xeroError ? [periodLeave.xeroError] : [])].length > 0 && (
          <div data-leave-notes style={{ background: 'rgba(4,39,70,0.05)', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '9px 13px', marginBottom: 8, fontSize: 12.5, color: MUTED, lineHeight: 1.45 }}>
            {[...(periodLeave.notes || []), ...(periodLeave.xeroError ? [periodLeave.xeroError] : [])].map((n, i) => <div key={i}>{n}</div>)}
          </div>
        )}
        {periodLeave.rows?.some(r => !r.inXero) && (
          <div style={{ background: '#fff8e6', color: '#8a5a00', borderRadius: 10, padding: '9px 13px', marginBottom: 8, fontSize: 12.5, lineHeight: 1.45 }}>
            Some of your leave was approved in the portal but did not reach Xero — Erin will see this too.
          </div>
        )}
        {takesToil && toilTakenTotal > 0 && !toilCheck.ok && (
          <div role="alert" data-toil-block style={{ background: '#fdecea', color: '#c0392b', borderRadius: 10, padding: '9px 13px', marginBottom: 8, fontSize: 12.5, lineHeight: 1.45 }}>
            {toilCheck.error}
          </div>
        )}
        {specialTotal > 0 && !specialCheck.ok && (
          <div role="alert" data-special-block style={{ background: '#fdecea', color: '#c0392b', borderRadius: 10, padding: '9px 13px', marginBottom: 8, fontSize: 12.5, lineHeight: 1.45 }}>
            {specialCheck.error}
          </div>
        )}

        {overflow.excess > 0 && (
          <div style={{ background: '#e6f4f2', border: '1px solid rgba(42,181,160,0.3)', borderRadius: 10, padding: '11px 13px', marginBottom: 8, fontSize: 12.5, color: NAVY, lineHeight: 1.45 }}>
            {overflow.toilKey
              ? <><strong>{overflow.excess}h over your {overflow.limit}h fortnight.</strong> When you submit you'll be asked whether to bank it as TOIL, keep it as paid hours, or claim it as double time for Erin to approve.</>
              : <><strong>{overflow.excess}h over your {overflow.limit}h fortnight.</strong> There is no TOIL pay item on your timesheet to bank it in — check with Brent before submitting.</>}
          </div>
        )}

        {/* The whole weekend in one tap. On call runs 17:00 Friday to 07:00
            Monday — 62 hours across four days — and entering that by hand
            meant four trips through the time picker and the arithmetic done
            in somebody's head at the end of a fortnight.

            The roster comes off the calendar, which is where it is amended
            when somebody swaps, so this is what the calendar says rather than
            a rotation worked out from a start date. Offered and not filled
            in: the person filing is the one who knows whether it was really
            them. */}
        {/* No on-call note (Brent, 15 Nov 2026): it is automatic — the row on
            the grid is enough. */}
        {onCallCategory && !onCallTyped && (
          <div data-on-call-hint style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.45, marginBottom: 8 }}>
            <strong style={{ color: NAVY }}>On call</strong> comes from the roster on the
            calendar and keeps up with it. If a day was different, change it — your hours
            stand from then on, and Erin sees what you changed.
            {onCallOwn.length > 0 && (
              <> <button type="button" data-on-call-reset onClick={() => { setOnCallOwn([]); setEntries(prev => withRoster(prev, onCall?.byDay || {}, [])) }}
                style={{ background: 'none', border: 'none', padding: 0, color: TEAL, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
                Put the roster back</button></>
            )}
          </div>
        )}

        {callInCategory && visibleCallIns.filter(c => days.indexOf(c.day) >= activeWeek * 7 && days.indexOf(c.day) < activeWeek * 7 + 7).map(c => (
          <div key={c.id} data-call-in={c.auto ? 'logged' : 'offered'} style={{ background: '#f4eefa', border: '1px solid rgba(142,36,170,0.25)', borderRadius: 10, padding: '11px 13px', marginBottom: 8 }}>
            <div style={{ fontSize: 12.5, color: PURPLE, fontWeight: 700, marginBottom: 3 }}>
              {c.auto ? '✓ Call-in logged on your timesheet' : 'Called in for this case?'}
            </div>
            <div style={{ fontSize: 12.5, color: NAVY, lineHeight: 1.45 }}>
              {c.title} · {DAY_NAMES[days.indexOf(c.day) % 7]} {c.time} ({c.auto ? 'you were on call' : c.reason})
            </div>

            {/* A call-in is $250 however long it runs (Brent, 14 Nov 2026) —
                no hours to ask about. */}
            {c.auto ? (
            <div style={{ display: 'flex', gap: 7, marginTop: 9 }}>
              {/* Already on the grid: keep it, or take it off if it was not a call-in. */}
              <button
                onClick={() => setDismissedCallIns(p => [...p, c.id])}
                style={{ flex: 2, padding: 9, background: PURPLE, color: 'white', border: 'none', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                Done
              </button>
              <button onClick={() => { addToCell(callInCategory.key, c.day, -1); setDismissedCallIns(p => [...p, c.id]) }}
                style={{ flex: 1, padding: 9, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 12.5, color: MUTED, cursor: 'pointer' }}>
                Take it off
              </button>
            </div>
            ) : (
            <div style={{ display: 'flex', gap: 7, marginTop: 9 }}>
              <button
                onClick={() => {
                  addToCell(callInCategory.key, c.day, 1)
                  setDismissedCallIns(p => [...p, c.id])
                }}
                style={{ flex: 2, padding: 9, background: PURPLE, color: 'white', border: 'none', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                Add call-in
              </button>
              <button onClick={() => setDismissedCallIns(p => [...p, c.id])}
                style={{ flex: 1, padding: 9, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 12.5, color: MUTED, cursor: 'pointer' }}>
                No
              </button>
            </div>
            )}
          </div>
        ))}
      </div>

      {/* Grid: sticky category column, one column per day */}
      <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', padding: '0 0 8px' }}>
        <div style={{ padding: '0 16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginBottom: 3 }}>
            <div />
            {weekDays.map((d, i) => (
              <div key={d} style={{ textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: isWeekend(activeWeek * 7 + i) ? BLUE : MUTED, textTransform: 'uppercase' }}>
                {DAY_NAMES[i]}<div style={{ fontSize: 12.5, fontWeight: 600, color: NAVY }}>{dayNumber(d)}</div>
                {holidays[d] && <div data-public-holiday={d} title={holidays[d]} style={{ fontSize: 10.5, fontWeight: 700, color: TEAL, textTransform: 'none' }}>Public hol.</div>}
              </div>
            ))}
          </div>

          {categories.filter(c => !c.hidden).map((cat, catIndex) => (
            <React.Fragment key={cat.key}>
            <div style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginBottom: 3 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, fontWeight: 600, color: NAVY, lineHeight: 1.2, paddingRight: 4 }}>
                <span style={{ width: 7, height: 7, borderRadius: 4, background: COLOURS[cat.colour] || NAVY, flexShrink: 0 }} />
                {cat.label}
              </div>
              {weekDays.map((day, i) => {
                const value = entries[cat.key]?.[day]
                const tint = COLOURS[cat.colour] || NAVY
                // Call-ins are counted by tapping (Brent, 14 Nov 2026: "tap call
                // ins as a button on the day … tallies the number"). Each tap
                // adds one; − takes one off.
                if (cat.key === 'call_in') {
                  const n = Number(value) || 0
                  return (
                    <div key={day} data-call-in-cell style={{ position: 'relative', minHeight: 44, display: 'flex' }}>
                      <button type="button" data-call-in-add aria-label={`Add a call-in on ${day}`}
                        onClick={() => setCell(cat.key, day, n + 1)}
                        style={{ flex: 1, minHeight: 44, borderRadius: 10, cursor: 'pointer', fontSize: n ? 16 : 18, fontWeight: 700, border: `1px solid ${n ? tint : BORDER}`, background: n ? tint : 'white', color: n ? 'white' : MUTED }}>
                        {n || '+'}
                      </button>
                      {n > 0 && (
                        <button type="button" data-call-in-remove aria-label={`Take a call-in off ${day}`}
                          onClick={() => setCell(cat.key, day, n - 1 || '')}
                          style={{ position: 'absolute', top: 2, right: 2, width: 22, height: 22, borderRadius: 11, border: `1px solid ${BORDER}`, background: 'white', color: NAVY, fontSize: 14, lineHeight: '18px', padding: 0, cursor: 'pointer' }}>
                          −
                        </button>
                      )}
                    </div>
                  )
                }
                return (
                  <GridCell key={day}
                    desktop={desktop}
                    value={value}
                    tint={tint}
                    weekend={isWeekend(activeWeek * 7 + i)}
                    onOpen={() => setPadCell({ categoryKey: cat.key, day, dayIndex: activeWeek * 7 + i, value })}
                    onSet={raw => setCell(cat.key, day, raw === '' ? '' : Number(raw))}
                    cellRef={el => { cellRefs.current[`${cat.key}|${day}`] = el }}
                    onEnter={() => moveFrom(cat.key, day, 'right')}
                    onMove={dir => moveFrom(cat.key, day, dir)} />
                )
              })}
            </div>
            {cat.key === 'call_in' && callOutCategory?.from && (
              <div data-call-out-note style={{ fontSize: 12.5, color: MUTED, margin: '0 0 6px 90px', lineHeight: 1.35 }}>
                From {shortDay(callOutCategory.from)}, each call-out is $450 for up to 5 hours. Hours past 5 go on Overtime — Double that day.
              </div>
            )}
            {/* Leave on these days, right under the hours it stands in for
                (Brent, 15 Nov 2026: it was below the fold, under the total
                bar). Read only — sent to Xero as leave, never on the timesheet. */}
            {catIndex === lastOrdinaryIndex && (
              <>
          {(periodLeave.rows || []).map(row => (
            <div key={row.type} data-leave-row={row.type} style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginBottom: 3 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, fontWeight: 600, color: NAVY, lineHeight: 1.2, paddingRight: 4 }}>
                <span style={{ width: 7, height: 7, borderRadius: 4, background: PURPLE, flexShrink: 0 }} />
                {row.label}{!row.inXero ? ' ⚠' : ''}
              </div>
              {weekDays.map(day => {
                const v = row.byDay[day]
                return (
                  <div key={day} title={row.notInXero.includes(day) ? 'Approved in the portal but not in Xero' : undefined}
                    style={{ padding: '11px 0', borderRadius: 8, fontSize: 14, textAlign: 'center',
                      fontWeight: v ? 700 : 400, color: v ? PURPLE : 'rgba(26,43,74,0.2)',
                      background: v ? '#f4eefa' : 'transparent', border: v ? '1px dashed rgba(142,36,170,0.4)' : 'none' }}>
                    {v ?? '·'}
                  </div>
                )
              })}
            </div>
          ))}
              </>
            )}
            </React.Fragment>
          ))}

          {/* TOIL taken (Brent, 12 Nov 2026): typed like ordinary hours, by
              those who earn TOIL. Never more than the balance; sent to Xero
              as TOIL leave when Erin approves the timesheet. */}
          {(takesToil || advanceToilTotal > 0) && (
            <div data-toil-taken-row style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginBottom: 3 }}>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', fontSize: 10.5, fontWeight: 600, color: NAVY, lineHeight: 1.2, paddingRight: 4 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: PURPLE, flexShrink: 0 }} />TOIL taken
                </span>
                {toilRoom?.available !== null && toilRoom?.available !== undefined && (
                  <span style={{ color: MUTED, fontWeight: 400 }}>{toilRoom.available}h available</span>
                )}
                {advanceToilTotal > 0 && <span style={{ color: MUTED, fontWeight: 400 }}>dashed = approved</span>}
              </div>
              {weekDays.map((day, i) => advanceToil[day] ? (
                <div key={day} data-toil-advance={day} title="TOIL applied for and approved in advance — already in Xero"
                  style={{ padding: '11px 0', borderRadius: 8, fontSize: 14, textAlign: 'center', fontWeight: 700, color: PURPLE,
                    background: '#f4eefa', border: '1px dashed rgba(142,36,170,0.4)' }}>
                  {advanceToil[day]}
                </div>
              ) : !takesToil ? (
                <div key={day} style={{ padding: '11px 0', textAlign: 'center', fontSize: 14, color: 'rgba(26,43,74,0.2)' }}>·</div>
              ) : (
                <GridCell key={day}
                  desktop={desktop}
                  value={entries[TOIL_TAKEN]?.[day]}
                  tint={PURPLE}
                  weekend={isWeekend(activeWeek * 7 + i)}
                  onOpen={() => setPadCell({ categoryKey: TOIL_TAKEN, day, dayIndex: activeWeek * 7 + i, value: entries[TOIL_TAKEN]?.[day] })}
                  onSet={raw => setCell(TOIL_TAKEN, day, raw === '' ? '' : Number(raw))}
                  cellRef={el => { cellRefs.current[`${TOIL_TAKEN}|${day}`] = el }}
                  onEnter={() => moveFrom(TOIL_TAKEN, day, 'right')}
                  onMove={dir => moveFrom(TOIL_TAKEN, day, dir)} />
              ))}
            </div>
          )}

          {takesSpecial && (
            <div data-special-taken-row style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginBottom: 3 }}>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', fontSize: 10.5, fontWeight: 600, color: NAVY, lineHeight: 1.2, paddingRight: 4 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: PURPLE, flexShrink: 0 }} />Special leave
                </span>
                {specialRoom?.available != null && <span style={{ color: MUTED, fontWeight: 400 }}>{specialRoom.available}h available</span>}
              </div>
              {weekDays.map((day, i) => (
                <GridCell key={day}
                  desktop={desktop}
                  value={entries[SPECIAL_TAKEN]?.[day]}
                  tint={PURPLE}
                  weekend={isWeekend(activeWeek * 7 + i)}
                  onOpen={() => setPadCell({ categoryKey: SPECIAL_TAKEN, day, dayIndex: activeWeek * 7 + i, value: entries[SPECIAL_TAKEN]?.[day] })}
                  onSet={raw => setCell(SPECIAL_TAKEN, day, raw === '' ? '' : Number(raw))}
                  cellRef={el => { cellRefs.current[`${SPECIAL_TAKEN}|${day}`] = el }}
                  onEnter={() => moveFrom(SPECIAL_TAKEN, day, 'right')}
                  onMove={dir => moveFrom(SPECIAL_TAKEN, day, dir)} />
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: 3, marginTop: 7 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', display: 'flex', alignItems: 'center' }}>Day total</div>
            {weekDays.map(day => {
              const v = round2(totals.byDay[day] || 0)
              return (
                <div key={day} style={{ textAlign: 'center', fontSize: 12.5, fontWeight: 700, padding: '7px 0', color: v ? NAVY : 'rgba(26,43,74,0.22)' }}>
                  {v || '·'}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {!actAs && <div style={{ padding: '10px 16px 0' }}>
        <button onClick={saveDraft} disabled={busy}
          style={{ width: '100%', padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 14, color: MUTED, cursor: 'pointer' }}>
          {busy ? 'Saving…' : savedAt ? `Draft saved ${new Date(savedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })} — save again` : 'Save draft'}
        </button>
      </div>}

      {/* Running total bar. Sticky to the bottom of the page's own scroll
          area, not fixed 70px up the screen (Brent, 15 Nov 2026: it sat over
          the leave row) — a fixed bar guessed where the tab bar was, and on a
          desktop or an installed iPhone it guessed wrong. */}
      <div data-total-bar style={{ position: 'sticky', bottom: 0, marginTop: 12, background: NAVY, padding: '11px 16px', display: 'flex', alignItems: 'center', gap: 12, zIndex: 5 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>Fortnight total</div>
          <div style={{ fontSize: 19, fontWeight: 700, color: 'white', lineHeight: 1.15 }}>
            {/* Worked plus leave (Brent, 29 Nov 2026: "the fortnight total should
                INCLUDE the leave just so we have a total number of hours"). */}
            <span data-fortnight-total>{round2(totals.totalHours + leaveTotal)}h</span>
            <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.5)', fontWeight: 400, marginLeft: 7 }}>
              {leaveTotal ? `${totals.totalHours}h worked + ${leaveTotal}h leave` : `${totals.weekHours[0]} + ${totals.weekHours[1]}`}
              {totals.callouts ? ` · ${totals.callouts} call-in${totals.callouts === 1 ? '' : 's'}` : ''}
              {totals.byCategory?.on_call ? ` · ${totals.byCategory.on_call}h on call` : ''}
            </span>
          </div>
        </div>
        <button onClick={() => { setError(''); setFortnightChoice(null); setStage('review') }} disabled={!totals.totalHours && !totals.callouts && !toilTakenTotal && !specialTotal}
          style={{ padding: '12px 20px', background: (totals.totalHours || totals.callouts) ? TEAL : 'rgba(255,255,255,0.15)', color: 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: (totals.totalHours || totals.callouts) ? 'pointer' : 'default' }}>
          Submit
        </button>
      </div>

      {padCell && (
        <NumberPad key={`${padCell.categoryKey}|${padCell.day}`} cell={padCell} categories={[...categories, { key: TOIL_TAKEN, label: 'TOIL taken', unit: 'hours', hint: toilRoom?.available != null ? `${toilRoom.available}h available` : '' }, { key: SPECIAL_TAKEN, label: 'Special leave', unit: 'hours', hint: specialRoom?.available != null ? `${specialRoom.available}h available` : '' }]}
          onSet={v => setCell(padCell.categoryKey, padCell.day, v)}
          onClose={() => setPadCell(null)}
          onNext={padCell.dayIndex < days.length - 1 ? () => {
            const i = padCell.dayIndex + 1
            const day = days[i]
            if (Math.floor(i / 7) !== activeWeek) setActiveWeek(Math.floor(i / 7))
            setPadCell({ categoryKey: padCell.categoryKey, day, dayIndex: i, value: entries[padCell.categoryKey]?.[day] })
          } : undefined} />
      )}
      {showSplit && (
        <SplitModal days={days} onClose={() => setShowSplit(false)}
          onApply={(day, admin, scientific) => {
            setCell('ordinary_toni_admin', day, admin)
            setCell('ordinary_toni_scientific', day, scientific)
          }} />
      )}
    </Page>
  )
}
