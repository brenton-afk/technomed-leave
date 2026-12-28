import React, { useState, useEffect, useMemo } from 'react'

// ─── Commissions (Brent only, 15 Nov 2026) ────────────────────────────────────
// Worked out from Xero three business days before each payment day; checked
// and approved here; the figures go into the monthly unscheduled pay run.
// Rates are edited here (seeded from the Dropbox workbooks).

const NAVY = '#042746'
const TEAL = '#189a85'
const MUTED = '#6b7a8d'
const BORDER = 'rgba(26,43,74,0.12)'
const AMBER = '#8a5a00'
const money = n => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pct = n => `${Math.round(Number(n) * 10000) / 100}%`
const monthLabel = m => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayLabel = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const card = { background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: '12px 14px', marginBottom: 12 }
const btn = (on = true) => ({ padding: '9px 14px', borderRadius: 9, border: 'none', background: on ? TEAL : '#c8d2dc', color: 'white', fontSize: 13, fontWeight: 700, cursor: on ? 'pointer' : 'default' })

/** Each pay item's total sales, TechnoMed commission and commission, from the lines. */
export function payItemsFor(person) {
  const by = new Map()
  for (const l of person.lines || []) {
    if (!l.payItem || !(l.sales || l.tm || l.amount)) continue
    const g = by.get(l.payItem) || { payItem: l.payItem, sales: 0, tm: 0, rate: l.rate, tmBased: l.base !== 'sales', sections: [] }
    g.sales += l.sales || 0
    g.tm += l.tm || 0
    if (l.rate !== g.rate) g.mixed = true
    g.sections.push({ label: l.label, sales: l.sales || 0, rate: l.rate })
    by.set(l.payItem, g)
  }
  return [...by.values()].map(g => {
    const amount = person.byPayItem?.[g.payItem] ?? 0
    return {
      ...g, sales: Math.round(g.sales * 100) / 100, tm: Math.round(g.tm * 100) / 100, amount,
      // Two rates under one pay item (Evomed implants 10%, capital 3%) but
      // Xero holds one rate: the figure that, at the pay item's own rate,
      // gives exactly this commission (Brent, 29 Nov 2026).
      enterAt: g.mixed ? enterFor(amount, g.rate) : null
    }
  })
}

/** The amount that gives `commission` at `rate`, to the cent. */
export function enterFor(commission, rate) {
  if (!rate) return null
  const r2 = n => Math.round(n * 100) / 100
  let x = r2(commission / rate)
  for (let i = 0; i < 200 && r2(x * rate) !== r2(commission); i++) x = r2(x + (r2(x * rate) < commission ? 0.01 : -0.01))
  return x
}

