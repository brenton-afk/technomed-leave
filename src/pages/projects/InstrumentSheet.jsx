// ─── Projects → Instrument projects (Brent, 10 Dec 2026) ────────────────────
// "Rationalise all the projects currently outstanding for MAC Surgical into a
// separate page within the portal. An interactive sheet built off the
// spreadsheet we had previously, and pull all data from items I have sent
// recently to projects@technomed."
//
// The same tasks as the Engineering board — a spreadsheet view, not a copy.
// Every cell is written through action=task (PATCH), against the value it
// showed: somebody else's change in the meantime comes back as a 409 and the
// screen asks Use theirs / Keep mine. Suggestions read from projects@ wait at
// the top until Apply. Brent and Ben only (api/_instrumentSheet.js).
// Rules in src/projects/instrumentSheet.js.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Banner, Button, EmptyState, Skeleton, Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { useIsDesktop } from '../../design/viewport.js'
import { useLiveRefresh } from '../../liveRefresh.js'
import { useBackLayer } from '../../backButton.js'
import { othersOn } from '../../projects/model.js'
import { fileKind } from '../../projects/instrumentFiles.js'
import DocViewer from '../../kit/DocViewer.jsx'
import {
  SHEET_COLUMNS, INSTRUMENT_FIELDS, PRIORITIES, sheetRows, filterRows, sortRows, fieldValue, isMac, isOverdue
} from '../../projects/instrumentSheet.js'

const INSTRUMENT_KEYS = INSTRUMENT_FIELDS.map(f => f.key)

// The pipeline, told apart at a glance: one soft wash per stage. Done is the
// accent; "waiting on maker" is the one that needs chasing, so it is amber.
const STAGE_TINT = {
  scoping: { bg: colour.lineSoft, ink: colour.inkMuted },
  design: { bg: '#eaf2fb', ink: '#1d5a9e' },
  maker: { bg: colour.warningSoft, ink: colour.warning },
  customer: { bg: '#f3edf8', ink: '#6b3f8f' },
  production: { bg: '#eaf6fb', ink: '#0e6a86' },
  confirm: { bg: '#fdf6e3', ink: '#8a6100' },
  done: { bg: colour.accentSoft, ink: colour.accentDeep }
}
const tintOf = key => STAGE_TINT[key] || { bg: colour.lineSoft, ink: colour.inkMuted }
const first = n => String(n || '').split(' ')[0]

