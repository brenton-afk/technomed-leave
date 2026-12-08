import React from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { bySession, casesAhead, listBefore, toldListOf } from '../../clinicalPlan/listPlace.js'
import { normaliseSurgeon } from '../../clinicalPlan/parse.js'
import { accentForCase } from '../../clinicalPlan/theme.js'
import { weekdayName } from '../../clinicalPlan/week.js'

// ─── The theatre lists, as the hospitals run them ────────────────────────────
// "Having a list order tab that just brings up a list of cases at both
// hospitals in a simple 1,2,3 list. Just so it's easy to glance at what is on
// the list for each surgeon. It gives an idea of timing and is a bit clearer
// than having to read through each booking entry."
//
// The want is right and the shape needed changing, for a reason Brent gave
// himself when the numbers came off the cards: "the number becomes obsolete
// when competitor cases are on the list." A flat 1,2,3 across both hospitals
// is *our* ordering, not the hospital's. If Device Technologies have a case
// between two of ours, our second is the hospital's third, and a number that is
// confidently wrong is worse than no number at all.
//
// The other half: ordinal position is a poor stand-in for timing. Cases at two
// hospitals are not a sequence — they run at the same time, in two buildings.
// What actually says when something happens is the session, the start time
// where somebody has rung, and the order within one surgeon's list.
//
// So this groups by the thing that genuinely runs in sequence: one surgeon's
// list, in one theatre, in one session. Within that a number means something.
// Between those, nothing is implied.
//
// ── Gaps are shown, not closed ──
//
// Where the positions we know are not consecutive — we are 1st and 3rd — the
// case in between is somebody else's, and the list says so. That is the fact
// the numbers were removed for, put back as information rather than hidden by
// renumbering our cases 1, 2.

/** The session a list runs in, from the cases on it. */
function sessionOf(cases) {
  const named = cases.map(c => c.listPlace?.session).find(Boolean)
  return named === 'afternoon' ? 'PM' : named === 'morning' ? 'AM' : null
}

/** The earliest start anybody has recorded for this list. */
function startsAt(cases) {
  const told = cases.map(c => c.listPlace?.from).find(Boolean)
  if (told) return told
  const times = cases.map(c => c.start).filter(Boolean).sort()
  // The calendar hour is where the app put it when the day was laid out, not
  // something a hospital said, so it is offered as the weaker answer.
  return times.length ? times[0].slice(11, 16) : null
}

/**
 * The rows of one list: ours, and what the team was told is in front of us.
 *
 * "It should be able to deduce from the information in the bookings what the
 * cases are in front of it. For example within patient Whiteley the
 * information says 'After two cranis and a discectomy' — that means you can
 * put 1. Craniotomy, 2. Craniotomy, 3. Discectomy, and then our cases, rather
 * than '3 cases that aren't ours'."
 *
 * The team already writes it down when they ring for the running order. It was
 * being kept as prose and shown as prose, which is accurate and not much use:
 * a theatre list is a sequence, and "two cranis and a discectomy" is three
 * places in it.
 *
 * Every case the team was told about is listed by name (Brent, 6 Nov 2026:
 * "if the portal knows what the cases are before our case, you need to list
 * the cases individually, not just '2 cases not ours' … it could be 2
 * craniotomy cases, or 2 carpal tunnels, with wildly different timing").
 * Where the words name as many cases as the gap, each takes its numbered
 * place. Where they name fewer, the named ones are numbered and the rest is
 * counted; where they name more than the hospital's number allows, they are
 * listed unnumbered — the type is still worth seeing, the order is not ours
 * to invent. Words nothing recognises are shown as typed beside the count.
 * The words come from the List line, else a note starting "After …".
 *
 * It also works the other way round. A case with no position whose notes say
 * what is ahead of it has a position: three cases in front makes us fourth.
 * That is not a guess — it is what the hospital said, read properly.
 *
 * A case nobody has rung about at all keeps its order and gets no number.
 */
