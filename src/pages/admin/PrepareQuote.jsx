import React, { useEffect, useState } from 'react'
import { shownFlags } from './quoteFlags.js'

// ─── Prepare a self-funding quote by hand, and reply to the requester ────────
// Brent, 8 Dec 2026: "I want a quote generated from Kathy's email request. She
// says 4 diplomat screws, but the quote should be a 2 level Pedicle screw
// fixation so 6 screws … make it in the portal so I can generate the quote and
// also send an editable reply to her when the quote is sent."
//
// The portal reads the request (an instruction can steer it), shows the lines
// from one Xero template at list prices, and a reply. Quantities can be
// changed and lines taken off; the server checks every line against the
// template again (api/_quoteAuto.js). The reply goes only once the quote is
// SENT in Xero, to whoever sent the request — never an address typed here.

const NAVY = '#042746'
const ACCENT = '#189a85'
const muted = { fontSize: 12, color: '#5a6478' }
const box = { width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '8px 10px', borderRadius: 8, border: '1px solid #d0d5dd', fontFamily: 'inherit' }
const button = primary => ({ fontSize: 14, fontWeight: 700, padding: '9px 14px', minHeight: 40, borderRadius: 9, cursor: 'pointer',
  border: primary ? 'none' : '1px solid #d0d5dd', background: primary ? ACCENT : 'white', color: primary ? 'white' : NAVY })
