// ─── Case tracker: one case (Brent, 10 Dec 2026) ─────────────────────────────
// Every field of the case, editable, saved one field at a time against the
// value the person saw (a 409 says someone else changed it). Grouped per
// distributor; admin fields only for admins. What the booking or a scan
// already says shows as a suggestion beneath a blank field, never typed in by
// itself. Closed by ✕, by tapping outside, or by the phone's back.

import React, { useEffect, useState } from 'react'
import { Overlay, Button } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, elevation } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { useIsDesktop } from '../../design/viewport.js'
import { COLUMN, DISTS, DIST, CHASED, shown, distributorsOn, distributorStatus, fieldsOf, monthOf, dayMonth, patientLabel, FIRST_NAME } from '../../ledger/model.js'
import { Chip } from '../../ledger/Chip.jsx'
import CaseDocuments from './CaseDocuments.jsx'

const FROM = { calendar: 'the booking', resupply: 'the resupply scan', usage: 'the usage scan' }
const ROLE_LABEL = { po: 'PO', proforma: 'RHH proforma invoice sent', recs: 'RHH recs sent to Supply', quote: 'RHH quote sent', resupply: 'Resupply', comms: 'Commission invoiced in month', comms2: 'Nuvasive commission month' }
const LABEL = {
  date: 'Procedure date', patient: 'Patient', procedure: 'Procedure', system: 'System', supply: 'Loan / consignment',
  hospital: 'Hospital', surgeon: 'Surgeon', funding: 'Funding', allPos: "All PO's accounted for", allResupplied: 'All implants resupplied',
  billed: 'Case billed (on the sales report)', notes: 'Notes', firstName: 'Patient first name'
}
const MULTI = new Set(['procedure', 'notes'])

const inputStyle = {
  ...text('field'), width: '100%', boxSizing: 'border-box', padding: `${space.sm}px ${space.md}px`,
  borderRadius: radius.control, border: border.hairline, background: colour.surface, color: colour.ink, fontFamily: 'inherit'
}

function Field({ row, field, label, save }) {
  const stored = field === 'date' ? (row.date || '') : (row.f?.[field] || '')
  const [base, setBase] = useState(stored)
  const [value, setValue] = useState(stored)
  const [state, setState] = useState({})
  useEffect(() => { setBase(stored); setValue(v => (v === base ? stored : v)) }, [stored]) // eslint-disable-line react-hooks/exhaustive-deps
  const auto = !stored && row.auto?.[field]

  async function commit(next = value, expect = base) {
    if (next.trim() === expect.trim()) return
    setState({ saving: true })
    const out = await save(field, next, expect)
    if (out.conflict !== undefined) return setState({ conflict: out.conflict, mine: next })
    if (out.error) return setState({ error: out.error })
    setBase(next.trim()); setValue(next.trim()); setState({ saved: true })
  }

  const Tag = MULTI.has(field) ? 'textarea' : 'input'
  return (
    <label data-field={field} style={{ display: 'block' }}>
      <span style={{ ...text('caption'), color: colour.inkFaint, display: 'flex', justifyContent: 'space-between', gap: space.sm }}>
        <span>{label}</span>
        <span style={{ color: state.error ? colour.danger : colour.accentDeep }}>{state.saving ? 'Saving…' : state.saved ? 'Saved' : ''}</span>
      </span>
      <Tag value={value} type={field === 'date' ? 'date' : undefined} rows={Tag === 'textarea' ? 2 : undefined}
        placeholder={auto ? auto.value : ''} aria-label={label}
        onChange={e => { setValue(e.target.value); setState({}) }}
        onBlur={() => commit()}
        onKeyDown={e => { if (e.key === 'Enter' && Tag === 'input') e.currentTarget.blur() }}
        style={{ ...inputStyle, ...(Tag === 'textarea' ? { resize: 'vertical' } : {}) }} />
      {auto && !value && (
        <span data-auto={field} style={{ ...text('caption'), color: colour.inkFaint, display: 'flex', gap: space.sm, alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
          <span>From {FROM[auto.from] || 'the portal'}: <i>{auto.value}</i></span>
          <button type="button" onClick={() => commit(auto.value, base)} data-use-auto={field}
            style={{ ...text('caption'), border: 'none', background: 'none', color: colour.accentDeep, cursor: 'pointer', padding: 0, fontWeight: 600 }}>Write it in</button>
        </span>
      )}
      {state.error && <span style={{ ...text('caption'), color: colour.danger, display: 'block', marginTop: 2 }}>{state.error}</span>}
      {state.conflict !== undefined && (
        <span data-conflict={field} style={{ ...text('caption'), color: colour.warning, display: 'block', marginTop: 4, background: colour.warningSoft, border: `1px solid ${colour.warningLine}`, borderRadius: radius.control, padding: space.sm }}>
          Someone else changed this to “{state.conflict || 'blank'}” while you had it open.
          <span style={{ display: 'flex', gap: space.sm, marginTop: space.xs }}>
            <button type="button" data-use-theirs onClick={() => { setBase(state.conflict); setValue(state.conflict); setState({}) }} style={linkButton}>Use theirs</button>
            <button type="button" data-keep-mine onClick={() => { const theirs = state.conflict; setBase(theirs); commit(state.mine, theirs) }} style={linkButton}>Keep mine</button>
          </span>
        </span>
      )}
    </label>
  )
}
const linkButton = { ...text('caption'), fontWeight: 700, border: 'none', background: 'none', color: colour.navy, cursor: 'pointer', padding: 0, textDecoration: 'underline' }

function Section({ title, right, children }) {
  return (
    <section style={{ marginTop: space.lg }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, marginBottom: space.sm, flexWrap: 'wrap' }}>
        <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase' }}>{title}</div>
        {right}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: space.md }}>{children}</div>
    </section>
  )
}