const AFTER_NOTE = /^\s*(?:we\s+are\s+)?(?:after|behind|following)\s+\S/i

export function aheadWords(surgicalCase) {
  const said = surgicalCase?.listPlace?.ahead
  if (said) return said
  const notes = Array.isArray(surgicalCase?.notes) ? surgicalCase.notes : []
  const hit = notes.map(n => typeof n === 'string' ? n : n?.text).find(line => AFTER_NOTE.test(line || ''))
  return hit || ''
}

export function rowsFor(cases, { told = [] } = {}) {
  const ordered = bySession(cases)
  const rows = []
  let last = 0

  for (const surgicalCase of ordered) {
    const words = aheadWords(surgicalCase)
    const own = casesAhead(words)
    // Nothing said on this booking about what is ahead, but another booking
    // was told this list's running order: use that for the gap.
    const place = surgicalCase.listPlace?.position
    const named = own.length || !place || !told.length
      ? own
      : told.slice(last, place - 1).filter(Boolean)
    // The hospital's number where there is one; otherwise what the words imply,
    // and only for the first of ours — after that the count is relative to a
    // place already established.
    const at = surgicalCase.listPlace?.position
      || (named.length && last === 0 ? named.length + 1 : null)

    const gap = at ? at - last - 1 : 0
    // First on our surgeon's list, but after another surgeon's list in the
    // same theatre (Brent, 1 Dec 2026: Berwick 1st for Thani "following after
    // Ankush's list … 1. transphenoidal, 2. PLIF, 3. ACDF, 4. Discectomy").
    // Those cases are not on this list's numbers, so they are shown ahead of
    // it, unnumbered, under whose list they are.
    if (gap === 0 && last === 0 && named.length && !(surgicalCase.listPlace?.position > 1)) {
      const who = listBefore(words)
      rows.push({ before: true, what: who ? `${who}'s list first` : 'Before this list', key: `before-${surgicalCase.id}` })
      named.forEach((what, i) => rows.push({
        ahead: true, at: null, n: i + 1, what, key: `ahead-before-${surgicalCase.id}-${i}`
      }))
    }
    if (gap > 0) {
      if (named.length > gap) {
        named.forEach((what, i) => rows.push({
          ahead: true, at: null, what, key: `ahead-${at}-${i}`
        }))
      } else {
        named.forEach((what, i) => rows.push({
          ahead: true, at: last + 1 + i, what, key: `ahead-${at}-${i}`
        }))
        const rest = gap - named.length
        if (rest > 0) {
          rows.push({
            gap: true, count: rest, more: named.length > 0,
            said: named.length ? '' : words, key: `gap-${at}`
          })
        }
      }
    }

    if (at) last = at
    rows.push({ surgicalCase, at, key: surgicalCase.id })
  }
  // The rest of this list as another booking was told it (Brent, 1 Dec 2026:
  // "4. Discectomy" at the end of Ankush's list sets when Nova's starts).
  // Our own cases keep their places; a told case is added only past our last.
  for (let at = last + 1; at <= told.length; at++) {
    rows.push({ ahead: true, after: true, at, what: told[at - 1], key: `told-${at}` })
  }
  return rows
}

/**
 * Every surgeon's running order that one of the day's bookings was told, by
 * surgeon: { Gupta: ['Transphenoidal', 'PLIF', 'ACDF', 'Discectomy'] }.
 */
export function toldLists(cases = []) {
  const out = {}
  for (const surgicalCase of cases) {
    const told = toldListOf(aheadWords(surgicalCase))
    if (!told) continue
    const key = normaliseSurgeon(told.who, { near: false }) || told.who
    if (!out[key] || told.cases.length > out[key].length) out[key] = told.cases
  }
  return out
}

