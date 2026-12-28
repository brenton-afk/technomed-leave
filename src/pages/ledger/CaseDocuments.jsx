import React, { useEffect, useState } from 'react'
import { Header, Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import UsageView from '../cases/UsageView.jsx'
import { ResupplyRow } from '../scan/PastResupplies.jsx'

// ─── The case's paperwork, from the case tracker (Brent, 20 Dec 2026) ────────
// "From the case tracker, you should be able to click on the case and see the
// usage, or the resupply paperwork in one place … a resupply button takes you
// to a view of ALL of the resupply documents for that case (e.g. Signus and
// E4) … The usage document should also be accessible." Two buttons on the
// case: Usage opens the usage itself (UsageView — the record and the files
// the portal filed), Resupply opens every resupply scanned against the case's
// usages, every distributor, each with View the document (action=resupply-open).

const pill = on => ({
  flex: '1 1 160px', minHeight: 48, borderRadius: radius.pill, cursor: on ? 'pointer' : 'default',
  border: `1px solid ${on ? colour.accent : colour.line}`, background: on ? colour.surface : colour.canvas,
  color: on ? colour.accent : colour.inkFaint, ...text('bodyStrong'), padding: '0 16px'
})

function CaseResupplies({ row, ids, user, onClose }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useBackLayer(true, onClose)
  useEffect(() => {
    let live = true
    fetch(`/api/usage/agent?action=resupply-list&usage=${encodeURIComponent(ids.join(','))}`, {
      headers: { Authorization: `Bearer ${user?.token || ''}` }
    })
      .then(async res => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'The resupplies could not be loaded')
        if (live) setRows(data.rows || [])
      })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [ids.join(','), user?.token])

  const byDist = {}
  for (const r of rows || []) (byDist[r.distributor || 'Distributor not known'] = byDist[r.distributor || 'Distributor not known'] || []).push(r)

  return (
    <Overlay>
      <div data-case-resupplies style={{ position: 'fixed', inset: 0, zIndex: 3050, background: colour.canvas, display: 'flex', flexDirection: 'column' }}>
        <Header compact title={`Resupplies · ${row.patientName || 'case'}`} onBack={onClose} />
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: space.lg }}>
          <div style={{ maxWidth: 720, margin: '0 auto' }}>
            {!rows && !error && <div style={{ ...text('body'), color: colour.inkFaint }}>Loading…</div>}
            {error && <div role="alert" style={{ ...text('body'), color: colour.danger }}>{error}</div>}
            {rows && !rows.length && (
              <div data-no-resupplies style={{ ...text('body'), color: colour.inkMuted, padding: space.md, textAlign: 'center' }}>
                No resupply has been scanned for this case yet.
              </div>
            )}
            {Object.entries(byDist).map(([d, list]) => (
              <section key={d} data-resupply-dist={d} style={{ marginBottom: space.lg }}>
                <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>
                  {d} · {list.length} document{list.length > 1 ? 's' : ''}
                </div>
                {list.map(r => <ResupplyRow key={r.id} row={r} user={user} defaultOpen />)}
              </section>
            ))}
          </div>
        </div>
      </div>
    </Overlay>
  )
}

function UsagePicker({ ids, onPick, onClose }) {
  useBackLayer(true, onClose)
  return (
    <Overlay>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 3050, background: 'rgba(4,39,70,0.32)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: space.lg }}>
        <div onClick={e => e.stopPropagation()} data-usage-picker style={{ background: colour.surface, borderRadius: radius.card, padding: space.lg, width: 'min(420px, 100%)', boxSizing: 'border-box' }}>
          <div style={{ ...text('heading'), color: colour.ink, marginBottom: space.sm }}>This case has {ids.length} usages</div>
          {ids.map((id, i) => (
            <button key={id} type="button" data-usage-pick={id} onClick={() => onPick(id)} style={{ ...pill(true), display: 'block', width: '100%', marginTop: space.sm }}>
              Usage {i + 1}
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  )
}

/** The Usage and Resupply buttons on a case. */
export default function CaseDocuments({ row, user, patient }) {
  const ids = row.usageIds || []
  const resupplies = Object.values(row.scans || {}).reduce((n, s) => n + (s?.resupplies?.length || 0), 0)
  const [usage, setUsage] = useState(null)
  const [picking, setPicking] = useState(false)
  const [showResupplies, setShowResupplies] = useState(false)

  return (
    <section data-case-documents style={{ marginTop: space.lg }}>
      <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>Paperwork</div>
      <div style={{ display: 'flex', gap: space.sm, flexWrap: 'wrap' }}>
        <button type="button" data-open-case-usage disabled={!ids.length} style={pill(ids.length > 0)}
          onClick={() => ids.length === 1 ? setUsage(ids[0]) : setPicking(true)}>
          {ids.length ? `Usage${ids.length > 1 ? ` (${ids.length})` : ''}` : 'No usage scanned yet'}
        </button>
        <button type="button" data-open-case-resupplies disabled={!ids.length} style={pill(ids.length > 0)}
          onClick={() => setShowResupplies(true)}>
          {ids.length ? `Resupply${resupplies ? ` (${resupplies})` : ' — none yet'}` : 'No resupply yet'}
        </button>
      </div>
      {picking && <UsagePicker ids={ids} onClose={() => setPicking(false)} onPick={id => { setPicking(false); setUsage(id) }} />}
      {usage && <UsageView id={usage} user={user} onClose={() => setUsage(null)} />}
      {showResupplies && <CaseResupplies row={{ patientName: patient }} ids={ids} user={user} onClose={() => setShowResupplies(false)} />}
    </section>
  )
}