function api(user) {
  const headers = { Authorization: `Bearer ${user?.token || ''}` }
  return async (url, { method = 'GET', body } = {}) => {
    const res = await fetch(url, {
      method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(json.error || 'The instrument sheet could not be reached'), { status: res.status, json })
    return json
  }
}

const fieldStyle = {
  ...text('field'), width: '100%', boxSizing: 'border-box', padding: `${space.xs}px ${space.sm}px`,
  border: `1px solid ${colour.accent}`, borderRadius: radius.control - 4, background: colour.surface, color: colour.ink
}

/** The editor for one cell — opened by a tap, saved on Enter or leaving it. */
function CellEditor({ col, value, row, staff, onSave, onCancel }) {
  const [v, setV] = useState(value)
  const done = next => { if (String(next) !== String(value)) onSave(next); else onCancel() }
  const keys = e => {
    if (e.key === 'Escape') onCancel()
    if (e.key === 'Enter' && !(col.long && e.shiftKey)) { e.preventDefault(); done(v) }
  }
  if (col.kind === 'status') {
    return (
      <select autoFocus value={v} onChange={e => done(e.target.value)} onBlur={onCancel} style={fieldStyle} data-cell-editor>
        {row.project.columns.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
    )
  }
  if (col.kind === 'person') {
    return (
      <select autoFocus value={v} onChange={e => done(e.target.value)} onBlur={onCancel} style={fieldStyle} data-cell-editor>
        <option value="Unassigned">Unassigned</option>
        {staff.map(n => <option key={n} value={n}>{n}</option>)}
      </select>
    )
  }
  if (col.kind === 'priority') {
    return (
      <select autoFocus value={v || 'normal'} onChange={e => done(e.target.value)} onBlur={onCancel} style={fieldStyle} data-cell-editor>
        {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
      </select>
    )
  }
  if (col.kind === 'date') {
    return <input autoFocus type="date" value={v} onChange={e => setV(e.target.value)} onBlur={() => done(v)} onKeyDown={keys} style={fieldStyle} data-cell-editor />
  }
  if (col.long) {
    return <textarea autoFocus rows={3} value={v} onChange={e => setV(e.target.value)} onBlur={() => done(v)} onKeyDown={keys} style={{ ...fieldStyle, resize: 'vertical' }} data-cell-editor />
  }
  return <input autoFocus value={v} onChange={e => setV(e.target.value)} onBlur={() => done(v)} onKeyDown={keys} style={fieldStyle} data-cell-editor />
}

/** A cell as read: the status a coloured cell, the rest plain text. */
function CellShow({ col, row, today }) {
  if (col.kind === 'status') {
    const t = tintOf(row.column)
    return <span data-status-cell={row.column} style={{ ...text('caption'), fontWeight: 650, display: 'inline-block', background: t.bg, color: t.ink, borderRadius: radius.pill, padding: `2px ${space.sm}px` }}>{row.status}</span>
  }
  if (col.key === 'assignee') {
    const others = othersOn(row.task)
    return <span>{first(row.task.assignee) || '—'}{others.length ? <span style={{ color: colour.inkFaint }}> + {others.map(first).join(', ')}</span> : null}</span>
  }
  if (col.key === 'priority') {
    const p = row.task.priority || 'normal'
    return <span style={{ color: p === 'urgent' ? colour.danger : p === 'low' ? colour.inkFaint : colour.ink, fontWeight: p === 'urgent' ? 650 : 400 }}>{p}</span>
  }
  const v = fieldValue(row.task, col.key, row.project)
  if (col.key === 'due_date' && v && isOverdue(row, today)) return <span style={{ color: colour.danger, fontWeight: 650 }}>{v} · overdue</span>
  return v ? <span>{v}</span> : <span style={{ color: colour.inkFainter }}>—</span>
}

// ─── Files on a project (Brent, 18 Dec 2026) ────────────────────────────────
// "a true one stop shop for instrument modifications": drawings, pictures and
// documents linked from Dropbox by themselves, and anything else uploaded in
// one tap or dropped on. Pictures show as thumbnails; everything opens in the
// portal's viewer. Rules in src/projects/instrumentFiles.js.
const SMALL_UPLOAD = 2.8 * 1024 * 1024
const PIECE = 2 * 1024 * 1024
const KIND_WORD = { picture: 'Picture', drawing: 'Drawing', pdf: 'PDF', sheet: 'Spreadsheet', document: 'Document', file: 'File' }
const asB64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = () => reject(new Error('Could not read that file'))
  r.readAsDataURL(blob)
})
const bytes = n => !n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

function Thumb({ user, id, path, name, onOpen }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true, url = ''
    fetch(`/api/meetings/agent?action=instruments&op=thumb&id=${encodeURIComponent(id)}&path=${encodeURIComponent(path)}`, { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(r => r.ok ? r.blob() : null).then(b => { if (b && live) { url = URL.createObjectURL(b); setSrc(url) } }).catch(() => {})
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [id, path])
  return (
    <button type="button" onClick={onOpen} data-file-thumb title={name}
      style={{ width: '100%', aspectRatio: '1 / 1', border: border.hairline, borderRadius: radius.control, background: colour.canvas, padding: 0, cursor: 'pointer', overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
      {src ? <img src={src} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ ...text('caption'), color: colour.inkFaint }}>Picture</span>}
    </button>
  )
}

function FilesPanel({ row, user, call, onCount }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [up, setUp] = useState(null) // { name, progress }
  const [viewing, setViewing] = useState(null)
  const [drag, setDrag] = useState(false)
  const input = React.useRef(null)
  const load = useCallback(async () => {
    try { const raw = await call(`/api/meetings/agent?action=instruments&op=files&id=${encodeURIComponent(row.id)}`); const out = { files: [], suggest: [], folder: '', ...raw }; setData(out); onCount?.(row.id, out.files.length); setErr('') }
    catch (e) { setErr(e.message) }
  }, [row.id, call])
  useEffect(() => { load() }, [load])

  async function open(f) {
    try { const out = await call(`/api/meetings/agent?action=instruments&op=link&id=${encodeURIComponent(row.id)}&path=${encodeURIComponent(f.path)}`); setViewing(out) }
    catch (e) { setErr(e.message) }
  }
  async function post(body) { return call('/api/meetings/agent?action=instruments', { method: 'POST', body: { id: row.id, ...body } }) }
  async function upload(list) {
    for (const file of [...list]) {
      setUp({ name: file.name, progress: 0 })
      try {
        if (file.size <= SMALL_UPLOAD) await post({ op: 'upload', filename: file.name, data: await asB64(file) })
        else {
          let session = ''
          for (let start = 0; start < file.size; start += PIECE) {
            const end = Math.min(file.size, start + PIECE), last = end >= file.size
            const out = await post({ op: 'upload', piece: true, data: await asB64(file.slice(start, end)), offset: start, session, ...(last ? { last: true, filename: file.name } : {}) })
            if (!last) session = out.session
            setUp({ name: file.name, progress: end / file.size })
          }
        }
      } catch (e) { setErr(`${file.name}: ${e.message}`) }
    }
    setUp(null)
    await load()
  }
  const pictures = (data?.files || []).filter(f => fileKind(f.name) === 'picture')
  const others = (data?.files || []).filter(f => fileKind(f.name) !== 'picture')
  const remove = async f => { if (window.confirm(`Take “${f.name}” off this project? It stays in Dropbox.`)) { await post({ op: 'unlink', path: f.path }).catch(e => setErr(e.message)); load() } }

  return (
    <div data-project-files
      onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); if (e.dataTransfer?.files?.length) upload(e.dataTransfer.files) }}
      style={{ background: colour.surface, border: drag ? `2px dashed ${colour.accent}` : border.hairline, borderRadius: radius.card, padding: space.md, marginBottom: space.lg }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <div style={{ ...text('bodyStrong'), color: colour.ink, flex: 1 }}>Drawings, pictures and documents{data ? ` · ${data.files.length}` : ''}</div>
        <Button data-upload-file onClick={() => input.current?.click()} disabled={Boolean(up)} style={{ width: 'auto', padding: `${space.xs + 2}px ${space.md}px` }}>+ Upload</Button>
        <input ref={input} type="file" multiple hidden data-upload-input style={{ fontSize: 16 }} onChange={e => { if (e.target.files?.length) upload(e.target.files); e.target.value = '' }} />
      </div>
      {up && (
        <div data-upload-progress style={{ marginBottom: space.sm }}>
          <div style={{ ...text('caption'), color: colour.inkMuted }}>Uploading {up.name}… {Math.round(up.progress * 100)}%</div>
          <div style={{ height: 6, background: colour.lineSoft, borderRadius: radius.pill, overflow: 'hidden' }}><div style={{ width: `${Math.max(4, up.progress * 100)}%`, height: '100%', background: colour.accent }} /></div>
        </div>
      )}
      {err && <div role="alert" style={{ ...text('caption'), color: colour.danger, marginBottom: space.sm }}>{err}</div>}
      {!data && !err && <Skeleton height={60} />}
      {data && !data.files.length && <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.sm }}>Nothing yet. Upload a drawing, photo or quote, or drop files here — they go into Dropbox in “{String(data.folder).split('/').pop()}”.</div>}
      {pictures.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: space.xs, marginBottom: space.sm }}>
          {pictures.map(f => <Thumb key={f.path} user={user} id={row.id} path={f.path} name={f.name} onOpen={() => open(f)} />)}
        </div>
      )}
      {others.map(f => (
        <div key={f.path} data-project-file style={{ display: 'flex', alignItems: 'center', gap: space.sm, padding: `${space.xs}px 0`, borderTop: `1px solid ${colour.lineSoft}` }}>
          <button type="button" onClick={() => open(f)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
            <div style={{ ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}>{f.name}</div>
            <div style={{ ...text('caption'), color: colour.inkFaint }}>{[KIND_WORD[fileKind(f.name)], bytes(f.size), f.auto ? 'found in Dropbox' : f.by ? `added by ${first(f.by)}` : ''].filter(Boolean).join(' · ')}</div>
          </button>
          <button type="button" aria-label={`Take ${f.name} off this project`} onClick={() => remove(f)}
            style={{ ...text('caption'), border: 'none', background: 'none', color: colour.inkFaint, cursor: 'pointer', padding: space.xs }}>✕</button>
        </div>
      ))}
      {pictures.length > 0 && (
        <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.xs }}>
          {pictures.map(f => <button key={f.path} type="button" onClick={() => remove(f)} style={{ ...text('caption'), background: 'none', border: 'none', color: colour.inkFaint, cursor: 'pointer', padding: '0 6px 0 0', textDecoration: 'underline' }}>✕ {f.name}</button>)}
        </div>
      )}
      {data?.suggest?.length > 0 && (
        <div data-file-suggestions style={{ marginTop: space.sm, paddingTop: space.sm, borderTop: border.hairline }}>
          <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.xs }}>Found in Dropbox — might be this project's</div>
          {data.suggest.map(f => (
            <div key={f.path} style={{ display: 'flex', alignItems: 'center', gap: space.sm, padding: `${space.xs}px 0` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}>{f.name}</div>
                <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>{f.path.split('/').slice(-2, -1)[0]}</div>
              </div>
              <Button variant="secondary" data-attach-file onClick={async () => { await post({ op: 'attach', path: f.path }).catch(e => setErr(e.message)); load() }}
                style={{ width: 'auto', padding: `${space.xs}px ${space.md}px` }}>Attach</Button>
            </div>
          ))}
        </div>
      )}
      {viewing && <DocViewer name={viewing.name} url={viewing.url} path={viewing.path} rev={viewing.rev} onClose={() => setViewing(null)} />}
    </div>
  )
}