export default function Commissions({ user }) {
  const auth = useMemo(() => ({ Authorization: `Bearer ${user?.token || ''}` }), [user])
  const [runs, setRuns] = useState([])
  const [next, setNext] = useState(null)
  const [month, setMonth] = useState('')
  const [run, setRun] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [showRates, setShowRates] = useState(false)

  const call = async (action, { method = 'GET', body, query = '' } = {}) => {
    const res = await fetch(`/api/xero/info?action=${action}${query}`, {
      method, headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined
    })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error || 'That did not work')
    return out
  }

  async function load() {
    try {
      const data = await call('commission-runs')
      setRuns(data.runs || []); setNext(data.next)
      const pick = month || data.runs?.[0]?.salesMonth || data.next?.salesMonth
      setMonth(pick)
      if (pick) setRun((await call('commission-run', { query: `&month=${pick}` })).run)
    } catch (err) { setError(err.message) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  async function open(m) {
    setMonth(m); setError('')
    try { setRun((await call('commission-run', { query: `&month=${m}` })).run) } catch (err) { setError(err.message) }
  }
  async function work() {
    setBusy('work'); setError('')
    try { setRun((await call('commission-run', { method: 'POST', body: { month } })).run); await load() } catch (err) { setError(err.message) }
    setBusy('')
  }
  async function approve() {
    if (!window.confirm(`Approve ${monthLabel(month)} commissions and file the workbooks in Dropbox?`)) return
    setBusy('approve'); setError('')
    try { setRun((await call('commission-approve', { method: 'POST', body: { month } })).run); await load() } catch (err) { setError(err.message) }
    setBusy('')
  }

  const months = [...new Set([next?.salesMonth, ...runs.map(r => r.salesMonth)].filter(Boolean))]

  return (
    <div data-commissions>
      {error && <div role="alert" style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {next && (
        <div style={{ ...card, background: '#e6f4f2', borderColor: 'rgba(24,154,133,0.3)' }}>
          <div style={{ fontSize: 13, color: NAVY }}>
            Next: <strong>{monthLabel(next.salesMonth)} sales</strong>, paid <strong>{dayLabel(next.paymentDate)}</strong>.
            The portal works it out by itself on {dayLabel(next.calcDate)}.
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {months.map(m => (
          <button key={m} onClick={() => open(m)}
            style={{ padding: '7px 12px', borderRadius: 18, border: `1px solid ${m === month ? TEAL : BORDER}`, background: m === month ? TEAL : 'white', color: m === month ? 'white' : NAVY, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
            {monthLabel(m)}{runs.find(r => r.salesMonth === m)?.status === 'approved' ? ' ✓' : ''}
          </button>
        ))}
      </div>

      {month && !run && (
        <div style={card}>
          <div style={{ fontSize: 13, color: NAVY, marginBottom: 8 }}>{monthLabel(month)} has not been worked out yet.</div>
          <button data-commission-work onClick={work} disabled={busy === 'work'} style={btn(busy !== 'work')}>{busy === 'work' ? 'Reading Xero…' : 'Work it out now'}</button>
        </div>
      )}

      {run && (
        <>
          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 14, color: NAVY }}>
                <strong>{monthLabel(run.salesMonth)} sales</strong> · paid {dayLabel(run.paymentDate)} ·{' '}
                <span style={{ color: run.status === 'approved' ? TEAL : AMBER, fontWeight: 700 }}>{run.status === 'approved' ? `Approved ${run.approvedAt?.slice(0, 10)}` : 'Draft — check and approve'}</span>
              </div>
              {run.status !== 'approved' && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={work} disabled={!!busy} style={{ ...btn(!busy), background: 'white', color: NAVY, border: `1px solid ${BORDER}` }}>{busy === 'work' ? 'Reading Xero…' : 'Read Xero again'}</button>
                  <button data-commission-approve onClick={approve} disabled={!!busy || run.blockers?.length > 0} style={btn(!busy && !run.blockers?.length)}>{busy === 'approve' ? 'Filing…' : 'Approve'}</button>
                </div>
              )}
            </div>
            {run.missing?.length > 0 && (
              <div data-commission-missing style={{ fontSize: 12.5, color: AMBER, marginTop: 8, lineHeight: 1.45 }}>
                No invoice in Xero yet for: {run.missing.join(', ')}. If one is still to be raised, raise it and tap Read Xero again.
              </div>
            )}
            {run.filed?.length > 0 && <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>Filed in Dropbox: {run.filed.join(' · ')}</div>}
            {run.status !== 'approved' && run.blockers?.length > 0 && (
              <div data-commission-blockers style={{ fontSize: 13, color: '#c0392b', marginTop: 8, lineHeight: 1.45, fontWeight: 600 }}>
                Can't approve yet: {run.blockers.join(' ')}
              </div>
            )}
          </div>

          <BoostSplit run={run} call={call} onRun={setRun} />
          <Adjustments run={run} call={call} onRun={setRun} />

          {run.people.map(p => (
            <div key={p.email} data-commission-person={p.email} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>{p.name}</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: TEAL }}>{money(p.total)}</div>
              </div>
              <div style={{ margin: '8px 0', background: '#f6f8fb', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 11, color: MUTED, fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Pay run — enter these in Xero</div>
                {/* Per pay item: the TOTAL SALES (the number Brent types into
                    Xero, which applies its own rate), TechnoMed's commission
                    where the rate is on that, and the commission it makes
                    (Brent, 29 Nov 2026: "where is the total sales number").
                    Worked out from the lines, so a month approved before
                    this shows it too. */}
                {payItemsFor(p).map((x, i) => (
                  <div key={x.payItem} data-commission-xero={x.payItem} style={{ padding: '8px 0', borderTop: i ? `1px solid ${BORDER}` : 'none' }}>
                    <div style={{ fontSize: 14, color: NAVY, fontWeight: 700, marginBottom: 2 }}>{x.payItem}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '3px 8px', fontSize: 14, color: NAVY, alignItems: 'baseline' }}>
                      <span style={{ fontWeight: 700 }}>Total sales</span>
                      <strong data-commission-sales style={{ fontSize: 17 }}>{money(x.sales)}</strong>
                      {x.tmBased && <>
                        <span style={{ color: MUTED }}>TechnoMed commission on those sales</span>
                        <strong data-commission-tm>{money(x.tm)}</strong>
                      </>}
                      <span style={{ color: MUTED }}>Commission ({pct(x.rate)} of {x.tmBased ? 'TechnoMed commission' : 'sales'})</span>
                      <strong data-commission-amount style={{ color: TEAL }}>{money(x.amount)}</strong>
                    </div>
                    <div style={{ fontSize: 12.5, color: MUTED, marginTop: 3 }}>
                      {x.sections.map(sec => x.sections.length > 1 ? `${sec.label} ${money(sec.sales)}${x.mixed ? ` at ${pct(sec.rate)}` : ''}` : sec.label).join(' · ')}
                    </div>
                    {x.enterAt != null && (
                      <div data-commission-enter style={{ marginTop: 6, background: 'white', border: `1px solid ${TEAL}`, borderRadius: 8, padding: '8px 10px', fontSize: 14, color: NAVY }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                          <strong>Enter in Xero's {x.payItem} ({pct(x.rate)})</strong>
                          <strong style={{ fontSize: 17, color: TEAL }}>{money(x.enterAt)}</strong>
                        </div>
                        <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2 }}>
                          One figure for both rates: {money(x.enterAt)} × {pct(x.rate)} = {money(x.amount)}, the same commission as above.
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {!Object.values(p.byPayItem).some(Boolean) && <div style={{ fontSize: 12.5, color: MUTED }}>Nothing this month.</div>}
              </div>
              {p.lines.filter(l => l.tm || l.sales || l.amount).map(l => (
                <div key={l.row} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, fontSize: 12.5, color: NAVY, padding: '5px 0', borderTop: `1px solid ${BORDER}` }}>
                  <div>
                    {l.label}
                    <div style={{ color: MUTED }}>
                      Sales {money(l.sales)} · TechnoMed {money(l.tm)} · {pct(l.rate)} of {l.base === 'sales' ? 'sales' : 'TechnoMed commission'} · {l.invoices.join(', ')}
                      {l.adjustments.length ? ` · includes late correction ${l.adjustments.join(', ')}` : ''}
                      {l.unknownSales ? ' · a line did not state its sales figure — check' : ''}
                    </div>
                  </div>
                  <strong>{money(l.amount)}</strong>
                </div>
              ))}
            </div>
          ))}
        </>
      )}

      <button onClick={() => setShowRates(v => !v)} style={{ background: 'none', border: 'none', color: TEAL, fontWeight: 700, fontSize: 13, cursor: 'pointer', padding: 0, marginBottom: 10 }}>
        {showRates ? '▾' : '▸'} Commission rates
      </button>
      {showRates && <Rates call={call} />}
    </div>
  )
}

const SPEC = { spine: 'Spine', cmf: 'CMF', ortho: 'Orthopaedic' }
const TO = { spine: 'Mat · spine', ortho: 'Jeremy · Boost Ortho', cmf: 'Mat · Boost CMF', paid: 'Already paid', unassigned: 'Choose' }

/** Boost by surgeon (Brent, 28 Dec 2026): upload Device's report, assign unknown lines, see it add up to Xero. */
function BoostSplit({ run, call, onRun }) {
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [showAll, setShowAll] = useState(false)
  const b = run.boost
  const locked = run.status === 'approved'
  async function upload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('upload'); setNote('')
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      let bin = ''
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      const out = await call('commission-boost', { method: 'POST', body: { month: run.salesMonth, name: file.name, file: btoa(bin) } })
      if (out.run) onRun(out.run)
    } catch (err) { setNote(err.message) }
    setBusy('')
  }
  async function assign(key, specialty) {
    setBusy(key); setNote('')
    try { onRun((await call('commission-boost-assign', { method: 'POST', body: { month: run.salesMonth, key, specialty } })).run) } catch (err) { setNote(err.message) }
    setBusy('')
  }
  const waiting = (b?.lines || []).filter(l => l.to === 'unassigned' || l.assigned)
  const rest = (b?.lines || []).filter(l => !(l.to === 'unassigned' || l.assigned))
  return (
    <div data-commission-boost style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>Boost by surgeon</div>
        {!locked && (
          <label style={{ ...btn(busy !== 'upload'), display: 'inline-block' }}>
            {busy === 'upload' ? 'Reading…' : b?.uploaded ? 'Upload the report again' : 'Upload Device\'s sales report'}
            <input data-commission-boost-file type="file" accept=".xlsx" onChange={upload} style={{ display: 'none', fontSize: 16 }} />
          </label>
        )}
      </div>
      {!b?.uploaded && <div style={{ fontSize: 12.5, color: MUTED, marginTop: 6 }}>Technomed Agent.xlsx from Device's monthly email. Only the Boost lines (ABT-) are kept — surgeon, hospital, code and sales, never the patient.</div>}
      {b?.uploaded && (
        <>
          <div data-commission-boost-total style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '3px 12px', fontSize: 13, color: NAVY, marginTop: 8 }}>
            <span />
            <span style={{ color: MUTED, fontSize: 11.5 }}>Sales</span><span style={{ color: MUTED, fontSize: 11.5 }}>TechnoMed</span>
            <span>Device's report</span><strong>{money(b.report.sales)}</strong><strong>{money(b.report.tm)}</strong>
            <span>Xero Boost line</span><strong>{money(b.xero.sales)}</strong><strong>{money(b.xero.tm)}</strong>
            <span style={{ color: b.difference.tm ? '#c0392b' : TEAL, fontWeight: 700 }}>Difference</span>
            <strong data-commission-boost-diff style={{ color: b.difference.sales ? '#c0392b' : TEAL }}>{money(b.difference.sales)}</strong>
            <strong style={{ color: b.difference.tm ? '#c0392b' : TEAL }}>{money(b.difference.tm)}</strong>
          </div>
          <div style={{ fontSize: 13, color: NAVY, marginTop: 8, lineHeight: 1.5 }}>
            Spine (Mat) <strong>{money(b.spine)}</strong> · Orthopaedic (Jeremy) <strong>{money(b.ortho)}</strong>
            {b.cmf ? <> · CMF (Mat) <strong>{money(b.cmf)}</strong></> : null}
            {b.excluded ? <> · Already paid <strong>{money(b.excluded)}</strong></> : null}
            <span style={{ color: MUTED }}> — TechnoMed commission. Spine is Xero's figure less the rest, so it always adds up to the invoice.</span>
          </div>
          {b.otherMonth > 0 && <div style={{ fontSize: 12.5, color: AMBER, marginTop: 4 }}>{b.otherMonth} line{b.otherMonth === 1 ? '' : 's'} billed in another month left out.</div>}
          {waiting.map(l => <BoostLine key={l.key} l={l} busy={busy === l.key} locked={locked} onAssign={sp => assign(l.key, sp)} />)}
          <button onClick={() => setShowAll(v => !v)} style={{ background: 'none', border: 'none', color: TEAL, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', padding: '8px 0 0' }}>
            {showAll ? '▾' : '▸'} All {rest.length} other Boost lines
          </button>
          {showAll && rest.map(l => <BoostLine key={l.key} l={l} locked />)}
        </>
      )}
      {note && <div role="alert" style={{ fontSize: 12.5, color: '#c0392b', marginTop: 6 }}>{note}</div>}
    </div>
  )
}

function BoostLine({ l, busy, locked, onAssign }) {
  const choose = l.to === 'unassigned' || l.assigned
  return (
    <div data-boost-line={l.to} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, fontSize: 12.5, color: NAVY, padding: '6px 0', borderTop: `1px solid ${BORDER}`, alignItems: 'center' }}>
      <div>
        <strong>{l.surgeonName || l.surgeon || 'No surgeon on the report'}</strong>
        {l.surgeonName && l.surgeon && l.surgeon.toLowerCase() !== l.surgeonName.toLowerCase() ? <span style={{ color: MUTED }}> (written "{l.surgeon}")</span> : null}
        <div style={{ color: MUTED }}>{l.hospital} · billed {l.billingDate} · doc {l.billingDoc} · {l.code} · sales {money(l.sales)} · TechnoMed {money(l.tm)}{l.paidIn ? ` · paid in the ${l.paidIn.month} adjustment` : ''}</div>
      </div>
      {choose && !locked ? (
        <select data-boost-assign aria-label="Specialty" value={l.assigned ? l.specialty : ''} disabled={busy} onChange={e => onAssign(e.target.value)}
          style={{ fontSize: 16, padding: '5px 6px', borderColor: l.to === 'unassigned' ? '#c0392b' : BORDER }}>
          <option value="">{l.to === 'unassigned' ? 'Choose…' : 'Clear'}</option>
          {Object.entries(SPEC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      ) : <span style={{ fontWeight: 700, color: l.to === 'ortho' ? TEAL : NAVY }}>{TO[l.to]}</span>}
    </div>
  )
}

/** Manual adjustments on a draft (Brent, 28 Dec 2026). */
function Adjustments({ run, call, onRun }) {
  const people = run.people
  const [form, setForm] = useState({ email: '', payItem: '', tm: '', rate: '', reason: '', doc: '', code: '' })
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const list = run.adjustments || []
  const locked = run.status === 'approved'
  const items = [...new Set((people.find(p => p.email === form.email)?.lines || []).map(l => l.payItem).filter(Boolean))]
  const set = patch => setForm(f => ({ ...f, ...patch }))
  async function add() {
    setBusy(true); setNote('')
    try {
      const out = await call('commission-adjust', { method: 'POST', body: { month: run.salesMonth, adjustment: {
        email: form.email, payItem: form.payItem, tm: Number(form.tm), rate: Number(form.rate) / 100, reason: form.reason,
        ...(form.doc ? { paidCase: { billingDoc: form.doc, code: form.code } } : {}) } } })
      onRun(out.run); setForm({ email: '', payItem: '', tm: '', rate: '', reason: '', doc: '', code: '' }); setOpen(false)
    } catch (err) { setNote(err.message) }
    setBusy(false)
  }
  async function remove(id) {
    if (!window.confirm('Take this adjustment off?')) return
    try { onRun((await call('commission-adjust', { method: 'POST', body: { month: run.salesMonth, remove: id } })).run) } catch (err) { setNote(err.message) }
  }
  if (locked && !list.length) return null
  const field = { padding: '7px 8px', border: `1px solid ${BORDER}`, borderRadius: 7, fontSize: 16, width: '100%', boxSizing: 'border-box' }
  return (
    <div data-commission-adjustments style={card}>
      <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>Adjustments</div>
      {list.map(a => (
        <div key={a.id} data-adjustment={a.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, fontSize: 12.5, color: NAVY, padding: '6px 0', borderTop: `1px solid ${BORDER}` }}>
          <div>
            <strong>{people.find(p => p.email === a.email)?.name || a.email}</strong> · {a.payItem} · {money(a.tm)} TechnoMed at {pct(a.rate)} = <strong>{money(a.tm * a.rate)}</strong>
            <div style={{ color: MUTED }}>{a.reason} · added by {a.byName || a.by} {String(a.at || '').slice(0, 10)}{a.paidCase ? ` · pays billing doc ${a.paidCase.billingDoc}${a.paidCase.code ? ` ${a.paidCase.code}` : ''} — not paid again if it appears on a later report` : ''}</div>
          </div>
          {!locked && <button onClick={() => remove(a.id)} style={{ background: 'none', border: 'none', color: '#c0392b', cursor: 'pointer', fontWeight: 700 }}>Remove</button>}
        </div>
      ))}
      {!locked && !open && <button data-adjustment-add onClick={() => setOpen(true)} style={{ ...btn(), marginTop: 8 }}>+ Add an adjustment</button>}
      {!locked && open && (
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <select aria-label="Person" value={form.email} onChange={e => set({ email: e.target.value, payItem: '' })} style={field}>
            <option value="">Who…</option>
            {people.map(p => <option key={p.email} value={p.email}>{p.name}</option>)}
          </select>
          <input aria-label="Pay item" list="adj-items" placeholder="Pay item" value={form.payItem} onChange={e => set({ payItem: e.target.value })} style={field} />
          <datalist id="adj-items">{items.map(i => <option key={i} value={i} />)}</datalist>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input aria-label="TechnoMed commission" inputMode="decimal" placeholder="TechnoMed commission $ (− to take off)" value={form.tm} onChange={e => set({ tm: e.target.value })} style={field} />
            <input aria-label="Rate %" inputMode="decimal" placeholder="Rate %" value={form.rate} onChange={e => set({ rate: e.target.value })} style={field} />
          </div>
          <input aria-label="Reason" placeholder="Reason" value={form.reason} onChange={e => set({ reason: e.target.value })} style={field} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input aria-label="Billing doc" inputMode="numeric" placeholder="Device billing doc it pays (optional)" value={form.doc} onChange={e => set({ doc: e.target.value })} style={field} />
            <input aria-label="Code" placeholder="Code (optional)" value={form.code} onChange={e => set({ code: e.target.value })} style={field} />
          </div>
          {form.tm && form.rate && <div style={{ fontSize: 13, color: NAVY }}>Pays {money(Number(form.tm) * Number(form.rate) / 100)}</div>}
          <div style={{ display: 'flex', gap: 6 }}>
            <button data-adjustment-save onClick={add} disabled={busy} style={btn(!busy)}>{busy ? 'Adding…' : 'Add it'}</button>
            <button onClick={() => setOpen(false)} style={{ ...btn(), background: 'white', color: NAVY, border: `1px solid ${BORDER}` }}>Cancel</button>
          </div>
        </div>
      )}
      {note && <div role="alert" style={{ fontSize: 12.5, color: '#c0392b', marginTop: 6 }}>{note}</div>}
    </div>
  )
}

function Rates({ call }) {
  const [rules, setRules] = useState(null)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => { call('commission-rules').then(d => setRules(d.rules)).catch(err => setNote(err.message)) }, [])
  if (!rules) return <div style={{ fontSize: 13, color: MUTED }}>{note || 'Loading…'}</div>
  const label = id => rules.rows.find(r => r.id === id)?.label || id
  const set = (pi, ri, patch) => setRules(r => ({ ...r, people: r.people.map((p, i) => i !== pi ? p : { ...p, rates: p.rates.map((x, j) => j !== ri ? x : { ...x, ...patch }) }) }))
  async function save() {
    setSaving(true); setNote('')
    try { const d = await call('commission-rules', { method: 'PUT', body: { rules } }); setRules(d.rules); setNote('Saved. Months already approved never change; a draft uses these when it is worked out again.') } catch (err) { setNote(err.message) }
    setSaving(false)
  }
  return (
    <div data-commission-rates style={card}>
      {rules.people.map((p, pi) => (
        <div key={p.email} style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: NAVY, marginBottom: 4 }}>{p.name}</div>
          {p.rates.map((x, ri) => (
            <div key={`${x.row}-${ri}`} style={{ display: 'grid', gridTemplateColumns: '1fr 70px 130px', gap: 6, alignItems: 'center', fontSize: 12.5, color: NAVY, padding: '3px 0' }}>
              <span>{label(x.row)} <span style={{ color: MUTED }}>→ {x.payItem}</span>
                <span style={{ display: 'flex', gap: 6, marginTop: 3, color: MUTED, fontSize: 11.5, alignItems: 'center', flexWrap: 'wrap' }}>
                  from <input data-rate-from aria-label={`${p.name} ${label(x.row)} from`} type="date" value={x.from || ''} onChange={e => set(pi, ri, { from: e.target.value })} style={{ fontSize: 16 }} />
                  until <input data-rate-until aria-label={`${p.name} ${label(x.row)} until`} type="date" value={x.until || ''} onChange={e => set(pi, ri, { until: e.target.value })} style={{ fontSize: 16 }} />
                </span>
              </span>
              <input aria-label={`${p.name} ${label(x.row)} rate`} type="number" step="0.01" value={Math.round(x.rate * 10000) / 100}
                onChange={e => set(pi, ri, { rate: Number(e.target.value) / 100 })}
                style={{ padding: '5px 6px', border: `1px solid ${BORDER}`, borderRadius: 6, fontSize: 16 }} />
              <select value={x.base} onChange={e => set(pi, ri, { base: e.target.value })} style={{ fontSize: 16, padding: '5px 6px' }}>
                <option value="tm">% of TM commission</option>
                <option value="sales">% of sales</option>
              </select>
            </div>
          ))}
        </div>
      ))}
      <Surgeons rules={rules} setRules={setRules} />
      <button onClick={save} disabled={saving} style={btn(!saving)}>{saving ? 'Saving…' : 'Save rates'}</button>
      {note && <div style={{ fontSize: 12.5, color: MUTED, marginTop: 8 }}>{note}</div>}
    </div>
  )
}

