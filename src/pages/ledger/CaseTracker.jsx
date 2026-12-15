// ─── Office → Case tracker (Brent, 10 Dec 2026) ──────────────────────────────
// Toni's booking spreadsheet, live in the portal: every case on the bookings
// calendar, what was imported from the sheet, and what the usage and resupply
// scans already say. Draft (src/draftAccess.js) until the 14 Dec workshop.
// Served by api/guides.js?ledger= (api/_ledgerRoute.js); the rules are in
// src/ledger/model.js. A case opens in CaseSheet.jsx.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Body, Banner, Button, EmptyState, Skeleton, Card } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { IconFile, IconSearch } from '../../design/icons.jsx'
import { useIsDesktop } from '../../design/viewport.js'
import { useLiveRefresh } from '../../liveRefresh.js'
import { todayStr } from '../../clinicalPlan/week.js'
import {
  DISTS, shown, distributorsOn, distributorStatus, matchesSearch, needsSomething, monthLabel, stepMonth,
  normaliseHospital, dayMonth, OVERDUE_DAYS, isComplete, RESUPPLY_OVERDUE_DAYS
} from '../../ledger/model.js'
import CaseSheet from './CaseSheet.jsx'
import SalesReports from './SalesReports.jsx'
import { Chip, CompleteBadge, COMPLETE_GREEN } from '../../ledger/Chip.jsx'
import { accentForCase, accentTextForCase, washFor } from '../../clinicalPlan/theme.js'