/** One row opened: every field, who is on it, its history and updates. */
function RowSheet({ row, staff, today, onClose, onSave, onAlso, user, call, onCount }) {
  useBackLayer(Boolean(row), onClose)
  const [editing, setEditing] = useState('')
  if (!row) return null
  const log = Array.isArray(row.task.sheetLog) ? [...row.task.sheetLog].reverse() : []
  const comments = Array.isArray(row.task.comments) ? [...row.task.comments].reverse() : []
  const others = othersOn(row.task)
  const label = key => SHEET_COLUMNS.find(c => c.key === key)?.label || key
  return (
    <Overlay>
    <div data-instrument-row-sheet style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(2,27,49,0.45)', display: 'flex', justifyContent: 'flex-end' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ width: '100%', maxWidth: 680, height: '100%', display: 'flex', flexDirection: 'column', background: colour.canvas, boxSizing: 'border-box' }}>
        {/* The head never scrolls and sits below the clock, so Close is always in reach (Brent, 10 Dec 2026). */}
        <div data-row-sheet-head style={{ flex: 'none', display: 'flex', alignItems: 'flex-start', gap: space.sm, background: colour.surface, borderBottom: border.hairline,
          padding: `calc(env(safe-area-inset-top, 0px) + ${space.sm}px) ${space.lg}px ${space.sm}px` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase' }}>{row.project.name}</div>
            <div style={{ ...text('heading'), color: colour.ink, overflowWrap: 'anywhere' }}>{row.task.task}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" data-row-sheet-close
            style={{ ...text('heading'), flex: 'none', width: 44, height: 44, borderRadius: radius.pill, border: border.hairline, background: colour.surface, cursor: 'pointer' }}>✕</button>
        </div>
        <div data-row-sheet-body style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', WebkitOverflowScrolling: 'touch',
          padding: `${space.md}px ${space.lg}px calc(env(safe-area-inset-bottom, 0px) + ${space.xl}px)` }}>
        {call && <FilesPanel row={row} user={user} call={call} onCount={onCount} />}
        <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card }}>
          {SHEET_COLUMNS.map((col, i) => (
            <div key={col.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(96px, 34%) minmax(0, 1fr)', gap: space.sm, padding: `${space.sm}px ${space.md}px`, borderTop: i ? `1px solid ${colour.lineSoft}` : 'none', alignItems: 'start' }}>
              <div style={{ ...text('caption'), color: colour.inkFaint, paddingTop: 2 }}>{col.label}</div>
              <div style={{ ...text('body'), color: colour.ink, minWidth: 0, overflowWrap: 'anywhere', cursor: 'pointer' }}
                data-sheet-field={col.key} onClick={() => setEditing(col.key)}>
                {editing === col.key
                  ? <CellEditor col={col} row={row} staff={staff} value={fieldValue(row.task, col.key, row.project)}
                    onSave={v => { setEditing(''); onSave(row, col.key, v) }} onCancel={() => setEditing('')} />
                  : <CellShow col={col} row={row} today={today} />}
              </div>
            </div>
          ))}
        </div>

        <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', margin: `${space.lg}px 0 ${space.xs}px` }}>Also on it</div>
        <div data-also-on style={{ display: 'flex', flexWrap: 'wrap', gap: space.xs }}>
          {staff.filter(n => n !== row.task.assignee).map(n => {
            const on = others.includes(n)
            return (
              <button key={n} type="button" onClick={() => onAlso(row, on ? others.filter(x => x !== n) : [...others, n])}
                style={{ ...text('caption'), padding: `${space.xs}px ${space.sm}px`, borderRadius: radius.pill, cursor: 'pointer',
                  border: on ? `1px solid ${colour.accent}` : border.hairline, background: on ? colour.accentSoft : colour.surface, color: on ? colour.accentDeep : colour.inkMuted }}>
                {on ? '✓ ' : ''}{first(n)}
              </button>
            )
          })}
        </div>

        {row.task.notes && (<>
          <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', margin: `${space.lg}px 0 ${space.xs}px` }}>Notes</div>
          <div style={{ ...text('body'), color: colour.inkMuted, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.task.notes}</div>
        </>)}

        <div style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', margin: `${space.lg}px 0 ${space.xs}px` }}>History</div>
        <div data-row-history>
          {!log.length && !comments.length && <div style={{ ...text('caption'), color: colour.inkFaint }}>Nothing changed on the sheet yet.</div>}
          {log.map((l, i) => (
            <div key={`l${i}`} style={{ ...text('caption'), color: colour.inkMuted, padding: `${space.xs}px 0`, borderTop: i ? `1px solid ${colour.lineSoft}` : 'none', overflowWrap: 'anywhere' }}>
              <strong>{first(l.by) || 'Someone'}</strong> · {label(l.field)}: {l.from || '—'} → {l.to || '—'} <span style={{ color: colour.inkFainter }}>{String(l.at).slice(0, 10)}</span>
            </div>
          ))}
          {comments.map(c => (
            <div key={c.id} style={{ ...text('caption'), color: colour.inkMuted, padding: `${space.xs}px 0`, borderTop: `1px solid ${colour.lineSoft}`, overflowWrap: 'anywhere' }}>
              <strong>{c.by || 'Update'}</strong> <span style={{ color: colour.inkFainter }}>{String(c.at).slice(0, 10)}</span><br />{c.text}
            </div>
          ))}
        </div>
        <button type="button" onClick={onClose} data-row-sheet-done
          style={{ ...text('bodyStrong'), width: '100%', marginTop: space.lg, padding: `${space.sm}px ${space.md}px`, borderRadius: radius.control, border: border.hairline, background: colour.surface, color: colour.ink, cursor: 'pointer' }}>Close</button>
        </div>
      </div>
    </div>
    </Overlay>
  )
}