// ── Case billing on the case (Brent, 15 Dec 2026: "The case billing also
// feeds into the case tracker so we know for sure that the ecosystem is all
// connected"): what each distributor should bill for this case, priced from
// the price lists exactly as Office → Case billing prices it. Admins and
// office admins only — the server answers 404 to anyone else.
const money = n => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
function BillingSection({ ids, token }) {
  const [cases, setCases] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    Promise.all(ids.map(id => fetch(`/api/guides?billing=case&id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => (r.ok ? (await r.json()).case : null)).catch(() => null)))
      .then(list => { if (live) setCases(list.filter(Boolean)) })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [ids.join(','), token]) // eslint-disable-line react-hooks/exhaustive-deps
  if (error || (cases && !cases.length)) return null
  const byDist = {}
  for (const c of cases || []) for (const d of c.byDistributor || []) {
    const t = byDist[d.key] = byDist[d.key] || { name: d.name, amount: 0, lines: 0, priced: 0, commission: null }
    t.amount += d.amount; t.lines += d.lines; t.priced += d.priced
    if (d.commission != null) t.commission = (t.commission || 0) + d.commission
  }
  const list = Object.entries(byDist)
  const total = list.reduce((n, [, d]) => n + d.amount, 0)
  return (
    <section data-case-billing style={{ marginTop: space.lg }}>
      <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>Case billing — from the usage and the price lists</div>
      <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, padding: space.md, display: 'grid', gap: 6 }}>
        {!cases && <div style={{ ...text('caption'), color: colour.inkFaint }}>Pricing the usage…</div>}
        {list.map(([key, d]) => (
          <div key={key} data-case-billing-dist={key} style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' }}>
            <span style={{ ...text('body'), color: colour.ink }}>{d.name}
              <span style={{ ...text('caption'), color: d.priced < d.lines ? colour.warning : colour.inkFaint }}> · {d.priced} of {d.lines} lines priced</span>
            </span>
            <span style={{ ...text('bodyStrong'), color: colour.ink }}>{money(d.amount)}{d.commission != null && <span style={{ ...text('caption'), color: colour.inkFaint, fontWeight: 400 }}> · our commission ≈ {money(d.commission)}</span>}</span>
          </div>
        ))}
        {list.length > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: border.hairlineSoft, paddingTop: 6, ...text('bodyStrong'), color: colour.ink }}>
            <span>Total ex GST</span><span>{money(total)}</span>
          </div>
        )}
      </div>
    </section>
  )
}

// ── Brainlab (Brent, 13 Dec 2026) ───────────────────────────────────────────
// What was booked, whether it was used, who attended — for everyone; where it
// stands for the Brainlab invoice, and the invoice's own questions, for admins
// (answered here, they are the same answers Admin → Brainlab invoice holds).
function BrainlabSection({ row, isAdmin, call, onAnswered }) {
  const b = row.brainlab
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [answered, setAnswered] = useState(b.answered || {})
  useEffect(() => { setAnswered(b.answered || {}) }, [b.answered])
  async function answer(change, key) {
    setBusy(key); setError('')
    try {
      const out = await call('brainlab', { method: 'POST', body: { date: row.date, eventId: b.eventId, change } })
      setAnswered(out.answered || {})
      onAnswered?.()
    } catch (err) { setError(err.message) }
    setBusy('')
  }
  const tone = b.state === 'ask' ? colour.warning : b.state === 'bill' ? colour.accentDeep : colour.inkMuted
  const pill = (label, on, onClick, key) => (
    <button key={key} type="button" data-brainlab-answer={key} disabled={Boolean(busy)} onClick={onClick}
      style={{ ...text('caption'), fontWeight: 600, padding: '4px 10px', borderRadius: radius.pill, cursor: 'pointer',
        border: `1px solid ${on ? colour.accentDeep : colour.line}`, background: on ? colour.accentSoft : colour.surface, color: on ? colour.accentDeep : colour.ink }}>
      {busy === key ? '…' : label}
    </button>
  )
  return (
    <section data-case-brainlab style={{ marginTop: space.lg }}>
      <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>Brainlab</div>
      <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, padding: space.md }}>
        <div data-brainlab-label style={{ ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{b.label}</div>
        {b.why && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>{b.why}</div>}
        {isAdmin && b.billing && (
          <div data-brainlab-billing style={{ ...text('caption'), color: tone, marginTop: space.xs, fontWeight: 600 }}>
            {b.billing}{b.amount ? ` · $${b.amount} ex GST` : ''}
          </div>
        )}
        {isAdmin && b.state && !b.invoiced ? (
          <div style={{ marginTop: space.sm, display: 'grid', gap: space.xs }}>
            <div style={{ display: 'flex', gap: space.xs, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ ...text('caption'), color: colour.inkFaint, minWidth: 92 }}>Attended?</span>
              {pill('Yes', answered.attended === true, () => answer({ attended: answered.attended === true ? null : true }, 'att-yes'), 'att-yes')}
              {pill('No', answered.attended === false, () => answer({ attended: answered.attended === false ? null : false }, 'att-no'), 'att-no')}
            </div>
            <div style={{ display: 'flex', gap: space.xs, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ ...text('caption'), color: colour.inkFaint, minWidth: 92 }}>Bill as</span>
              {[['airo', 'AIRO'], ['nav', 'Navigation'], ['none', 'Not billed']].map(([k, l]) =>
                pill(l, answered.kind === k, () => answer({ kind: answered.kind === k ? null : k }, `kind-${k}`), `kind-${k}`))}
            </div>
          </div>
        ) : null}
        {error && <div style={{ ...text('caption'), color: colour.danger, marginTop: space.xs }}>{error}</div>}
      </div>
    </section>
  )
}

export default function CaseSheet({ row, sameSurname = false, isAdmin, today, call, onSaved, onRefresh, onClose, token = '' }) {
  useBackLayer(true, onClose)
  const desktop = useIsDesktop()
  const [extra, setExtra] = useState([])
  const on = [...new Set([...distributorsOn(row), ...extra])]

  async function save(field, value, expect) {
    const body = { month: monthOf(row.date), id: row.id, field, value, expect }
    if (row.virtual) {
      body.seed = { eventId: row.eventId, date: row.date, ...Object.fromEntries(['patient', 'procedure', 'system', 'supply', 'hospital', 'surgeon'].map(k => [k, shown(row, k)])) }
    }
    try {
      const out = await call('save', { method: 'POST', body })
      onSaved(out.row, row.id, out.month)
      return { ok: true }
    } catch (err) {
      if (err.status === 409 && err.json && 'current' in err.json) return { conflict: err.json.current }
      return { error: err.message }
    }
  }

  const F = (field, label) => <Field key={`${row.id}-${field}`} row={row} field={field} label={label || LABEL[field] || COLUMN[field]?.header} save={save} />
  const scans = row.scans || {}

  return (
    <Overlay>
      <div data-case-sheet onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(4,39,70,0.32)', display: 'flex', alignItems: desktop ? 'center' : 'flex-end', justifyContent: 'center' }}>
        <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Case"
          style={{ background: colour.canvas, width: desktop ? 'min(860px, 94vw)' : '100%', maxHeight: desktop ? '90vh' : '92dvh', overflowY: 'auto', overflowX: 'hidden',
            borderRadius: desktop ? radius.sheet : `${radius.sheet}px ${radius.sheet}px 0 0`, boxShadow: elevation.sheet, padding: space.lg, boxSizing: 'border-box',
            paddingBottom: `calc(${space.lg}px + env(safe-area-inset-bottom, 0px))` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.md, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...text('title'), color: colour.ink, overflowWrap: 'anywhere' }}>{patientLabel(row) || 'Name to come'} · {shown(row, 'surgeon') || 'surgeon?'}</div>
              <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>
                {row.date ? dayMonth(row.date) + ' ' + row.date.slice(0, 4) : 'No date'} · {shown(row, 'hospital') || 'hospital?'}
                {row.eventId ? ' · on the calendar' : ' · not on the calendar'}
                {row.calendar?.cancelled && <b style={{ color: colour.danger }}> · CANCELLED on the calendar</b>}
                {row.virtual && ' · from the calendar, saved on your first change'}
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" data-case-close
              style={{ ...text('heading'), width: 40, height: 40, flexShrink: 0, borderRadius: radius.pill, border: border.hairline, background: colour.surface, color: colour.navy, cursor: 'pointer' }}>✕</button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: space.sm }}>
            {on.map(d => <Chip key={d} status={distributorStatus(row, d, { today })} />)}
          </div>

          <CaseDocuments row={row} user={{ token }} patient={shown(row, 'patient')} />
          {isAdmin && row.usageIds?.length > 0 && <BillingSection ids={row.usageIds} token={token} />}
          {row.brainlab && <BrainlabSection row={row} isAdmin={isAdmin} call={call} onAnswered={onRefresh} />}

          <Section title="The case">
            {sameSurname && !row.f?.[FIRST_NAME] && <div data-first-name-ask style={{ ...text('caption'), color: colour.warning, fontWeight: 700 }}>Another case this week has the same surname — add this patient's first name.</div>}
            {F('date')}{F('patient')}{(sameSurname || row.f?.[FIRST_NAME]) && F(FIRST_NAME)}{F('surgeon')}{F('hospital')}{F('procedure')}{F('system')}{F('supply')}{F('funding')}{F('allResupplied')}
            {isAdmin && F('allPos')}{isAdmin && F('billed')}
          </Section>

          {on.map(d => (
            <Section key={d} title={DIST[d].name}
              right={<span style={{ ...text('caption'), color: colour.inkFaint }}>
                {scans[d]?.sent ? `Usage sent${typeof scans[d].sent === 'string' ? ` ${dayMonth(scans[d].sent)}` : ''}` : scans[d]?.used ? 'On the usage scan' : ''}
                {scans[d]?.resupplies?.length ? ` · ${scans[d].resupplies.length} resupply scan${scans[d].resupplies.length > 1 ? 's' : ''}` : ''}
              </span>}>
              {fieldsOf(d).filter(c => isAdmin || !c.admin).map(c => F(c.key, ROLE_LABEL[c.role] || c.header))}
              {fieldsOf(d).some(c => c.role === 'resupply') && F(CHASED(d), 'Back order chased (date, who)')}
            </Section>
          ))}

          <div style={{ marginTop: space.md }}>
            <select value="" aria-label="Add a distributor" data-add-dist onChange={e => e.target.value && setExtra(x => [...x, e.target.value])}
              style={{ ...inputStyle, width: 'auto' }}>
              <option value="">+ Add a distributor to this case…</option>
              {DISTS.filter(d => !on.includes(d.key)).map(d => <option key={d.key} value={d.key}>{d.name}</option>)}
            </select>
          </div>

          <Section title="Notes">{F('notes')}</Section>

          {row.history?.length > 0 && (
            <section style={{ marginTop: space.lg }} data-case-history>
              <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>Changes</div>
              <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card }}>
                {row.history.map((h, i) => (
                  <div key={i} style={{ ...text('caption'), color: colour.inkMuted, padding: `${space.sm}px ${space.md}px`, borderTop: i ? border.hairlineSoft : 'none', overflowWrap: 'anywhere' }}>
                    <b style={{ color: colour.ink }}>{h.by}</b> · {new Date(h.at).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} ·{' '}
                    {LABEL[h.field] || COLUMN[h.field]?.header || (h.field.endsWith('Chased') ? 'Back order chased' : h.field)}: “{h.from || 'blank'}” → “{h.to || 'blank'}”
                  </div>
                ))}
              </div>
            </section>
          )}

          <div style={{ marginTop: space.lg }}><Button variant="secondary" onClick={onClose}>Done</Button></div>
        </div>
      </div>
    </Overlay>
  )
}