export function api(user) {
  const headers = { Authorization: `Bearer ${user?.token || ''}` }
  return async (what, { method = 'GET', body, query = '' } = {}) => {
    const res = await fetch(`/api/guides?ledger=${what}${query}`, {
      method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(json.error || 'The case tracker could not be reached'), { status: res.status, json })
    return json
  }
}

const inputStyle = {
  ...text('field'), padding: `${space.sm}px ${space.md}px`, borderRadius: radius.control, border: border.hairline,
  background: colour.surface, color: colour.ink, minWidth: 0, boxSizing: 'border-box'
}
const fmtDate = d => d ? `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${d}T00:00:00Z`).getUTCDay()]} ${dayMonth(d)}` : 'No date'

function Tabs({ tab, setTab, isAdmin, counts }) {
  const tabs = [['cases', 'Cases'], ['owed', `Resupply owed${counts.owed ? ` · ${counts.owed}` : ''}`],
    ...(isAdmin ? [['owing', 'Commissions owing'], ['reports', 'Sales reports']] : [])]
  return (
    <div role="tablist" style={{ display: 'flex', gap: space.xs, flexWrap: 'wrap' }}>
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} data-ledger-tab={id} onClick={() => setTab(id)}
          style={{ ...text('bodyStrong'), padding: `${space.xs + 2}px ${space.md}px`, borderRadius: radius.pill, cursor: 'pointer',
            border: '1px solid rgba(255,255,255,0.18)', background: tab === id ? colour.surface : 'transparent',
            color: tab === id ? colour.navy : 'white' }}>
          {label}
        </button>
      ))}
    </div>
  )
}

export default function CaseTracker({ user, onBack, startTab = 'cases' }) {
  const call = useMemo(() => api(user), [user?.token])
  const desktop = useIsDesktop()
  const [tab, setTab] = useState(startTab)
  const [month, setMonth] = useState(() => todayStr().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [hospital, setHospital] = useState('')
  const [dist, setDist] = useState('')
  const [needs, setNeeds] = useState(false)
  const [surgeon, setSurgeon] = useState('')
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [summary, setSummary] = useState({ owed: null, owing: null })
  const [hideComplete, setHideComplete] = useState(false)

  const load = useCallback(async () => {
    try {
      const json = await call('list', { query: `&month=${month}` })
      setData(d => (d && d.month === json.month && JSON.stringify(d.rows) === JSON.stringify(json.rows)) ? d : json)
      setError('')
    } catch (err) { setError(err.message) }
  }, [call, month])
  useEffect(() => { setData(null); load() }, [load])
  useLiveRefresh(load, [load])

  const loadSummary = useCallback(async which => {
    try {
      const json = await call(which)
      setSummary(s => ({ ...s, [which]: json }))
    } catch (err) { setSummary(s => ({ ...s, [which]: { error: err.message } })) }
  }, [call])
  useEffect(() => { if (tab !== 'cases' && tab !== 'reports' && !summary[tab]) loadSummary(tab) }, [tab, summary, loadSummary])
  // The owed count on its tab from the start (Brent, 15 Dec 2026).
  useEffect(() => { if (!summary.owed) loadSummary('owed') }, [summary.owed, loadSummary])

  const isAdmin = Boolean(data?.isAdmin)
  const today = data?.today || todayStr()
  const others = useMemo(() => (data?.rows || []).filter(r => matchesSearch(r, q)
    && (!hospital || normaliseHospital(shown(r, 'hospital')).code === hospital)
    && (!dist || distributorsOn(r).includes(dist))
    && (!needs || needsSomething(r, { today, isAdmin }))
    && (!hideComplete || !isComplete(r, { today }))), [data, q, hospital, dist, needs, hideComplete, today, isAdmin])
  // Tapping a surgeon in the key shows only their cases (Brent, 13 Dec 2026).
  const rows = useMemo(() => surgeon ? others.filter(r => shown(r, 'surgeon') === surgeon) : others, [others, surgeon])

  async function importNow() {
    if (!window.confirm('Import every row of the booking spreadsheet from Dropbox? Nothing already changed in the portal is overwritten, and nothing is added twice.')) return
    setBusy('import'); setNotice('')
    try {
      const out = await call('import', { method: 'POST', body: {} })
      setNotice(`Imported ${out.cases} cases over ${out.months} months — ${out.added} new, ${out.updated} updated, ${out.unchanged} unchanged.`)
      setSummary({ owed: null, owing: null })
      await load()
    } catch (err) { setNotice(err.message) } finally { setBusy('') }
  }

  async function download() {
    setBusy('export')
    try {
      const res = await fetch('/api/guides?ledger=export', { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The spreadsheet could not be made')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url; a.download = `Case tracker ${todayStr()}.xlsx`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (err) { setNotice(err.message) } finally { setBusy('') }
  }

  // A Brainlab answer reloads the month; the open case follows it.
  useEffect(() => {
    if (!open || !data?.rows) return
    const fresh = data.rows.find(r => r.id === open.id)
    if (fresh && fresh.brainlab !== open.brainlab) setOpen(o => (o && o.id === fresh.id ? { ...o, brainlab: fresh.brainlab } : o))
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  function saved(row, oldId, movedTo) {
    setData(d => {
      if (!d) return d
      const stays = !movedTo || movedTo === d.month
      const list = d.rows.map(r => r.id === oldId ? { ...r, ...row, auto: r.auto, scans: r.scans, calendar: r.calendar, virtual: false } : r)
      return { ...d, rows: stays ? list : list.filter(r => r.id !== oldId) }
    })
    setOpen(o => o && o.id === oldId ? { ...o, ...row, auto: o.auto, scans: o.scans, calendar: o.calendar, virtual: false } : o)
    setSummary({ owed: null, owing: null })
  }

  const openCase = r => setOpen(r)

  return (
    <Page className={desktop ? 'tm-wide' : ''}>
      <Header eyebrow="Office · draft" title="Case tracker" onBack={onBack} compact
        subtitle="Every case, its resupply and back orders — live from the calendar and the scans">
        <Tabs tab={tab} setTab={setTab} isAdmin={isAdmin} counts={{ owed: summary.owed?.items?.length }} />
      </Header>
      <Body>
        {error && <Banner tone="danger">{error}</Banner>}
        {notice && <Banner tone="info">{notice}</Banner>}
        {data?.calendarError && <Banner tone="warning">The bookings calendar could not be read just now — only saved cases are shown.</Banner>}

        {tab === 'cases' && (
          <>
            <div data-ledger-controls style={{ display: 'flex', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginBottom: space.sm }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: space.xs }}>
                <button aria-label="Previous month" data-month-prev onClick={() => setMonth(m => stepMonth(m, -1))} style={arrow}>‹</button>
                <div data-month style={{ ...text('heading'), color: colour.ink, minWidth: 92, textAlign: 'center' }}>{monthLabel(month)}</div>
                <button aria-label="Next month" data-month-next onClick={() => setMonth(m => stepMonth(m, 1))} style={arrow}>›</button>
              </div>
              <label style={{ position: 'relative', flex: '1 1 200px', minWidth: 0, display: 'flex' }}>
                <span style={{ position: 'absolute', left: 10, top: 11, color: colour.inkFainter, display: 'flex' }}><IconSearch size={18} /></span>
                <input data-ledger-search value={q} onChange={e => setQ(e.target.value)} placeholder="Search surname, surgeon, system, PO…"
                  aria-label="Search cases" style={{ ...inputStyle, width: '100%', paddingLeft: 34 }} />
              </label>
            </div>
            <FilterChips data={data} hospital={hospital} setHospital={setHospital} dist={dist} setDist={setDist} needs={needs} setNeeds={setNeeds} hideComplete={hideComplete} setHideComplete={setHideComplete} />
            {data && <CompleteSummary rows={data.rows} today={today} />}

            {!data && !error && <Card style={{ padding: space.lg }}><Skeleton width="60%" /><div style={{ height: 10 }} /><Skeleton /></Card>}

            {data && !data.imported && isAdmin && (
              <Banner tone="info" action={<Button onClick={importNow} disabled={busy === 'import'} data-ledger-import style={{ width: 'auto' }}>{busy === 'import' ? 'Importing… up to a minute' : 'Import from Dropbox'}</Button>}>
                Toni's booking spreadsheet has not been brought in yet. Import reads every row of Bookings in
                /Admin/Bookings/Spine_Booking_Doc_Reconciliation.xlsx once; from then on, changes are made here.
                Cases on the bookings calendar show already.
              </Banner>
            )}
            {data && !data.imported && !isAdmin && (
              <Banner tone="info">The booking spreadsheet has not been imported yet — an admin does that once. Cases on the bookings calendar show already.</Banner>
            )}

            {data && rows.length === 0 && (
              <EmptyState icon={IconFile} title={data.rows.length ? 'Nothing matches' : `No cases in ${monthLabel(month)}`}
                detail={data.rows.length ? 'Try fewer words or clear a filter.' : 'Nothing on the calendar or in the spreadsheet for this month.'} />
            )}

            {data && rows.length > 0 && (desktop
              ? <><SurgeonKey rows={others} chosen={surgeon} onChoose={setSurgeon} /><CaseTable rows={rows} today={today} isAdmin={isAdmin} onOpen={openCase} /></>
              : <><SurgeonKey rows={others} chosen={surgeon} onChoose={setSurgeon} /><CaseCards rows={rows} today={today} isAdmin={isAdmin} onOpen={openCase} /></>)}

            {data && (
              <div data-ledger-footer style={{ display: 'flex', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginTop: space.lg, ...text('caption'), color: colour.inkFaint }}>
                <span style={{ flex: '1 1 220px' }}>
                  {rows.length} of {data.rows.length} cases.{' '}
                  {data.imported ? `Spreadsheet imported ${new Date(data.importedAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Hobart' })} by ${data.importedBy}.` : ''}
                  {' '}A dashed chip comes from a scan or the booking, not typed.
                </span>
                {isAdmin && data.imported && <Button variant="quiet" onClick={importNow} disabled={!!busy} style={{ width: 'auto' }} data-ledger-reimport>{busy === 'import' ? 'Importing…' : 'Import again'}</Button>}
                <Button variant="secondary" onClick={download} disabled={!!busy} style={{ width: 'auto' }} data-ledger-export>{busy === 'export' ? 'Making it…' : 'Download as spreadsheet'}</Button>
              </div>
            )}
          </>
        )}

        {tab === 'owed' && <ResupplyOwed data={summary.owed} onOpen={openCase} />}
        {tab === 'owing' && isAdmin && <Owing data={summary.owing} onOpen={openCase} />}
        {tab === 'reports' && isAdmin && <SalesReports call={call} onMarked={() => { setSummary({ owed: null, owing: null }); load() }} />}
      </Body>

      {open && (
        <CaseSheet row={open} isAdmin={isAdmin} today={today} call={call} token={user?.token || ''}
          onSaved={saved} onRefresh={load} onClose={() => setOpen(null)} />
      )}
    </Page>
  )
}

