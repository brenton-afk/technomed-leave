import { PrepareQuote, QuoteReply } from './PrepareQuote.jsx'
import React, { useState, useEffect, useCallback } from 'react'
import { connectXero } from './xeroConnect.js'
import { todayStr } from '../../clinicalPlan/week.js'
import { parsePastedLines, lineAmount, sellPrice, instrumentLines, instrumentTotals, DEFAULT_MARKUP, DEFAULT_FREIGHT, FREIGHT_TEXT } from '../../invoiceLines.js'
import { shownFlags } from './quoteFlags.js'
import { NavGroup, NavCard } from '../../design/Shell.jsx'
import { IconFile, IconCopy, IconKit, IconStock, IconTasks, IconSearch, IconChart, IconFolder } from '../../design/icons.jsx'

// ─── Invoices and quotes (Brent, 5 Nov 2026) ─────────────────────────────────
// Calvary's purchase orders from accounts@, read by Claude into lines that a
// person checks, then a DRAFT invoice in Xero. Or a draft quote from nothing.
// Nothing is approved or sent from here — Xero holds the draft for accounts.
// A PO number already on an invoice in Xero is refused by the server.

const NAVY = '#042746'
const ACCENT = '#189a85'
const card = { background: 'white', borderRadius: 10, padding: '11px 13px', marginBottom: 8, border: '1px solid rgba(26,43,74,0.08)' }
const input = { padding: '8px 10px', minHeight: 40, borderRadius: 8, border: '1px solid rgba(26,43,74,0.18)', fontSize: 16, width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btn = (primary) => ({
  padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer',
  border: primary ? 'none' : '1px solid rgba(26,43,74,0.15)',
  background: primary ? ACCENT : 'white', color: primary ? 'white' : NAVY
})
const money = n => `$${(Number(n) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function when(iso) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

function AllowInvoices({ user }) {
  const [err, setErr] = useState('')
  return (
    <div style={{ ...card, background: '#fff8e6', border: '1px solid #f0d58a' }}>
      <div style={{ fontSize: 14, fontWeight: 600, color: NAVY, marginBottom: 4 }}>Xero needs permission for invoices</div>
      <div style={{ fontSize: 13, color: '#5a6478', marginBottom: 10 }}>
        One tap, once. It adds invoicing to the existing Xero connection — leave and timesheets carry on as they are.
      </div>
      <button type="button" style={btn(true)}
        onClick={() => connectXero(user?.token, { invoices: true }).catch(e => setErr(e.message))}>Allow invoices →</button>
      {err && <div style={{ fontSize: 13, color: '#c0392b', marginTop: 8 }}>{err}</div>}
    </div>
  )
}

export default function Invoices({ user }) {
  const [list, setList] = useState({ outstanding: [], invoiced: [], noNumber: [], unchecked: [] })
  const [xero, setXero] = useState('ok')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(null) // { kind, order?, ... }
  const [reading, setReading] = useState(null)
  const [open, setOpen] = useState('') // which folded group is showing
  const [auto, setAuto] = useState(null) // the last automatic pass: { running } | result
  const [requests, setRequests] = useState(null) // { running } | { requests, errors } | { error }
  const [templates, setTemplates] = useState(null) // { running } | { templates } | { error }
  const [audit, setAudit] = useState(null) // the accounts@ check: { running } | result | { error }
  const [supplier, setSupplier] = useState(false) // supplier quotes → POs
  const [instruments, setInstruments] = useState(false) // instrument quotes read from email
  const [salesCheck, setSalesCheck] = useState(false) // a distributor's sales report

  const headers = user?.token ? { Authorization: `Bearer ${user.token}` } : {}
  const api = useCallback(async (action, { query = '', body } = {}) => {
    const res = await fetch(`/api/xero/info?action=${action}${query}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    const data = await res.json().catch(() => ({ error: `The server answered ${res.status}` }))
    if (!res.ok || data.error) throw Object.assign(new Error(data.error || `The server answered ${res.status}`), { code: data.code, status: res.status })
    return data
  }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const data = await api('po-list')
      setList({ outstanding: data.outstanding || [], invoiced: data.invoiced || [], noNumber: data.noNumber || [], unchecked: data.unchecked || [] })
      setXero(data.xero || 'ok')
    } catch (err) { setError(err.message) }
    setLoading(false)
  }, [api])

  // Opening the tab also runs the automatic pass, so a PO that arrived since
  // the 9am or 6pm run is drafted now rather than waiting for the next one.
  const runAuto = useCallback(async () => {
    setAuto({ running: true })
    try {
      const result = await api('po-auto', { body: {} })
      const quotes = await api('quote-auto', { body: {} }).catch(() => null)
      setAuto({ ...result, quotes })
      if (result.drafted?.length || result.held?.length || result.failed?.length) await load()
    } catch (err) {
      setAuto({ error: err.code === 'permission' ? null : err.message })
    }
  }, [api, load])

  useEffect(() => { load().then(() => runAuto()) }, [load]) // eslint-disable-line react-hooks/exhaustive-deps

  async function showRequests() {
    setRequests({ running: true })
    try { setRequests(await api('quote-requests')) } catch (err) { setRequests({ error: err.message }) }
  }

  async function showTemplates() {
    setTemplates({ running: true })
    try { setTemplates(await api('quote-templates')) } catch (err) {
      if (err.code === 'permission') setXero('permission')
      setTemplates({ error: err.message })
    }
  }

  async function checkAccounts() {
    setAudit({ running: true })
    try { setAudit(await api('accounts-audit')) } catch (err) { setAudit({ error: err.message }) }
  }

  async function retry(o) {
    try { await api('po-retry', { body: { po: o.poNumber } }); await runAuto() } catch (err) { setError(err.message) }
  }

  async function readOrder(o) {
    setReading(o.id); setError('')
    try {
      const { order } = await api('po-read', { query: `&id=${encodeURIComponent(o.id)}` })
      setDraft({ kind: 'invoice', order, source: o })
    } catch (err) { setError(err.message) }
    setReading(null)
  }

  if (draft) {
    return <Editor api={api} draft={draft} onClose={(made) => { setDraft(null); if (made) load() }} />
  }
  if (salesCheck) return <SalesReportCheck user={user} onClose={() => setSalesCheck(false)} />
  if (instruments) return <InstrumentQuotes api={api} onClose={() => setInstruments(false)} onByHand={() => { setInstruments(false); setDraft({ kind: 'instruments' }) }} />
  if (supplier) return <SupplierPos api={api} onClose={() => setSupplier(false)} onPermission={() => setXero('permission')} />

  const muted = { fontSize: 13, color: '#5a6478' }
  const fold = (id, label, rows, render) => rows.length > 0 && (
    <div style={{ marginTop: 10 }}>
      <button style={{ ...btn(false), width: '100%', textAlign: 'left' }} onClick={() => setOpen(v => v === id ? '' : id)}>
        {open === id ? '▾' : '▸'} {label} ({rows.length})
      </button>
      {open === id && <div style={{ marginTop: 8 }}>{rows.map(render)}</div>}
    </div>
  )
  const orderCard = (o, { action, badge } = {}) => (
    <div key={o.id} style={card}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>{o.poNumber || 'No PO number found'}</div>
        <div style={{ fontSize: 12, color: '#5a6478' }}>{when(o.receivedAt)}</div>
        {o.copies > 1 && <span style={{ fontSize: 11, color: '#5a6478' }}>sent {o.copies} times</span>}
        {badge}
      </div>
      <div style={{ fontSize: 13, color: '#5a6478', marginTop: 3 }}>{o.subject}</div>
      <div style={{ fontSize: 12, color: '#8a93a6', marginTop: 2 }}>{o.from}{o.files?.length ? ` · ${o.files.join(', ')}` : ''}</div>
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  )
  const readButton = (o, primary = true) => (
    <button style={btn(primary)} disabled={reading === o.id} onClick={() => readOrder(o)}>
      {reading === o.id ? 'Reading the order…' : 'Read PO'}
    </button>
  )

  return (
    <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      {/* Grouped like the Admin hub, so the page reads as a set of jobs rather
          than a wall of buttons (Brent, 13 Dec 2026: "it's really basic"). */}
      <div data-invoice-summary style={{
        borderRadius: 14, padding: '14px 16px', marginBottom: 14, color: 'white',
        background: 'linear-gradient(135deg, #0b3a63 0%, #042746 100%)',
        boxShadow: '0 4px 14px rgba(4,39,70,0.18)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#7fe0cf' }}>Calvary purchase orders</div>
            <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
              {loading ? 'Checking accounts@ and Xero…'
                : list.outstanding.length ? `${list.outstanding.length} waiting for you`
                : 'All invoiced'}
            </div>
          </div>
          <button type="button" data-invoice-refresh onClick={load} disabled={loading} style={{
            padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: 'pointer',
            border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.12)', color: 'white'
          }}>{loading ? 'Checking…' : 'Refresh'}</button>
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.78)', marginTop: 8, lineHeight: 1.45 }}>
          {auto?.paused
            ? 'Automatic drafting is paused — press Read PO on any waiting below to draft it in Xero.'
            : 'Drafted in Xero by themselves at 9am, 6pm and whenever this page opens. Approve and send them in Xero as usual.'}
        </div>
      </div>

      <NavGroup label="Create" first>
        <NavCard icon={IconFile} tint="teal" label="New invoice" detail="A draft invoice in Xero, by hand"
          onClick={() => setDraft({ kind: 'invoice', blank: true })} />
        <NavCard icon={IconCopy} tint="ocean" label="New quote" detail="A draft quote in Xero"
          onClick={() => setDraft({ kind: 'quote' })} />
        <span data-instrument-quote onClickCapture={() => setInstruments(true)} style={{ display: 'block' }}>
          <NavCard icon={IconKit} tint="navy" label="Quote instruments" detail="Read from Ben's emails · 40% margin and freight" />
        </span>
      </NavGroup>

      <NavGroup label="From email">
        <NavCard icon={IconStock} tint="amber" label="Supplier quotes → PO" detail="A supplier's quote into a Xero purchase order"
          onClick={() => setSupplier(true)} />
        <NavCard icon={IconTasks} tint="grape" label={requests?.running ? 'Looking…' : 'Quote requests'} detail="Self-funding requests from CNS"
          onClick={showRequests} disabled={requests?.running} />
        <NavCard icon={IconSearch} tint="sky" label={audit?.running ? 'Checking accounts@…' : 'Check accounts@'} detail="Remittances and how they are filed"
          onClick={checkAccounts} disabled={audit?.running} />
      </NavGroup>

      <NavGroup label="Check">
        <NavCard icon={IconChart} tint="rose" label="Check a sales report" detail="A distributor's monthly report against the portal"
          onClick={() => setSalesCheck(true)} />
        <NavCard icon={IconFolder} tint="slate" label={templates?.running ? 'Reading templates…' : 'Quote templates'} detail="The template quotes in Xero"
          onClick={showTemplates} disabled={templates?.running} />
      </NavGroup>
      <div style={{ height: 14 }} />

      {requests && !requests.running && <QuoteRequests api={api} onChanged={showRequests} data={requests} onClose={() => setRequests(null)} onRetry={async id => { await api('quote-retry', { body: { id } }); await showRequests() }} />}
      {templates && !templates.running && <QuoteTemplates data={templates} onClose={() => setTemplates(null)} />}
      {audit && !audit.running && <AccountsAudit audit={audit} onClose={() => setAudit(null)} />}
      {xero === 'permission' && <AllowInvoices user={user} />}
      {xero === 'error' && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>Xero could not be checked just now, so no purchase order is offered — one may already be invoiced. Try Refresh.</div>}
      {error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{error}</div>}
      {auto?.running && <div style={{ ...muted, margin: '4px 0 8px' }}>Making draft invoices for any new purchase orders…</div>}
      {auto?.drafted?.length > 0 && (
        <div style={{ ...card, background: '#e6f4f1', border: '1px solid #bfe3db', fontSize: 13, color: NAVY }}>
          Drafted in Xero just now: {auto.drafted.map(d => `${d.invoice} for ${d.po}`).join(', ')}. Approve them in Xero.
        </div>
      )}
      {(auto?.quotes?.drafted?.length > 0 || auto?.quotes?.followed?.length > 0) && (
        <div style={{ ...card, background: '#e6f4f1', border: '1px solid #bfe3db', fontSize: 13, color: NAVY }}>
          {auto.quotes.drafted?.length > 0 && <div>Self-funding quotes drafted in Xero: {auto.quotes.drafted.map(d => d.quote).join(', ')}. Check and send them from Xero.</div>}
          {auto.quotes.followed?.length > 0 && <div>Sent quotes filed and distributors told: {auto.quotes.followed.map(f => f.quote).join(', ')}.</div>}
        </div>
      )}
      {auto?.paused && (
        <div style={{ ...card, fontSize: 13, color: '#4b5b68' }}>
          Automatic PO invoicing is paused — nothing is drafted by itself. Read a PO and draft it by hand if needed.
        </div>
      )}
      {auto?.error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>The automatic pass did not finish: {auto.error}</div>}

      {!loading && xero === 'ok' && (
        <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, margin: '6px 0 8px' }}>
          {list.outstanding.length ? `Needs you (${list.outstanding.length})` : 'Nothing waiting — every purchase order with a PO number is invoiced in Xero.'}
        </div>
      )}
      {list.outstanding.map(o => orderCard(o, {
        badge: o.auto?.status === 'held' || o.auto?.status === 'failed'
          ? <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: '#fff4e5', color: '#b54708' }}>{o.auto.status === 'held' ? 'Held' : 'Could not be read'}</span>
          : <span style={{ fontSize: 11, color: '#5a6478' }}>not drafted yet</span>,
        action: <>
          {o.auto?.reason && <div style={{ fontSize: 13, color: '#b54708', marginBottom: 6 }}>{o.auto.reason}</div>}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {o.auto && <button style={btn(true)} disabled={auto?.running} onClick={() => retry(o)}>Try again</button>}
            {readButton(o, !o.auto)}
          </div>
        </>
      }))}

      {fold('none', 'No PO number found — check by hand', list.noNumber, o => orderCard(o, { action: readButton(o, false) }))}
      {fold('done', 'Already invoiced in Xero', list.invoiced, o => orderCard(o, {
        badge: <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: '#e6f4f1', color: ACCENT }}>
          {o.invoices.map(i => `${i.number || 'draft'} (${String(i.status).toLowerCase()})`).join(', ')}
          {o.auto?.status === 'drafted' && !o.auto.note ? ' · drafted automatically' : ''}
        </span>
      }))}
      {fold('unchecked', 'Not checked against Xero', list.unchecked, o => orderCard(o))}
    </div>
  )
}