/**
 * Option B (Brent, 18 Dec 2026): one row per project with its place on the
 * pipeline as a track of dots — tap a dot to move it there, tap the row to
 * open and edit everything. From claude.ai/artifact/N5Z7GEhnkYz1hXtofomDWJ.
 */
function StageTrack({ row, onStage }) {
  const cols = row.project.columns
  const at = cols.findIndex(c => c.key === row.column)
  const t = tintOf(row.column)
  return (
    <div style={{ minWidth: 0 }}>
      <div data-stage-track style={{ display: 'flex', alignItems: 'center' }}>
        {cols.map((c, i) => (
          <React.Fragment key={c.key}>
            {i > 0 && <span aria-hidden style={{ flex: 1, minWidth: 6, height: 3, background: i <= at ? colour.accent : colour.line }} />}
            <button type="button" data-stage-dot={c.key} title={c.label}
              aria-label={i === at ? `${c.label} (now)` : `Move to ${c.label}`}
              onClick={e => { e.stopPropagation(); if (i !== at) onStage(row, c.key) }}
              style={{ flex: 'none', width: 22, height: 22, padding: 0, borderRadius: '50%', cursor: i === at ? 'default' : 'pointer', display: 'grid', placeItems: 'center',
                border: `2px solid ${i <= at ? colour.accent : colour.line}`, background: i < at ? colour.accent : colour.surface,
                boxShadow: i === at ? `0 0 0 4px ${colour.accentSoft}` : 'none' }}>
              {i === at && <span style={{ width: 8, height: 8, borderRadius: '50%', background: colour.accent }} />}
            </button>
          </React.Fragment>
        ))}
      </div>
      <div style={{ ...text('caption'), fontWeight: 650, color: t.ink, marginTop: 4 }}>{row.status}</div>
    </div>
  )
}