const arrow = {
  ...text('heading'), width: 36, height: 36, borderRadius: radius.pill, border: border.hairline,
  background: colour.surface, color: colour.navy, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
}

function Chips({ row, today }) {
  const list = distributorsOn(row).map(d => distributorStatus(row, d, { today }))
  if (!list.length) return <span style={{ ...text('caption'), color: colour.inkFainter }}>—</span>
  return <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{list.map(s => <Chip key={s.dist} status={s} small />)}</span>
}

// Brainlab on the case (13 Dec 2026): booked / used / attended for everyone,
// and for admins where it stands for the Brainlab invoice.
function BrainlabChip({ row, isAdmin }) {
  const b = row.brainlab
  if (!b) return null
  const state = isAdmin && b.state === 'ask' ? 'owed' : isAdmin && b.state === 'bill' ? (b.invoiced ? 'done' : 'sent') : b.notUsed || row.calendar?.cancelled ? 'na' : 'booked'
  // One wording everywhere (Brent, 13 Dec 2026: billed cases read "Brainlab
  // AIRO", unbilled ones "AIRO + Curve"): what was booked, then where it stands.
  const what = b.navigation || (b.kind === 'airo' ? 'AIRO' : b.kind === 'nav' ? 'Navigation' : 'Brainlab')
  const where = b.notUsed ? 'not used'
    : !isAdmin ? ''
    : b.state === 'ask' ? 'to answer'
    : b.state === 'bill' ? (b.invoiced ? '✓ invoiced' : 'to bill')
    : b.state === 'noF2F' ? 'No F2F'
    : 'not billed'
  const words = where ? `${what} · ${where}` : what
  return <span data-brainlab-chip={b.state || 'booked'}><Chip status={{ dist: 'brainlab', state, label: words }} small /></span>
}

