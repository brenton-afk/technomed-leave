import React, { useState } from 'react'
import { FIELDS, FIELD_LABELS, MAX_LINES, detectColumns, linesFromRows, parseCsv } from '../../prices/upload.js'
import { sheetsFromWorkbook } from '../../kit/sheetView.js'

// ─── Admin → Price lists → Upload a price file (Brent, 13 Dec 2026) ──────────
// "Upload a file that we might get from a new distributor or from a
// distributor with price updates directly to the portal so that it will update
// the price list directly." The file is read on the phone (exceljs, or plain
// CSV), its columns worked out from the headings and shown to change, then the
// server says what it would change — new lines, changed prices, lines coming
// off — and nothing is saved until Save is tapped. Admins only.

const money = n => (n == null || n === '' ? '—' : `$${Number(n).toLocaleString('en-AU', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`)
const NEW = '__new__'
const box = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(26,43,74,0.15)', fontSize: 16, background: 'white' }
const btn = (primary) => ({ padding: '10px 14px', borderRadius: 10, border: primary ? 'none' : '1px solid #189a85', background: primary ? '#189a85' : 'white', color: primary ? 'white' : '#189a85', fontWeight: 600, fontSize: 13, cursor: 'pointer' })

async function readFile(file) {
  if (/\.csv$/i.test(file.name)) return [{ name: file.name, rows: parseCsv(await file.text()) }]
  if (!/\.xls[xm]$/i.test(file.name)) throw new Error('Choose an Excel (.xlsx) or CSV file. An old .xls or a PDF needs saving as .xlsx first.')
  const mod = await import('exceljs')
  const ExcelJS = mod.default || mod
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  return sheetsFromWorkbook(wb, { maxRows: MAX_LINES + 60, maxCols: 40 })
}

function fieldText(f, v) {
  if (f === 'price') return money(v)
  return v || '—'
}