// Read-only: CNS's self-funding quote requests in bookings@ and brenton@.
function QuoteRequests({ data, onClose, onRetry, api, onChanged }) {
  const [preparing, setPreparing] = useState('')
  // Xero's copy filed again over the portal's (Brent, 16 Dec 2026).
  const [refile, setRefile] = useState({})
  const refileQuote = async id => {
    setRefile(m => ({ ...m, [id]: { busy: true } }))
    try {
      const out = await api('quote-refile', { body: { id } })
      setRefile(m => ({ ...m, [id]: { done: `Saved to Dropbox${out.files?.length > 1 ? ` (${out.files.length} copies)` : ''}` } }))
    } catch (err) {
      setRefile(m => ({ ...m, [id]: { error: err?.message || 'Could not save it' } }))
    }
  }
  // Try again reads the request there and then — up to a minute — so it says
  // it is working and shows a failure under the request itself (Brent, 3 Dec
  // 2026: tapped, nothing changed, and the error was off the bottom of the page).
  const [trying, setTrying] = useState(null) // { id, error? }
  const retry = async id => {
    setTrying({ id })
    try { await onRetry(id); setTrying(null) } catch (err) { setTrying({ id, error: err.message }) }
  }
  if (data.error) return <div style={{ ...card, color: '#b42318', fontSize: 13 }}>Could not read the mailboxes: {data.error}</div>
  // Only what still needs something is shown; a quote sent (or one already in
  // Xero for that patient) is folded under "Dealt with" (Brent, 3 Dec 2026:
  // "The portal shouldn't show old requests").
  const all = data.requests || []
  // A reply still to send keeps it on the list (Brent, 8 Dec 2026).
  const dealtWith = r => ((r.auto?.status === 'sent' && (r.auto.complete || r.auto.filed)) || r.auto?.status === 'already') && !(r.auto.reply && r.auto.reply.status !== 'sent')
  const list = all.filter(r => !dealtWith(r))
  const done = all.filter(dealtWith)
  const row = { fontSize: 12, color: '#5a6478' }
  return (
    <div style={{ ...card, border: '1px solid rgba(24,154,133,0.35)' }}>
      {/* The title wraps; Close keeps its size (Brent, 9 Dec 2026: "squashed the close button"). */}
      <div data-quote-requests-head style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700, color: NAVY, lineHeight: 1.3 }}>Quote requests from CNS — waiting ({list.length})</div>
        <button style={{ ...btn(false), flexShrink: 0, whiteSpace: 'nowrap', padding: '6px 14px' }} onClick={onClose}>Close</button>
      </div>
      {(data.errors || []).map(e => <div key={e.mailbox} style={{ fontSize: 12, color: '#b42318' }}>{e.mailbox}: {e.error}</div>)}
      {!list.length && <div style={row}>Nothing waiting in bookings@ or brenton@.</div>}
      {[...list, ...(done.length ? [{ fold: true }] : [])].map(r => r.fold ? (
        <details key="done" data-quote-done style={{ borderTop: '1px solid rgba(26,43,74,0.08)', paddingTop: 6, marginTop: 6 }}>
          <summary style={{ ...row, cursor: 'pointer' }}>Dealt with in the last 60 days ({done.length})</summary>
          {done.map(d => (
            <div key={d.id} style={{ ...row, marginTop: 4 }}>
              {when(d.receivedAt)} · {d.subject || '(no subject)'} — {d.auto.status === 'already' ? d.auto.reason : `${d.auto.quoteNumber || 'Quote'} sent${d.auto.amended ? ' (amended)' : ''}${d.auto.filed ? ', filed in Dropbox' : ''}`}
              {/* Amend a sent quote and send it again (Brent, 9 Dec 2026). */}
              {api && d.auto.status === 'sent' && d.auto.quoteId && preparing !== d.id && (
                <button type="button" data-quote-amend style={{ ...btn(false), marginLeft: 6, padding: '2px 10px' }} onClick={() => setPreparing(d.id)}>Amend and resend</button>
              )}
              {api && d.auto.status === 'sent' && d.auto.quoteId && preparing !== d.id && (
                <button type="button" data-quote-refile disabled={Boolean(refile[d.id]?.busy)} style={{ ...btn(false), marginLeft: 6, padding: '2px 10px' }} onClick={() => refileQuote(d.id)}>
                  {refile[d.id]?.busy ? 'Saving…' : "Save Xero's copy to Dropbox"}
                </button>
              )}
              {refile[d.id]?.done && <span data-quote-refiled style={{ marginLeft: 6, color: '#127a3a' }}>✓ {refile[d.id].done}</span>}
              {refile[d.id]?.error && <span style={{ marginLeft: 6, color: '#b42318' }}>{refile[d.id].error}</span>}
              {api && preparing === d.id && (
                <PrepareQuote api={api} request={d} record={d.auto} amend onCancel={() => setPreparing('')} onDone={async () => { setPreparing(''); await onChanged() }} />
              )}
            </div>
          ))}
        </details>
      ) : (
        <div key={r.id} style={{ borderTop: '1px solid rgba(26,43,74,0.08)', paddingTop: 6, marginTop: 6 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: NAVY }}>{when(r.receivedAt)} · {r.subject || '(no subject)'}</div>
          <div style={row}>{r.from} · in {r.mailboxes.join(' and ')}</div>
          <div style={row}>{[r.levels && `Levels ${r.levels}`, r.mbs.length && `MBS ${r.mbs.join(', ')}`, r.uninsured && 'uninsured'].filter(Boolean).join(' · ') || 'No levels or MBS items read'}</div>
          <div style={{ fontSize: 12, fontWeight: 600, color: r.auto?.status === 'held' ? '#b54708' : ACCENT, marginTop: 2 }}>
            {!r.auto ? 'Not drafted yet'
              : r.auto.status === 'held' ? `Held: ${r.auto.reason}`
                : r.auto.status === 'drafted' ? `Draft ${r.auto.quoteNumber} in Xero (${r.auto.template}) — check it, then send it to the requester below`
                  : r.auto.status === 'already' ? `${r.auto.reason} — nothing new drafted`
                  : r.auto.status === 'sent' ? `Sent · ${r.auto.filed ? 'filed in Dropbox' : 'not filed'} · told: ${(r.auto.notified || []).join(', ') || 'no distributor found on the quote'}`
                    : r.auto.reason || r.auto.status}
          </div>
          {r.auto?.status === 'drafted' && r.auto.priceList && <div style={row}>Prices from {r.auto.priceList}</div>}
          {r.auto?.status === 'drafted' && shownFlags(r.auto.flags).map((f, i) => (
            <div key={i} style={{ fontSize: 12, color: '#b54708' }}>Check: {[f.code, f.description].filter(Boolean).join(' ')}{f.price != null ? ` at $${Number(f.price).toFixed(2)}` : ''} — {f.reason}</div>
          ))}
          {r.auto?.status === 'held' && r.auto.at && <div style={row} data-quote-checked>Checked {new Date(r.auto.at).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{r.auto.booking ? (r.auto.booking === 'none' ? ' · no booking found on the calendar' : ' · read with the booking') : ''}</div>}
          {r.auto?.status === 'held' && onRetry && <button data-quote-retry style={{ ...btn(false), marginTop: 4, padding: '4px 10px' }} disabled={Boolean(trying && !trying.error)} onClick={() => retry(r.id)}>{trying?.id === r.id && !trying.error ? 'Reading it again — up to a minute…' : 'Try again'}</button>}
          {trying?.id === r.id && trying.error && <div style={{ fontSize: 12, color: '#b42318', marginTop: 4 }}>Try again did not finish: {trying.error}</div>}
          {/* Prepare it by hand — quantities, an instruction, the reply (Brent, 8 Dec 2026). */}
          {api && preparing !== r.id && (!r.auto || r.auto.status === 'held' || (r.auto.status === 'drafted' && r.auto.quoteId)) && (
            <button type="button" data-quote-prepare style={{ ...btn(!r.auto || r.auto.status === 'held'), marginTop: 4, marginLeft: r.auto?.status === 'held' ? 6 : 0, padding: '4px 10px' }} onClick={() => setPreparing(r.id)}>
              {r.auto?.quoteId ? `Redo ${r.auto.quoteNumber}` : 'Prepare the quote'}
            </button>
          )}
          {/* Also here: an amend begun in the portal puts the request back on
              this list, and Xero's copy may already be the one wanted. */}
          {api && r.auto?.quoteId && preparing !== r.id && (
            <button type="button" data-quote-refile disabled={Boolean(refile[r.id]?.busy)} style={{ ...btn(false), marginTop: 4, marginLeft: 6, padding: '4px 10px' }} onClick={() => refileQuote(r.id)}>
              {refile[r.id]?.busy ? 'Saving…' : "Save Xero's copy to Dropbox"}
            </button>
          )}
          {refile[r.id]?.done && <span data-quote-refiled style={{ marginLeft: 6, fontSize: 12, color: '#127a3a' }}>✓ {refile[r.id].done}</span>}
          {refile[r.id]?.error && <span style={{ marginLeft: 6, fontSize: 12, color: '#b42318' }}>{refile[r.id].error}</span>}
          {api && preparing === r.id && (
            <PrepareQuote api={api} request={r} record={r.auto} onCancel={() => setPreparing('')} onDone={async () => { setPreparing(''); await onChanged() }} />
          )}
          {api && r.auto?.quoteId && preparing !== r.id && <QuoteReply key={`${r.id}-${r.auto.reply?.text || ''}`} api={api} request={r} record={r.auto} onDone={onChanged} />}
        </div>
      ))}
    </div>
  )
}

