import React, { useState } from 'react'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, face, site } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { codeKey, locName, HOSPITALS, placeLoc } from '../../stock/model.js'

// ─── Stock on hand: the shared pieces ────────────────────────────────────────
// A bottom sheet, the − / + / set-to control that every quantity uses, and
// the Add stock sheet. Every change goes to the server with the version it
// was made against; a 409 shows the current number instead of overwriting it.

export const STATE = {
  ok: { bg: colour.accentSoft, line: 'rgba(24,154,133,0.35)', ink: colour.accentDeep, word: 'At or above par' },
  low: { bg: colour.warningSoft, line: colour.warningLine, ink: colour.warning, word: 'Below par' },
  out: { bg: colour.dangerSoft, line: colour.dangerLine, ink: colour.danger, word: 'None on hand' }
}

export const fieldStyle = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', ...text('field'), border: border.hairline, borderRadius: radius.control, background: colour.surface, color: colour.ink }
export const labelStyle = { ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint, margin: `${space.md}px 0 ${space.xs}px` }
export const btn = (on, extra = {}) => ({ ...text('bodyStrong'), minHeight: 44, padding: `0 ${space.md}px`, borderRadius: radius.control, cursor: 'pointer', ...(on ? face.primary : face.secondary), ...extra })
export const chip = on => ({
  ...text('caption'), fontWeight: 600, padding: '7px 11px', borderRadius: radius.pill, cursor: 'pointer', whiteSpace: 'nowrap',
  ...(on ? face.navy : { background: colour.surface, color: colour.ink, border: border.hairline })
})

