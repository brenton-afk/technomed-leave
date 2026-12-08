// ─── On-call swaps (Brent, 5 Dec 2026) ───────────────────────────────────────
// The 2027 roster, your weekends, and swaps or covers asked for and answered in
// the portal. "Let's say Ben needed a weekend off, he could chat to Aimee in
// person and then get her agreement to swap, they could then apply to the
// portal to swap and the portal would then swap the two weekends and notify
// Erin." Rules in src/clinicalPlan/onCallRoster.js; the server in
// api/_onCallSwaps.js via api/calendar/today.js?action=oncall.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Body, Card, Banner, Button, EmptyState, Skeleton, SectionLabel } from '../design/Shell.jsx'
import { colour, text, space, radius } from '../design/tokens.js'
import { IconClock } from '../design/icons.jsx'
import { suggest, cannotTake, addDays, ROSTER_UNTIL } from '../clinicalPlan/onCallRoster.js'
import { shortDay } from './leave/MyLeave.jsx'

const weekendWords = friday => `${shortDay(friday)} – ${shortDay(addDays(friday, 3))}`
const weeksWords = n => n === 0 ? 'same weekend' : `${Math.abs(n)} week${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'later' : 'earlier'}`
// Why a weekend is not suggested — never the private reason itself.
const reasonWords = why => why === 'has the boys' ? 'a family weekend' : why || ''
const firstOf = (data, email) => data?.people?.find(p => p.email === email)?.firstName || email

const STATUS = {
  pending: { word: 'Waiting', bg: colour.warningSoft, fg: colour.warning },
  accepted: { word: 'Done', bg: colour.accentSoft, fg: colour.accentDeep },
  refused: { word: 'Refused', bg: colour.dangerSoft, fg: colour.danger },
  cancelled: { word: 'Taken back', bg: colour.canvas, fg: colour.inkFaint },
  failed: { word: 'Not made', bg: colour.dangerSoft, fg: colour.danger }
}

function describe(data, r) {
  return r.kind === 'swap'
    ? `${firstOf(data, r.from)} takes ${weekendWords(r.take)} · ${firstOf(data, r.to)} takes ${weekendWords(r.give)}`
    : `${firstOf(data, r.to)} covers ${firstOf(data, r.from)}'s ${weekendWords(r.give)}`
}

function Pill({ status }) {
  const s = STATUS[status] || STATUS.pending
  return <span style={{ ...text('micro'), fontWeight: 700, background: s.bg, color: s.fg, borderRadius: radius.pill, padding: '3px 8px', whiteSpace: 'nowrap' }}>{s.word}</span>
}

const chip = on => ({
  ...text('caption'), fontWeight: 600, padding: '6px 12px', borderRadius: radius.pill, cursor: 'pointer',
  border: `1px solid ${on ? colour.accent : colour.line}`, background: on ? colour.accentSoft : colour.surface,
  color: on ? colour.accentDeep : colour.ink
})

