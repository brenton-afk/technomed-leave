// ─── The case tracker as a sheet (Brent, 18 Dec 2026) ───────────────────────
// "Toni should be able to edit the cells … as easily as she could in an excel
// spreadsheet." Every column of her booking spreadsheet the viewer may see,
// one row per case. Click a cell and type: Enter saves and goes down, Tab
// saves and goes right (Shift+Tab left), Esc puts it back. What the portal
// worked out (a scan, the booking) shows in grey italics until something is
// typed; clearing the typed text brings the portal's back. Each cell saves
// alone through ledger=save, against the value that was showing — someone
// else's change meanwhile is asked about (Use theirs / Keep mine).

import React, { useEffect, useRef, useState } from 'react'
import { COLUMNS, shown, monthOf, FIRST_NAME } from '../../ledger/model.js'
import { colour, text, space, radius, border } from '../../design/tokens.js'

const READ_ONLY = new Set(['date'])

/** The columns a viewer sees, in the sheet's order. Pure. */
export function sheetColumns(isAdmin) {
  // The first name sits beside the patient (Toni, 21 Dec 2026) — the portal's own, not a column of her sheet.
  return COLUMNS.filter(c => isAdmin || !c.admin).flatMap(c => c.key === 'patient' ? [c, { key: FIRST_NAME, header: 'First name' }] : [c])
}

/** Where a key press moves to, or null to stay. Pure. */
export function nextCell({ row, col }, key, shift, rows, cols) {
  if (key === 'Enter') return row + 1 < rows ? { row: row + 1, col } : null
  if (key === 'Tab') {
    let r = row
    let c = col + (shift ? -1 : 1)
    if (c >= cols) { c = 0; r += 1 }
    if (c < 0) { c = cols - 1; r -= 1 }
    return r >= 0 && r < rows ? { row: r, col: c } : null
  }
  return null
}

const seedOf = row => ({ eventId: row.eventId, date: row.date, ...Object.fromEntries(['patient', 'procedure', 'system', 'supply', 'hospital', 'surgeon'].map(k => [k, shown(row, k)])) })

// The open button, the date and the patient stay in view while the sheet
// scrolls right, so every row can still be told apart (Brent, 18 Dec 2026).
const OPEN_W = 56
const FROZEN = { date: { left: OPEN_W, width: 104 }, patient: { left: OPEN_W + 104, width: 150 } }