function DueChip({ row, today }) {
  const d = row.task.due_date
  if (!d) return <span style={{ ...text('caption'), color: colour.inkFainter }}>No date</span>
  const late = isOverdue(row, today)
  const shown = new Date(`${d}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
  return <span style={{ ...text('caption'), fontWeight: 650, whiteSpace: 'nowrap', padding: `2px ${space.sm}px`, borderRadius: radius.pill,
    background: late ? colour.dangerSoft : colour.canvas, color: late ? colour.danger : colour.inkMuted }}>{late ? 'Late · ' : ''}{shown}</span>
}

function Pipeline({ rows, today, desktop, fileCounts = {}, onOpen, onStage }) {
  const sub = row => [row.instrument.customer, row.instrument.maker, [first(row.task.assignee), ...othersOn(row.task).map(first)].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
  const files = row => fileCounts[row.id] ? <span data-file-count style={{ ...text('caption'), color: colour.inkMuted, whiteSpace: 'nowrap' }}>{fileCounts[row.id]} file{fileCounts[row.id] === 1 ? '' : 's'}</span> : null
  const urgent = row => row.task.priority === 'urgent' ? <span style={{ color: colour.danger, fontWeight: 800, marginRight: 4 }}>!</span> : null
  return (
    <div data-instrument-pipeline style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, overflow: 'hidden' }}>
      {desktop && (
        <div style={{ display: 'grid', gridTemplateColumns: PIPE_COLS, gap: space.md, padding: `${space.sm}px ${space.md}px`, background: colour.canvas, borderBottom: border.hairline,
          ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint }}>
          <div>Project</div><div>Stage</div><div>Next action</div><div>Due</div>
        </div>
      )}
      {rows.map(row => (
        <div key={row.id} role="button" tabIndex={0} data-instrument-row={row.id}
          onClick={() => onOpen(row.id)} onKeyDown={e => { if (e.key === 'Enter') onOpen(row.id) }}
          style={{ cursor: 'pointer', borderTop: `1px solid ${colour.lineSoft}`, opacity: row.done ? 0.6 : 1,
            ...(desktop
              ? { display: 'grid', gridTemplateColumns: PIPE_COLS, gap: space.md, alignItems: 'center', padding: `${space.sm + 2}px ${space.md}px` }
              : { display: 'grid', gap: space.sm, padding: space.md }) }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{urgent(row)}{row.task.task}</div>
            <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>{sub(row)}</div>
          </div>
          <StageTrack row={row} onStage={onStage} />
          {desktop ? (<>
            <div style={{ ...text('body'), color: colour.inkMuted, overflowWrap: 'anywhere', minWidth: 0 }}>{row.instrument.nextAction || <span style={{ color: colour.inkFainter }}>—</span>}</div>
            <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}><DueChip row={row} today={today} />{files(row)}</div>
          </>) : (
            <div style={{ display: 'flex', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
              <DueChip row={row} today={today} />{files(row)}
              {row.instrument.nextAction && <span style={{ ...text('caption'), color: colour.inkMuted, overflowWrap: 'anywhere', flex: '1 1 100%' }}>Next: {row.instrument.nextAction}</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
const PIPE_COLS = 'minmax(0, 2.2fr) minmax(220px, 2fr) minmax(0, 1.8fr) 96px'

/** What a suggestion from projects@ would change, in words. */
function SuggestionCard({ s, rows, busy, onApply, onDismiss }) {
  const target = rows.find(r => r.id === s.taskId)
  const changes = [
    s.column ? `Status → ${(target?.project.columns || []).find(c => c.key === s.column)?.label || s.column}` : '',
    ...Object.entries(s.instrument || {}).map(([k, v]) => `${INSTRUMENT_FIELDS.find(f => f.key === k)?.label || k}: ${v}`)
  ].filter(Boolean)
  return (
    <div data-suggestion={s.id} style={{ background: colour.surface, border: `1px solid ${colour.warningLine}`, borderRadius: radius.card, padding: space.md, minWidth: 0 }}>
      <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>{s.from} · {String(s.at).slice(0, 10)} · “{s.subject}”</div>
      <div style={{ ...text('bodyStrong'), color: colour.ink, marginTop: 2, overflowWrap: 'anywhere' }}>
        {s.kind === 'new' ? `New project: ${s.title}` : (target ? target.task.task : 'A row no longer on the sheet')}
      </div>
      {s.note && <div style={{ ...text('body'), color: colour.inkMuted, overflowWrap: 'anywhere' }}>{s.note}</div>}
      {changes.length > 0 && (
        <ul style={{ ...text('caption'), color: colour.inkMuted, margin: `${space.xs}px 0 0`, paddingLeft: space.lg, overflowWrap: 'anywhere' }}>
          {changes.map(c => <li key={c}>{c}</li>)}
        </ul>
      )}
      <div style={{ display: 'flex', gap: space.sm, marginTop: space.sm }}>
        <Button data-suggestion-apply disabled={busy} onClick={onApply} style={{ width: 'auto', padding: `${space.sm}px ${space.lg}px` }}>Apply</Button>
        <Button data-suggestion-dismiss variant="secondary" disabled={busy} onClick={onDismiss} style={{ width: 'auto', padding: `${space.sm}px ${space.lg}px` }}>Dismiss</Button>
      </div>
    </div>
  )
}

function Chip({ on, onClick, children, ...rest }) {
  return (
    <button type="button" onClick={onClick} {...rest}
      style={{ ...text('caption'), fontWeight: 600, padding: `${space.xs + 1}px ${space.md}px`, borderRadius: radius.pill, cursor: 'pointer', whiteSpace: 'nowrap',
        border: on ? `1px solid ${colour.accent}` : border.hairline, background: on ? colour.accent : colour.surface, color: on ? colour.surface : colour.inkMuted }}>
      {children}
    </button>
  )
}

async function downloadSheet(rows, today) {
  const ExcelJS = (await import('exceljs')).default
  const { buildInstrumentWorkbook } = await import('../../projects/instrumentWorkbook.js')
  const wb = buildInstrumentWorkbook(ExcelJS, rows, { today })
  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `Instrument Projects Register ${new Date().toISOString().slice(0, 10)}.xlsx`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export default function InstrumentSheet({ user, onBack }) {
  const call = useMemo(() => api(user), [user?.token])
  const desktop = useIsDesktop()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [editing, setEditing] = useState(null) // { id, key }
  const [openId, setOpenId] = useState(null)
  const [conflict, setConflict] = useState(null)
  const [adding, setAdding] = useState('')
  const [f, setF] = useState({ mac: false, waiting: false, overdue: false, showDone: false, status: '', lead: '', q: '' })
  const [sort, setSort] = useState({ key: 'column', dir: 'asc' })
  // The pipeline (option B) by default; the spreadsheet stays one tap away on a computer.
  const [view, setViewState] = useState(() => { try { return localStorage.getItem('tm_instr_view') === 'table' ? 'table' : 'pipeline' } catch { return 'pipeline' } })
  const setView = v => { setViewState(v); try { localStorage.setItem('tm_instr_view', v) } catch { /* fine */ } }

  const load = useCallback(async () => {
    try {
      setData(await call('/api/meetings/agent?action=instruments&op=sheet'))
      setError('')
    } catch (err) { setError(err.message) }
  }, [call])
  useEffect(() => { load() }, [load])
  // New files in the instrument folders attached by themselves, once a visit.
  useEffect(() => {
    call('/api/meetings/agent?action=instruments', { method: 'POST', body: { op: 'sync' } })
      .then(out => { if (out?.fileCounts) setData(d => d ? { ...d, fileCounts: out.fileCounts } : d) }).catch(() => {})
  }, [call])
  // Not while a cell is open — a refresh must never take the box away mid-word.
  useLiveRefresh(() => { if (!editing && !openId && !conflict) load() }, [load, editing, openId, conflict])

  const today = data?.today || new Date().toISOString().slice(0, 10)
  const allRows = useMemo(() => sheetRows(data?.items || [], data?.projects || []), [data])
  const rows = useMemo(() => sortRows(filterRows(allRows, { ...f, today }), sort.key, sort.dir), [allRows, f, today, sort])
  const staff = data?.staff || []
  const statuses = allRows[0]?.project.columns || []
  const open = allRows.find(r => r.id === openId) || null
  const counts = useMemo(() => ({
    open: allRows.filter(r => !r.done).length,
    mac: allRows.filter(r => !r.done && isMac(r)).length,
    maker: allRows.filter(r => !r.done && r.column === 'maker').length,
    overdue: allRows.filter(r => isOverdue(r, today)).length
  }), [allRows, today])

  const fileCounts = data?.fileCounts || {}

  const replaceItem = item => setData(d => d ? { ...d, items: d.items.map(t => t.id === item.id ? item : t) } : d)

  /** One cell, against the value it showed. */
  async function save(row, key, value, { force } = {}) {
    const seen = force !== undefined ? force : fieldValue(row.task, key, row.project)
    const body = { id: row.id, expect: { [key]: seen } }
    if (INSTRUMENT_KEYS.includes(key)) body.instrument = { [key]: value }
    else if (key === 'alsoAssigned') body.alsoAssigned = value
    else body[key] = value
    setEditing(null)
    try {
      const out = await call('/api/meetings/agent?action=task', { method: 'PATCH', body })
      replaceItem(out.item)
      setNotice('')
    } catch (err) {
      if (err.status === 409 && err.json?.item) {
        replaceItem(err.json.item)
        setConflict({ row, key, mine: value, theirs: err.json.conflict?.now ?? '' })
      } else setNotice(err.message)
    }
  }

  async function act(op, body = {}) {
    setBusy(op); setNotice('')
    try {
      const out = await call('/api/meetings/agent?action=instruments', { method: 'POST', body: { op, ...body } })
      if (op === 'check') setNotice(`Read ${out.read || 0} new email${out.read === 1 ? '' : 's'} on projects@ — ${out.added || 0} suggestion${out.added === 1 ? '' : 's'}${out.waiting ? `, ${out.waiting} more next time` : ''}.`)
      if (op === 'add') setAdding('')
      await load()
    } catch (err) { setNotice(err.message) } finally { setBusy('') }
  }

  const setFilter = patch => setF(prev => ({ ...prev, ...patch }))
  const sortBy = key => setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))

  const filters = (
    <div data-instrument-filters style={{ display: 'flex', flexWrap: 'wrap', gap: space.xs, alignItems: 'center', marginBottom: space.md }}>
      <Chip data-filter-mac on={f.mac} onClick={() => setFilter({ mac: !f.mac })}>MAC Surgical · {counts.mac}</Chip>
      <Chip data-filter-maker on={f.waiting} onClick={() => setFilter({ waiting: !f.waiting })}>Waiting on maker · {counts.maker}</Chip>
      <Chip data-filter-overdue on={f.overdue} onClick={() => setFilter({ overdue: !f.overdue })}>Overdue · {counts.overdue}</Chip>
      <Chip data-filter-done on={f.showDone} onClick={() => setFilter({ showDone: !f.showDone })}>Show done</Chip>
      <select aria-label="Status" data-filter-status value={f.status} onChange={e => setFilter({ status: e.target.value })}
        style={{ ...text('field'), padding: `${space.xs}px ${space.sm}px`, borderRadius: radius.control, border: border.hairline, background: colour.surface, maxWidth: '100%' }}>
        <option value="">Every status</option>
        {statuses.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
      <select aria-label="Lead" data-filter-lead value={f.lead} onChange={e => setFilter({ lead: e.target.value })}
        style={{ ...text('field'), padding: `${space.xs}px ${space.sm}px`, borderRadius: radius.control, border: border.hairline, background: colour.surface, maxWidth: '100%' }}>
        <option value="">Everyone</option>
        {staff.map(n => <option key={n} value={n}>{n}</option>)}
      </select>
      <input type="search" placeholder="Search every word" value={f.q} onChange={e => setFilter({ q: e.target.value })} data-instrument-search
        style={{ ...text('field'), padding: `${space.xs}px ${space.sm}px`, borderRadius: radius.control, border: border.hairline, flex: '1 1 180px', minWidth: 0, boxSizing: 'border-box' }} />
    </div>
  )

  const tools = (
    <div style={{ display: 'flex', gap: space.sm, flexWrap: 'wrap', marginBottom: space.md }}>
      <Button variant="secondary" data-check-projects disabled={busy === 'check'} onClick={() => act('check')} style={{ width: 'auto', padding: `${space.sm}px ${space.md}px` }}>
        {busy === 'check' ? 'Reading projects@…' : 'Check projects@ now'}
      </Button>
      {desktop && (
        <div role="group" aria-label="View" style={{ display: 'inline-flex', border: border.hairline, borderRadius: radius.pill, overflow: 'hidden' }}>
          {[['pipeline', 'Pipeline'], ['table', 'Table']].map(([k, l]) => (
            <button key={k} type="button" data-view={k} aria-pressed={view === k} onClick={() => setView(k)}
              style={{ ...text('caption'), fontWeight: 650, padding: `${space.xs + 2}px ${space.md}px`, border: 'none', cursor: 'pointer',
                background: view === k ? colour.navy : colour.surface, color: view === k ? colour.surface : colour.inkMuted }}>{l}</button>
          ))}
        </div>
      )}
      <Button variant="secondary" data-download-register disabled={!rows.length} onClick={() => downloadSheet(rows, today).catch(err => setNotice(err.message))} style={{ width: 'auto', padding: `${space.sm}px ${space.md}px` }}>
        Download as spreadsheet
      </Button>
    </div>
  )

  const addRow = (
    <form data-add-instrument onSubmit={e => { e.preventDefault(); if (adding.trim()) act('add', { task: adding.trim() }) }}
      style={{ display: 'flex', gap: space.sm, marginTop: space.md }}>
      <input value={adding} onChange={e => setAdding(e.target.value)} placeholder="+ Add a project — e.g. Rod cutter x2 for Calvary"
        style={{ ...text('field'), flex: 1, minWidth: 0, padding: `${space.sm}px ${space.md}px`, borderRadius: radius.control, border: border.hairline, boxSizing: 'border-box' }} />
      <Button type="submit" disabled={!adding.trim() || busy === 'add'} style={{ width: 'auto', padding: `${space.sm}px ${space.lg}px` }}>Add</Button>
    </form>
  )

  const suggestions = data?.suggestions || []

  return (
    <Page className={desktop ? 'tm-wide' : ''}>
      <Header title="Instrument projects" compact onBack={onBack}
        subtitle={data ? `${counts.open} open · ${counts.mac} with MAC Surgical · ${counts.maker} waiting on maker${data.lastRead ? ` · projects@ read ${String(data.lastRead).slice(0, 10)}` : ''}` : 'Loading…'} />
      <div style={{ padding: space.lg, maxWidth: desktop ? 'none' : 720, margin: '0 auto', boxSizing: 'border-box', minWidth: 0 }}>
        {error && <Banner tone="danger">{error}</Banner>}
        {notice && <div style={{ marginBottom: space.md }}><Banner tone="info">{notice}</Banner></div>}

        {conflict && (
          <div data-cell-conflict style={{ marginBottom: space.md, background: colour.warningSoft, border: `1px solid ${colour.warningLine}`, borderRadius: radius.card, padding: space.md }}>
            <div style={{ ...text('bodyStrong'), color: colour.warning }}>Somebody changed this while you had it open</div>
            <div style={{ ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}>
              {SHEET_COLUMNS.find(c => c.key === conflict.key)?.label} on “{conflict.row.task.task}” is now <strong>{conflict.theirs || '(blank)'}</strong>; you wrote <strong>{String(conflict.mine) || '(blank)'}</strong>.
            </div>
            <div style={{ display: 'flex', gap: space.sm, marginTop: space.sm }}>
              <Button data-use-theirs variant="secondary" onClick={() => setConflict(null)} style={{ width: 'auto', padding: `${space.sm}px ${space.lg}px` }}>Use theirs</Button>
              <Button data-keep-mine onClick={() => { const c = conflict; setConflict(null); const fresh = allRows.find(r => r.id === c.row.id) || c.row; save(fresh, c.key, c.mine, { force: c.theirs }) }}
                style={{ width: 'auto', padding: `${space.sm}px ${space.lg}px` }}>Keep mine</Button>
            </div>
          </div>
        )}

        {suggestions.length > 0 && (
          <div data-instrument-suggestions style={{ marginBottom: space.lg }}>
            <div style={{ ...text('micro'), color: colour.warning, textTransform: 'uppercase', marginBottom: space.xs }}>From projects@ — waiting for you · {suggestions.length}</div>
            <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fill, minmax(320px, 1fr))' : 'minmax(0, 1fr)', gap: space.sm }}>
              {suggestions.map(s => (
                <SuggestionCard key={s.id} s={s} rows={allRows} busy={Boolean(busy)}
                  onApply={() => act('apply', { id: s.id })} onDismiss={() => act('dismiss', { id: s.id })} />
              ))}
            </div>
          </div>
        )}

        {tools}
        {filters}

        {!data && !error && <div style={{ display: 'grid', gap: space.sm }}><Skeleton height={44} /><Skeleton height={44} /><Skeleton height={44} /></div>}
        {data && !rows.length && <EmptyState title="Nothing matches" detail="Change the filters, or tick Show done." />}

        {data && rows.length > 0 && desktop && view === 'table' && (
          <div data-instrument-table-box style={{ overflow: 'auto', maxHeight: 'calc(100vh - 260px)', border: border.hairline, borderRadius: radius.card, background: colour.surface }}>
            <table data-instrument-table style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: '100%' }}>
              <thead>
                <tr>
                  {SHEET_COLUMNS.map((col, i) => (
                    <th key={col.key} scope="col" onClick={() => sortBy(col.key)} data-sort={col.key}
                      style={{ ...text('micro'), textTransform: 'uppercase', color: colour.surface, background: colour.navy, textAlign: 'left', cursor: 'pointer',
                        position: 'sticky', top: 0, zIndex: i ? 2 : 3, ...(i ? {} : { left: 0 }), padding: `${space.sm}px ${space.sm}px`, minWidth: col.width, whiteSpace: 'nowrap' }}>
                      {col.label}{sort.key === col.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} data-instrument-row={row.id} style={{ opacity: row.done ? 0.6 : 1 }}>
                    {SHEET_COLUMNS.map((col, i) => {
                      const on = editing?.id === row.id && editing.key === col.key
                      return (
                        <td key={col.key} data-cell={col.key}
                          onClick={() => { if (!on) setEditing({ id: row.id, key: col.key }) }}
                          style={{ ...text('body'), color: colour.ink, verticalAlign: 'top', padding: `${space.xs + 2}px ${space.sm}px`, cursor: 'pointer',
                            borderTop: `1px solid ${colour.lineSoft}`, borderRight: `1px solid ${colour.lineSoft}`, maxWidth: col.width * 1.4, overflowWrap: 'anywhere',
                            ...(i ? { background: colour.surface } : { position: 'sticky', left: 0, zIndex: 1, background: colour.surface, fontWeight: 600, boxShadow: `1px 0 0 ${colour.line}` }) }}>
                          {on
                            ? <CellEditor col={col} row={row} staff={staff} value={fieldValue(row.task, col.key, row.project)}
                              onSave={v => save(row, col.key, v)} onCancel={() => setEditing(null)} />
                            : (i === 0
                              ? <span style={{ display: 'flex', gap: space.xs, alignItems: 'flex-start' }}>
                                <span style={{ flex: 1 }}><CellShow col={col} row={row} today={today} /></span>
                                <button type="button" aria-label="Open the row" data-open-row onClick={e => { e.stopPropagation(); setOpenId(row.id) }}
                                  style={{ ...text('caption'), border: border.hairline, borderRadius: radius.control - 4, background: colour.canvas, cursor: 'pointer', padding: `0 ${space.xs}px` }}>⋯</button>
                              </span>
                              : <CellShow col={col} row={row} today={today} />)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && rows.length > 0 && (!desktop || view === 'pipeline') && (
          <Pipeline rows={rows} today={today} desktop={desktop} fileCounts={fileCounts}
            onOpen={setOpenId} onStage={(row, key) => save(row, 'column', key)} />
        )}

        {data && addRow}
      </div>

      {open && (
        <RowSheet row={open} staff={staff} today={today} onClose={() => setOpenId(null)} user={user} call={call}
          onCount={(id, n) => setData(d => d ? { ...d, fileCounts: { ...(d.fileCounts || {}), [id]: n } } : d)}
          onSave={(row, key, v) => save(row, key, v)}
          onAlso={(row, list) => save(row, 'alsoAssigned', list)} />
      )}
    </Page>
  )
}