// Read-only: the quotes kept in Xero as templates, line by line.
function QuoteTemplates({ data, onClose }) {
  if (data.error) return <div style={{ ...card, color: '#b42318', fontSize: 13 }}>Could not read the templates: {data.error}</div>
  const list = data.templates || []
  return (
    <div style={{ ...card, border: '1px solid rgba(24,154,133,0.35)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>Quote templates in Xero ({list.length})</div>
        <button style={{ ...btn(false), marginLeft: 'auto', padding: '4px 10px' }} onClick={onClose}>Close</button>
      </div>
      {!list.length && <div style={{ fontSize: 13, color: '#5a6478' }}>No quotes found for a contact named "DRAFT QUOTE TEMPLATE".</div>}
      {list.map(q => (
        <div key={q.id} style={{ borderTop: '1px solid rgba(26,43,74,0.08)', paddingTop: 8, marginTop: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>{q.title || q.reference || q.number} <span style={{ fontWeight: 400, color: '#5a6478', fontSize: 12 }}>{q.number} · {String(q.status).toLowerCase()} · {money(q.total)}</span></div>
          {q.summary && <div style={{ fontSize: 12, color: '#5a6478', whiteSpace: 'pre-wrap' }}>{q.summary}</div>}
          {q.lines.map((l, i) => (
            <div key={i} style={{ fontSize: 13, color: '#1f2a3d' }}>
              {l.quantity} × {l.code ? `${l.code} ` : ''}{l.description} · {money(l.unitPrice)}{l.discount ? ` · ${l.discount}% off` : ''}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// Read-only: what Calvary has sent accounts@ and where each is filed.
function AccountsAudit({ audit, onClose }) {
  if (audit.error) return <div style={{ ...card, color: '#b42318', fontSize: 13 }}>Could not read accounts@: {audit.error}</div>
  const row = { fontSize: 13, color: '#5a6478', margin: '2px 0' }
  return (
    <div style={{ ...card, border: '1px solid rgba(24,154,133,0.35)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>accounts@ — last {audit.days} days from Calvary</div>
        <button style={{ ...btn(false), marginLeft: 'auto', padding: '4px 10px' }} onClick={onClose}>Close</button>
      </div>
      <div style={row}>
        {Object.entries(audit.counts || {}).map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(' · ') || 'Nothing from Calvary.'}
      </div>
      <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginTop: 10 }}>How it is filed now</div>
      {Object.entries(audit.filing || {}).map(([kind, by]) => (
        <div key={kind} style={row}><b>{kind}:</b> {Object.entries(by).map(([l, n]) => `${l} (${n})`).join(', ')}</div>
      ))}
      <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginTop: 10 }}>Remittances ({audit.remittances.length})</div>
      {!audit.remittances.length && <div style={row}>None found — Calvary may not be emailing remittances to accounts@.</div>}
      {audit.remittances.map(r => (
        <div key={r.id} style={{ ...row, borderTop: '1px solid rgba(26,43,74,0.08)', paddingTop: 6, marginTop: 6 }}>
          <div style={{ color: NAVY, fontWeight: 600 }}>{when(r.receivedAt)} · {r.subject || '(no subject)'}</div>
          <div>{r.files.length ? r.files.join(', ') : 'no attachment'} · filed under: {r.filedUnder.join(', ') || 'not filed'}{r.inbox ? ' · still in inbox' : ''}</div>
          <div>{r.invoices.length ? `Our invoices named: ${r.invoices.join(', ')}` : 'No invoice numbers in the email text (may be in the attachment)'}</div>
        </div>
      ))}
      {audit.others?.length > 0 && <>
        <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginTop: 10 }}>Other Calvary mail ({audit.others.length})</div>
        {audit.others.map(o => <div key={o.id} style={row}>{when(o.receivedAt)} · {o.subject} · {o.filedUnder.join(', ') || 'not filed'}</div>)}
      </>}
      <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginTop: 10 }}>All folders in accounts@</div>
      <div style={row}>{audit.labels.join(' · ') || 'No folders.'}</div>
    </div>
  )
}

const blankLine = () => ({ code: '', description: '', quantity: 1, unitPrice: '', discount: '' })

export function Editor({ api, draft, onClose }) {
  const isInvoice = draft.kind === 'invoice'
  // Instruments: the maker's price is typed as the cost and the quote is
  // cost + the margin, plus freight (Brent, 9 Dec 2026).
  const isInstr = draft.kind === 'instruments'
  const [markup, setMarkup] = useState(DEFAULT_MARKUP)
  const [freight, setFreight] = useState(DEFAULT_FREIGHT)
  const [freightText, setFreightText] = useState(FREIGHT_TEXT)
  const [attention, setAttention] = useState('')
  const order = draft.order || {}
  // An invoice from a PO is for Calvary; a new one (commissions, fees) can be for anyone.
  const [search, setSearch] = useState(isInvoice && !draft.blank ? 'Calvary' : '')
  const [dueDate, setDueDate] = useState('')
  const [accountCode, setAccountCode] = useState('200')
  const [contacts, setContacts] = useState([])
  const [items, setItems] = useState([])
  const [contactId, setContactId] = useState('')
  const [reference, setReference] = useState(order.poNumber || '')
  const [date, setDate] = useState(order.date || todayStr())
  const [title, setTitle] = useState(isInstr ? 'Instrument quote' : '')
  const [summary, setSummary] = useState('')
  const [paste, setPaste] = useState('')
  const [pasting, setPasting] = useState(false)
  const [expiryDate, setExpiryDate] = useState('')
  const [lines, setLines] = useState(order.lines?.length ? order.lines.map(l => ({ ...l, unitPrice: l.unitPrice || '' })) : [blankLine()])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [permission, setPermission] = useState(false)
  const [made, setMade] = useState(null)

  const lookup = useCallback(async (q) => {
    try {
      const data = await api('sales-lookup', { query: `&q=${encodeURIComponent(q)}` })
      setContacts(data.contacts || []); setItems(data.items || [])
      setContactId(id => id || (data.contacts?.length === 1 ? data.contacts[0].id : id))
      setPermission(false)
    } catch (err) {
      if (err.code === 'permission') setPermission(true)
      else setError(err.message)
    }
  }, [api])

  useEffect(() => { lookup(search) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const itemFor = code => items.find(i => String(i.code).toUpperCase() === String(code || '').toUpperCase())
  const setLine = (n, patch) => setLines(ls => ls.map((l, i) => i === n ? { ...l, ...patch } : l))
  const quoted = isInstr ? instrumentLines(lines, { markup, freight, freightText }) : lines
  const total = quoted.reduce((s, l) => s + lineAmount(l), 0)
  const instr = isInstr ? instrumentTotals(lines, markup) : null
  function addPasted() {
    const got = parsePastedLines(paste)
    if (!got.length) { setError('No lines found — copy the rows (code, description, quantity, price, discount) from the spreadsheet and paste them here.'); return }
    setError('')
    setLines(ls => [...ls.filter(l => l.code || l.description || l.unitPrice !== ''), ...got])
    setPaste('')
  }

  async function submit() {
    setBusy(true); setError('')
    try {
      const body = { contactId, reference, date, ...(isInvoice ? { dueDate: dueDate || undefined, accountCode } : {}), lines: quoted.map(l => ({ ...l, unitPrice: l.unitPrice === '' ? NaN : Number(l.unitPrice), discount: Number(l.discount) || 0 })) }
      if (isInvoice) {
        const { invoice } = await api('invoice-create', { body })
        setMade({ ...invoice, what: 'invoice' })
      } else {
        const said = isInstr && attention.trim() ? [`Attention: ${attention.trim()}`, summary].filter(s => s.trim()).join('\n') : summary
        const { quote } = await api('quote-create', { body: { ...body, title, summary: said, expiryDate } })
        setMade({ ...quote, what: 'quote' })
      }
    } catch (err) {
      if (err.code === 'permission') setPermission(true)
      setError(err.message)
    }
    setBusy(false)
  }

  if (made) {
    return (
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginBottom: 6 }}>Draft {made.what} made in Xero</div>
        <div style={{ fontSize: 14, color: '#5a6478', marginBottom: 12 }}>
          {made.number ? `${made.number} · ` : ''}{money(made.total)} incl. GST · waiting in Xero as a draft for checking and approval.
        </div>
        <button style={btn(true)} onClick={() => onClose(true)}>Done</button>
      </div>
    )
  }

  const label = { fontSize: 12, fontWeight: 600, color: '#5a6478', marginBottom: 4, display: 'block' }
  const cell = { minWidth: 0 }
  const hint = { fontSize: 11.5, color: '#8a94a6', marginTop: 3 }
  // An iPhone draws a date box grey, centred and wider than its column.
  const dateInput = { ...input, WebkitAppearance: 'none', appearance: 'none', display: 'block', minWidth: 0, minHeight: 40, textAlign: 'left', backgroundColor: 'white', color: NAVY }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <button style={btn(false)} onClick={() => onClose(false)}>← Back</button>
        <div style={{ fontSize: 16, fontWeight: 700, color: NAVY }}>{isInvoice ? (draft.blank ? 'New invoice' : `Invoice for ${order.poNumber || 'this order'}`) : isInstr ? 'Quote instruments' : 'New quote'}</div>
      </div>

      {permission && <AllowInvoices user={user} />}

      {isInvoice && !draft.blank && (
        <div style={{ ...card, fontSize: 13, color: '#5a6478' }}>
          Read from the order by Claude — check every line against the PDF before making the draft.
          {order.requestedBy && <div>Requested by: {order.requestedBy}</div>}
          {order.deliverTo && <div>Deliver to: {order.deliverTo}</div>}
          {order.reference && <div>The order asks to quote: <b>{order.reference}</b></div>}
          {order.totalExGst > 0 && <div>Order total (ex GST): {money(order.totalExGst)}</div>}
          {order.notes && <div>Notes: {order.notes}</div>}
        </div>
      )}

      <div style={card}>
        <label style={label}>Customer</label>
        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          <input style={input} value={search} placeholder="Search Xero contacts" onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') lookup(search) }} />
          <button style={btn(false)} onClick={() => lookup(search)}>Search</button>
        </div>
        <select style={input} value={contactId} onChange={e => setContactId(e.target.value)}>
          <option value="">{contacts.length ? 'Choose the customer…' : 'No matching contacts'}</option>
          {contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>

        {/* Two even columns that never spill (Brent, 21 Nov 2026: "looks a bit
            clunky"): an iPhone's date box has a width of its own, so every
            cell is minWidth 0 and the date fields are drawn like the rest. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px 10px', marginTop: 12 }}>
          <div style={cell}><label style={label}>{isInvoice && !draft.blank ? 'PO number' : 'Reference'}</label>
            <input style={input} value={reference} onChange={e => setReference(e.target.value)} /></div>
          <div style={cell}><label style={label}>Date</label>
            <input style={{ ...dateInput, fontSize: 16 }} type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
          {isInvoice && <>
            <div style={cell}><label style={label}>Due</label>
              <input style={{ ...dateInput, fontSize: 16 }} type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
              {!dueDate && <div style={hint}>Blank: the customer’s usual terms</div>}</div>
            <div style={cell}><label style={label}>Account code</label>
              <input style={input} inputMode="numeric" value={accountCode} onChange={e => setAccountCode(e.target.value)} />
              <div style={hint}>For lines that aren’t Xero items</div></div>
          </>}
          {!isInvoice && <>
            <div style={cell}><label style={label}>Expires</label>
              <input style={{ ...dateInput, fontSize: 16 }} type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></div>
            <div style={cell}><label style={label}>Title</label>
              <input style={input} value={title} onChange={e => setTitle(e.target.value)} /></div>
          </>}
        </div>
        {isInstr && <div style={{ marginTop: 10 }}>
          <label style={label}>Attention</label>
          <input style={input} data-quote-attention value={attention} placeholder="Who the quote is for, e.g. the NUM" onChange={e => setAttention(e.target.value)} />
        </div>}
        {!isInvoice && <div style={{ marginTop: 10 }}>
          <label style={label}>Summary (shown at the top of the quote)</label>
          <textarea style={{ ...input, minHeight: 80 }} value={summary} placeholder={isInstr ? 'Made in Australia by MAC Surgical.\nLead time: …' : 'Surgeon: …\nPatient: …\nProcedure: …\nKit/System: …'} onChange={e => setSummary(e.target.value)} />
        </div>}
      </div>

      {isInstr && (
        <div style={card} data-instrument-pricing>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <div style={cell}><label style={label}>Margin on cost %</label>
              <input style={input} data-quote-markup type="number" inputMode="decimal" min="0" step="1" value={markup} onChange={e => setMarkup(e.target.value)} /></div>
            <div style={cell}><label style={label}>Freight ex GST</label>
              <input style={input} data-quote-freight type="number" inputMode="decimal" min="0" step="0.01" value={freight} onChange={e => setFreight(e.target.value)} />
              <div style={hint}>0 for none</div></div>
          </div>
          {Number(freight) > 0 && <div style={{ marginTop: 8 }}><label style={label}>Freight line</label>
            <input style={input} value={freightText} onChange={e => setFreightText(e.target.value)} /></div>}
          <div style={{ ...hint, fontSize: 12.5, marginTop: 10 }} data-instrument-made>
            Cost {money(instr.cost)} · quoted {money(instr.sell)} · we make {money(instr.made)}. The cost stays here — only the quoted prices go to Xero.
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '14px 2px 6px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY, flex: 1 }}>Lines</div>
        <button type="button" data-paste-toggle onClick={() => setPasting(p => !p)}
          style={{ border: 'none', background: 'none', color: ACCENT, fontWeight: 600, fontSize: 13, cursor: 'pointer', padding: 0 }}>
          {pasting ? 'Close paste' : 'Paste from a spreadsheet'}
        </button>
      </div>
      {pasting && (
        <div style={card}>
          <textarea style={{ ...input, minHeight: 70 }} value={paste} placeholder="Copy the rows (code, description, quantity, price, discount) and paste them here"
            onChange={e => setPaste(e.target.value)} />
          <button style={{ ...btn(false), marginTop: 8 }} disabled={!paste.trim()} onClick={() => { addPasted(); setPasting(false) }}>Add these lines</button>
        </div>
      )}

      <datalist id="xero-items">
        {items.map(i => <option key={i.code} value={i.code}>{i.name}</option>)}
      </datalist>

      {lines.map((l, n) => {
        const item = itemFor(l.code)
        const xeroPrice = item && Number.isFinite(item.price) ? item.price : null
        return (
          <div key={n} style={card} data-invoice-line>
            {/* Code and remove on one row, the description under it, then
                quantity, price and discount in three even columns — the code
                was cut to a few characters when it shared a row with all four. */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ ...cell, flex: 1 }}><label style={label}>Code</label>
                <input style={input} list="xero-items" value={l.code} placeholder="Xero item code" onChange={e => {
                  const code = e.target.value
                  const it = itemFor(code)
                  setLine(n, { code, ...(it && !l.description ? { description: it.description || it.name } : {}), ...(it && l.unitPrice === '' && Number.isFinite(it.price) ? { unitPrice: it.price } : {}) })
                }} /></div>
              <button style={{ ...btn(false), width: 40, height: 40, padding: 0, flexShrink: 0 }} aria-label="Remove line" onClick={() => setLines(ls => ls.filter((_, i) => i !== n))}>✕</button>
            </div>
            <div style={{ marginTop: 8 }}><label style={label}>Description</label>
              <textarea rows={1} style={{ ...input, resize: 'none', minHeight: 40, lineHeight: 1.35 }} value={l.description}
                ref={el => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` } }}
                onChange={e => setLine(n, { description: e.target.value })} /></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 8 }}>
              <div style={cell}><label style={label}>Qty</label>
                <input style={input} type="number" inputMode="decimal" min="0" step="1" value={l.quantity} onChange={e => setLine(n, { quantity: e.target.value })} /></div>
              {isInstr ? <>
                <div style={cell}><label style={label}>Cost ex GST</label>
                  <input style={input} data-line-cost type="number" inputMode="decimal" min="0" step="0.01" value={l.cost ?? ''} placeholder="Maker's price" onChange={e => setLine(n, { cost: e.target.value })} /></div>
                <div style={cell}><label style={label}>Quoted each</label>
                  <div style={{ ...input, background: '#f4f6f9', display: 'flex', alignItems: 'center' }} data-line-sell>{sellPrice(l.cost, markup) === '' ? '—' : money(sellPrice(l.cost, markup))}</div></div>
              </> : <>
              <div style={cell}><label style={label}>Unit ex GST</label>
                <input style={input} type="number" inputMode="decimal" min="0" step="0.01" value={l.unitPrice} onChange={e => setLine(n, { unitPrice: e.target.value })} /></div>
              <div style={cell}><label style={label}>Discount %</label>
                <input style={input} type="number" inputMode="decimal" min="0" max="100" step="1" value={l.discount ?? ''} placeholder="0" onChange={e => setLine(n, { discount: e.target.value })} /></div>
              </>}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginTop: 8 }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: item ? ACCENT : '#b54708' }}>
                {!l.code ? 'No code — goes on as a description only.'
                  : item ? `Xero item: ${item.name}${xeroPrice != null ? ` · ${money(xeroPrice)}` : ''}`
                    : 'Not a Xero item — the code goes into the description.'}
                {xeroPrice != null && l.unitPrice !== '' && Math.abs(Number(l.unitPrice) - xeroPrice) > 0.005 && (
                  <> · <button style={{ border: 'none', background: 'none', color: ACCENT, textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: 12 }}
                    onClick={() => setLine(n, { unitPrice: xeroPrice })}>use Xero's {money(xeroPrice)}</button></>
                )}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, whiteSpace: 'nowrap' }} data-line-amount>{money(lineAmount(isInstr ? { ...l, unitPrice: sellPrice(l.cost, markup), discount: 0 } : l))}</div>
            </div>
          </div>
        )
      })}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button style={btn(false)} onClick={() => setLines(ls => [...ls, blankLine()])}>+ Add a line</button>
        <div style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 700, color: NAVY }} data-quote-total>{money(total)} ex GST{isInstr && Number(freight) > 0 ? ' incl. freight' : ''}</div>
      </div>

      {error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{error}</div>}

      <button style={{ ...btn(true), width: '100%', padding: '11px 14px', fontSize: 14, opacity: busy || !contactId ? 0.6 : 1 }}
        disabled={busy || !contactId} onClick={submit}>
        {busy ? 'Making the draft in Xero…' : isInvoice ? 'Create draft invoice in Xero' : 'Create draft quote in Xero'}
      </button>
    </div>
  )
}

// ─── Checking a distributor's sales report (Brent, 9 Nov 2026) ───────────────
// "You need to be able to cross check with the portal." The monthly report a
// distributor works our commission out from (Signus: one line per item, by
// invoice) is uploaded here; the server finds the case behind each invoice in
// the portal's usage records, then the bookings calendar, and hands the same
// spreadsheet back with Surgery Date, Found in and Check added — plus a sheet
// of the distributor's cases in those weeks that no invoice covers. Nothing
// is saved: the report goes up with the request and comes back with it.
const dmy = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('That file could not be read'))
    r.readAsDataURL(file)
  })
}

export function SalesReportCheck({ user, onClose }) {
  const [state, setState] = useState(null) // { running } | result | { error }
  const [name, setName] = useState('')
  const [showAll, setShowAll] = useState(false)

  async function check(file) {
    if (!file) return
    setName(file.name); setState({ running: true }); setShowAll(false)
    try {
      const res = await fetch('/api/usage/agent?action=sales-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(user?.token ? { Authorization: `Bearer ${user.token}` } : {}) },
        body: JSON.stringify({ file: await fileToBase64(file) })
      })
      const data = await res.json().catch(() => ({ error: `The server answered ${res.status}` }))
      if (!res.ok || data.error) throw new Error(data.error || `The server answered ${res.status}`)
      setState(data)
    } catch (err) { setState({ error: err.message }) }
  }

  function download() {
    const bytes = Uint8Array.from(atob(state.file), c => c.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${name.replace(/\.xlsx$/i, '') || 'Sales report'} - checked.xlsx`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const r = state && !state.running && !state.error ? state : null
  const flagged = r ? r.invoices.filter(i => i.checks.length) : []
  const shown = r ? (showAll ? r.invoices : flagged) : []

  return (
    <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <button style={{ ...btn(false), marginBottom: 10 }} onClick={onClose}>← Invoices</button>
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY, marginBottom: 4 }}>Check a sales report</div>
        <div style={{ fontSize: 13, color: '#5a6478', marginBottom: 10 }}>
          Upload a distributor's monthly sales report (.xlsx). Every invoice is matched to its case in the portal — or the
          bookings calendar if there is no usage — and you get the same spreadsheet back with the surgery date and anything
          worth checking on every line. Nothing is saved or sent.
        </div>
        <label style={{ ...btn(true), display: 'inline-block' }}>
          {state?.running ? 'Checking…' : r ? 'Check another report' : 'Choose the report'}
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-sales-file
            style={{ display: 'none', fontSize: 16 }} disabled={state?.running} onChange={e => { check(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {state?.error && <div style={{ fontSize: 13, color: '#c0392b', marginTop: 8 }}>{state.error}</div>}
      </div>

      {r && (
        <>
          <div style={card} data-sales-summary>
            <div style={{ fontSize: 14, fontWeight: 600, color: NAVY }}>
              {r.distributor || 'Sales report'} · {r.totals.invoices} invoices · {money(r.totals.sales)}
            </div>
            <div style={{ fontSize: 13, color: '#5a6478', marginTop: 4 }}>
              Surgery date found for {r.totals.dated} of {r.totals.invoices} invoices · {flagged.length} to check
              · {r.notBilled.length} portal case{r.notBilled.length === 1 ? '' : 's'} not on the report
            </div>
            <button style={{ ...btn(true), marginTop: 10 }} onClick={download}>Download the checked spreadsheet</button>
          </div>

          {r.notBilled.length > 0 && (
            <div style={{ ...card, background: '#fff8e6', border: '1px solid #f0d58a' }} data-not-billed>
              <div style={{ fontSize: 14, fontWeight: 600, color: NAVY, marginBottom: 6 }}>In the portal, not on this report</div>
              {r.notBilled.map((c, k) => (
                <div key={k} style={{ fontSize: 13, color: NAVY, marginBottom: 4 }}>
                  <b>{dmy(c.date)}</b> {c.patient} · {c.surgeon} · {c.hospital} — <span style={{ color: '#5a6478' }}>{c.note}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, margin: '4px 0 8px' }}>
            <button style={btn(!showAll)} onClick={() => setShowAll(false)}>To check ({flagged.length})</button>
            <button style={btn(showAll)} onClick={() => setShowAll(true)}>All invoices ({r.invoices.length})</button>
          </div>
          {shown.map(i => (
            <div key={i.invoice} style={card} data-sales-invoice={i.invoice}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>{i.invoice}</div>
                <div style={{ fontSize: 13, color: NAVY }}>{i.patient} · {i.surgeon} · {i.hospital || i.customer}</div>
                <div style={{ fontSize: 13, color: '#5a6478', marginLeft: 'auto' }}>{money(i.sales)}</div>
              </div>
              <div style={{ fontSize: 13, color: '#5a6478', marginTop: 3 }}>
                Invoiced {dmy(i.invoiceDate)} · Surgery {i.surgeryDate ? <b style={{ color: NAVY }}>{dmy(i.surgeryDate)}</b> : 'not found'}
                {i.source ? ` (${i.source.toLowerCase()})` : ''}
              </div>
              {i.checks.map((c, k) => <div key={k} style={{ fontSize: 13, color: '#8a5a00', marginTop: 3 }}>• {c}</div>)}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

// ─── Supplier quotes → purchase orders (Brent, 9 Nov 2026) ───────────────────
// "Build a module in the portal so I can just tap check for POs in email …
// read a quote and generate a PO." Check finds supplier emails in brenton@ and
// admin@ with a quote attached or a PO asked for; Read quote fills the lines;
// the person checks them and saves a DRAFT PO in Xero — or, when the email
// names one of ours (Cody: "updated PO-0147"), replaces that PO's lines.
// Nothing is approved or sent from here: send the PO from Xero.
export function SupplierPos({ api, onClose, onPermission }) {
  const [list, setList] = useState(null) // { running } | { requests, errors } | { error }
  const [open, setOpen] = useState(null) // the request being read / edited
  const [read, setRead] = useState(null) // { running } | reading | { error }
  const [form, setForm] = useState(null) // { contactId, lines, freight, reference }
  const [saving, setSaving] = useState('')
  const [done, setDone] = useState(null)
  const [showDone, setShowDone] = useState(false)

  const check = useCallback(async () => {
    setList({ running: true })
    try { setList(await api('supplier-quotes')) } catch (err) { setList({ error: err.message }) }
  }, [api])
  useEffect(() => { check() }, [check])

  async function readQuote(r) {
    setOpen(r); setRead({ running: true }); setDone(null); setForm(null)
    try {
      const data = await api('supplier-quote-read', { query: `&id=${encodeURIComponent(r.id)}&mailbox=${encodeURIComponent(r.mailbox)}` })
      setRead(data)
      setForm({
        contactId: data.existing?.contact?.id || data.contacts?.[0]?.id || '',
        lines: data.quote.lines.length ? data.quote.lines : [{ code: '', description: '', quantity: 1, unitPrice: '' }],
        freight: data.quote.freight || 0,
        reference: data.existing ? '' : (data.quote.lines[0]?.description || '').slice(0, 60)
      })
    } catch (err) {
      if (err.code === 'permission') onPermission()
      setRead({ error: err.message })
    }
  }

  async function save(update) {
    setSaving(update ? 'update' : 'new')
    try {
      const result = await api('supplier-po-save', { body: {
        messageId: open.id, contactId: form.contactId, update: update || null,
        lines: form.lines, freight: Number(form.freight) || 0,
        reference: form.reference, quoteNumber: read.quote.quoteNumber
      } })
      setDone(result)
      check()
    } catch (err) {
      if (err.code === 'permission') onPermission()
      setRead(r => ({ ...r, saveError: err.message }))
    }
    setSaving('')
  }

  async function dismiss(r) {
    try { await api('supplier-quote-dismiss', { body: { messageId: r.id } }); check() } catch (err) { setList(l => ({ ...l, error: err.message })) }
  }

  const muted = { fontSize: 13, color: '#5a6478' }
  const setLine = (i, key, value) => setForm(f => ({ ...f, lines: f.lines.map((l, n) => (n === i ? { ...l, [key]: value } : l)) }))
  const subTotal = form ? form.lines.reduce((t, l) => t + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0) + (Number(form.freight) || 0) : 0

  if (open) {
    const existing = read?.existing
    const canUpdate = existing && !['BILLED', 'DELETED'].includes(existing.status)
    return (
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }} data-supplier-po>
        <button style={{ ...btn(false), marginBottom: 10 }} onClick={() => { setOpen(null); setRead(null); setDone(null) }}>← Supplier quotes</button>
        <div style={card}>
          <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>{open.subject}</div>
          <div style={muted}>{open.from} · {when(open.receivedAt)}{open.files?.length ? ` · ${open.files.join(', ')}` : ''}</div>
        </div>
        {read?.running && <div style={muted}>Reading the quote and looking in Xero…</div>}
        {read?.error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{read.error}</div>}
        {done && (
          <div style={{ ...card, background: '#e6f4f1', border: '1px solid #bfe3db', fontSize: 14, color: NAVY }} data-po-done>
            <b>{done.po.number}</b> {done.record.status === 'updated' ? 'updated' : 'drafted'} in Xero — {money(done.po.total)} inc GST.
            <div style={{ ...muted, marginTop: 4 }}>Check it and send it to the supplier from Xero.</div>
            {done.po.id && <a href={`https://go.xero.com/Accounts/Payable/PurchaseOrders/View/${done.po.id}`} target="_blank" rel="noreferrer" style={{ ...btn(true), display: 'inline-block', marginTop: 8, textDecoration: 'none' }}>Open in Xero</a>}
          </div>
        )}
        {read && !read.running && !read.error && form && !done && (
          <>
            <div style={card}>
              <div style={{ fontSize: 13, color: NAVY }}>
                <b>{read.quote.supplier || 'Supplier'}</b>{read.quote.quoteNumber ? ` · quote ${read.quote.quoteNumber}` : ''}{read.quote.quoteDate ? ` · ${when(read.quote.quoteDate)}` : ''}
              </div>
              {read.quote.checks.length > 0 && (
                <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: '#fff4e5', color: '#b54708', fontSize: 13 }} data-quote-checks>
                  <b>Check before ordering:</b>
                  {read.quote.checks.map((c, i) => <div key={i}>• {c}</div>)}
                </div>
              )}
              {existing && (
                <div style={{ marginTop: 8, fontSize: 13, color: NAVY }}>
                  The email asks about <b>{existing.number}</b> ({String(existing.status).toLowerCase()}, {existing.contact.name}): now {money(existing.total)} inc GST
                  {existing.lines.map((l, i) => <div key={i} style={muted}>{l.quantity} × {l.description} @ {money(l.unitPrice)}</div>)}
                </div>
              )}
              {read.quote.poNumber && !existing && <div style={{ ...muted, marginTop: 8 }}>The email mentions {read.quote.poNumber}, but Xero has no PO with that number.</div>}
            </div>

            <div style={card}>
              <label style={{ ...muted, display: 'block', marginBottom: 4 }}>Supplier in Xero</label>
              <select style={input} value={form.contactId} onChange={e => setForm(f => ({ ...f, contactId: e.target.value }))} disabled={Boolean(canUpdate)}>
                <option value="">{read.contacts.length ? 'Choose…' : 'No match found in Xero — add the supplier in Xero first'}</option>
                {read.contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {!canUpdate && (
                <>
                  <label style={{ ...muted, display: 'block', margin: '8px 0 4px' }}>Reference</label>
                  <input style={input} value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} />
                </>
              )}
            </div>

            <div style={card}>
              <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginBottom: 6 }}>Lines (ex GST)</div>
              {form.lines.map((l, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 4, marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid rgba(26,43,74,0.08)' }} data-po-line>
                  <input style={input} placeholder="Code" value={l.code} onChange={e => setLine(i, 'code', e.target.value)} />
                  <input style={input} placeholder="Description" value={l.description} onChange={e => setLine(i, 'description', e.target.value)} />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'center' }}>
                    <input style={input} inputMode="numeric" aria-label="Quantity" value={l.quantity ?? ''} onChange={e => setLine(i, 'quantity', e.target.value)} />
                    <input style={input} inputMode="decimal" aria-label="Unit price" value={l.unitPrice ?? ''} onChange={e => setLine(i, 'unitPrice', e.target.value)} />
                    <button style={btn(false)} onClick={() => setForm(f => ({ ...f, lines: f.lines.filter((_, n) => n !== i) }))} aria-label="Remove line">✕</button>
                  </div>
                </div>
              ))}
              <button style={btn(false)} onClick={() => setForm(f => ({ ...f, lines: [...f.lines, { code: '', description: '', quantity: 1, unitPrice: '' }] }))}>Add a line</button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, alignItems: 'center', marginTop: 8 }}>
                <span style={muted}>Freight (ex GST)</span>
                <input style={input} inputMode="decimal" value={form.freight} onChange={e => setForm(f => ({ ...f, freight: e.target.value }))} />
              </div>
              <div style={{ marginTop: 8, fontSize: 14, color: NAVY }} data-po-total>
                {money(subTotal)} + GST {money(subTotal * 0.1)} = <b>{money(subTotal * 1.1)}</b>
                {read.quote.totalExGst != null && Math.abs(read.quote.totalExGst - subTotal) > 0.01 && (
                  <div style={{ fontSize: 13, color: '#b54708' }}>The quote's total is {money(read.quote.totalExGst)} ex GST — check the lines.</div>
                )}
              </div>
            </div>

            {read.saveError && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{read.saveError}</div>}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {canUpdate && <button style={btn(true)} disabled={Boolean(saving)} onClick={() => save(existing.number)}>{saving === 'update' ? 'Updating…' : `Update ${existing.number} in Xero`}</button>}
              <button style={btn(!canUpdate)} disabled={Boolean(saving) || !form.contactId} onClick={() => save(null)}>{saving === 'new' ? 'Drafting…' : 'Draft a new PO in Xero'}</button>
            </div>
            <div style={{ ...muted, marginTop: 8 }}>A new PO is saved as a <b>draft</b>. Updating keeps the PO's status and number. Nothing is sent to the supplier — send it from Xero.</div>
          </>
        )}
      </div>
    )
  }

  const waiting = (list?.requests || []).filter(r => !r.done)
  const handled = (list?.requests || []).filter(r => r.done)
  const row = r => (
    <div key={r.id} style={card} data-supplier-quote>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>{r.subject || '(no subject)'}</div>
        {r.poNumber && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: '#eef3fb', color: NAVY }}>{r.poNumber}</span>}
        {r.done && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: '#e6f4f1', color: ACCENT }}>{r.done.status === 'dismissed' ? 'Not a PO request' : `${r.done.po} ${r.done.status}`}</span>}
      </div>
      <div style={muted}>{r.from} · {when(r.receivedAt)} · {r.mailbox.split('@')[0]}@</div>
      {r.files?.length > 0 && <div style={{ fontSize: 12, color: '#8a93a6' }}>{r.files.join(', ')}</div>}
      <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        <button style={btn(!r.done)} onClick={() => readQuote(r)}>Read quote</button>
        {!r.done && <button style={btn(false)} onClick={() => dismiss(r)}>Not a PO request</button>}
      </div>
    </div>
  )
  return (
    <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        <button style={btn(false)} onClick={onClose}>← Invoices</button>
        <button style={btn(true)} onClick={check} disabled={list?.running}>{list?.running ? 'Checking email…' : 'Check email for supplier quotes'}</button>
      </div>
      <div style={{ ...muted, marginBottom: 10 }}>Supplier emails in brenton@ and admin@ with a quote attached or a PO asked for. Read one to turn it into a purchase order in Xero.</div>
      {list?.error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{list.error}</div>}
      {list?.errors?.map(e => <div key={e.mailbox} style={{ ...card, color: '#b54708', fontSize: 13 }}>{e.mailbox} could not be read: {e.error}</div>)}
      {list && !list.running && !list.error && waiting.length === 0 && <div style={muted}>Nothing waiting.</div>}
      {waiting.map(row)}
      {handled.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <button style={{ ...btn(false), width: '100%', textAlign: 'left' }} onClick={() => setShowDone(v => !v)}>{showDone ? '▾' : '▸'} Done ({handled.length})</button>
          {showDone && <div style={{ marginTop: 8 }}>{handled.map(row)}</div>}
        </div>
      )}
    </div>
  )
}


// ─── Instrument quotes read from the email (Brent, 9 Dec 2026) ──────────────
// "I want the portal to read the email and build the quote." Ben's forwards
// with the maker's price are listed; Build reads one (hospital, who asked,
// items and the maker's price), prices it at the margin plus freight, and one
// tap drafts it in Xero. See api/_instrumentQuotes.js.
export function InstrumentQuotes({ api, onClose, onByHand }) {
  const muted = { fontSize: 13, color: '#5a6478' }
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null)
  const [read, setRead] = useState(null)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState(null)
  const [shown, setShown] = useState({})

  const load = useCallback(async () => {
    setList({ running: true })
    try { setList(await api('instr-quotes')) } catch (err) { setList({ error: err.message }) }
  }, [api])
  useEffect(() => { load() }, [load])

  async function build(e) {
    setOpen(e); setRead({ running: true }); setForm(null); setMade(null); setError('')
    try {
      const d = await api('instr-quote-read', { body: { id: e.id } })
      setRead(d)
      setForm({
        customer: d.reading.customer, contacts: d.contacts || [], contactId: d.contacts?.[0]?.id || '',
        attention: d.reading.attention, reference: d.reading.reference, summary: d.summary,
        supplier: d.reading.supplier, leadTime: d.reading.leadTime,
        items: d.reading.items.length ? d.reading.items : [{ code: '', description: '', quantity: 1, cost: '' }],
        markup: d.markup, freight: d.freight, freightText: d.freightText
      })
    } catch (err) { setRead({ error: err.message }) }
  }
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const setItem = (n, patch) => setForm(f => ({ ...f, items: f.items.map((i, k) => (k === n ? { ...i, ...patch } : i)) }))
  async function pickCustomer(customer) {
    set({ customer, contacts: [], contactId: '' })
    try {
      const { contacts } = await api('instr-quote-contacts', { body: { customer } })
      set({ contacts, contactId: contacts[0]?.id || '' })
    } catch (err) { setError(err.message) }
  }
  // Attention and the maker are kept in step with the summary's first lines.
  const summaryWith = f => [f.attention && `Attention: ${f.attention}`, ...String(f.summary || '').split('\n').filter(l => !/^Attention:/i.test(l))].filter(Boolean).join('\n')

  async function draft(again = false) {
    setBusy(true); setError('')
    try {
      const d = await api('instr-quote-draft', { body: {
        id: open.id, contactId: form.contactId, items: form.items, markup: Number(form.markup),
        freight: Number(form.freight) || 0, freightText: form.freightText, reference: form.reference,
        summary: summaryWith(form), again
      } })
      setMade(d.quote); load()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const row = { fontSize: 12, color: '#5a6478' }
  const label = { fontSize: 12, fontWeight: 600, color: '#5a6478', marginBottom: 4, display: 'block' }
  const quoted = form ? instrumentLines(form.items, { markup: form.markup, freight: form.freight, freightText: form.freightText }) : []
  const total = quoted.reduce((n, l) => n + lineAmount(l), 0)
  const totals = form ? instrumentTotals(form.items, form.markup) : null

  return (
    <div data-instrument-quotes>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <button style={btn(false)} onClick={open ? () => { setOpen(null); setRead(null); setForm(null) } : onClose}>← Back</button>
        <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, flex: 1, minWidth: 0 }}>Quote instruments</div>
      </div>

      {!open && <>
        <div style={{ ...muted, marginBottom: 10 }}>Every supplier email about a quote or a price in the last 45 days, sorted. Build reads one and prices it — {DEFAULT_MARKUP}% on cost plus freight.</div>
        {list?.running && <div style={muted}>Reading and sorting your supplier emails…</div>}
        {list?.error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{list.error}</div>}
        {list?.emails && !list.emails.length && <div style={card}>No supplier emails about a quote found.</div>}
        {list?.emails && Object.entries(list.kinds || { 'quote-needed': 'Needs a quote' }).map(([kind, title]) => {
          const here = list.emails.filter(e => (e.kind || 'quote-needed') === kind)
          if (!here.length) return null
          const folded = kind !== 'quote-needed' && !shown[kind]
          return (
            <div key={kind} data-instr-kind={kind} style={{ marginBottom: 10 }}>
              <button type="button" onClick={() => kind !== 'quote-needed' && setShown(s => ({ ...s, [kind]: !s[kind] }))}
                style={{ border: 'none', background: 'none', padding: '4px 0', fontSize: 13, fontWeight: 700, color: kind === 'quote-needed' ? NAVY : '#5a6478', cursor: kind === 'quote-needed' ? 'default' : 'pointer' }}>
                {title} · {here.length}{kind !== 'quote-needed' && (folded ? ' ›' : ' ⌄')}
              </button>
              {!folded && here.map(e => (
                <div key={e.id} style={card} data-instr-email>
                  <div style={{ fontSize: 13, fontWeight: 700, color: NAVY }}>{e.subject || '(no subject)'}</div>
                  <div style={row}>{e.from} · {e.receivedAt ? new Date(e.receivedAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short' }) : ''}</div>
                  {(e.forWhom || e.why) && <div style={row} data-instr-why>{e.forWhom ? `For ${e.forWhom}` : ''}{e.forWhom && e.why ? ' · ' : ''}{e.why}</div>}
                  {e.done && <div style={{ fontSize: 12, color: ACCENT, fontWeight: 600 }}>{e.done.quoteNumber} drafted in Xero</div>}
                  <button style={{ ...btn(!e.done && kind === 'quote-needed'), marginTop: 6, padding: '6px 12px' }} data-instr-build onClick={() => build(e)}>{e.done ? 'Build it again' : kind === 'quote-needed' ? 'Build the quote' : 'Build a quote anyway'}</button>
                </div>
              ))}
            </div>
          )
        })}
        <button type="button" onClick={onByHand} style={{ border: 'none', background: 'none', color: ACCENT, fontWeight: 600, fontSize: 13, cursor: 'pointer', padding: 0, marginTop: 4 }}>Or start one by hand</button>
      </>}

      {open && read?.running && <div style={card}>Reading the email — about half a minute…</div>}
      {open && read?.error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{read.error} <button style={{ ...btn(false), marginLeft: 6, padding: '4px 10px' }} onClick={() => build(open)}>Try again</button></div>}

      {made && (
        <div style={{ ...card, background: '#e6f4f1', border: '1px solid #bfe3db' }} data-instr-made>
          <div style={{ fontSize: 15, fontWeight: 700, color: NAVY }}>{made.number} drafted in Xero</div>
          <div style={{ fontSize: 13, color: '#5a6478' }}>{money(made.total)} incl. GST. Check it and send it from Xero.</div>
        </div>
      )}

      {form && !made && <>
        <div style={card}>
          <div style={{ fontSize: 12, color: '#5a6478', marginBottom: 8 }}>From: {read.email.subject}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <div style={{ minWidth: 0 }}><label style={label}>Customer</label>
              <select style={input} data-instr-customer value={read.customers.includes(form.customer) ? form.customer : ''} onChange={e => pickCustomer(e.target.value)}>
                <option value="">Choose…</option>
                {read.customers.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <input style={{ ...input, marginTop: 6 }} data-instr-customer-typed placeholder="or type a company"
                defaultValue="" onKeyDown={e => { if (e.key === 'Enter' && e.target.value.trim()) pickCustomer(e.target.value.trim()) }}
                onBlur={e => { if (e.target.value.trim() && e.target.value.trim() !== form.customer) pickCustomer(e.target.value.trim()) }} /></div>
            <div style={{ minWidth: 0 }}><label style={label}>Attention</label>
              <input style={input} data-instr-attention value={form.attention} onChange={e => set({ attention: e.target.value })} /></div>
          </div>
          {form.contacts.length > 1 && (
            <div style={{ marginTop: 8 }}><label style={label}>Xero contact</label>
              <select style={input} value={form.contactId} onChange={e => set({ contactId: e.target.value })}>
                {form.contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></div>
          )}
          {form.customer && !form.contacts.length && <div style={{ fontSize: 12, color: '#b42318', marginTop: 6 }}>{form.customer} was not found in Xero.</div>}
          {form.contacts.length === 1 && <div style={{ ...row, marginTop: 6 }}>Xero: {form.contacts[0].name} ✓</div>}
          <div style={{ marginTop: 8 }}><label style={label}>Reference</label>
            <input style={input} value={form.reference} onChange={e => set({ reference: e.target.value })} /></div>
          <div style={{ marginTop: 8 }}><label style={label}>Summary (top of the quote)</label>
            <textarea style={{ ...input, minHeight: 64 }} value={summaryWith(form)} onChange={e => set({ summary: e.target.value })} /></div>
        </div>

        {read.reading.checks.length > 0 && (
          <div style={{ ...card, background: '#fff8eb', border: '1px solid #f3d9a4', fontSize: 13, color: '#7a4b00' }} data-instr-checks>
            <b>Check before sending:</b>
            {read.reading.checks.map((c, i) => <div key={i}>• {c}</div>)}
          </div>
        )}

        {form.items.map((it, n) => (
          <div key={n} style={card} data-instr-item>
            <div style={{ display: 'flex', gap: 6 }}>
              <input style={{ ...input, flex: '0 0 34%' }} placeholder="Code" value={it.code || ''} onChange={e => setItem(n, { code: e.target.value })} />
              <span style={{ flex: 1 }} />
              <button type="button" aria-label="Remove line" style={{ ...btn(false), padding: '4px 10px' }} onClick={() => setForm(f => ({ ...f, items: f.items.filter((_, k) => k !== n) }))}>✕</button>
            </div>
            <textarea rows={2} style={{ ...input, resize: 'vertical', marginTop: 6 }} value={it.description} onChange={e => setItem(n, { description: e.target.value })} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: NAVY, marginTop: 6 }}>
              <input type="checkbox" style={{ fontSize: 16 }} data-instr-backorder checked={!!it.backOrder} onChange={e => setItem(n, { backOrder: e.target.checked })} />
              Back order — the line will say so
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 8 }}>
              <div style={{ minWidth: 0 }}><label style={label}>Qty</label>
                <input style={input} type="number" inputMode="decimal" min="0" value={it.quantity} onChange={e => setItem(n, { quantity: e.target.value })} /></div>
              <div style={{ minWidth: 0 }}><label style={label}>Maker’s price</label>
                <input style={input} data-instr-cost type="number" inputMode="decimal" min="0" step="0.01" value={it.cost ?? ''} onChange={e => setItem(n, { cost: e.target.value })} /></div>
              <div style={{ minWidth: 0 }}><label style={label}>Quoted each</label>
                <div style={{ ...input, background: '#f4f6f9' }} data-instr-sell>{sellPrice(it.cost, form.markup) === '' ? '—' : money(sellPrice(it.cost, form.markup))}</div></div>
            </div>
          </div>
        ))}

        <button type="button" data-instr-add-line style={{ ...btn(false), width: '100%', marginBottom: 10 }}
          onClick={() => setForm(f => ({ ...f, items: [...f.items, { code: '', description: '', quantity: 1, cost: '' }] }))}>+ Add a line (e.g. from our stock)</button>

        <div style={card}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <div style={{ minWidth: 0 }}><label style={label}>Margin on cost %</label>
              <input style={input} type="number" inputMode="decimal" min="0" value={form.markup} onChange={e => set({ markup: e.target.value })} /></div>
            <div style={{ minWidth: 0 }}><label style={label}>Freight ex GST</label>
              <input style={input} type="number" inputMode="decimal" min="0" value={form.freight} onChange={e => set({ freight: e.target.value })} /></div>
          </div>
          <div style={{ marginTop: 8 }}><label style={label}>Freight wording</label>
            <input style={input} data-instr-freight-text value={form.freightText} onChange={e => set({ freightText: e.target.value })} /></div>
          <div style={{ marginTop: 10, fontSize: 14, color: NAVY }} data-instr-total>
            <b>{money(total)} ex GST</b> · {money(total * 1.1)} incl. GST
          </div>
          <div style={row}>Cost {money(totals.cost)} · we make {money(totals.made)} on the instruments</div>
        </div>

        {error && <div style={{ ...card, color: '#b42318', fontSize: 13 }}>{error}{/already drafted/.test(error) && <> <button style={{ ...btn(false), marginLeft: 6, padding: '4px 10px' }} onClick={() => draft(true)}>Draft another anyway</button></>}</div>}
        <button style={{ ...btn(true), width: '100%', padding: '11px 14px', fontSize: 14, opacity: busy || !form.contactId ? 0.6 : 1 }}
          data-instr-draft disabled={busy || !form.contactId} onClick={() => draft(false)}>
          {busy ? 'Drafting in Xero…' : 'Draft the quote in Xero'}
        </button>
      </>}
    </div>
  )
}