// ── Surgeon colours and hospital badges (Brent, 13 Dec 2026) ─────────────────
// "Toni's spreadsheet is colour coded for surgeon … use the colours from the
// portal": each case is washed in its surgeon's portal colour with a bar of it
// down the left, the surgeon written in it, and the hospital as a badge.
const caseColours = row => {
  const c = { surgeon: shown(row, 'surgeon') }
  return { bar: accentForCase(c), ink: accentTextForCase(c), wash: washFor(c) }
}

// A complete case fades right back (Brent, 15 Dec 2026, "Fade + green tick"):
// pale grey ground and a grey bar, so the eye goes to what still needs work;
// the solid green ✓ COMPLETE badge says why.
const COMPLETE_BAR = colour.inkFainter
function rowLook(r, today) {
  if (r.calendar?.cancelled) return { opacity: 0.55, background: caseColours(r).wash }
  if (isComplete(r, { today })) return { opacity: 0.62, background: colour.canvas }
  return { background: caseColours(r).wash }
}

function CompleteSummary({ rows, today }) {
  const past = rows.filter(r => r.date && r.date <= today && !r.calendar?.cancelled)
  if (!past.length) return null
  const done = past.filter(r => isComplete(r, { today })).length
  const pct = Math.round((done / past.length) * 100)
  return (
    <div data-complete-summary style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginBottom: space.sm, ...text('caption'), color: colour.inkMuted }}>
      <div style={{ flex: '0 1 220px', height: 8, borderRadius: radius.pill, background: colour.canvas, border: border.hairlineSoft, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: COMPLETE_GREEN }} />
      </div>
      <span><strong>{done} of {past.length}</strong> cases done so far this month are complete — every resupply in.</span>
    </div>
  )
}

function HospitalBadge({ row }) {
  const h = normaliseHospital(shown(row, 'hospital'))
  if (!h.code && !h.name) return <span style={{ ...text('caption'), color: colour.inkFainter }}>—</span>
  const rhh = h.code === 'RHH'
  return (
    <span data-hospital-badge={h.code || 'other'} style={{ ...text('caption'), fontWeight: 700, padding: '1px 8px', borderRadius: radius.pill, whiteSpace: 'nowrap',
      background: rhh ? colour.navy : colour.surface, color: rhh ? colour.surface : colour.accentDeep, border: `1px solid ${rhh ? colour.navy : colour.accentDeep}` }}>
      {h.code === 'CLV' ? 'Calvary' : rhh ? 'RHH' : h.name}
    </span>
  )
}

function SurgeonName({ row }) {
  const name = shown(row, 'surgeon')
  if (!name) return <span style={{ ...text('body'), color: colour.inkFainter }}>—</span>
  return <span data-surgeon-ink style={{ ...text('bodyStrong'), color: caseColours(row).ink }}>{name}</span>
}

