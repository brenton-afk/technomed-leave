import React, { useEffect, useState } from 'react'
import PriceUpload from './PriceUpload.jsx'

// ─── Admin → Price lists (Brent, 18 Nov 2026) ────────────────────────────────
// The distributor price lists the portal keeps (api/_priceStore.js), read from
// Toni's workbook in Dropbox. What it holds, a search across every list, and
// Read it again after the spreadsheet changes. Internal only — admins.
// Since 13 Dec 2026 a distributor's own file can be uploaded (PriceUpload),
// a list can be put back as it was before its last upload, and every list can
// be downloaded as one spreadsheet in the workbook's columns.

const money = n => (n == null ? '—' : `$${Number(n).toLocaleString('en-AU', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`)
const when = iso => (iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')

export default function PriceLists({ user }) {
  const auth = { Authorization: `Bearer ${user?.token || ''}` }
  const [status, setStatus] = useState(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const res = await fetch('/api/guides?prices=status', { headers: auth })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Could not read the price lists')
      setStatus(d)
    } catch (err) { setError(err.message) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function reread() {
    setBusy('refresh'); setError('')
    try {
      const res = await fetch('/api/guides?prices=refresh', { method: 'POST', headers: auth })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Could not read the workbook')
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  async function undo(l) {
    if (!window.confirm(`Put ${l.label} back as it was before its last upload?`)) return
    setBusy(`undo-${l.key}`); setError('')
    try {
      const res = await fetch('/api/guides?prices=undo', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ list: l.key }) })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Could not put it back')
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  // Every list as one workbook, a tab each, in Toni's columns.
  async function download() {
    setBusy('download'); setError('')
    try {
      const res = await fetch('/api/guides?prices=book', { headers: auth })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Could not read the price lists')
      const ExcelJS = (await import('exceljs')).default
      const wb = new ExcelJS.Workbook()
      const HEAD = ['Product range', 'Product type', 'Description', 'Product code', 'Rebate (PL) code', 'Price (AUD)', 'Price setting', 'UDI', 'ARTG', 'Supply', 'Notes']
      for (const l of d.lists) {
        const ws = wb.addWorksheet(l.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))
        ws.addRow(HEAD).font = { bold: true }
        for (const r of l.lines) ws.addRow([r.range, r.type, r.description, r.code, r.rebate, r.price, r.setting, r.udi, r.artg, r.supply, r.notes])
        ws.getColumn(6).numFmt = '$#,##0.00'
        ws.columns.forEach((c, i) => { c.width = [16, 14, 44, 18, 14, 12, 16, 18, 10, 16, 30][i] })
        ws.views = [{ state: 'frozen', ySplit: 1 }]
      }
      const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `TechnoMed price lists ${new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Hobart' })}.xlsx`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  async function search(e) {
    e?.preventDefault()
    if (q.trim().length < 2) return
    setBusy('search'); setError('')
    try {
      const res = await fetch(`/api/guides?prices=search&q=${encodeURIComponent(q.trim())}`, { headers: auth })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Search failed')
      setResults(d.results || [])
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  const meta = status?.meta
  const card = { background: 'white', borderRadius: 12, padding: 14, marginBottom: 12, border: '1px solid rgba(26,43,74,0.08)' }
  return (
    <div data-price-lists>
      <div style={{ ...card, background: '#fff8e6', fontSize: 12.5, color: '#856404', lineHeight: 1.5 }}>
        Internal only. Partner pricing is commercially confidential and must not be shared with customers or other partners.
      </div>
      {error && <div style={{ background: '#fdecea', color: '#c0392b', padding: '12px 14px', borderRadius: 10, marginBottom: 12, fontSize: 13 }}>{error}</div>}

      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#042746' }}>What the portal holds</div>
        {!status && <div style={{ fontSize: 13, color: '#6b7a8d', marginTop: 6 }}>Loading…</div>}
        {status && !meta && <div style={{ fontSize: 13, color: '#6b7a8d', marginTop: 6 }}>Nothing yet — tap Read it from Dropbox.</div>}
        {meta && (
          <div style={{ fontSize: 12.5, color: '#6b7a8d', marginTop: 4, lineHeight: 1.5 }}>
            {meta.file} · {status.folder} · read {when(meta.readAt)}{meta.by ? ` by ${meta.by}` : ''}
          </div>
        )}
        {status?.lists?.map(l => (
          <div key={l.key} data-price-list={l.key} style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid rgba(26,43,74,0.06)', color: '#042746' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{l.label}</span><span style={{ color: l.count ? '#042746' : '#c0392b' }}>{l.count ? `${l.count} lines` : 'none'}</span>
            </div>
            {l.portal && (
              <div data-price-list-portal style={{ fontSize: 12, color: '#0b4f45', display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                <span>Kept in the portal · uploaded {when(l.portal.at)}{l.portal.by ? ` by ${l.portal.by}` : ''}{l.portal.file ? ` from ${l.portal.file}` : ''}</span>
                {l.undo && <button type="button" data-price-undo={l.key} disabled={Boolean(busy)} onClick={() => undo(l)}
                  style={{ flex: 'none', border: 'none', background: 'none', color: '#189a85', fontWeight: 600, fontSize: 12, cursor: 'pointer', padding: 0 }}>Undo last upload</button>}
              </div>
            )}
          </div>
        ))}
        {meta?.notes?.['kt-rhh'] && <div style={{ fontSize: 12, color: /Confirmed accurate/.test(meta.notes['kt-rhh']) ? '#0b4f45' : '#856404', marginTop: 8 }}>KT (RHH): {meta.notes['kt-rhh']}</div>}
        <button type="button" onClick={reread} disabled={Boolean(busy)}
          style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, border: 'none', background: '#189a85', color: 'white', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
          {busy === 'refresh' ? 'Reading…' : meta ? 'Read it again from Dropbox' : 'Read it from Dropbox'}
        </button>
        <div style={{ fontSize: 12, color: '#6b7a8d', marginTop: 6, lineHeight: 1.5 }}>
          Lists marked "Kept in the portal" are updated by uploading the distributor's file below; the others still come from the
          spreadsheet in Dropbox, read again overnight when it has changed, or now with this button. Every scanned usage line is checked against these lists.
        </div>
      </div>

      <button type="button" data-price-download onClick={download} disabled={Boolean(busy) || !meta}
        style={{ width: '100%', marginBottom: 12, padding: '10px 14px', borderRadius: 10, border: '1px solid #189a85', background: 'white', color: '#189a85', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
        {busy === 'download' ? 'Making the spreadsheet…' : 'Download every list as a spreadsheet'}
      </button>

      <PriceUpload user={user} lists={status?.lists || []} onSaved={load} />

      <form onSubmit={search} style={card}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#042746', marginBottom: 8 }}>Look up a product</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Code, description or rebate" aria-label="Search the price lists"
            style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(26,43,74,0.15)', fontSize: 16 }} />
          <button type="submit" disabled={busy === 'search' || q.trim().length < 2}
            style={{ flex: 'none', padding: '10px 14px', borderRadius: 10, border: '1px solid #189a85', background: 'white', color: '#189a85', fontWeight: 600, fontSize: 13 }}>Search</button>
        </div>
        {results && results.length === 0 && <div style={{ fontSize: 13, color: '#6b7a8d', marginTop: 10 }}>Nothing on any list matches.</div>}
        {results?.map((r, i) => (
          <div key={`${r.list}-${r.code}-${i}`} data-price-row style={{ padding: '8px 0', borderBottom: '1px solid rgba(26,43,74,0.06)', fontSize: 13, color: '#042746' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>{r.code}</strong><strong>{money(r.price)}</strong>
            </div>
            <div style={{ color: '#23313e' }}>{r.description}</div>
            <div style={{ fontSize: 12, color: '#6b7a8d' }}>
              {[r.distributor, r.range, r.type, r.rebate, r.setting, r.supply, r.artg && `ARTG ${r.artg}`].filter(Boolean).join(' · ')}
            </div>
            {r.notes && <div style={{ fontSize: 12, color: '#856404' }}>{r.notes}</div>}
          </div>
        ))}
      </form>
    </div>
  )
}