const money = n => `$${(Number(n) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
// Safari says "Load failed", Chrome "Failed to fetch", when the answer never came.
const plain = err => (/load failed|failed to fetch|networkerror/i.test(err?.message || '')
  ? 'The portal took too long to answer — tap Try again.' : (err?.message || 'Something went wrong'))

export function PrepareQuote({ api, request, record, onDone, onCancel, amend = false }) {
  const [plan, setPlan] = useState(null)
  const [lines, setLines] = useState([])
  const [reading, setReading] = useState({})
  const [reply, setReply] = useState('')
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState('read')
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState('')

  async function read(withInstruction = '') {
    setBusy('read'); setError('')
    try {
      const p = await api('quote-plan', { body: { id: request.id, instruction: withInstruction, ...(amend ? { amend: true } : {}) } })
      setPlan(p); setLines(p.lines || []); setReading(p.reading || {}); setReply(amend ? amendedReply(record, p) : (p.reply || ''))
    } catch (err) { setError(plain(err)) }
    setBusy('')
  }
  useEffect(() => { read('') }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const setQty = (i, q) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, quantity: Math.max(0, q) } : l)))
  const kept = lines.filter(l => Number(l.quantity) > 0)
  const total = kept.reduce((n, l) => n + l.quantity * l.unitPrice * (1 - (l.discount || 0) / 100), 0)

  async function draft(confirmDuplicate = false) {
    setBusy('draft'); setError(''); setDuplicate('')
    try {
      const done = await api('quote-draft', { body: { id: request.id, templateId: plan.templateId, lines: kept, reading, reply, confirmDuplicate, amend } })
      onDone(done)
    } catch (err) {
      if (err.code === 'duplicate' && !record?.quoteId) setDuplicate(err.message)
      else setError(plain(err))
    }
    setBusy('')
  }

  return (
    <div data-prepare-quote style={{ marginTop: 8, padding: 12, borderRadius: 10, background: '#f6fbfa', border: '1px solid rgba(24,154,133,0.35)' }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: NAVY, marginBottom: 6 }}>
        {record?.quoteId ? `Redo ${record.quoteNumber}` : 'Prepare the quote'}
      </div>
      {busy === 'read' && <div style={muted}>Reading the request — up to a minute…</div>}
      {error && <div style={{ fontSize: 13, color: '#b42318', margin: '6px 0' }}>{error}</div>}
      {plan && busy !== 'read' && (
        <>
          {plan.hold && <div style={{ fontSize: 13, color: '#b54708', marginBottom: 6 }}>{plan.hold}</div>}
          {plan.booking && <div style={muted}>Booking found: {plan.booking.date} · {plan.booking.surgeon} · {plan.booking.procedure}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, margin: '8px 0' }}>
            {[['patient', 'Patient'], ['surgeon', 'Surgeon'], ['procedure', 'Procedure'], ['levels', 'Levels'], ['date', 'Surgery date']].map(([k, label]) => (
              <label key={k} style={{ ...muted, display: 'block' }}>{label}
                <input data-quote-field={k} value={reading[k] || ''} onChange={e => setReading(r => ({ ...r, [k]: e.target.value }))} style={box} />
              </label>
            ))}
          </div>
          <label style={{ ...muted, display: 'block' }}>Template{plan.priceList ? ` · prices from ${plan.priceList}` : ''}
            <select data-quote-template value={plan.templateId || ''} style={box}
              onChange={e => {
                const t = (plan.templates || []).find(x => x.id === e.target.value)
                if (!t) return
                setPlan(p => ({ ...p, templateId: t.id, template: t.title, hold: '', flags: [] }))
                setLines(t.lines || [])
              }}>
              {!plan.templateId && <option value="">Choose a template</option>}
              {(plan.templates || []).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </label>
          {lines.map((l, i) => (
            <div key={`${l.code}-${i}`} data-quote-line style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(26,43,74,0.06)', opacity: l.quantity > 0 ? 1 : 0.45 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: NAVY }}>{l.description}</div>
                <div style={muted}>{l.code} · {money(l.unitPrice)}{l.discount ? ` · ${l.discount}% off` : ''}</div>
              </div>
              <button type="button" aria-label="One fewer" onClick={() => setQty(i, l.quantity - 1)} style={{ ...button(false), padding: '4px 10px', minHeight: 34 }}>−</button>
              <span data-quote-qty style={{ minWidth: 22, textAlign: 'center', fontWeight: 700, color: NAVY }}>{l.quantity}</span>
              <button type="button" aria-label="One more" onClick={() => setQty(i, l.quantity + 1)} style={{ ...button(false), padding: '4px 10px', minHeight: 34 }}>+</button>
            </div>
          ))}
          {shownFlags(plan.flags).map((f, i) => <div key={i} style={{ fontSize: 12, color: '#b54708' }}>Check: {f.code} {f.description} — {f.reason}</div>)}
          {kept.length > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, marginTop: 6 }}>Total {money(total)} ex GST</div>}

          <label style={{ ...muted, display: 'block', marginTop: 10 }}>Tell the portal what to change and it reads the request again
            <textarea data-quote-instruction rows={2} value={instruction} onChange={e => setInstruction(e.target.value)} style={box}
              placeholder="e.g. Two-level pedicle screw fixation T9–T11, so 6 screws" />
          </label>
          <button type="button" data-quote-reread disabled={!instruction.trim() || Boolean(busy)} onClick={() => read(instruction)} style={{ ...button(false), marginTop: 4 }}>Read it again with this</button>

          <label style={{ ...muted, display: 'block', marginTop: 12 }}>Reply to {request.from} — goes with the quote when you send it
            <textarea data-quote-reply rows={7} value={reply} onChange={e => setReply(e.target.value)} style={box} />
          </label>

          {duplicate && (
            <div style={{ fontSize: 13, color: '#b54708', marginTop: 8 }}>
              {duplicate}.{' '}
              <button type="button" data-quote-draft-anyway onClick={() => draft(true)} style={{ ...button(false), padding: '4px 10px', minHeight: 32 }}>Make another one anyway</button>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button type="button" data-quote-draft disabled={!kept.length || !plan.templateId || Boolean(busy)} onClick={() => draft(false)} style={button(true)}>
              {busy === 'draft' ? 'Drafting in Xero…' : amend ? `Amend ${record.quoteNumber} in Xero` : record?.quoteId ? `Update ${record.quoteNumber} in Xero` : 'Draft the quote in Xero'}
            </button>
            <button type="button" onClick={onCancel} style={button(false)}>Cancel</button>
          </div>
        </>
      )}
      {!plan && busy !== 'read' && (
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button type="button" data-quote-plan-retry onClick={() => read(instruction)} style={button(true)}>Try again</button>
          <button type="button" onClick={onCancel} style={button(false)}>Close</button>
        </div>
      )}
    </div>
  )
}

/** The reply to the requester, editable until it goes; sent once the quote is SENT. */
export function QuoteReply({ api, request, record, onDone }) {
  const sent = record?.reply?.status === 'sent'
  const sentInXero = record?.status === 'sent'
  const [text, setText] = useState(record?.reply?.text || defaultReply(record))
  const who = (/^\s*(?:[Hh]i|[Hh]ello|[Dd]ear)\s+([A-Z][a-z]+)/m.exec(text) || [])[1] || 'CNS'
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  if (sent) {
    return <div data-quote-reply-sent style={{ fontSize: 12, color: ACCENT, marginTop: 4 }}>Reply sent to {record.reply.to} {new Date(record.reply.sentAt).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
  }
  async function go(action) {
    setBusy(action); setNote('')
    try {
      const done = await api(action, { body: { id: request.id, text } })
      if (action === 'quote-send' || action === 'quote-reply') onDone(done)
      else setNote('Saved')
    } catch (err) { setNote(err.message) }
    setBusy('')
  }
  return (
    <div data-quote-reply-box style={{ marginTop: 6 }}>
      <label style={{ ...muted, display: 'block' }}>Reply to {request.from}
        <textarea data-quote-reply rows={6} value={text} onChange={e => setText(e.target.value)} style={box} />
      </label>
      <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
        {sentInXero ? (
          <button type="button" data-quote-reply-send disabled={!text.trim() || Boolean(busy)} onClick={() => go('quote-reply')} style={button(true)}>
            {busy === 'quote-reply' ? 'Sending…' : 'Send the reply'}
          </button>
        ) : (
          <button type="button" data-quote-send disabled={!text.trim() || Boolean(busy)} onClick={() => go('quote-send')} style={button(true)}>
            {busy === 'quote-send' ? 'Sending…' : `Send the quote to ${who}`}
          </button>
        )}
        <button type="button" data-quote-reply-save disabled={Boolean(busy)} onClick={() => go('quote-reply-save')} style={button(false)}>Save for later</button>
        {note && <span style={{ fontSize: 12, color: note === 'Saved' ? ACCENT : '#b42318' }}>{note}</span>}
      </div>
      <div style={muted}>{sentInXero
        ? `${record?.quoteNumber || 'The quote'} was sent from Xero — this reply goes in the same email thread, from Brent, with the quote attached, bookings@ copied.`
        : `Sends ${record?.quoteNumber || 'the quote'} from the portal: this reply with the quote attached, in the same email thread, from Brent, bookings@ copied. Xero marks it Sent and emails nobody. Then it is filed in the patient's case folder in Dropbox, the distributors are told, and the booking is flagged Self funding.`}</div>
    </div>
  )
}

/** The reply that goes with an amended quote: who asked, and that it replaces the last. */
export function amendedReply(record, plan = {}) {
  const hi = String(plan.reply || '').match(/^Hi ([^,\n]+),/)
  const surname = String(record?.patient || plan.reading?.patient || '').trim().split(/\s+/).pop()
  return `${hi ? `Hi ${hi[1]},` : 'Hi,'}\n\nPlease find attached the amended quote ${record?.quoteNumber || ''}${surname ? ` for ${surname}` : ''}. It replaces the quote we sent earlier.`
}

function defaultReply(record) {
  const surname = String(record?.patient || '').trim().split(/\s+/).pop()
  return `Hi,\n\nThanks for the quote request${surname ? ` for ${surname}` : ''}. The quote${record?.quoteNumber ? ` (${record.quoteNumber})` : ''} has been sent through and is attached.`
}