export const when = at => (at ? new Date(at).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')

/** A sheet from the bottom on a phone, a centred panel on a computer. */
export function Sheet({ title, onClose, children, footer, label }) {
  useBackLayer(true, onClose)
  return (
    <Overlay>
      <div onClick={e => { if (e.target === e.currentTarget) onClose() }}
        style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 3300, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <div role="dialog" aria-label={label || title} className="tm-sheet" style={{
          background: colour.canvas, width: '100%', maxWidth: 560, borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`,
          display: 'flex', flexDirection: 'column', overflowX: 'hidden'
        }}>
          <div style={{ padding: space.md, borderBottom: border.hairline, display: 'flex', alignItems: 'center', gap: space.sm }}>
            <div style={{ flex: 1, minWidth: 0, ...text('heading'), color: colour.ink }}>{title}</div>
            <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', ...text('bodyStrong'), color: colour.inkFaint, cursor: 'pointer', minHeight: 40 }}>Close</button>
          </div>
          <div style={{ padding: space.md, overflowY: 'auto', overflowX: 'hidden', flex: 1, minHeight: 0 }}>{children}</div>
          {footer && <div style={{ padding: space.md, borderTop: border.hairline, display: 'flex', gap: space.sm }}>{footer}</div>}
        </div>
      </div>
    </Overlay>
  )
}

const stepper = { width: 40, height: 40, borderRadius: radius.control, border: border.hairline, background: colour.surface, ...text('heading'), color: colour.ink, cursor: 'pointer', flexShrink: 0 }

/** − qty + and a "set to" box for one row. `onSaved(row)` with the server's row. */
export function QtyControl({ row, api, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState('')
  async function set(qty) {
    if (busy || qty < 0) return
    setBusy(true); setNote('')
    try {
      const out = await api('set', { loc: row.loc, key: row.key, qty, v: row.v })
      onSaved(out.row)
      setTyped('')
    } catch (err) {
      if (err.current) onSaved(err.current)
      setNote(err.message)
    }
    setBusy(false)
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <button type="button" aria-label="One less" disabled={busy || row.qty <= 0} onClick={() => set(row.qty - 1)} style={stepper}>−</button>
        <span data-stock-qty style={{ minWidth: 32, textAlign: 'center', ...text('title'), color: colour.ink }}>{row.qty}</span>
        <button type="button" aria-label="One more" disabled={busy} onClick={() => set(row.qty + 1)} style={stepper}>+</button>
        <input value={typed} onChange={e => setTyped(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" aria-label="Set to"
          placeholder="Set" onKeyDown={e => { if (e.key === 'Enter' && typed !== '') set(Number(typed)) }}
          onBlur={() => { if (typed !== '' && Number(typed) !== row.qty) set(Number(typed)) }}
          style={{ ...fieldStyle, width: 64, padding: '8px 8px', textAlign: 'center' }} />
      </div>
      {note && <div role="alert" style={{ ...text('caption'), color: colour.warning, maxWidth: 260, textAlign: 'right' }}>{note}</div>}
    </div>
  )
}

/** Every tray and place, grouped by hospital, for a select. */
export function LocOptions({ data }) {
  const groups = ['CLV', 'RHH', 'office'].map(h => ({
    h,
    places: data.places.filter(p => p.hospital === h),
    trays: data.trays.filter(t => t.at === h)
  })).filter(g => g.places.length || g.trays.length)
  return groups.map(g => (
    <optgroup key={g.h} label={HOSPITALS[g.h]}>
      {g.places.map(p => <option key={p.id} value={placeLoc(p.id)}>{p.name}</option>)}
      {g.trays.map(t => <option key={t.loc} value={t.loc}>{t.tray} ({t.system})</option>)}
    </optgroup>
  ))
}

/** Add stock to a place: a code already known (prefilled) or a new one. */
export function AddStockSheet({ data, api, start = {}, onClose, onDone }) {
  const [loc, setLoc] = useState(start.loc || placeLoc(data.places[0]?.id || 'office'))
  const known = start.key ? data.items[start.key] : null
  const [code, setCode] = useState(known?.code || '')
  const [description, setDescription] = useState(known?.description || '')
  const [system, setSystem] = useState(known?.system || '')
  const [size, setSize] = useState(known?.size || '')
  const [qty, setQty] = useState('1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const match = data.items[codeKey(code)]
  const codes = Object.values(data.items)
  const systems = [...new Set(codes.map(i => i.system).filter(Boolean))].sort()
  const ready = codeKey(code) && Number(qty) > 0 && !busy

  function typedCode(v) {
    setCode(v)
    const m = data.items[codeKey(v)]
    if (m) { setDescription(m.description); setSystem(m.system); setSize(m.size || '') }
  }
  async function save() {
    setBusy(true); setError('')
    try {
      await api('add', { loc, code, description, system, size, qty: Number(qty) })
      onDone?.()
      onClose()
    } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <Sheet title="Add stock" onClose={onClose} footer={<>
      <button type="button" disabled={!ready} onClick={save} data-add-stock-save style={btn(true, { flex: 2, opacity: ready ? 1 : 0.5 })}>{busy ? 'Adding…' : `Add ${Number(qty) || ''}`}</button>
      <button type="button" onClick={onClose} style={btn(false, { flex: 1 })}>Cancel</button>
    </>}>
      {error && <div role="alert" style={{ ...text('caption'), color: colour.danger }}>{error}</div>}
      <div style={{ ...labelStyle, marginTop: 0 }}>Where</div>
      <select value={loc} onChange={e => setLoc(e.target.value)} aria-label="Where" style={fieldStyle}><LocOptions data={data} /></select>
      <div style={labelStyle}>Product code</div>
      <input value={code} onChange={e => typedCode(e.target.value)} list="tm-stock-codes" aria-label="Product code" autoCapitalize="characters" style={fieldStyle} />
      <datalist id="tm-stock-codes">{codes.slice(0, 800).map(i => <option key={i.code} value={i.code}>{i.description}</option>)}</datalist>
      {match && <div style={{ ...text('caption'), color: colour.accentDeep, marginTop: 4 }}>Known: {match.description || match.code} · {match.system}</div>}
      <div style={labelStyle}>Description</div>
      <input value={description} onChange={e => setDescription(e.target.value)} aria-label="Description" style={fieldStyle} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: space.sm }}>
        <div>
          <div style={labelStyle}>System</div>
          <input value={system} onChange={e => setSystem(e.target.value)} list="tm-stock-systems" aria-label="System" style={fieldStyle} />
          <datalist id="tm-stock-systems">{systems.map(s => <option key={s} value={s} />)}</datalist>
        </div>
        <div>
          <div style={labelStyle}>Size</div>
          <input value={size} onChange={e => setSize(e.target.value)} aria-label="Size" placeholder="6.5 x 45" style={fieldStyle} />
        </div>
      </div>
      <div style={labelStyle}>How many</div>
      <input value={qty} onChange={e => setQty(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" aria-label="How many" style={{ ...fieldStyle, width: 120 }} />
    </Sheet>
  )
}

/** A small coloured mark for the hospital a place is at. */
export function PlaceDot({ hospital }) {
  const s = site[hospital] || site.office
  return <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: radius.pill, background: s.ink, flexShrink: 0, display: 'inline-block' }} />
}

export { locName }