// Hospital, distributor and "needs something" as tap buttons, like the
// surgeon key (Brent, 14 Dec 2026: no drop-down boxes). Tap again to clear.
const filterChip = { ...text('caption'), fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: radius.pill, cursor: 'pointer', border: '1.5px solid transparent' }
function FilterButton({ on, onClick, children, ...rest }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} {...rest}
      style={{ ...filterChip, background: on ? colour.navy : colour.surface, color: on ? colour.surface : colour.ink, borderColor: on ? colour.navy : colour.inkFainter }}>
      {children}
    </button>
  )
}
function FilterChips({ data, hospital, setHospital, dist, setDist, needs, setNeeds, hideComplete, setHideComplete }) {
  const present = new Set((data?.rows || []).flatMap(r => distributorsOn(r)))
  const dists = DISTS.filter(d => present.has(d.key) || d.key === dist)
  return (
    <div data-ledger-filters style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: space.sm, alignItems: 'center' }}>
      {[['CLV', 'Calvary'], ['RHH', 'RHH']].map(([code, name]) => (
        <FilterButton key={code} data-filter-hospital={code} on={hospital === code} onClick={() => setHospital(hospital === code ? '' : code)}>{name}</FilterButton>
      ))}
      <span style={{ width: 1, alignSelf: 'stretch', background: colour.inkFainter, margin: '0 2px' }} />
      {dists.map(d => (
        <FilterButton key={d.key} data-filter-dist={d.key} on={dist === d.key} onClick={() => setDist(dist === d.key ? '' : d.key)}>{d.name}</FilterButton>
      ))}
      <span style={{ width: 1, alignSelf: 'stretch', background: colour.inkFainter, margin: '0 2px' }} />
      <FilterButton data-filter-needs on={needs} onClick={() => setNeeds(!needs)}>Needs something</FilterButton>
      <FilterButton data-filter-hide-complete on={hideComplete} onClick={() => setHideComplete(!hideComplete)}>Hide complete</FilterButton>
    </div>
  )
}

function SurgeonKey({ rows, chosen, onChoose }) {
  const names = [...new Set(rows.map(r => shown(r, 'surgeon')).filter(Boolean))].sort()
  if (names.length < 2 && !chosen) return null
  const chip = { ...text('caption'), fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: radius.pill, cursor: 'pointer', border: '1.5px solid transparent' }
  return (
    <div data-surgeon-key style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: space.sm }}>
      {chosen && (
        <button type="button" data-surgeon-all onClick={() => onChoose('')}
          style={{ ...chip, background: colour.surface, color: colour.ink, borderColor: colour.inkFainter }}>All surgeons</button>
      )}
      {names.map(n => {
        const c = { surgeon: n }
        const on = chosen === n
        const dim = chosen && !on
        return (
          <button type="button" key={n} data-surgeon-filter={n} aria-pressed={on} onClick={() => onChoose(on ? '' : n)}
            style={{ ...chip, background: washFor(c), color: accentTextForCase(c), borderColor: on ? accentForCase(c) : 'transparent', opacity: dim ? 0.5 : 1 }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: accentForCase(c) }} />{n}
          </button>
        )
      })}
    </div>
  )
}

function Value({ row, field, strong }) {
  const v = shown(row, field)
  const auto = !row.f?.[field] && row.auto?.[field]
  return <span style={{ ...text(strong ? 'bodyStrong' : 'body'), color: auto ? colour.inkMuted : colour.ink, fontStyle: auto ? 'italic' : 'normal' }}>{v || '—'}</span>
}

function Cancelled({ row }) {
  return row.calendar?.cancelled
    ? <span data-cancelled style={{ ...text('micro'), color: colour.danger, marginLeft: 6 }}>CANCELLED</span> : null
}

