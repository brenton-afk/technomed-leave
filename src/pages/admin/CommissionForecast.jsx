import React, { useState, useEffect } from 'react'

// ─── Commission forecast (Brent only, 18 Dec 2026) ────────────────────────────
// What the booked cases are likely to bill, and TechnoMed's commission on it:
// cases still to come, and cases done whose commission is not yet invoiced.
// Priced from the filed usage where there is one, else from what similar
// cases (same system, same kind of operation, same number of levels) billed.
// No patient is shown.

const NAVY = '#042746'
const TEAL = '#189a85'
const MUTED = '#6b7a8d'
const BORDER = 'rgba(26,43,74,0.12)'
const AMBER = '#8a5a00'
const money = n => `$${Math.round(Number(n || 0)).toLocaleString('en-AU')}`
const card = { background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: '12px 14px', marginBottom: 12 }
const monthLabel = m => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayLabel = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const iso = d => d.toISOString().slice(0, 10)

/** The ranges offered: from the first of this month (done, not yet billed) onwards. */
export function ranges(today) {
  const t = new Date(`${today}T00:00:00Z`)
  const monday = new Date(t); monday.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
  const nextMon = new Date(monday); nextMon.setUTCDate(monday.getUTCDate() + 7)
  const nextSun = new Date(nextMon); nextSun.setUTCDate(nextMon.getUTCDate() + 6)
  const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1))
  const endThis = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0))
  const endNext = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 2, 0))
  return [
    { id: 'next-week', label: 'Next week', from: iso(nextMon), to: iso(nextSun) },
    { id: 'this-month', label: 'This month', from: iso(first), to: iso(endThis) },
    { id: 'two-months', label: 'This month and next', from: iso(first), to: iso(endNext) }
  ]
}

const SOURCE = {
  usage: { text: 'from the usage', color: TEAL },
  'done-no-usage': { text: 'done · no usage filed yet', color: AMBER },
  estimate: { text: 'booked', color: MUTED }
}

export default function CommissionForecast({ call, today }) {
  const options = ranges(today)
  const [pick, setPick] = useState(options[0].id)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const range = options.find(o => o.id === pick)

  useEffect(() => {
    let live = true
    setBusy(true); setError('')
    call('commission-forecast', { query: `&from=${range.from}&to=${range.to}` })
      .then(d => { if (live) setData(d.forecast) })
      .catch(err => { if (live) setError(err.message) })
      .finally(() => { if (live) setBusy(false) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick])

  const label = id => data?.labels?.[id] || id
  const total = data ? data.cases.reduce((t, c) => ({ sales: t.sales + c.sales, tm: t.tm + c.tm }), { sales: 0, tm: 0 }) : null
  const byWeek = data ? data.weeks.map(w => ({ ...w, list: data.cases.filter(c => weekOf(c.date) === w.key) })) : []

  return (
    <div data-commission-forecast>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {options.map(o => (
          <button key={o.id} data-forecast-range={o.id} onClick={() => setPick(o.id)}
            style={{ padding: '7px 12px', borderRadius: 18, border: `1px solid ${o.id === pick ? TEAL : BORDER}`, background: o.id === pick ? TEAL : 'white', color: o.id === pick ? 'white' : NAVY, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
            {o.label}
          </button>
        ))}
      </div>
      {error && <div role="alert" style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {busy && <div style={{ ...card, fontSize: 13, color: MUTED }}>Reading the bookings and the filed usage…</div>}

      {data && !busy && (
        <>
          <div data-forecast-total style={{ ...card, background: '#e6f4f2', borderColor: 'rgba(24,154,133,0.3)' }}>
            <div style={{ fontSize: 13, color: NAVY }}>{dayLabel(data.from)} – {dayLabel(data.to)} · {data.cases.length} cases</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 4 }}>
              <span style={{ fontSize: 13, color: MUTED }}>Likely sales {money(total.sales)}</span>
              <strong style={{ fontSize: 20, color: TEAL }}>{money(total.tm)} commission</strong>
            </div>
            {!data.priceListRead && <div style={{ fontSize: 12.5, color: AMBER, marginTop: 6 }}>The price lists are not in the portal — read them in Admin → Price lists, or nothing can be priced.</div>}
            <div style={{ fontSize: 12, color: MUTED, marginTop: 6, lineHeight: 1.45 }}>
              An estimate: each booking priced from the usage already filed for it, or from the middle of what similar cases
              (same system, same operation, same number of levels) billed at list price. TechnoMed's rate per distributor is
              the one in Commission rates.
            </div>
          </div>

          {data.months.length > 1 && data.months.map(m => (
            <div key={m.key} style={card} data-forecast-month={m.key}>
              <Totals title={`${monthLabel(m.key)} sales`} t={m} label={label} people={data.people.find(p => p.month === m.key)?.people} />
            </div>
          ))}
          {data.months.length === 1 && (
            <div style={card}><Totals title={`${monthLabel(data.months[0].key)} sales`} t={data.months[0]} label={label} people={data.people[0]?.people} /></div>
          )}

          {byWeek.map(w => (
            <div key={w.key} style={card} data-forecast-week={w.key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
                <strong style={{ fontSize: 14, color: NAVY }}>Week of {dayLabel(w.key)}</strong>
                <span style={{ fontSize: 14, color: TEAL, fontWeight: 700 }}>{money(w.tm)}</span>
              </div>
              {w.list.map(c => (
                <div key={c.id} data-forecast-case style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, padding: '6px 0', borderTop: `1px solid ${BORDER}`, fontSize: 12.5, color: NAVY }}>
                  <div style={{ minWidth: 0 }}>
                    <div><strong>{dayLabel(c.date)}</strong> · {c.surgeon || 'surgeon?'} · {c.hospital}</div>
                    <div style={{ color: NAVY }}>{c.procedure || '—'}{c.levels ? ` · ${c.levels} levels` : ''}</div>
                    <div style={{ color: MUTED }}>
                      {c.rows.length ? c.rows.map(r => `${label(r.row)} ${money(r.sales)}`).join(' · ') : 'No system on the booking that pays commission'}
                    </div>
                    <div style={{ color: SOURCE[c.source].color, fontSize: 11.5 }}>
                      {SOURCE[c.source].text}{c.source !== 'usage' && c.rows[0]?.basis ? ` · ${c.rows.map(r => r.basis).filter((b, i, a) => a.indexOf(b) === i).join(', ')}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong style={{ color: TEAL }}>{money(c.tm)}</strong>
                    <div style={{ color: MUTED }}>{money(c.sales)}</div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function weekOf(date) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return iso(d)
}

function Totals({ title, t, label, people }) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <strong style={{ fontSize: 14, color: NAVY }}>{title}</strong>
        <strong style={{ fontSize: 16, color: TEAL }}>{money(t.tm)}</strong>
      </div>
      {Object.entries(t.byRow).sort((a, b) => b[1].tm - a[1].tm).map(([row, v]) => (
        <div key={row} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 10, fontSize: 12.5, color: NAVY, padding: '3px 0' }}>
          <span>{label(row)}</span>
          <span style={{ color: MUTED }}>sales {money(v.sales)}</span>
          <strong>{money(v.tm)}</strong>
        </div>
      ))}
      {people?.length > 0 && (
        <div style={{ fontSize: 12.5, color: MUTED, marginTop: 6 }}>
          Staff commission on this: {people.map(p => `${p.name} ${money(p.amount)}`).join(' · ')}
        </div>
      )}
    </>
  )
}
