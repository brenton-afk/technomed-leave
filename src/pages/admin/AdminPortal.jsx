import React, { useState, useEffect, Suspense, lazy } from 'react'
import { useBackLayer } from '../../backButton.js'
import TimesheetApprovals from './TimesheetApprovals.jsx'
import StaffPins from './StaffPins.jsx'
import SystemStatus from './SystemStatus.jsx'
import EmailLog from './EmailLog.jsx'
import ToilLedger from './ToilLedger.jsx'
import NoticeSettings from './NoticeSettings.jsx'
import Invoices from './Invoices.jsx'
import AmendLeave from './AmendLeave.jsx'
import Commissions from './Commissions.jsx'
import PriceLists from './PriceLists.jsx'
import UsageLearning from './UsageLearning.jsx'
import BrainlabInvoice from './BrainlabInvoice.jsx'
// Brent only, and loaded only when opened (22 Nov 2026).
const StockPreview = lazy(() => import('./stock/StockPreview.jsx'))
// Label Studio (Brent, 25 Nov 2026): implant labels, made and printed here.
// Its own chunk — and Fabric, its editor, another one inside it.
const LabelStudio = lazy(() => import('../../labels/LabelStudio.jsx'))
const STOCK_TITLES = { main: 'Stock on hand', item: 'Find an implant', resupply: 'Resupply and back orders', phoneResupply: 'Waiting on distributors', billing: 'Case billing from usage', stocktake: 'Stocktake · choose a tray', count: 'Stocktake · count a tray', review: 'Stocktake · differences', teach: 'Teach the portal a tray', restock: 'Restock a tray', leader: 'Which trays to open', flow: 'How stock moves' }
import { Header, Body, NavGroup, NavCard } from '../../design/Shell.jsx'
import { IconLeave, IconClock, IconWallet, IconChart, IconChat, IconFile, IconLock, IconAdmin, IconStock } from '../../design/icons.jsx'
import { mayDoBrainlab } from '../../officeAccess.js'

const LEAVE_LABELS = {
  'ANNUAL_LEAVE': 'Annual Leave',
  'SICK': 'Personal / Sick Leave',
  'TOIL': 'Time Off In Lieu (TOIL)',
  'SPECIAL': 'Special Leave'
}