function CaseTable({ rows, today, isAdmin, onOpen }) {
  const th = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', textAlign: 'left', padding: `${space.sm}px ${space.sm}px`, borderBottom: border.hairline, position: 'sticky', top: 0, background: colour.surface, whiteSpace: 'nowrap' }
  const td = { padding: `${space.sm}px ${space.sm}px`, borderBottom: border.hairlineSoft, verticalAlign: 'top' }
  return (
    <div data-ledger-table style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 960 }}>
        <thead><tr>
          {['Date', 'Patient', 'Procedure', 'System', 'Supply', 'Hospital', 'Surgeon', 'Distributors', 'Brainlab', ...(isAdmin ? ['Billed'] : [])].map(h => <th key={h} style={th}>{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} data-case-row={r.id} data-complete={isComplete(r, { today }) ? 'yes' : 'no'} onClick={() => onOpen(r)} style={{ cursor: 'pointer', ...rowLook(r, today) }}>
              <td style={{ ...td, whiteSpace: 'nowrap', ...text('body'), borderLeft: `5px solid ${isComplete(r, { today }) ? COMPLETE_BAR : caseColours(r).bar}` }}>{r.date ? fmtDate(r.date) : (r.f.dateText || 'No date')}</td>
              <td style={td}><Value row={r} field="patient" strong /><Cancelled row={r} /></td>
              <td style={{ ...td, maxWidth: 260 }}><Value row={r} field="procedure" /></td>
              <td style={{ ...td, maxWidth: 180 }}><Value row={r} field="system" /></td>
              <td style={{ ...td, maxWidth: 160 }}><Value row={r} field="supply" /></td>
              <td style={td}><HospitalBadge row={r} /></td>
              <td style={td}><SurgeonName row={r} /></td>
              <td style={{ ...td, minWidth: 180 }}>{isComplete(r, { today }) ? <CompleteBadge small /> : <Chips row={r} today={today} />}</td>
              <td style={{ ...td, minWidth: 150 }}><BrainlabChip row={r} isAdmin={isAdmin} /></td>
              {isAdmin && <td style={td}><Value row={r} field="billed" /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CaseCards({ rows, today, isAdmin, onOpen }) {
  return (
    <div data-ledger-cards style={{ display: 'grid', gap: space.sm }}>
      {rows.map(r => (
        <Card key={r.id} data-case-row={r.id} data-complete={isComplete(r, { today }) ? 'yes' : 'no'} onClick={() => onOpen(r)} style={{ padding: space.md, cursor: 'pointer', ...rowLook(r, today), borderLeft: `5px solid ${isComplete(r, { today }) ? COMPLETE_BAR : caseColours(r).bar}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, alignItems: 'baseline' }}>
            <div style={{ minWidth: 0 }}><Value row={r} field="patient" strong /><Cancelled row={r} /></div>
            <div style={{ ...text('caption'), color: colour.inkFaint, whiteSpace: 'nowrap' }}>{r.date ? fmtDate(r.date) : 'No date'}</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 2 }}>
            <SurgeonName row={r} /><HospitalBadge row={r} />
          </div>
          {shown(r, 'procedure') && <div style={{ ...text('caption'), color: colour.inkMuted, marginTop: 2, overflowWrap: 'anywhere' }}>{shown(r, 'procedure')}</div>}
          {(shown(r, 'system') || shown(r, 'supply')) && (
            <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2, overflowWrap: 'anywhere' }}>
              {[shown(r, 'system'), shown(r, 'supply')].filter(Boolean).join(' · ')}
            </div>
          )}
          <div style={{ marginTop: space.sm, display: 'flex', flexWrap: 'wrap', gap: 4 }}>{isComplete(r, { today }) ? <CompleteBadge small /> : <Chips row={r} today={today} />}<BrainlabChip row={r} isAdmin={isAdmin} /></div>
        </Card>
      ))}
    </div>
  )
}

// Resupply owed (Brent, 15 Dec 2026; Toni's "… Resup Outstanding" tabs):
// every past case with a resupply still to come — nothing back yet, partial,
// or on back order — by distributor, oldest first, fed by the resupply
// scanner. Open a case to record what came or when it was chased.
const OWED_WORDS = { owed: 'Waiting', partial: 'Partial', backorder: 'Back order' }
function ResupplyOwed({ data, onOpen }) {
  const [dist, setDist] = useState('')
  if (!data) return <Card style={{ padding: space.lg }}><Skeleton /></Card>
  if (data.error) return <Banner tone="danger">{data.error}</Banner>
  if (!data.items.length) return <EmptyState icon={IconFile} title="Nothing owed" detail="Every case in the last six months has had its resupply, or is marked all resupplied." />
  const groups = DISTS.map(d => [d, data.items.filter(i => i.dist === d.key)]).filter(([, l]) => l.length)
  const shownGroups = dist ? groups.filter(([d]) => d.key === dist) : groups
  return (
    <div data-resupply-owed style={{ display: 'grid', gap: space.lg }}>
      <div style={{ ...text('caption'), color: colour.inkFaint }}>
        Cases from the last six months still waiting on a resupply. Overdue {RESUPPLY_OVERDUE_DAYS} days after the case. Scanning the resupply paperwork takes a case off this list.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {groups.map(([d, l]) => (
          <FilterButton key={d.key} data-owed-dist={d.key} on={dist === d.key} onClick={() => setDist(dist === d.key ? '' : d.key)}>
            {d.name} · {l.length}{l.some(i => i.overdue) ? ` (${l.filter(i => i.overdue).length} overdue)` : ''}
          </FilterButton>
        ))}
      </div>
      {shownGroups.map(([d, list]) => (
        <section key={d.key} data-owed-group={d.key}>
          <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>{d.name} · {list.length}</div>
          <div style={{ display: 'grid', gap: space.sm }}>
            {list.map(i => (
              <Card key={`${i.row.id}-${i.dist}`} data-owed-item={i.state} onClick={() => onOpen(i.row)} style={{ padding: space.md, cursor: 'pointer', borderLeft: `5px solid ${caseColours(i.row).bar}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap', alignItems: 'baseline' }}>
                  <span style={{ ...text('bodyStrong'), color: colour.ink }}>{shown(i.row, 'patient')} · <span style={{ color: caseColours(i.row).ink }}>{shown(i.row, 'surgeon')}</span></span>
                  <span style={{ ...text('caption'), color: colour.inkFaint }}>{i.row.date ? fmtDate(i.row.date) : ''} · {normaliseHospital(shown(i.row, 'hospital')).code || shown(i.row, 'hospital')}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                  <Chip status={{ dist: i.dist, state: i.state, label: OWED_WORDS[i.state] || i.state, from: i.from }} small />
                  <span data-owed-days={i.overdue ? 'overdue' : 'ok'} style={{ ...text('caption'), fontWeight: 700, color: i.overdue ? colour.danger : colour.inkFaint }}>
                    {i.overdue ? `OVERDUE · ${i.days} days` : `${i.days} days`}
                  </span>
                </div>
                <div style={{ ...text('body'), color: colour.inkMuted, marginTop: 4, overflowWrap: 'anywhere' }}>{i.text}</div>
                <div style={{ ...text('caption'), color: i.chased ? colour.inkFaint : colour.inkFainter, marginTop: 2 }}>{i.chased ? `Chased ${i.chased}` : 'Not chased yet — open to record it'}</div>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

// Toni's three words (Commissions Owing).
const OWING_WORDS = { overdue: 'OVERDUE — chase', expect: 'Expect next report', notdue: 'Not due yet' }

function Owing({ data, onOpen }) {
  if (!data) return <Card style={{ padding: space.lg }}><Skeleton /></Card>
  if (data.error) return <Banner tone="danger">{data.error}</Banner>
  if (!data.items.length) return <EmptyState icon={IconFile} title="No commission owing" detail="Every case since each commission column began has its month recorded." />
  const groups = DISTS.map(d => [d, data.items.filter(i => i.dist === d.key)]).filter(([, l]) => l.length)
  return (
    <div data-owing style={{ display: 'grid', gap: space.lg }}>
      <div style={{ ...text('caption'), color: colour.inkFaint }}>A case is overdue {OVERDUE_DAYS} days after the surgery with no commission month written.</div>
      {groups.map(([d, list]) => (
        <section key={d.key} data-owing-group={d.key}>
          <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }}>
            {d.name} · {list.length}{list.some(i => i.overdue) ? ` · ${list.filter(i => i.overdue).length} overdue` : ''}
          </div>
          <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card }}>
            {list.map((i, n) => (
              <button key={`${i.row.id}-${i.dist}`} onClick={() => onOpen(i.row)}
                style={{ display: 'flex', width: '100%', gap: space.sm, alignItems: 'center', justifyContent: 'space-between', padding: `${space.sm}px ${space.md}px`,
                  border: 'none', borderTop: n ? border.hairlineSoft : 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', font: 'inherit' }}>
                <span style={{ minWidth: 0, ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}>
                  {shown(i.row, 'patient')} · {shown(i.row, 'surgeon')} · {i.row.date ? fmtDate(i.row.date) : ''}
                </span>
                <span data-overdue={i.overdue ? 'yes' : 'no'} data-owing-status={i.status || ''} style={{ ...text('caption'), fontWeight: 700, whiteSpace: 'nowrap', color: i.overdue ? colour.danger : i.status === 'expect' ? colour.warning : colour.inkFaint }}>
                  {OWING_WORDS[i.status] || (i.overdue ? 'OVERDUE' : '')} · {i.days} days
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