/** Asking about one of your weekends. */
function AskPanel({ data, friday, me, onSend, onClose }) {
  const [kind, setKind] = useState('swap')
  const [to, setTo] = useState(null)
  const [take, setTake] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const roster = data.roster
  const others = data.people.filter(p => p.email !== me)

  const options = useMemo(() => {
    if (kind === 'cover') {
      const good = new Set(suggest(roster, { kind: 'cover', from: me, give: friday, away: data.away, limit: 10 }).map(s => s.email))
      return others.map(p => ({
        key: p.email, email: p.email, label: p.firstName, suggested: good.has(p.email),
        why: good.has(p.email) ? '' : reasonWords(cannotTake(p.email, friday, { ...roster.weekends, [friday]: p.email }, data.away))
      })).sort((a, b) => Number(b.suggested) - Number(a.suggested))
    }
    const good = suggest(roster, { kind: 'swap', from: me, give: friday, to, today: data.today, away: data.away, limit: 8 })
    const goodKeys = new Set(good.map(s => s.friday))
    const rest = !to ? [] : Object.entries(roster.weekends)
      .filter(([f, e]) => e === to && f >= data.today && !goodKeys.has(f))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([f, e]) => {
        const after = { ...roster.weekends, [friday]: e, [f]: me }
        const why = cannotTake(me, f, after, data.away) || cannotTake(e, friday, after, data.away)
        return { key: f, friday: f, email: e, label: `${firstOf(data, e)} · ${weekendWords(f)}`, suggested: false, why: reasonWords(why) || 'further away' }
      })
    return [
      ...good.map(s => ({ key: s.friday, friday: s.friday, email: s.email, label: `${s.firstName} · ${weekendWords(s.friday)}`, suggested: true, why: weeksWords(s.weeksAway) })),
      ...rest
    ]
  }, [kind, to, roster, me, friday, data, others])

  const chosen = kind === 'cover' ? options.find(o => o.email === to) : options.find(o => o.friday === take)

  const send = async () => {
    setBusy(true); setError(null)
    try {
      await onSend({ op: 'request', kind, to: chosen.email, give: friday, take: kind === 'swap' ? chosen.friday : '', note })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div data-oncall-ask style={{ marginTop: space.sm, paddingTop: space.sm, borderTop: `1px solid ${colour.line}` }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: space.sm }}>
        {['swap', 'cover'].map(k => (
          <button key={k} type="button" data-oncall-kind={k} style={chip(kind === k)}
            onClick={() => { setKind(k); setTake(null); if (k === 'cover') setTo(null) }}>
            {k === 'swap' ? 'Swap weekends' : 'Ask for cover'}
          </button>
        ))}
      </div>
      <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: 6 }}>
        {kind === 'swap' ? 'You take one of theirs, they take this one.' : 'They take this weekend; you give nothing back.'}
      </div>
      {kind === 'swap' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: space.sm }}>
          <button type="button" style={chip(!to)} onClick={() => { setTo(null); setTake(null) }}>Anyone</button>
          {others.map(p => (
            <button key={p.email} type="button" data-oncall-person={p.firstName} style={chip(to === p.email)}
              onClick={() => { setTo(p.email); setTake(null) }}>{p.firstName}</button>
          ))}
        </div>
      )}
      <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>
        {kind === 'swap' ? (options.some(o => o.suggested) ? 'Suggested weekends' : 'No weekend fits the rules nearby') : 'Who could cover'}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {options.map(o => {
          const on = kind === 'cover' ? to === o.email : take === o.friday
          return (
            <button key={o.key} type="button" data-oncall-option={o.key} data-suggested={o.suggested ? 'yes' : 'no'}
              onClick={() => { if (kind === 'cover') setTo(o.email); else { setTake(o.friday); setTo(o.email) } }}
              style={{
                textAlign: 'left', padding: '9px 12px', borderRadius: radius.control, cursor: 'pointer',
                border: `1px solid ${on ? colour.accent : colour.line}`, background: on ? colour.accentSoft : colour.surface,
                display: 'flex', justifyContent: 'space-between', gap: space.sm, alignItems: 'center'
              }}>
              <span style={{ ...text('bodyStrong'), color: colour.ink }}>{o.label}</span>
              <span style={{ ...text('caption'), color: o.suggested ? colour.accentDeep : colour.inkFaint, whiteSpace: 'nowrap' }}>
                {o.suggested ? (o.why ? `✓ ${o.why}` : '✓ Free') : o.why}
              </span>
            </button>
          )
        })}
        {kind === 'swap' && !to && !options.length && (
          <div style={{ ...text('caption'), color: colour.inkFaint }}>Pick a person to see all their weekends.</div>
        )}
      </div>
      {chosen && (
        <>
          <textarea data-oncall-note value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={400}
            placeholder={`A note for ${firstOf(data, chosen.email)} (optional) — e.g. "as we talked about"`}
            style={{ width: '100%', boxSizing: 'border-box', marginTop: space.sm, padding: 10, borderRadius: radius.control, border: `1px solid ${colour.line}`, ...text('body'), fontSize: 16, resize: 'vertical' }} />
          <div style={{ ...text('caption'), color: colour.inkFaint, margin: '6px 0' }}>
            {firstOf(data, chosen.email)} gets a notification and an email, and accepts or refuses in the portal. Nothing changes until then.
          </div>
        </>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
      <div style={{ display: 'flex', gap: space.sm, marginTop: space.sm }}>
        <Button data-oncall-send disabled={!chosen || busy} onClick={send}>
          {busy ? 'Sending…' : chosen ? `Ask ${firstOf(data, chosen.email)}` : 'Choose above'}
        </Button>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

function IncomingCard({ data, r, onAct }) {
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const act = async accept => {
    setBusy(true); setError(null)
    try { await onAct({ op: 'respond', id: r.id, accept, reply }) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Card data-oncall-incoming={r.id}>
      <div style={{ ...text('bodyStrong'), color: colour.ink }}>
        {firstOf(data, r.from)} asks {r.kind === 'swap' ? 'to swap' : 'you to cover'}
      </div>
      <div style={{ ...text('body'), color: colour.ink, marginTop: 4 }}>{describe(data, r)}</div>
      {r.note && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 4 }}>"{r.note}"</div>}
      <textarea value={reply} onChange={e => setReply(e.target.value)} rows={1} maxLength={400}
        placeholder="A reply (optional)"
        style={{ width: '100%', boxSizing: 'border-box', marginTop: space.sm, padding: 8, borderRadius: radius.control, border: `1px solid ${colour.line}`, ...text('body'), fontSize: 16, resize: 'vertical' }} />
      {error && <Banner tone="danger">{error}</Banner>}
      <div style={{ display: 'flex', gap: space.sm, marginTop: space.sm }}>
        <Button data-oncall-accept disabled={busy} onClick={() => act(true)}>Accept</Button>
        <Button data-oncall-refuse variant="secondary" disabled={busy} onClick={() => act(false)}>Refuse</Button>
      </div>
    </Card>
  )
}

export default function OnCall({ user, onBack }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(null)
  const [done, setDone] = useState(null)
  const me = String(user?.email || '').toLowerCase()
  const auth = user?.token ? { Authorization: `Bearer ${user.token}` } : {}

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/calendar/today?action=oncall', { headers: auth })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body.error || 'The on-call roster could not be loaded.')
      setData(body)
    } catch (err) {
      setError(err.message || 'The on-call roster could not be loaded.')
    }
  }, [user?.token]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  const post = async payload => {
    const r = await fetch('/api/calendar/today?action=oncall', {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    })
    const body = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(body.error || 'That did not go through — try again.')
    setAsking(null)
    if (payload.op === 'request') setDone(`Sent to ${firstOf(data, payload.to)}. You'll be told when they answer.`)
    else if (payload.op === 'respond') {
      setDone(payload.accept
        ? `Done — the roster and calendar are changed, and Erin and the clinical team have been told.${body.calendarError ? ` ${body.calendarError}` : ''}`
        : 'Refused — they have been told.')
    } else setDone('Taken back.')
    await load()
  }

  const requests = data?.requests || []
  const incoming = requests.filter(r => r.to === me && r.status === 'pending')
  const outgoing = requests.filter(r => r.from === me && r.status === 'pending')
  const history = requests.filter(r => r.status !== 'pending' && (r.from === me || r.to === me)).slice(0, 10)
  const others = data?.onRoster ? [] : requests.filter(r => r.status === 'pending')
  const upcoming = (data?.weekends || []).filter(w => !w.past)
  const myWeekends = upcoming.filter(w => w.email === me)

  const byMonth = useMemo(() => {
    const groups = []
    for (const w of upcoming) {
      const label = new Date(`${w.friday}T00:00:00Z`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      const g = groups[groups.length - 1]
      if (g?.label === label) g.items.push(w); else groups.push({ label, items: [w] })
    }
    return groups
  }, [upcoming])

  return (
    <Page>
      <Header eyebrow="Pay and time" title="On call" subtitle="Weekends · 5pm Friday to 7:30am Monday" onBack={onBack} />
      <Body>
        {error && <Banner tone="danger" action={<Button variant="secondary" onClick={load}>Try again</Button>}>{error}</Banner>}
        {done && <Banner tone="success">{done}</Banner>}
        {data?.setup?.error && <Banner tone="warning">{data.setup.error}</Banner>}
        {data?.reviewDue && (
          <Banner tone="warning">The roster runs to {weekendWords(ROSTER_UNTIL)}. Time to plan the review for the second half of the year.</Banner>
        )}

        {!data && !error && (
          <div data-oncall-loading>
            {[0, 1, 2].map(i => <Card key={i}><Skeleton width="50%" height={14} /><Skeleton width="70%" style={{ marginTop: 8 }} /></Card>)}
          </div>
        )}

        {incoming.length > 0 && (
          <>
            <SectionLabel>Asked of you · {incoming.length}</SectionLabel>
            {incoming.map(r => <IncomingCard key={r.id} data={data} r={r} onAct={post} />)}
          </>
        )}

        {outgoing.length > 0 && (
          <>
            <SectionLabel>Waiting for an answer · {outgoing.length}</SectionLabel>
            {outgoing.map(r => (
              <Card key={r.id} data-oncall-outgoing={r.id} style={{ display: 'flex', gap: space.sm, alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...text('body'), color: colour.ink }}>{describe(data, r)}</div>
                  <div style={{ ...text('caption'), color: colour.inkFaint }}>Asked {firstOf(data, r.to)}</div>
                </div>
                <Button variant="secondary" style={{ width: 'auto', flex: 'none' }} onClick={() => post({ op: 'cancel', id: r.id }).catch(e => setError(e.message))}>Take back</Button>
              </Card>
            ))}
          </>
        )}

        {data?.onRoster && (
          <>
            <SectionLabel>Your weekends · {myWeekends.length}</SectionLabel>
            {!myWeekends.length && <Card><div style={{ ...text('body'), color: colour.inkFaint }}>No weekends on the roster for you.</div></Card>}
            {myWeekends.map(w => (
              <Card key={w.friday} data-oncall-mine={w.friday}>
                <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
                  <div style={{ flex: 1, ...text('bodyStrong'), color: colour.ink }}>{weekendWords(w.friday)}</div>
                  {asking !== w.friday && (
                    <Button variant="secondary" style={{ width: 'auto', flex: 'none' }} data-oncall-swap={w.friday} onClick={() => { setAsking(w.friday); setDone(null) }}>Swap or cover</Button>
                  )}
                </div>
                {asking === w.friday && (
                  <AskPanel data={data} friday={w.friday} me={me} onSend={post} onClose={() => setAsking(null)} />
                )}
              </Card>
            ))}
          </>
        )}

        {others.length > 0 && (
          <>
            <SectionLabel>Waiting · {others.length}</SectionLabel>
            {others.map(r => (
              <Card key={r.id} style={{ display: 'flex', gap: space.sm, alignItems: 'center' }}>
                <div style={{ flex: 1, ...text('body'), color: colour.ink }}>{describe(data, r)}</div>
                <Button variant="secondary" style={{ width: 'auto', flex: 'none' }} onClick={() => post({ op: 'cancel', id: r.id }).catch(e => setError(e.message))}>Clear</Button>
              </Card>
            ))}
          </>
        )}

        {history.length > 0 && (
          <>
            <SectionLabel>Recent</SectionLabel>
            {history.map(r => (
              <Card key={r.id} style={{ display: 'flex', gap: space.sm, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...text('body'), color: colour.ink }}>{describe(data, r)}</div>
                  {(r.reply || r.failed) && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>{r.failed || `"${r.reply}"`}</div>}
                </div>
                <Pill status={r.status} />
              </Card>
            ))}
          </>
        )}

        {data && (
          <>
            <SectionLabel>The roster</SectionLabel>
            {!upcoming.length && <EmptyState icon={IconClock} title="No weekends set" detail="The roster after June 2027 is set at the review." />}
            {byMonth.map(g => (
              <Card key={g.label} style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ ...text('micro'), fontWeight: 700, color: colour.inkFaint, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '8px 14px', background: colour.canvas }}>{g.label}</div>
                {g.items.map(w => (
                  <div key={w.friday} data-oncall-weekend={w.friday} style={{
                    display: 'flex', justifyContent: 'space-between', gap: space.sm, padding: '9px 14px',
                    borderTop: `1px solid ${colour.line}`, background: w.email === me ? colour.accentSoft : 'transparent'
                  }}>
                    <span style={{ ...text('body'), color: colour.ink }}>{weekendWords(w.friday)}</span>
                    <span style={{ ...text('bodyStrong'), color: w.email === me ? colour.accentDeep : colour.ink }}>{w.email === me ? 'You' : w.firstName}</span>
                  </div>
                ))}
              </Card>
            ))}
            <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.md, lineHeight: 1.5 }}>
              The roster up to {weekendWords(ROSTER_UNTIL)} as adopted for 2027; the second half of the year is set at the June–July review. A swap changes the bookings calendar, which timesheets and call-ins read.
            </div>
          </>
        )}
      </Body>
    </Page>
  )
}