export default function SheetGrid({ rows, isAdmin, call, onSaved, onOpen, colourOf, sameSurname }) {
  const cols = sheetColumns(isAdmin)
  const [edit, setEdit] = useState(null)       // { row, col, draft }
  const [conflict, setConflict] = useState(null) // { row, field, mine, theirs }
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  // A key that saves and moves also blurs the box it leaves; that blur must not save again.
  const moved = useRef(false)
  useEffect(() => { if (edit) inputRef.current?.focus() }, [edit?.row, edit?.col]) // eslint-disable-line react-hooks/exhaustive-deps

  function begin(r, c) {
    const field = cols[c].key
    if (READ_ONLY.has(field)) return
    setEdit({ row: r, col: c, draft: rows[r]?.f?.[field] || '' })
  }

  async function save(row, field, value, expect) {
    if (value === (row.f?.[field] || '') && expect === (row.f?.[field] || '')) return
    const body = { month: monthOf(row.date), id: row.id, field, value, expect }
    if (row.virtual) body.seed = seedOf(row)
    try {
      const out = await call('save', { method: 'POST', body })
      setError('')
      onSaved(out.row, row.id, out.month)
    } catch (err) {
      if (err.status === 409 && err.json && 'current' in err.json) setConflict({ row, field, mine: value, theirs: err.json.current })
      else setError(err.message)
    }
  }

  function commit(move) {
    if (!edit) return
    const row = rows[edit.row]
    const field = cols[edit.col].key
    const value = edit.draft.trim()
    if (row && value !== (row.f?.[field] || '')) save(row, field, value, row.f?.[field] || '')
    if (move) begin(move.row, move.col)
    else setEdit(null)
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); moved.current = true; setTimeout(() => { moved.current = false }, 0); setEdit(null); return }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      moved.current = true
      setTimeout(() => { moved.current = false }, 0)
      let to = nextCell(edit, e.key, e.shiftKey, rows.length, cols.length)
      // Skip a column that cannot be typed in.
      while (to && READ_ONLY.has(cols[to.col].key)) to = nextCell(to, 'Tab', e.shiftKey, rows.length, cols.length)
      commit(to)
    }
  }

  const th = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', textAlign: 'left', padding: '6px 8px', borderBottom: border.hairline, borderRight: border.hairlineSoft, position: 'sticky', top: 0, background: colour.surface, minWidth: 120, maxWidth: 220, verticalAlign: 'bottom', zIndex: 1 }
  const td = { padding: 0, borderBottom: border.hairlineSoft, borderRight: border.hairlineSoft, verticalAlign: 'top', minWidth: 120, maxWidth: 260 }
  // Two lines at most, so every row is the same height; the whole text is in the cell's tooltip and the edit box.
  const cellText = { ...text('caption'), display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', padding: '6px 8px', height: 44, boxSizing: 'border-box', lineHeight: '16px', wordBreak: 'break-word', cursor: 'text' }
  const frozen = (key, bg, head) => FROZEN[key] ? { position: 'sticky', left: FROZEN[key].left, minWidth: FROZEN[key].width, maxWidth: FROZEN[key].width, zIndex: head ? 3 : 1, background: bg, boxShadow: key === 'patient' ? `1px 0 0 ${colour.line || '#dde3ea'}` : undefined } : {}

  return (
    <div data-ledger-sheet>
      {error && <div style={{ ...text('caption'), color: colour.danger, marginBottom: space.xs }}>{error}</div>}
      {conflict && (
        <div data-sheet-conflict style={{ ...text('caption'), color: colour.ink, background: colour.warningSoft, border: `1px solid ${colour.warningLine}`, borderRadius: radius.control, padding: space.sm, marginBottom: space.sm }}>
          Someone changed this cell meanwhile. It now says “{conflict.theirs || '(blank)'}”; you typed “{conflict.mine || '(blank)'}”.{' '}
          <button type="button" data-sheet-theirs onClick={() => setConflict(null)}>Use theirs</button>{' '}
          <button type="button" data-sheet-mine onClick={() => { const c = conflict; setConflict(null); save(c.row, c.field, c.mine, c.theirs) }}>Keep mine</button>
        </div>
      )}
      <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, overflow: 'auto', maxHeight: '75dvh' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: cols.length * 120 }}>
          <thead><tr>
            <th style={{ ...th, minWidth: OPEN_W, maxWidth: OPEN_W, left: 0, zIndex: 3 }} />
            {cols.map(c => <th key={c.key} style={{ ...th, ...frozen(c.key, colour.surface, true) }}>{c.header.trim()}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r, ri) => {
              const tint = colourOf?.(r)
              // An opaque wash: frozen cells must hide what scrolls beneath them.
              const bg = tint?.wash || colour.surface
              return (
              <tr key={r.id} data-sheet-row={r.id} style={{ background: bg }}>
                <td style={{ ...td, minWidth: OPEN_W, maxWidth: OPEN_W, position: 'sticky', left: 0, zIndex: 1, background: bg, boxShadow: tint ? `inset 4px 0 0 ${tint.bar}` : undefined }} data-sheet-bar={tint ? 'yes' : undefined}>
                  <button type="button" aria-label="Open the case" data-sheet-open onClick={() => onOpen(r)}
                    style={{ border: 'none', background: 'transparent', color: colour.accentDeep, cursor: 'pointer', padding: '6px 8px', ...text('caption') }}>Open</button>
                </td>
                {cols.map((c, ci) => {
                  const editing = edit && edit.row === ri && edit.col === ci
                  const typed = r.f?.[c.key] || ''
                  const auto = !typed && r.auto?.[c.key]?.value
                  const ask = c.key === FIRST_NAME && !typed && sameSurname?.has(r.id)
                  return (
                    <td key={c.key} data-sheet-cell={c.key} style={{ ...td, ...frozen(c.key, bg), outline: editing ? `2px solid ${colour.accent}` : 'none', outlineOffset: -2 }}
                      onClick={() => !editing && begin(ri, ci)}>
                      {editing
                        ? <textarea ref={inputRef} aria-label={c.header.trim()} value={edit.draft} placeholder={r.auto?.[c.key]?.value || ''}
                          onChange={e => setEdit({ ...edit, draft: e.target.value })} onKeyDown={onKey} onBlur={() => { if (!moved.current) commit(null) }} rows={2}
                          style={{ ...text('caption'), fontSize: 16, width: '100%', boxSizing: 'border-box', border: 'none', outline: 'none', padding: '6px 8px', height: 44, display: 'block', resize: 'none', background: colour.surface, color: colour.ink }} />
                        : (
                          <span data-auto={auto ? 'yes' : undefined} title={typed || auto || undefined} style={{ ...cellText, color: auto ? colour.inkMuted : (c.key === 'surgeon' && tint ? tint.ink : colour.ink), fontWeight: c.key === 'patient' ? 600 : undefined, fontStyle: auto ? 'italic' : 'normal', cursor: READ_ONLY.has(c.key) ? 'default' : 'text' }}>
                            {c.key === 'date' ? (r.date || r.f?.dateText || '') : (typed || auto || '')}
                            {ask && <span data-first-name-ask style={{ color: colour.warning, fontStyle: 'italic' }}>Same surname this week — add</span>}
                          </span>
                        )}
                    </td>
                  )
                })}
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.xs }}>
        Click a cell and type. Enter saves and goes down, Tab goes right, Esc puts it back. Grey italics are the portal's — type over them; clear your text to bring them back.
      </div>
    </div>
  )
}