function formatDate(d) {
  if (!d) return '—'
  const [y, m, day] = d.split('-')
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${parseInt(day)} ${months[parseInt(m)-1]} ${y}`
}

const HOURS_IN_A_DAY = 7.6

/** 38 → "38h · 5 days". The hours are the truth; the days are the question. */
function readBalance(entry) {
  if (!entry || entry.hours == null) return null
  const hours = Math.round(entry.hours * 10) / 10
  // Only where Xero is counting in hours. A type configured in days would
  // otherwise be divided by 7.6 and reported as a seventh of itself.
  if (!/hour/i.test(entry.units || 'Hours')) return `${hours} ${entry.units}`
  const days = Math.round((hours / HOURS_IN_A_DAY) * 10) / 10
  return `${hours}h · ${days} day${days === 1 ? '' : 's'}`
}

/**
 * Annual, sick and TOIL, as Xero holds them.
 *
 * Read rather than recomputed. Xero is what pays people, and a second opinion
 * on a leave balance is worse than none — it invites approving against the
 * wrong one.
 */
function LeaveBalances({ who, balances }) {
  if (!balances) {
    return <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:10 }}>Checking leave balances…</div>
  }
  if (!balances.connected) {
    return (
      <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:10 }}>
        Leave balances unavailable — Xero could not be reached.
      </div>
    )
  }

  const person = (balances.people || []).find(p =>
    (p.email || '').toLowerCase() === (who.email || '').toLowerCase()
    || p.name === who.name)

  if (!person?.matched || !person.balances) {
    // Said plainly. A blank row here would read as "no leave left", and that
    // is a different thing from "we could not find them in payroll".
    return (
      <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:10 }}>
        No matching Xero employee — balances could not be checked.
      </div>
    )
  }

  const shown = [
    ['Annual', person.balances.annual],
    ['Sick', person.balances.sick],
    ['TOIL', person.balances.toil]
  ]

  return (
    <div style={{
      display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:8, marginBottom:10,
      background:'#f8f9fc', borderRadius:8, padding:'10px 12px'
    }}>
      {shown.map(([label, entry]) => {
        const text = readBalance(entry)
        return (
          <div key={label}>
            <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:2 }}>{label}</div>
            <div style={{ fontSize:13, fontWeight:600, color: text ? '#042746' : '#6b7a8d' }}>
              {/* An em dash, not a nought: Xero holding no balance of this
                  type and Xero holding zero hours are different facts. */}
              {text || '—'}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// The admin sections: id, chip label, page title.
const SECTIONS = [
  ['leave', 'Leave', 'Leave applications'], ['timesheets', 'Timesheets', 'Timesheets'], ['toil', 'TOIL', 'TOIL'],
  ['invoices', 'Invoices', 'Invoices & quotes'], ['brainlab', 'Brainlab', 'Brainlab invoice'], ['prices', 'Price lists', 'Price lists'], ['learning', 'Usage checks', 'Usage checks'], ['labels', 'Labels', 'Label Studio'], ['notices', 'Notices', 'Supplier notices'], ['email', 'Email', 'Sent email'],
  ['pins', 'Staff PINs', 'Staff PINs'], ['system', 'System', 'System']
]

export default function AdminPortal({ user, section, onExit }) {
  const [applications, setApplications] = useState({ pending: [], approved: [], declined: [], cancelled: [] })
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('pending')
  const [actionLoading, setActionLoading] = useState(null)
  const [declineModal, setDeclineModal] = useState(null)
  const [declineReason, setDeclineReason] = useState('')
  const [amending, setAmending] = useState(null)
  // Cancel leave, keeping the record (Erin, 1 Dec 2026).
  const [cancelling, setCancelling] = useState(null)
  const [cancelNote, setCancelNote] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  // Back from connecting Dropbox (or Xero): open on System, where it says how
  // that went.
  // Commissions appear only when the server says this person may see them
  // (Brent alone, 15 Nov 2026) — everyone else gets a 404 and no chip.
  const [canCommission, setCanCommission] = useState(false)
  const [canStock, setCanStock] = useState(false)
  // The stock preview screen open, if any — the band's back arrow closes it first.
  const [stockScreen, setStockScreen] = useState(null)
  useEffect(() => {
    fetch('/api/xero/info?action=commission-access', { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(async r => {
        setCanCommission(r.ok)
        // The stock preview rides on this answer too, in case its own check
        // is the one that does not come back (Brent, 22 Nov 2026).
        if (r.ok) { const j = await r.json().catch(() => ({})); if (j.stock) setCanStock(true) }
      }).catch(() => {})
  }, [user?.token])
  // The stock-on-hand preview: the same rule (Brent, 22 Nov 2026).
  useEffect(() => {
    fetch('/api/xero/info?action=stock-preview-access', { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(r => { if (r.ok) setCanStock(true) }).catch(() => {})
  }, [user?.token])
  const sections = [
    ...(canCommission ? [...SECTIONS.slice(0, 4), ['commissions', 'Commissions', 'Commissions'], ...SECTIONS.slice(4)] : SECTIONS),
    ...(canStock ? [['stock', 'Stock on hand', 'Stock on hand (preview)']] : [])
  ]
  const [domain, setDomain] = useState(() => {
    // null is the hub; Dropbox's return lands straight on System.
    try { return new URLSearchParams(window.location.search).get('dropbox') ? 'system' : (section || null) } catch { return section || null }
  })
  // The phone's back button: from a section back to the hub (src/backButton.js).
  // A section the portal was opened on is its own page already.
  useBackLayer(Boolean(domain) && domain !== section, () => setDomain(null))

  // The admin endpoints authorise on the session token minted at PIN login —
  // there is no shared password in the client bundle.
  const authHeaders = { Authorization: `Bearer ${user?.token || ''}` }

  useEffect(() => { fetchApplications(); fetchBalances() }, [])

  // What Xero says each person has left. Fetched once for the team rather than
  // per card: the same people appear across pending, approved and declined,
  // and nine lookups is enough without multiplying them by the list.
  const [balances, setBalances] = useState(null)

  async function fetchBalances() {
    try {
      const res = await fetch('/api/timesheet/agent?action=balances&all=1',
        { headers: authHeaders })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setBalances(data)
    } catch {
      // Left null, which the card reads as "could not check" rather than as
      // zero. A blank balance beside an application says "they have none",
      // which is the opposite of what a failed lookup means.
      setBalances({ connected: false, people: [] })
    }
  }

  async function fetchApplications() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/applications', { headers: authHeaders })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setApplications(data)
    } catch (err) {
      setError('Failed to load applications: ' + err.message)
    }
    setLoading(false)
  }

  async function retryXero(id) {
    setActionLoading(id + 'xero-retry')
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ id, action: 'xero-retry' })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      await fetchApplications()
      if (data.xeroError) setError(`Still not in Xero — ${data.xeroError}`)
    } catch (err) {
      setError('Could not send to Xero: ' + err.message)
    }
    setActionLoading(null)
  }

  async function handleAction(id, action, reason = '') {
    setActionLoading(id + action)
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ id, action, declineReason: reason })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)

      // Approval succeeds even if an integration fails, so surface each result
      // rather than letting a silent failure look like a clean approval.
      const problems = [
        data.xeroError && `Xero: ${data.xeroError}`,
        data.calendarError && `Calendar: ${data.calendarError}`,
        data.emailError && `Email: ${data.emailError}`
      ].filter(Boolean)

      // fetchApplications clears the banner, so report after it refreshes.
      await fetchApplications()
      if (problems.length) {
        setError(`${action === 'decline' ? 'Declined' : 'Approved'}, but some steps failed — ${problems.join(' · ')}`)
      }
      setDeclineModal(null)
      setDeclineReason('')
    } catch (err) {
      setError('Action failed: ' + err.message)
    }
    setActionLoading(null)
  }

  const tabs = [
    { id: 'pending', label: 'Pending', count: applications.pending?.length || 0 },
    { id: 'approved', label: 'Approved', count: applications.approved?.length || 0 },
    { id: 'declined', label: 'Declined', count: applications.declined?.length || 0 },
    { id: 'cancelled', label: 'Cancelled', count: applications.cancelled?.length || 0 }
  ]

  async function cancelLeave(app, note) {
    setActionLoading(app.id + 'cancel')
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ id: app.id, action: 'cancel', note })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setCancelling(null); setCancelNote('')
      await fetchApplications()
      const problems = [data.calendarError && `Calendar: ${data.calendarError}`, data.emailError && `Email: ${data.emailError}`].filter(Boolean)
      if (data.xeroError) problems.push(`Xero: ${data.xeroError}`)
      if (problems.length) setError(`Cancelled, but some steps failed — ${problems.join(' · ')}`)
      setNotice(`Leave cancelled for ${app.name}.${data.calendarResult?.removed ? ' Taken off the calendar.' : ''}${!data.emailError ? ' Emailed.' : ''}`
        + (data.xeroRemoved ? ' Taken out of Xero.' : data.xeroToRemove ? ' Xero would not take it out — tap Try again below.' : ''))
    } catch (err) {
      setError('Cancel failed: ' + err.message)
    }
    setActionLoading(null)
  }

  async function markXeroRemoved(app, manual = false) {
    setActionLoading(app.id + 'xero-removed')
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ id: app.id, action: 'xero-removed', manual })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      await fetchApplications()
    } catch (err) { setError(err.message) }
    setActionLoading(null)
  }

  const currentApps = applications[tab] || []

  return (
    <div data-admin style={{ minHeight:'100%', background:'#f0f3f7', fontFamily:'-apple-system,sans-serif' }}>
      {/* An Admin hub, then one section at a time (Brent, 15 Nov 2026: "all
          the little buttons … stuck at the top of the screen"). The hub is the
          portal's own grouped list; a section has the band with a back arrow
          to the hub. Replaces the row of chips. */}
      <Header title={domain === 'stock' && stockScreen ? (STOCK_TITLES[stockScreen] || 'Stock on hand') : domain ? (sections.find(([id]) => id === domain)?.[2] || 'Admin') : 'Admin'}
        eyebrow={domain === 'stock' && stockScreen ? 'Stock on hand (preview)' : domain ? 'Admin' : undefined}
        onBack={domain === 'stock' && stockScreen ? () => setStockScreen(null)
          // Opened on a section from the Office tab: back goes to Office (Brent, 1 Dec 2026).
          : domain && domain === section ? onExit
          : domain ? () => { setStockScreen(null); setDomain(null) } : onExit} />
      {domain === 'leave' && (
        <div data-leave-tabs style={{ display:'flex', gap:8, padding:'12px 16px 0', overflowX:'auto', flexWrap:'nowrap' }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{ padding:'7px 14px', borderRadius:20, border:'none', background: tab===t.id ? '#042746' : 'rgba(4,39,70,0.07)', color: tab===t.id ? 'white' : '#6b7a8d', fontSize:13, fontWeight:600, cursor:'pointer', flex:'0 0 auto' }}>
              {t.label} {t.count > 0 && `(${t.count})`}
            </button>
          ))}
        </div>
      )}
      {!domain && (
        <Body>
          <NavGroup label="Approvals" first>
            <NavCard icon={IconLeave} tint="grape" label="Leave" detail="Applications to approve, decline or amend"
              badge={applications.pending?.length || undefined} onClick={() => setDomain('leave')} />
            <NavCard icon={IconClock} tint="ocean" label="Timesheets" detail="Approve, try a timesheet as someone, check Xero setup" onClick={() => setDomain('timesheets')} />
            <NavCard icon={IconClock} tint="teal" label="TOIL" detail="Balances and the ledger" onClick={() => setDomain('toil')} />
          </NavGroup>
          <NavGroup label="Money">
            <NavCard icon={IconWallet} tint="amber" label="Invoices & quotes" detail="POs, self-funding quotes, supplier quotes, sales reports" onClick={() => setDomain('invoices')} />
            {mayDoBrainlab(user?.email) && <NavCard icon={IconFile} tint="navy" label="Brainlab invoice" detail="Each month's AIRO and navigation cases, from the bookings" onClick={() => setDomain('brainlab')} />}
            <NavCard icon={IconFile} tint="teal" label="Price lists" detail="Every distributor's prices and rebate codes, from Dropbox" onClick={() => setDomain('prices')} />
            <NavCard icon={IconChart} tint="slate" label="Usage checks" detail="What the portal has learned to expect on a usage" onClick={() => setDomain('learning')} />
            {canCommission && (
              <NavCard icon={IconChart} tint="navy" label="Commissions" detail="Worked out from Xero before the 1st of each month" onClick={() => setDomain('commissions')} />
            )}
          </NavGroup>
          <NavGroup label="Products">
            <NavCard icon={IconStock} tint="sky" label="Labels" detail="Every implant label — edit, make new ones and print on the Epson" onClick={() => setDomain('labels')} />
          </NavGroup>
          {canStock && (
            <NavGroup label="Trying out">
              <NavCard icon={IconStock} tint="teal" label="Stock on hand (preview)" detail="The stock mock-ups as screens to try — only you see this" onClick={() => setDomain('stock')} />
            </NavGroup>
          )}
          <NavGroup label="Email">
            <NavCard icon={IconChat} tint="sky" label="Supplier notices" detail="Who is told about bookings and loan sets" onClick={() => setDomain('notices')} />
            <NavCard icon={IconFile} tint="slate" label="Sent email" detail="Every email the portal has sent" onClick={() => setDomain('email')} />
          </NavGroup>
          <NavGroup label="People and system">
            <NavCard icon={IconLock} tint="rose" label="Staff PINs" detail="Reset a PIN" onClick={() => setDomain('pins')} />
            <NavCard icon={IconAdmin} tint="navy" label="System" detail="Xero, Dropbox and connections" onClick={() => setDomain('system')} />
          </NavGroup>
        </Body>
      )}

      {domain && <div style={{ padding:16 }}>
        {domain === 'timesheets' && <TimesheetApprovals user={user} />}
        {domain === 'pins' && <StaffPins user={user} />}
        {domain === 'system' && <SystemStatus user={user} />}
        {domain === 'email' && <EmailLog user={user} />}
        {domain === 'toil' && <ToilLedger user={user} />}
        {domain === 'notices' && <NoticeSettings user={user} />}
        {domain === 'invoices' && <Invoices user={user} />}
        {domain === 'prices' && <PriceLists user={user} />}
        {domain === 'learning' && <UsageLearning user={user} />}
        {domain === 'brainlab' && <BrainlabInvoice user={user} />}
        {domain === 'labels' && <Suspense fallback={<div style={{ padding:40, textAlign:'center', color:'#6b7a8d' }}>Loading…</div>}><LabelStudio user={user} /></Suspense>}
        {domain === 'commissions' && canCommission && <Commissions user={user} />}
        {domain === 'stock' && canStock && <Suspense fallback={<div style={{ padding:40, textAlign:'center', color:'#6b7a8d' }}>Loading…</div>}><StockPreview open={stockScreen} onOpen={setStockScreen} /></Suspense>}
        {domain === 'leave' && <>
        {loading && <div style={{ textAlign:'center', padding:40, color:'#6b7a8d' }}>Loading...</div>}
        {error && <div style={{ background:'#fdecea', color:'#c0392b', padding:'12px 14px', borderRadius:10, marginBottom:12, fontSize:13 }}>{error}</div>}
        {notice && <div role="status" style={{ background:'#e6f4f2', color:'#1a7a6e', padding:'12px 14px', borderRadius:10, marginBottom:12, fontSize:13 }}>{notice}</div>}

        {!loading && currentApps.length === 0 && (
          <div style={{ background:'white', borderRadius:12, padding:40, textAlign:'center', color:'#6b7a8d', fontSize:14 }}>
            No {tab} applications
          </div>
        )}

        {currentApps.map(app => (
          <div key={app.id} style={{ background:'white', borderRadius:12, marginBottom:12, overflow:'hidden', border:'1px solid rgba(26,43,74,0.08)' }}>
            <div style={{ padding:'14px 16px', borderBottom:'1px solid rgba(26,43,74,0.06)', display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
              <div>
                <div style={{ fontSize:15, fontWeight:700, color:'#042746' }}>{app.name}</div>
                <div style={{ fontSize:12, color:'#6b7a8d', marginTop:2 }}>{app.division} · {LEAVE_LABELS[app.leaveType] || app.leaveType}</div>
              </div>
              <span style={{ fontSize:11, fontWeight:600, padding:'4px 10px', borderRadius:20, background: app.status==='pending'?'#fff3cd':app.status==='approved'?'#e6f4f2':app.status==='cancelled'?'#eef0f3':'#fdecea', color: app.status==='pending'?'#856404':app.status==='approved'?'#1a7a6e':app.status==='cancelled'?'#4a5568':'#c0392b' }}>
                {app.status==='pending'?'⏳ Pending':app.status==='approved'?'✅ Approved':app.status==='cancelled'?'⊘ Cancelled':'❌ Declined'}
              </span>
            </div>
            <div style={{ padding:'12px 16px' }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:10 }}>
                {[['First day', formatDate(app.startDate)], ['Last day', formatDate(app.endDate)], ['Return date', formatDate(app.returnDate)], ['Submitted', new Date(app.submittedAt).toLocaleDateString('en-AU')]].map(([l,v]) => (
                  <div key={l}>
                    <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:2 }}>{l}</div>
                    <div style={{ fontSize:13, fontWeight:500, color:'#042746' }}>{v}</div>
                  </div>
                ))}
              </div>
              {/* What Xero says they have left, beside the application rather
                  than in another tab. Approving leave somebody does not have
                  is the mistake this is here to stop. */}
              {app.totalHours ? (
                <div style={{ fontSize:12.5, color:'#042746', marginBottom:8 }}>
                  <strong>{app.totalHours}h</strong>
                  <span style={{ color:'#6b7a8d' }}> — {(app.hours || []).map(d => `${formatDate(d.date).replace(/ \d{4}$/, '')} ${d.hours}h`).join(', ')}</span>
                </div>
              ) : null}
              {app.amendments?.length ? (
                <div style={{ fontSize:12, color:'#8a5200', marginBottom:8 }}>
                  ✏️ Amended {app.amendments.length === 1 ? '' : `${app.amendments.length} times, last `}by {app.amendments[app.amendments.length - 1].by} on {new Date(app.amendments[app.amendments.length - 1].at).toLocaleDateString('en-AU')}
                </div>
              ) : null}
              {app.cancelled ? (
                <div data-cancelled-note style={{ background:'#f4f5f7', borderRadius:8, padding:'10px 12px', fontSize:13, color:'#042746', marginBottom:8 }}>
                  <div style={{ fontSize:11, color:'#6b7a8d', marginBottom:2 }}>
                    Cancelled by {app.cancelled.by} on {new Date(app.cancelled.at).toLocaleDateString('en-AU')} · was {app.cancelled.wasStatus}
                  </div>
                  {app.cancelled.note}
                </div>
              ) : null}
              {app.status !== 'cancelled' && <LeaveBalances who={app} balances={balances} />}
              {app.reason && <div style={{ background:'#f8f9fc', borderRadius:8, padding:'10px 12px', fontSize:13, color:'#042746' }}><span style={{ color:'#6b7a8d', fontSize:11 }}>Reason: </span>{app.reason}</div>}
            </div>
            {/* Approved, but Xero did not take it (or it was approved before
                the portal kept a record). Says why, and sends it again once
                the cause is fixed in Xero — never twice: leave already in Xero
                for those dates is reported, not added. */}
            {app.status === 'approved' && !app.xero?.ok
              && (app.xero?.error || String(app.endDate || '') >= new Date().toISOString().slice(0, 10)) && (
              <div style={{ padding:'10px 16px', borderTop:'1px solid rgba(26,43,74,0.06)', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                <div style={{ flex:'1 1 220px', fontSize:12.5, color: app.xero?.error ? '#c0392b' : '#6b7a8d', lineHeight:1.45 }}>
                  {app.xero?.error ? `Not in Xero: ${app.xero.error}` : 'No record of this reaching Xero.'}
                </div>
                <button onClick={() => retryXero(app.id)} disabled={actionLoading === app.id + 'xero-retry'}
                  style={{ padding:'8px 14px', background:'white', color:'#042746', border:'1px solid rgba(26,43,74,0.25)', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer' }}>
                  {actionLoading === app.id + 'xero-retry' ? 'Sending…' : 'Send to Xero again'}
                </button>
              </div>
            )}
            {app.status === 'cancelled' && app.cancelled?.xeroToRemove && (
              <div data-xero-to-remove style={{ padding:'10px 16px', borderTop:'1px solid rgba(26,43,74,0.06)', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                <div style={{ flex:'1 1 220px', fontSize:12.5, color:'#c0392b', lineHeight:1.45 }}>
                  Still in Xero — the portal could not take it out yet. Try again, or if you have deleted it in Xero yourself, say so.
                </div>
                {app.xero?.id && (
                  <button onClick={() => markXeroRemoved(app)} disabled={actionLoading === app.id + 'xero-removed'} data-xero-remove-now={app.id}
                    style={{ padding:'8px 14px', background:'#042746', color:'white', border:'none', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer' }}>
                    {actionLoading === app.id + 'xero-removed' ? 'Taking it out…' : 'Take it out of Xero'}
                  </button>
                )}
                <button onClick={() => markXeroRemoved(app, true)} disabled={actionLoading === app.id + 'xero-removed'} data-xero-removed={app.id}
                  style={{ padding:'8px 14px', background:'white', color:'#042746', border:'1px solid rgba(26,43,74,0.25)', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer' }}>
                  Removed in Xero by hand ✓
                </button>
              </div>
            )}
            {app.status === 'cancelled' && app.cancelled?.xeroRemoved && (
              <div style={{ padding:'8px 16px', borderTop:'1px solid rgba(26,43,74,0.06)', fontSize:12, color:'#6b7a8d' }}>
                Taken out of Xero by {app.cancelled.xeroRemoved.by} on {new Date(app.cancelled.xeroRemoved.at).toLocaleDateString('en-AU')}
              </div>
            )}
            {app.status === 'approved' && (
              <div style={{ padding:'10px 16px', borderTop:'1px solid rgba(26,43,74,0.06)', display:'flex', justifyContent:'flex-end', gap:8 }}>
                <button onClick={() => { setCancelling(app); setCancelNote('') }} data-cancel-leave={app.id}
                  style={{ padding:'8px 14px', background:'white', color:'#c0392b', border:'1px solid rgba(192,57,43,0.3)', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer' }}>
                  Cancel leave
                </button>
                <button onClick={() => setAmending(app)} data-amend={app.id}
                  style={{ padding:'8px 14px', background:'white', color:'#042746', border:'1px solid rgba(26,43,74,0.25)', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer' }}>
                  ✏️ Amend
                </button>
              </div>
            )}
            {app.status === 'pending' && (
              <div style={{ padding:'12px 16px', borderTop:'1px solid rgba(26,43,74,0.06)', display:'flex', gap:10 }}>
                <button onClick={() => setAmending(app)} data-amend={app.id} style={{ flex:1, padding:12, background:'white', color:'#042746', border:'1px solid rgba(26,43,74,0.25)', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer' }}>
                  ✏️ Amend
                </button>
                <button onClick={() => handleAction(app.id, 'approve')} disabled={actionLoading === app.id+'approve'}
                  style={{ flex:2, padding:12, background:'#1a7a6e', color:'white', border:'none', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer', opacity: actionLoading===app.id+'approve'?0.7:1 }}>
                  {actionLoading === app.id+'approve' ? 'Approving…' : '✅ Approve'}
                </button>
                <button onClick={() => setDeclineModal(app)} style={{ flex:1, padding:12, background:'#fdecea', color:'#c0392b', border:'1px solid rgba(192,57,43,0.2)', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer' }}>
                  ❌ Decline
                </button>
              </div>
            )}
            {app.status === 'pending' && (
              <div style={{ padding:'0 16px 12px', display:'flex', justifyContent:'flex-end' }}>
                <button onClick={() => { setCancelling(app); setCancelNote('') }} data-cancel-leave={app.id}
                  style={{ padding:'6px 12px', background:'transparent', color:'#c0392b', border:'none', fontSize:13, fontWeight:600, cursor:'pointer', textDecoration:'underline' }}>
                  Cancel leave
                </button>
              </div>
            )}
          </div>
        ))}

        <button onClick={fetchApplications} style={{ width:'100%', padding:12, background:'transparent', border:'1px solid rgba(26,43,74,0.15)', borderRadius:8, fontSize:13, color:'#6b7a8d', cursor:'pointer', marginTop:8 }}>
          Refresh
        </button>
        </>}
      </div>}

      {amending && (
        <AmendLeave app={amending} authHeaders={authHeaders} onClose={() => setAmending(null)}
          onDone={async data => {
            setAmending(null)
            await fetchApplications()
            const problems = [data.xeroError && `Xero: ${data.xeroError}`, data.calendarError && `Calendar: ${data.calendarError}`, data.emailError && `Email: ${data.emailError}`].filter(Boolean)
            if (problems.length) setError(`Amended, but some steps failed — ${problems.join(' · ')}`)
            setNotice(`Amended — ${data.change}.${data.xeroResult ? ' Xero updated.' : ''}${data.calendarResult?.updated ? ' Calendar moved.' : ''}${!data.emailError ? ' Emailed.' : ''}`)
          }} />
      )}

      {cancelling && (
        <div data-cancel-sheet style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', display:'flex', alignItems:'center', justifyContent:'center', padding:20, zIndex:1000 }}>
          <div style={{ background:'white', borderRadius:16, padding:24, width:'100%', maxWidth:400 }}>
            <div style={{ fontSize:17, fontWeight:700, color:'#042746', marginBottom:6 }}>Cancel leave</div>
            <div style={{ fontSize:13, color:'#6b7a8d', marginBottom:12, lineHeight:1.45 }}>
              Cancelling <strong>{cancelling.name}</strong>'s {LEAVE_LABELS[cancelling.leaveType] || cancelling.leaveType}, {formatDate(cancelling.startDate)} – {formatDate(cancelling.endDate)}.
              The record is kept under Cancelled{cancelling.status === 'approved' ? ', the calendar entry comes off' : ''} and {cancelling.name.split(' ')[0]} is emailed your note.
              {cancelling.status === 'approved' && cancelling.xero?.ok ? ' It is in Xero — delete it there too; the portal will remind you.' : ''}
            </div>
            <textarea value={cancelNote} onChange={e => setCancelNote(e.target.value)} placeholder="Note — e.g. Leave no longer needed, trip postponed" rows={3} aria-label="Note"
              style={{ width:'100%', padding:'12px 14px', border:'1px solid rgba(26,43,74,0.15)', borderRadius:10, fontSize: 16, resize:'none', outline:'none', boxSizing:'border-box', marginBottom:16, fontFamily:'inherit' }} />
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => { setCancelling(null); setCancelNote('') }} style={{ flex:1, padding:12, background:'#f0f3f7', border:'none', borderRadius:8, fontSize:14, cursor:'pointer', color:'#6b7a8d' }}>Keep it</button>
              <button onClick={() => cancelLeave(cancelling, cancelNote)} disabled={!cancelNote.trim() || actionLoading === cancelling.id + 'cancel'} data-cancel-confirm
                style={{ flex:2, padding:12, background:'#c0392b', color:'white', border:'none', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer', opacity:!cancelNote.trim()?0.5:1 }}>
                {actionLoading === cancelling.id + 'cancel' ? 'Cancelling…' : 'Cancel this leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {declineModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', display:'flex', alignItems:'center', justifyContent:'center', padding:20, zIndex:1000 }}>
          <div style={{ background:'white', borderRadius:16, padding:24, width:'100%', maxWidth:400 }}>
            <div style={{ fontSize:17, fontWeight:700, color:'#042746', marginBottom:6 }}>Decline application</div>
            <div style={{ fontSize:13, color:'#6b7a8d', marginBottom:16 }}>Declining leave for <strong>{declineModal.name}</strong>. Please provide a reason:</div>
            <textarea value={declineReason} onChange={e => setDeclineReason(e.target.value)} placeholder="e.g. Operational requirements..." rows={3}
              style={{ width:'100%', padding:'12px 14px', border:'1px solid rgba(26,43,74,0.15)', borderRadius:10, fontSize: 16, resize:'none', outline:'none', boxSizing:'border-box', marginBottom:16, fontFamily:'inherit' }} />
            <div style={{ display:'flex', gap:10 }}>
              <button onClick={() => { setDeclineModal(null); setDeclineReason('') }} style={{ flex:1, padding:12, background:'#f0f3f7', border:'none', borderRadius:8, fontSize:14, cursor:'pointer', color:'#6b7a8d' }}>Cancel</button>
              <button onClick={() => handleAction(declineModal.id, 'decline', declineReason)} disabled={!declineReason.trim()}
                style={{ flex:2, padding:12, background:'#c0392b', color:'white', border:'none', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer', opacity:!declineReason.trim()?0.5:1 }}>
                Confirm Decline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
