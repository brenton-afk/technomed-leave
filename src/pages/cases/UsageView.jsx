import React, { useEffect, useState } from 'react'
import { Header, Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import CaseFiles from '../scan/CaseFiles.jsx'

// ─── A usage, opened from search (Brent, 11 Dec 2026) ────────────────────────
// "When we use the search function to search a patient, and we want to see the
// usage, we tap the usage and it … takes us to the scanning page. We need it
// to link directly to the usage documentation." The record (action=record) —
// case details, every line — and the files the portal filed for it, each
// opened in the portal's own viewer through CaseFiles.

const dayWords = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  if (!m) return ''
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export default function UsageView({ id, user, onClose }) {
  const [record, setRecord] = useState(null)
  const [error, setError] = useState('')
  useBackLayer(true, onClose)

  useEffect(() => {
    let live = true
    fetch(`/api/usage/agent?action=record&id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${user?.token || ''}` }
    })
      .then(async res => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.record) throw new Error(data.error || 'That usage could not be opened')
        if (live) setRecord(data.record)
      })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [id, user?.token])

  const items = (record?.items || []).filter(i => !i.excluded)
  const facts = record ? [
    ['Date', dayWords(record.date)],
    ['Surgeon', record.surgeonSurname],
    ['Hospital', record.hospital],
    ['Procedure', record.procedure],
    ['Scanned by', record.repName]
  ].filter(([, v]) => v) : []

  return (
    <Overlay>
      <div data-usage-view style={{
        position: 'fixed', inset: 0, zIndex: 3000, background: colour.canvas,
        display: 'flex', flexDirection: 'column'
      }}>
        <Header compact title={record?.patientSurname || 'Usage'} onBack={onClose} />
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: space.lg }}>
          <div style={{ maxWidth: 720, margin: '0 auto' }}>
            {!record && !error && <div style={{ ...text('body'), color: colour.inkFaint }}>Opening…</div>}
            {error && <div role="alert" style={{ ...text('body'), color: colour.danger }}>{error}</div>}
            {record && (
              <>
                <section style={card}>
                  <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.xs, overflowWrap: 'anywhere' }}>
                    {record.folderName}
                  </div>
                  {facts.map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', gap: space.sm, padding: '2px 0' }}>
                      <span style={{ ...text('caption'), color: colour.inkFaint, width: 90, flexShrink: 0 }}>{k}</span>
                      <span style={{ ...text('body'), color: colour.ink }}>{v}</span>
                    </div>
                  ))}
                </section>

                <section style={card} data-usage-documents>
                  <div style={{ ...text('bodyStrong'), color: colour.ink }}>Documents</div>
                  <CaseFiles usage={record} user={user} />
                </section>

                <section style={card} data-usage-items>
                  <div style={{ ...text('bodyStrong'), color: colour.ink, marginBottom: space.xs }}>
                    Items used · {items.length}
                  </div>
                  {items.map((i, n) => (
                    <div key={n} style={{ padding: `${space.xs}px 0`, borderTop: n ? `1px solid ${colour.lineSoft}` : 'none' }}>
                      <div style={{ display: 'flex', gap: space.sm }}>
                        <span style={{ ...text('body'), color: colour.ink, flex: 1 }}>
                          {[i.productName || i.description, i.size].filter(Boolean).join(' · ')}
                        </span>
                        <span style={{ ...text('bodyStrong'), color: colour.ink }}>×{i.quantity ?? '?'}</span>
                      </div>
                      <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>
                        {[i.referenceCode, i.lotNumber && `Lot ${i.lotNumber}`].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  ))}
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </Overlay>
  )
}

const card = {
  background: colour.surface, border: `1px solid ${colour.line}`, borderRadius: radius.card,
  padding: space.md, marginBottom: space.md
}
