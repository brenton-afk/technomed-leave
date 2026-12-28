// ─── Office → Admin hub (Brent, 15 Dec 2026) ─────────────────────────────────
// "The case tracker needs to be the heartbeat of the administration/purchase
// order side of the business … the layout of the admin hub needs to include
// resupply tracking as part of the case tracking document, as well as the case
// billing and invoicing hub directly linked to Xero."
// One page: today's numbers (from api/guides.js?ledger=hub, one read), each
// tapping through to its list, then every admin tool in the order the work
// flows — booking → usage → resupply → billing → sales report → commission.
// For admins and office admins (src/officeAccess.js — Toni).

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Body, Banner, Card, Skeleton, NavGroup, NavCard } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { IconFile, IconScan, IconWallet, IconChart, IconCases } from '../../design/icons.jsx'
import { useLiveRefresh } from '../../liveRefresh.js'
import { monthLabel } from '../../ledger/model.js'
import { COMPLETE_GREEN } from '../../ledger/Chip.jsx'
import { saveScanKind } from '../scan/ScanKind.jsx'
import { mayDoBrainlab } from '../../officeAccess.js'
import { useIsDesktop } from '../../design/viewport.js'

function Stat({ label, value, detail, tone = 'default', onClick, ...rest }) {
  const ink = tone === 'danger' ? colour.danger : tone === 'warning' ? colour.warning : tone === 'good' ? COMPLETE_GREEN : colour.navy
  return (
    <button type="button" onClick={onClick} {...rest}
      style={{ textAlign: 'left', font: 'inherit', cursor: onClick ? 'pointer' : 'default', background: colour.surface, border: border.hairline,
        borderRadius: radius.card, padding: space.md, display: 'grid', gap: 2, minWidth: 0 }}>
      <span style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase' }}>{label}</span>
      <span style={{ ...text('display'), color: ink, lineHeight: 1.1 }}>{value}</span>
      {detail && <span style={{ ...text('caption'), color: colour.inkMuted }}>{detail}</span>}
    </button>
  )
}

function MonthBar({ m }) {
  const pct = m.cases ? Math.round((m.complete / m.cases) * 100) : 0
  return (
    <div data-hub-month={m.month} style={{ display: 'grid', gridTemplateColumns: '88px minmax(0, 1fr) auto', gap: space.sm, alignItems: 'center' }}>
      <span style={{ ...text('caption'), color: colour.inkMuted }}>{monthLabel(m.month)}</span>
      <div style={{ height: 10, borderRadius: radius.pill, background: colour.canvas, border: border.hairlineSoft, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: COMPLETE_GREEN }} />
      </div>
      <span style={{ ...text('caption'), color: colour.ink, whiteSpace: 'nowrap' }}><strong>{m.complete}</strong> of {m.cases} complete</span>
    </div>
  )
}

const FLOW = ['Booking', 'Usage scanned', 'Resupply scanned', 'Case billing', 'Sales report checked', 'Commission invoiced']

