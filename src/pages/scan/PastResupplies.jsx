// ─── Past resupplies (Brent, 16 Dec 2026) ────────────────────────────────────
// "We need a tracker in the resupply scanner that gives us the option to look
// at resupply documents that were scanned into the portal. Like a list a bit
// like the usage scanner." Every resupply scanned (action=resupply-list),
// newest first: the case it matched, the distributor, partial / remaining /
// complete, its lines, who scanned it — and View document, opened by the
// resupply's id (action=resupply-open) in the portal's own viewer.

import React, { useEffect, useMemo, useState } from 'react'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { Banner } from '../../design/Shell.jsx'
import { FileViewer } from '../Chat.jsx'
import { matchesResupply } from '../../resupplyList.js'

function day(iso) {
  const d = String(iso || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return ''
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${d}T00:00:00Z`))
}
function when(iso) {
  if (!iso) return ''
  try { return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) } catch { return '' }
}

const STAGE = {
  complete: { word: 'All back', ink: colour.success },
  remaining: { word: 'Rest of it', ink: colour.success },
  partial: { word: 'Partial', ink: colour.warning }
}

export function ResupplyRow({ row, user, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const [viewing, setViewing] = useState(null)
  useEffect(() => () => { if (viewing?.url?.startsWith('blob:')) URL.revokeObjectURL(viewing.url) }, [viewing])
  const c = row.case
  const stage = STAGE[row.stage]

  async function view() {
    setOpening(true); setError('')
    try {
      const res = await fetch(`/api/usage/agent?action=resupply-open&id=${encodeURIComponent(row.id)}`, {
        headers: { Authorization: `Bearer ${user?.token || ''}` }
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error || 'That document could not be opened')
      try {
        const blob = await (await fetch(data.url)).blob()
        setViewing({ url: URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })), name: row.filed || 'Resupply.pdf', type: 'application/pdf' })
      } catch { window.open(data.url, '_blank', 'noopener') }
    } catch (err) { setError(err.message) } finally { setOpening(false) }
  }

  return (
    <div data-past-resupply={row.id} style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, marginBottom: space.sm, overflow: 'hidden' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ display: 'grid', gap: 4, width: '100%', textAlign: 'left', padding: space.md, background: 'none', border: 'none', cursor: 'pointer', font: 'inherit' }}>
        <div style={{ display: 'flex', gap: space.sm, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span style={{ ...text('bodyStrong'), color: colour.ink, flex: 1, minWidth: 0 }}>
            {c ? `${c.patientSurname} · ${c.surgeonSurname}` : 'Not matched to a case'}
          </span>
          {stage && <span data-resupply-stage={row.stage} style={{ ...text('micro'), color: stage.ink, border: `1px solid ${stage.ink}`, borderRadius: radius.pill, padding: '1px 8px', textTransform: 'uppercase' }}>{stage.word}</span>}
        </div>
        <div style={{ ...text('caption'), color: colour.inkMuted }}>
          {[row.distributor || 'Distributor not known', c?.hospital, c?.date && `case ${day(c.date)}`].filter(Boolean).join(' · ')}
        </div>
        <div style={{ ...text('caption'), color: colour.inkFaint }}>
          {[`${row.lines.length} line${row.lines.length === 1 ? '' : 's'}`,
            row.backordered ? `${row.backordered} on back order` : '',
            row.stage === 'partial' && row.owingAfter ? `${row.owingAfter} still owed after it` : '',
            `scanned ${when(row.at)}${row.scannedBy ? ` by ${row.scannedBy}` : ''}`].filter(Boolean).join(' · ')}
        </div>
      </button>
      {open && (
        <div style={{ padding: `0 ${space.md}px ${space.md}px`, borderTop: border.hairlineSoft }}>
          {(row.documentNumber || row.documentDate) && (
            <div style={{ ...text('caption'), color: colour.inkMuted, marginTop: space.sm }}>
              {[row.documentNumber && `Document ${row.documentNumber}`, row.documentDate && day(row.documentDate)].filter(Boolean).join(' · ')}
            </div>
          )}
          <div style={{ marginTop: space.sm }}>
            {row.lines.map((l, i) => (
              <div key={i} data-past-resupply-line style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: space.sm, padding: '6px 0', borderBottom: `1px solid ${colour.lineSoft}` }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}>{l.description || l.referenceCode || 'Line'}</div>
                  {l.referenceCode && <div style={{ ...text('caption'), color: colour.inkFaint }}>{l.referenceCode}</div>}
                </div>
                <div style={{ ...text('bodyStrong'), color: colour.ink, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  ×{l.quantity ?? '?'}
                  {Number(l.backordered) > 0 && <div style={{ ...text('caption'), color: colour.warning }}>{l.backordered} back order</div>}
                </div>
              </div>
            ))}
          </div>
          {row.canOpen
            ? <button type="button" data-past-resupply-view onClick={view} disabled={opening}
                style={{ marginTop: space.sm, minHeight: 44, width: '100%', borderRadius: radius.pill, border: `1px solid ${colour.accent}`, background: colour.surface, color: colour.accent, ...text('bodyStrong'), cursor: 'pointer' }}>
                {opening ? 'Opening…' : 'View the document'}
              </button>
            : <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.sm }}>The document was not filed in Dropbox.</div>}
          {row.filed && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 4 }}>Filed in the case folder as “{row.filed}”</div>}
          {error && <div role="alert" style={{ ...text('caption'), color: colour.danger, marginTop: space.xs }}>{error}</div>}
        </div>
      )}
      {viewing && <FileViewer file={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

export default function PastResupplies({ user }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [dist, setDist] = useState('')
  const [stage, setStage] = useState('')

  useEffect(() => {
    let live = true
    fetch('/api/usage/agent?action=resupply-list', { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(async res => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'The resupplies could not be loaded')
        if (live) setRows(data.rows || [])
      })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [user?.token])

  const dists = useMemo(() => [...new Set((rows || []).map(r => r.distributor).filter(Boolean))].sort(), [rows])
  const shown = useMemo(() => (rows || []).filter(r =>
    (!dist || r.distributor === dist) && (!stage || r.stage === stage) && matchesResupply(r, q)), [rows, dist, stage, q])

  const chip = (on, onClick, label, key) => (
    <button key={key} type="button" onClick={onClick} aria-pressed={on}
      style={{ minHeight: 34, padding: '0 12px', borderRadius: radius.pill, border: `1px solid ${on ? colour.accent : colour.line}`,
        background: on ? colour.accent : colour.surface, color: on ? '#fff' : colour.ink, ...text('caption'), fontWeight: 600, cursor: 'pointer' }}>
      {label}
    </button>
  )

  return (
    <div data-past-resupplies>
      {error && <Banner tone="danger">{error}</Banner>}
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search patient, surgeon, distributor, code…"
        data-past-resupply-search
        style={{ width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '0 14px', borderRadius: radius.pill, border: `1px solid ${colour.line}`, fontSize: 16, marginBottom: space.sm }} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: space.sm }}>
        {chip(!dist, () => setDist(''), 'All distributors', 'all')}
        {dists.map(d => chip(dist === d, () => setDist(dist === d ? '' : d), d, d))}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: space.md }}>
        {chip(!stage, () => setStage(''), 'Any', 'any')}
        {chip(stage === 'partial', () => setStage(stage === 'partial' ? '' : 'partial'), 'Partial', 'partial')}
        {chip(stage === 'complete', () => setStage(stage === 'complete' ? '' : 'complete'), 'All back', 'complete')}
        {chip(stage === 'remaining', () => setStage(stage === 'remaining' ? '' : 'remaining'), 'Rest of it', 'remaining')}
      </div>
      {!rows && !error && <div style={{ ...text('caption'), color: colour.inkFaint }}>Loading…</div>}
      {rows && (
        <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.sm }}>
          {shown.length === rows.length ? `${rows.length} resupplies scanned` : `${shown.length} of ${rows.length}`}
        </div>
      )}
      {rows && !shown.length && <div style={{ ...text('body'), color: colour.inkMuted, padding: space.md, textAlign: 'center' }}>Nothing matches.</div>}
      {shown.map(r => <ResupplyRow key={r.id} row={r} user={user} />)}
    </div>
  )
}
