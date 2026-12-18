// ─── Case billing → Forecast (Brent, 18 Dec 2026) ────────────────────────────
// "Forecast what the likely comms are based on the cases that are still yet to
// be done or billed — for example the cases booked for next week." Each live
// booking in the window: priced from its usage when that is in the portal,
// else from what similar cases (distributor, operation, levels) billed.
// src/billing/forecast.js, served by api/guides.js?billing=forecast.

import React, { useEffect, useState } from 'react'
import { Banner, Card, Skeleton, EmptyState } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { IconFile } from '../../design/icons.jsx'
import { todayStr } from '../../clinicalPlan/week.js'
import { plusDays as addCivilDays, mondayStr as mondayOf } from '../../billing/forecast.js'
import { money } from '../../billing/model.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmt = d => {
  const x = new Date(`${d}T00:00:00Z`)
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`
}
const endOfMonth = (d, add = 0) => {
  const x = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) + add, 0))
  return x.toISOString().slice(0, 10)
}

/** The windows offered. "Done, not billed" starts at the first of this month. */
export function forecastRanges(today) {
  const next = addCivilDays(mondayOf(today), 7)
  return [
    { id: 'next-week', label: 'Next week', from: next, to: addCivilDays(next, 6) },
    { id: 'fortnight', label: 'Next two weeks', from: today, to: addCivilDays(today, 13) },
    { id: 'month', label: 'This month', from: `${today.slice(0, 7)}-01`, to: endOfMonth(today) },
    { id: 'two-months', label: 'This month and next', from: `${today.slice(0, 7)}-01`, to: endOfMonth(today, 1) }
  ]
}

const SOURCE = {
  usage: { words: 'Done · from the usage', tone: 'accent' },
  'done-no-usage': { words: 'Done · no usage yet — estimated', tone: 'warning' },
  booked: { words: 'Booked — estimated', tone: 'muted' }
}

export default function BillingForecast({ user, desktop }) {
  const today = todayStr()
  const ranges = forecastRanges(today)
  const [pick, setPick] = useState('next-week')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const range = ranges.find(r => r.id === pick)

  useEffect(() => {
    let live = true
    setData(null); setError('')
    fetch(`/api/guides?billing=forecast&from=${range.from}&to=${range.to}`, { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(async res => {
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || 'The forecast could not be worked out')
        if (live) setData(json)
      })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [pick, user?.token]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-billing-forecast>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space.xs, marginBottom: space.md }}>
        {ranges.map(r => (
          <button key={r.id} data-forecast-range={r.id} onClick={() => setPick(r.id)} style={chip(r.id === pick)}>{r.label}</button>
        ))}
      </div>
      {error && <Banner tone="danger">{error}</Banner>}
      {data?.noPriceBook && <Banner tone="warning">The price lists have not been read into the portal — nothing can be priced until then.</Banner>}
      {!data && !error && <Card style={{ padding: space.lg }}><Skeleton width="60%" /><div style={{ height: 10 }} /><Skeleton /></Card>}

      {data && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fit, minmax(240px, 1fr))' : '1fr', gap: space.sm, marginBottom: space.lg }}>
            <Card style={{ padding: space.md }} data-forecast-total>
              <div style={label}>{fmt(data.from)} – {fmt(data.to)}</div>
              <div style={{ ...text('display'), color: colour.accentDeep }}>{money(data.totals.commission)}</div>
              <div style={{ ...text('caption'), color: colour.inkMuted }}>likely commission · on {money(data.totals.amount)} of sales</div>
              <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 4 }}>
                {data.totals.cases} case{data.totals.cases === 1 ? '' : 's'}{data.totals.estimated ? ` · ${data.totals.estimated} estimated` : ''}
              </div>
            </Card>
            <Card style={{ padding: space.md }} data-forecast-by-dist>
              <div style={label}>By distributor</div>
              {!data.byDistributor.length && <div style={{ ...text('caption'), color: colour.inkFaint }}>Nothing to bill.</div>}
              {data.byDistributor.map(d => (
                <div key={d.key} style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, padding: '3px 0' }}>
                  <span style={{ ...text('body'), color: colour.ink }}>{d.name} <span style={{ ...text('caption'), color: colour.inkFaint }}>· {d.cases} · sales {money(d.amount)}</span></span>
                  <span style={{ ...text('bodyStrong'), color: colour.ink, whiteSpace: 'nowrap' }}>{money(d.commission)}</span>
                </div>
              ))}
            </Card>
          </div>

          {!data.cases.length && <EmptyState icon={IconFile} title="No cases booked" detail="Nothing on the bookings calendar in this window." />}

          {data.weeks.map(w => (
            <section key={w.key} data-forecast-week={w.key} style={{ marginBottom: space.lg }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.xs }}>
                <span style={{ ...text('heading'), color: colour.ink }}>Week of {fmt(w.key)}</span>
                <span style={{ ...text('bodyStrong'), color: colour.accentDeep }}>{money(w.commission)}</span>
              </div>
              <div style={{ display: 'grid', gap: space.xs }}>
                {data.cases.filter(c => mondayOf(c.date) === w.key).map(c => <ForecastCase key={c.id} c={c} />)}
              </div>
            </section>
          ))}

          <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.lg }}>
            An estimate. A case already done with its usage in the portal is priced from that usage, as Case billing prices it. Everything else is the middle of what
            similar cases billed at list price — the same distributor and operation, and the same number of levels where there are three or more of them
            (else per level) — from the portal's filed usage. Commission is TechnoMed's rate in the commission rules.
          </div>
        </>
      )}
    </div>
  )
}

function ForecastCase({ c }) {
  const s = SOURCE[c.source]
  const tone = s.tone === 'accent' ? colour.accentDeep : s.tone === 'warning' ? colour.warning : colour.inkFaint
  return (
    <Card data-forecast-case={c.id} style={{ padding: space.md, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: space.sm }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ ...text('bodyStrong'), color: colour.ink }}>{fmt(c.date)} · {c.patient} · {c.surgeon || 'surgeon?'}</div>
        <div style={{ ...text('caption'), color: colour.inkMuted, overflowWrap: 'anywhere' }}>
          {c.procedure || 'No operation written'}{c.levels ? ` · ${c.levels} levels` : ''}{c.hospital ? ` · ${c.hospital}` : ''}
        </div>
        <div style={{ ...text('caption'), color: colour.inkMuted }}>
          {c.parts.length ? c.parts.map(p => `${p.name} ${money(p.amount)}`).join(' · ') : 'No system on the booking that pays commission'}
        </div>
        <div style={{ ...text('caption'), color: tone }}>
          {s.words}{c.source !== 'usage' && c.parts.length ? ` · ${[...new Set(c.parts.map(p => p.basis))].join(', ')}` : ''}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ ...text('bodyStrong'), color: colour.accentDeep }}>{money(c.commission)}</div>
        <div style={{ ...text('caption'), color: colour.inkFaint }}>{money(c.amount)}</div>
      </div>
    </Card>
  )
}

const label = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: 2 }
const chip = on => ({
  ...text('caption'), padding: '6px 12px', borderRadius: radius.pill, cursor: 'pointer',
  border: on ? `1px solid ${colour.accent}` : border.hairline, background: on ? colour.accent : colour.surface, color: on ? colour.surface : colour.ink
})