export default function AdminHub({ user, onBack, onNavigate }) {
  const desktop = useIsDesktop()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const headers = useMemo(() => ({ Authorization: `Bearer ${user?.token || ''}` }), [user?.token])
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/guides?ledger=hub', { headers })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'The admin hub could not be reached')
      setData(json); setError('')
    } catch (err) { setError(err.message) }
  }, [headers])
  useEffect(() => { load() }, [load])
  useLiveRefresh(load, [load])

  // Every screen opened from here comes back here (Brent, 16 Dec 2026).
  const go = target => () => onNavigate({ ...target, from: 'adminhub' })
  const section = id => go({ tab: 'admin', sub: id })
  const admin = user?.isAdmin === true
  const brainlab = mayDoBrainlab(user?.email)
  // Commissions only when the server says so (Brent and Erin).
  const [commissions, setCommissions] = useState(false)
  useEffect(() => {
    if (!admin) return
    fetch('/api/xero/info?action=commission-access', { headers })
      .then(res => setCommissions(Boolean(res?.ok))).catch(() => {})
  }, [admin, headers])
  const tracker = view => go({ tab: 'office', sub: 'casetracker', view })
  const scanResupply = () => { saveScanKind('resupply'); onNavigate({ tab: 'scan', sub: null }) }
  const r = data?.resupply
  const c = data?.commissions

  return (
    <Page>
      <Header eyebrow="Office" title="Business operations hub" onBack={onBack}
        subtitle="Cases, resupply, billing and invoicing — one place, live" />
      <Body>
        {error && <Banner tone="danger">{error}</Banner>}
        {data?.calendarError && <Banner tone="warning">The bookings calendar could not be read just now — the numbers are from saved cases only.</Banner>}

        <div data-hub-flow style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', marginBottom: space.md, ...text('caption'), color: colour.inkMuted }}>
          {FLOW.map((f, i) => (
            <React.Fragment key={f}>
              {i > 0 && <span aria-hidden style={{ color: colour.inkFainter }}>→</span>}
              <span style={{ padding: '2px 8px', borderRadius: radius.pill, background: colour.surface, border: border.hairlineSoft, whiteSpace: 'nowrap' }}>{f}</span>
            </React.Fragment>
          ))}
        </div>

        {!data && !error && <Card style={{ padding: space.lg }}><Skeleton width="60%" /><div style={{ height: 10 }} /><Skeleton /></Card>}

        {data && (
          <>
            <div data-hub-stats style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: space.sm, marginBottom: space.md }}>
              <Stat data-hub-stat="owed" label="Resupply outstanding" value={r.owed} tone={r.overdue ? 'danger' : r.owed ? 'warning' : 'good'}
                detail={r.overdue ? `${r.overdue} overdue · ${r.backorders} partial or back order` : r.backorders ? `${r.backorders} partial or back order` : 'Nothing overdue'}
                onClick={tracker('owed')} />
              {c && (
                <Stat data-hub-stat="owing" label="Commission owed" value={c.owing} tone={c.overdue ? 'danger' : 'default'}
                  detail={`${c.overdue} overdue — chase · ${c.expect} on the next report`} onClick={tracker('owing')} />
              )}
              {data.brainlab && brainlab && (
                <Stat data-hub-stat="brainlab" label="Brainlab to answer" value={data.brainlab.toAnswer} tone={data.brainlab.toAnswer ? 'warning' : 'good'}
                  detail="Attended? Before the invoice" onClick={tracker('cases')} />
              )}
              <Stat data-hub-stat="complete" label="Complete this month" tone="good"
                value={data.months[0].cases ? `${data.months[0].complete}/${data.months[0].cases}` : '—'}
                detail="Every resupply in" onClick={tracker('cases')} />
            </div>

            <Card style={{ padding: space.md, display: 'grid', gap: space.sm, marginBottom: space.md }}>
              <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase' }}>Cases complete — every resupply received</div>
              {data.months.map(m => <MonthBar key={m.month} m={m} />)}
            </Card>
          </>
        )}

        <NavGroup label="Cases and resupply" first>
          {!desktop && <NavCard icon={IconCases} tint="teal" label="Case tracker" detail="Every case, live from the calendar and the scans — Toni's booking sheet" onClick={tracker('cases')} />}
          <NavCard icon={IconFile} tint="amber" label="Resupply outstanding" detail="By distributor, oldest first, overdue and chased" badge={r?.owed || undefined} onClick={tracker('owed')} />
          <NavCard icon={IconScan} tint="sky" label="Scan a resupply" detail="Docket, packing slip or E4's reprint — it fills the tracker" onClick={scanResupply} />
        </NavGroup>
        <NavGroup label="Billing, invoices and commission">
          {/* On a computer Case tracker and Case billing are in the left-hand menu (Brent, 21 Dec 2026). */}
          {!desktop && <NavCard icon={IconWallet} tint="amber" label="Case billing" detail="Every usage priced from the price lists" onClick={go({ tab: 'office', sub: 'billing' })} />}
          <NavCard icon={IconWallet} tint="teal" label="Invoices, POs and quotes" detail="Calvary POs to invoice, supplier quotes → PO, self-funding quotes, accounts@" onClick={go({ tab: 'office', sub: 'invoices' })} />
          <NavCard icon={IconChart} tint="navy" label="Check a sales report" detail="Upload a distributor's report — unbilled, double billed, wrong price, owed" onClick={tracker('reports')} />
          {brainlab && <NavCard icon={IconFile} tint="navy" label="Brainlab invoice" detail="Each month's AIRO and navigation cases" onClick={go({ tab: 'office', sub: 'brainlab' })} />}
          <NavCard icon={IconFile} tint="slate" label="Commission owed" detail="Cases with no commission month yet" badge={c?.overdue || undefined} onClick={tracker('owing')} />
          {commissions && <NavCard icon={IconChart} tint="navy" label="Commission pay run" detail="Mat's, Jeremy's and Toni's commission, worked out from Xero before the 1st" onClick={section('commissions')} />}
        </NavGroup>
        {admin && (
          <NavGroup label="Reference">
            <NavCard icon={IconFile} tint="teal" label="Price lists" detail="Every distributor's prices and rebate codes — upload a new file" onClick={section('prices')} />
            <NavCard icon={IconChart} tint="slate" label="Usage checks" detail="What the portal has learned to expect on a usage" onClick={section('learning')} />
          </NavGroup>
        )}
      </Body>
    </Page>
  )
}