/** What is going in, short enough for a line. */
function kitLine(surgicalCase) {
  const named = (surgicalCase.supplies || []).filter(e => e?.system)
  if (named.length) {
    return named.map(e => e.system + (e.supply ? ` (${e.supply})` : '')).join(' · ')
  }
  return surgicalCase.system || null
}

function TheatreList({ surgeon, cases, told }) {
  const session = sessionOf(cases)
  const from = startsAt(cases)
  const accent = accentForCase(cases[0])

  return (
    <div style={{ marginBottom: space.md }}>
      <div style={{
        display: 'flex', alignItems: 'baseline', gap: space.sm,
        paddingBottom: 4, marginBottom: 4,
        borderBottom: `2px solid ${accent}`
      }}>
        <span style={{ ...text('bodyStrong'), color: colour.ink }}>{surgeon}</span>
        <span style={{ ...text('caption'), color: colour.inkMuted }}>
          {[session, from && `from ${from}`].filter(Boolean).join(' · ')}
        </span>
      </div>

      {rowsFor(cases, { told }).map(row => row.before ? (
        <div key={row.key} data-list-before style={{
          ...text('micro'), color: colour.inkFaint, padding: '4px 0 0', textTransform: 'uppercase', letterSpacing: '0.04em'
        }}>{row.what}</div>
      ) : row.ahead ? (
        // A case in front of ours, named from what the team was told. Numbered
        // like the rest — it holds a real place on the hospital's list — and
        // set in the faint italic so it reads as somebody else's at a glance.
        <div key={row.key} style={{
          display: 'flex', gap: space.sm, padding: '3px 0',
          ...text('caption'), color: colour.inkFainter, fontStyle: 'italic'
        }}>
          <span style={{ width: 18, flexShrink: 0, textAlign: 'right' }}>{row.at || (row.n ? `${row.n}.` : '·')}</span>
          <span>{row.what}</span>
        </div>
      ) : row.gap ? (
        <div key={row.key} style={{
          display: 'flex', gap: space.sm, padding: '3px 0',
          ...text('caption'), color: colour.inkFainter, fontStyle: 'italic'
        }}>
          <span style={{ width: 18, flexShrink: 0, textAlign: 'right' }}>·</span>
          <span>
            {row.more
              ? `${row.count === 1 ? 'one more' : `${row.count} more`} not ours`
              : `${row.count === 1 ? 'one case' : `${row.count} cases`} not ours`}
            {row.said ? ` — ${row.said}` : ''}
          </span>
        </div>
      ) : (
        <div key={row.key} style={{
          display: 'flex', gap: space.sm, padding: '3px 0',
          opacity: row.surgicalCase.cancelled ? 0.45 : 1
        }}>
          {/* The number only where a hospital has given us one. A sequence
              number would be ours, and ours is the thing that goes stale. */}
          <span style={{
            width: 18, flexShrink: 0, textAlign: 'right',
            ...text('caption'), fontWeight: 700,
            color: row.at ? colour.ink : colour.inkFainter
          }}>{row.at || '–'}</span>

          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{
              ...text('caption'), fontWeight: 700, color: colour.ink,
              ...(row.surgicalCase.cancelled ? { textDecoration: 'line-through' } : {})
            }}>
              {row.surgicalCase.patient
                || (row.surgicalCase.awaitingName ? 'Name to come' : '')}
            </span>
            {row.surgicalCase.operation && (
              <span style={{ ...text('caption'), color: colour.inkMuted }}>
                {' '}{row.surgicalCase.operation}
              </span>
            )}
            {/* Who is going: the rep recorded on the case, or, until then,
                who the team leader allocated. */}
            {(row.surgicalCase.rep || row.surgicalCase.planned?.length > 0) && (
              <span style={{ ...text('caption'), display: 'block', color: colour.accentDeep, lineHeight: 1.35 }}>
                {row.surgicalCase.rep
                  ? <>Rep: <strong>{row.surgicalCase.rep}</strong></>
                  : <>Planned: <strong>{row.surgicalCase.planned.join(' + ')}</strong></>}
              </span>
            )}
            {kitLine(row.surgicalCase) && (
              <span style={{
                ...text('micro'), textTransform: 'none', letterSpacing: 0,
                display: 'block', color: colour.inkFaint, lineHeight: 1.35
              }}>{kitLine(row.surgicalCase)}</span>
            )}
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * The hospital, short enough for a column head.
 *
 * The week grid already does this — "CALVARY LENAH VALLEY" is the name on the
 * booking and nobody says it out loud.
 */
function shortHospital(name) {
  return name === 'CALVARY LENAH VALLEY' ? 'CALVARY' : name
}

/** One hospital's lists for one day. */
function HospitalLists({ hospital, cases }) {
  const told = toldLists(cases)
  const bySurgeon = new Map()
  for (const surgicalCase of cases) {
    const who = surgicalCase.surgeon || 'Unnamed surgeon'
    if (!bySurgeon.has(who)) bySurgeon.set(who, [])
    bySurgeon.get(who).push(surgicalCase)
  }

  return (
    <div style={{ minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '280px' }}>
      <div style={{
        ...text('micro'), textTransform: 'uppercase', letterSpacing: '0.6px',
        color: colour.inkFaint, marginBottom: 6
      }}>{shortHospital(hospital)}</div>
      {[...bySurgeon.entries()].map(([surgeon, theirs]) => (
        <TheatreList key={surgeon} surgeon={surgeon} cases={theirs}
          told={told[normaliseSurgeon(surgeon, { near: false }) || surgeon] || []} />
      ))}
    </div>
  )
}

/**
 * Every list this week, a day at a time, both hospitals side by side.
 *
 * Side by side because that is what they are: two theatres running at once,
 * not one queue. Stacked on a phone, where there is no room for two columns
 * and the wrap does it without a breakpoint.
 */
export default function ListOrder({ plan, today, day }) {
  // ── The day you tapped, and only that day ──
  //
  // "The list view isn't refreshing automatically when you select the day...
  // the list order view needs to correspond immediately and refresh
  // immediately to whatever day you click on. It's really laggy."
  //
  // It was drawing the whole week at once and ignoring the date strip
  // entirely, so tapping Wednesday changed nothing that could be seen. Seven
  // days of theatre lists is also seven times the work on every render, which
  // is most of where the lag was.
  //
  // One day, with the strip above it to move between them. Falls back to the
  // whole week when no day is named — which is the desktop, where all seven
  // days are on the glass anyway and there is no day view to correspond to.
  const all = (plan?.days || []).filter(dayPlan =>
    (dayPlan.casesByHospital || []).some(g => (g.cases || []).length))
  const days = day ? all.filter(dayPlan => dayPlan.date === day) : all

  if (!days.length) {
    return (
      <div style={{ ...text('caption'), color: colour.inkFaint, padding: space.md }}>
        {day ? 'Nothing booked on this day.' : 'Nothing booked this week.'}
      </div>
    )
  }

  return (
    <div>
      {days.map(day => (
        <div key={day.date} style={{
          marginBottom: space.lg, padding: space.md,
          background: colour.surface,
          border: `1px solid ${day.date === today ? colour.accent : colour.line}`,
          borderRadius: radius.card
        }}>
          <div style={{
            ...text('bodyStrong'),
            color: day.date === today ? colour.accentDeep : colour.ink,
            marginBottom: space.sm
          }}>
            {weekdayName(day.date)}
            <span style={{ ...text('caption'), color: colour.inkFaint, fontWeight: 400 }}>
              {' '}{day.date.slice(8, 10)}/{day.date.slice(5, 7)}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: space.lg }}>
            {(day.casesByHospital || [])
              .filter(group => (group.cases || []).length)
              .map(group => (
                <HospitalLists key={group.hospital}
                  hospital={group.hospital} cases={group.cases} />
              ))}
          </div>
        </div>
      ))}
    </div>
  )
}