export default function PriceUpload({ user, lists, onSaved }) {
  const auth = { Authorization: `Bearer ${user?.token || ''}`, 'Content-Type': 'application/json' }
  const [list, setList] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [file, setFile] = useState(null)
  const [sheets, setSheets] = useState([])
  const [sheet, setSheet] = useState(0)
  const [layout, setLayout] = useState(null) // { header, columns }
  const [replace, setReplace] = useState(false)
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const rows = sheets[sheet]?.rows || []
  const lines = layout ? linesFromRows(rows, layout) : []

  function chooseSheet(all, i) {
    setSheet(i)
    setLayout(detectColumns(all[i]?.rows || []))
    setCheck(null)
  }

  async function pick(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError(''); setDone(''); setCheck(null); setBusy('read')
    try {
      const all = await readFile(f)
      if (!all.length) throw new Error('That file has nothing in it')
      // The sheet whose headings say most about products and prices.
      const scored = all.map((s, i) => ({ i, d: detectColumns(s.rows) }))
      const best = scored.filter(x => x.d).sort((a, b) => linesFromRows(all[b.i].rows, b.d).length - linesFromRows(all[a.i].rows, a.d).length)[0]
      setFile(f); setSheets(all)
      chooseSheet(all, best ? best.i : 0)
      if (!best) setError('No column of product codes found — choose the heading row and columns below')
    } catch (err) { setError(err.message); setFile(null); setSheets([]) }
    setBusy('')
  }

  const setColumn = (c, f) => {
    setLayout(l => ({ ...l, columns: l.columns.map((x, i) => (i === c ? f : x === f && f ? '' : x)) }))
    setCheck(null)
  }

  const target = list === NEW ? { newList: { label: newLabel.trim() } } : { list }
  const ready = file && lines.length && (list === NEW ? newLabel.trim() : list)

  async function send(preview) {
    setBusy(preview ? 'check' : 'save'); setError('')
    try {
      const res = await fetch('/api/guides?prices=upload', {
        method: 'POST', headers: auth,
        body: JSON.stringify({ ...target, lines, replace, file: file.name, preview, version: check?.version })
      })
      const d = await res.json().catch(() => ({ error: `The portal answered ${res.status}` }))
      if (!res.ok) throw new Error(d.error || 'Could not check that file')
      if (preview) setCheck(d)
      else {
        setDone(d.nothing ? `Nothing to change — ${d.label} already matches the file.` : `${d.label} saved: ${d.added} new, ${d.changed} changed${d.removed ? `, ${d.removed} taken off` : ''}.`)
        setFile(null); setSheets([]); setLayout(null); setCheck(null); setReplace(false)
        if (d.isNew) { setList(d.list); setNewLabel('') }
        onSaved?.()
      }
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  const card = { background: 'white', borderRadius: 12, padding: 14, marginBottom: 12, border: '1px solid rgba(26,43,74,0.08)' }
  const head = layout ? rows[layout.header] || [] : []
  return (
    <div style={card} data-price-upload>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#042746' }}>Upload a price file</div>
      <div style={{ fontSize: 12.5, color: '#6b7a8d', margin: '4px 0 10px', lineHeight: 1.5 }}>
        A distributor's new or updated price list (Excel or CSV). You see every change before anything is saved.
        From then on that list is kept in the portal — the Dropbox workbook no longer changes it.
      </div>
      {done && <div data-price-upload-done style={{ background: '#e6f6f2', color: '#0b4f45', padding: '10px 12px', borderRadius: 10, fontSize: 13, marginBottom: 10 }}>✓ {done}</div>}

      <label style={{ fontSize: 12.5, fontWeight: 600, color: '#042746' }}>Which distributor's list
        <select data-price-upload-list value={list} onChange={e => { setList(e.target.value); setCheck(null) }} style={{ ...box, marginTop: 4 }}>
          <option value="">Choose…</option>
          {lists.map(l => <option key={l.key} value={l.key}>{l.label}</option>)}
          <option value={NEW}>A new distributor…</option>
        </select>
      </label>
      {list === NEW && (
        <input data-price-upload-name value={newLabel} onChange={e => { setNewLabel(e.target.value); setCheck(null) }} placeholder="Distributor's name"
          aria-label="New distributor's name" style={{ ...box, marginTop: 8 }} />
      )}

      <label style={{ ...btn(false), display: 'inline-block', marginTop: 10 }}>
        {busy === 'read' ? 'Reading…' : file ? 'Choose another file' : 'Choose the file'}
        <input data-price-upload-file type="file" accept=".xlsx,.xlsm,.csv" onChange={pick} style={{ display: 'none', fontSize: 16 }} />
      </label>
      {file && <span style={{ fontSize: 12.5, color: '#6b7a8d', marginLeft: 8, overflowWrap: 'anywhere' }}>{file.name}</span>}

      {error && <div style={{ background: '#fdecea', color: '#c0392b', padding: '10px 12px', borderRadius: 10, marginTop: 10, fontSize: 13 }}>{error}</div>}

      {sheets.length > 1 && (
        <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#042746', marginTop: 10 }}>Sheet
          <select value={sheet} onChange={e => chooseSheet(sheets, Number(e.target.value))} style={{ ...box, marginTop: 4 }}>
            {sheets.map((s, i) => <option key={s.name + i} value={i}>{s.name}</option>)}
          </select>
        </label>
      )}

      {file && rows.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <label style={{ fontSize: 12.5, fontWeight: 600, color: '#042746' }}>Heading row
            <select data-price-upload-header value={layout?.header ?? ''} onChange={e => {
              const h = Number(e.target.value)
              setLayout({ header: h, columns: (rows[h] || []).map(() => '') })
              setCheck(null)
            }} style={{ ...box, marginTop: 4 }}>
              {!layout && <option value="">Choose…</option>}
              {rows.slice(0, 40).map((r, i) => <option key={i} value={i}>Row {i + 1}: {r.filter(Boolean).join(' · ').slice(0, 70) || '(empty)'}</option>)}
            </select>
          </label>
          {layout && (
            <div data-price-upload-columns style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: '#042746', marginBottom: 4 }}>What each column is</div>
              {head.map((h, c) => (h || layout.columns[c]) ? (
                <div key={c} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8, alignItems: 'center', padding: '3px 0' }}>
                  <span style={{ fontSize: 13, color: '#23313e', overflowWrap: 'anywhere' }}>{h || `Column ${c + 1}`}</span>
                  <select data-price-upload-column={c} value={layout.columns[c] || ''} onChange={e => setColumn(c, e.target.value)} style={{ ...box, padding: '6px 8px' }}>
                    <option value="">Not used</option>
                    {FIELDS.map(f => <option key={f} value={f}>{FIELD_LABELS[f]}</option>)}
                  </select>
                </div>
              ) : null)}
              <div data-price-upload-count style={{ fontSize: 12.5, color: lines.length ? '#0b4f45' : '#c0392b', marginTop: 6 }}>
                {lines.length ? `${lines.length} products read${lines.length > MAX_LINES ? ` — only the first ${MAX_LINES} are used` : ''}` : 'No products read — choose the Product code column'}
                {lines.length > 0 && !layout.columns.includes('price') && ' · no price column chosen, so prices stay as they are'}
              </div>
              {lines.slice(0, 3).map((l, i) => (
                <div key={i} style={{ fontSize: 12, color: '#6b7a8d', borderTop: '1px solid rgba(26,43,74,0.06)', padding: '4px 0' }}>
                  <strong style={{ color: '#042746' }}>{l.code}</strong> {l.description || ''} {l.price != null ? `· ${money(l.price)}` : ''}
                </div>
              ))}
            </div>
          )}
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: '#23313e', marginTop: 10 }}>
            <input type="checkbox" data-price-upload-replace checked={replace} onChange={e => { setReplace(e.target.checked); setCheck(null) }} style={{ marginTop: 3, fontSize: 16 }} />
            <span>This file is their whole list — take off anything it doesn't have. Leave unticked for a price update.</span>
          </label>
          <button type="button" data-price-upload-check disabled={!ready || Boolean(busy)} onClick={() => send(true)} style={{ ...btn(true), marginTop: 10, opacity: ready ? 1 : 0.5 }}>
            {busy === 'check' ? 'Checking…' : 'Check the changes'}
          </button>
        </div>
      )}

      {check && (
        <div data-price-upload-preview style={{ marginTop: 12, borderTop: '1px solid rgba(26,43,74,0.08)', paddingTop: 10 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#042746' }}>
            {check.isNew ? `A new list for ${check.label}` : check.label}: {check.inFile} in the file
          </div>
          <div style={{ fontSize: 13, color: '#23313e', margin: '4px 0 8px', lineHeight: 1.6 }}>
            {check.added} new · {check.changed} changed · {check.unchanged} the same{replace ? ` · ${check.removed} taken off` : ''}
            {' '}— {check.before} lines now, {check.after} after
          </div>
          {check.changes?.length > 0 && <div style={{ fontSize: 12.5, fontWeight: 600, color: '#042746' }}>Changed</div>}
          {check.changes?.map((c, i) => (
            <div key={i} data-price-change style={{ fontSize: 12.5, padding: '4px 0', borderBottom: '1px solid rgba(26,43,74,0.06)' }}>
              <strong style={{ color: '#042746' }}>{c.code}</strong>{c.setting ? ` (${c.setting})` : ''} <span style={{ color: '#6b7a8d' }}>{c.description}</span>
              {Object.entries(c.diffs).map(([f, d]) => (
                <div key={f} style={{ color: f === 'price' ? '#856404' : '#23313e' }}>{FIELD_LABELS[f]}: {fieldText(f, d.from)} → {fieldText(f, d.to)}</div>
              ))}
            </div>
          ))}
          {check.changed > (check.changes?.length || 0) && <div style={{ fontSize: 12, color: '#6b7a8d' }}>…and {check.changed - check.changes.length} more</div>}
          {check.addedLines?.length > 0 && <div style={{ fontSize: 12.5, fontWeight: 600, color: '#042746', marginTop: 8 }}>New</div>}
          {check.addedLines?.map((l, i) => (
            <div key={i} style={{ fontSize: 12.5, padding: '3px 0', color: '#23313e' }}><strong>{l.code}</strong> {l.description} · {money(l.price)}</div>
          ))}
          {check.added > (check.addedLines?.length || 0) && <div style={{ fontSize: 12, color: '#6b7a8d' }}>…and {check.added - check.addedLines.length} more</div>}
          {check.removedLines?.length > 0 && <div style={{ fontSize: 12.5, fontWeight: 600, color: '#c0392b', marginTop: 8 }}>Taken off</div>}
          {check.removedLines?.map((l, i) => (
            <div key={i} style={{ fontSize: 12.5, padding: '3px 0', color: '#c0392b' }}><strong>{l.code}</strong> {l.description}</div>
          ))}
          {check.removed > (check.removedLines?.length || 0) && <div style={{ fontSize: 12, color: '#6b7a8d' }}>…and {check.removed - check.removedLines.length} more</div>}
          <button type="button" data-price-upload-save disabled={Boolean(busy) || !(check.added || check.changed || check.removed)}
            onClick={() => { if (window.confirm(`Save these changes to ${check.label}?`)) send(false) }} style={{ ...btn(true), marginTop: 10 }}>
            {busy === 'save' ? 'Saving…' : (check.added || check.changed || check.removed) ? `Save to ${check.label}` : 'Nothing to change'}
          </button>
        </div>
      )}
    </div>
  )
}