/** The surgeon list Boost is split by (Brent, 28 Dec 2026). */
function Surgeons({ rules, setRules }) {
  const list = rules.surgeons || []
  const set = (i, patch) => setRules(r => ({ ...r, surgeons: r.surgeons.map((x, j) => j !== i ? x : { ...x, ...patch }) }))
  return (
    <div data-commission-surgeons style={{ margin: '12px 0' }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: NAVY, marginBottom: 4 }}>Surgeons for the Boost split</div>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>Other spellings, separated by commas, are matched as whole words — "IBBET" for Ibbett.</div>
      {list.map((x, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '120px 120px 1fr auto', gap: 6, alignItems: 'center', padding: '3px 0' }}>
          <input aria-label="Surgeon" value={x.name} onChange={e => set(i, { name: e.target.value })} style={{ fontSize: 16, padding: '4px 6px' }} />
          <select aria-label={`${x.name} specialty`} value={x.specialty} onChange={e => set(i, { specialty: e.target.value })} style={{ fontSize: 16 }}>
            {Object.entries(SPEC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input aria-label={`${x.name} other spellings`} value={(x.aliases || []).join(', ')} onChange={e => set(i, { aliases: e.target.value.split(',').map(a => a.trim()).filter(Boolean) })} style={{ fontSize: 16, padding: '4px 6px' }} />
          <button aria-label={`Remove ${x.name}`} onClick={() => setRules(r => ({ ...r, surgeons: r.surgeons.filter((_, j) => j !== i) }))} style={{ background: 'none', border: 'none', color: '#c0392b', cursor: 'pointer' }}>✕</button>
        </div>
      ))}
      <button onClick={() => setRules(r => ({ ...r, surgeons: [...(r.surgeons || []), { name: '', specialty: 'ortho', aliases: [] }] }))} style={{ background: 'none', border: 'none', color: TEAL, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', padding: '6px 0' }}>+ Add a surgeon</button>
    </div>
  )
}
