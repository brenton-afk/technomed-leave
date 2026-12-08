// ─── Incidents (Brent, 1 Dec 2026) ───────────────────────────────────────────
// Me → Incidents: every report, newest first, drafts and sent, and Report an
// incident. A report opens in ReportIncident.jsx.

import React, { useCallback, useEffect, useState } from 'react'
import { Page, Header, Body, Card, Banner, Button, EmptyState, Skeleton } from '../../design/Shell.jsx'
import { colour, text, space, radius } from '../../design/tokens.js'
import { IconAlert } from '../../design/icons.jsx'
import { KINDS, longDate } from '../../incidents/model.js'
import ReportIncident from './ReportIncident.jsx'

export default function Incidents({ user, onBack }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null) // 'new' or an id

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await fetch('/api/usage/agent?action=incidents&op=list', { headers: { Authorization: `Bearer ${user?.token}` } })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'The incidents could not be loaded')
      setList(d.incidents || [])
    } catch (err) { setError(err.message); setList(l => l || []) }
  }, [user?.token])
  useEffect(() => { load() }, [load])

  if (open) {
    return <ReportIncident user={user} id={open === 'new' ? '' : open} onClose={() => { setOpen(null); load() }} onSaved={load} />
  }

  return (
    <Page>
      <Header eyebrow="Safety" title="Incidents" onBack={onBack} />
      <Body>
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: space.md }}>
          <Button onClick={() => setOpen('new')}><span data-report-incident>Report an incident</span></Button>
          {error && <Banner tone="danger">{error}</Banner>}
          {list === null && <Skeleton height={64} />}
          {list && !list.length && !error && (
            <EmptyState icon={IconAlert} title="No incidents reported"
              detail="A broken implant or instrument, a kit problem, a near miss — report it here and it is written up for the distributor." />
          )}
          {(list || []).map(i => (
            <Card key={i.id} onClick={() => setOpen(i.id)}>
              <div data-incident-row={i.id} style={{ display: 'flex', gap: space.md, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...text('bodyStrong'), color: colour.ink }}>{i.title || KINDS.find(k => k.id === i.kind)?.label || 'Incident'}</div>
                  <div style={{ ...text('caption'), color: colour.inkFaint }}>
                    {[i.case?.patientSurname && `Pt ${i.case.patientSurname}`, i.case?.surgeonSurname, i.case?.hospital, i.case?.date && longDate(i.case.date)].filter(Boolean).join(' · ') || 'Not about a case'}
                  </div>
                  <div style={{ ...text('micro'), color: colour.inkFainter, marginTop: 4 }}>
                    {i.createdByName ? `By ${i.createdByName} · ` : ''}{new Date(i.sentAt || i.createdAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Hobart' })}
                  </div>
                </div>
                <span data-incident-status={i.status} style={{ ...text('micro'), borderRadius: radius.pill, padding: '3px 8px', whiteSpace: 'nowrap',
                  ...(i.status === 'sent' ? { background: colour.accentSoft, color: colour.accentDeep } : { background: colour.warningSoft, color: colour.warning }) }}>
                  {i.status === 'sent' ? 'Sent' : 'Draft'}
                </span>
              </div>
            </Card>
          ))}
        </div>
      </Body>
    </Page>
  )
}
