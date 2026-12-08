// ─── Policies and procedures (Brent, 1 Dec 2026) ─────────────────────────────
// "A resources section … to store documents like policies and procedures so
// they are easily accessible and centralised in one place." Me → Policies &
// procedures: Dropbox /Admin/Policies and Procedures, a section per folder,
// searched, opened in the portal's own viewer (DocViewer, kept on the phone
// once opened). Admins add a document into a section. Served by
// api/guides.js?policies= (api/_policies.js).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Page, Header, Body, Banner, Button, EmptyState, Skeleton, SectionLabel, Card, Overlay } from '../design/Shell.jsx'
import { colour, text, space, radius, border } from '../design/tokens.js'
import { IconFile, IconSearch } from '../design/icons.jsx'
import { useBackLayer } from '../backButton.js'
import DocViewer from '../kit/DocViewer.jsx'
import { hasDoc } from '../kit/docCache.js'
import { pieces } from './Resources.jsx'

const SMALL = 2.8 * 1024 * 1024
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt'
const SAVED = 'tm_policies_v1'

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('Could not read that file'))
    r.readAsDataURL(blob)
  })
}

/** Every word in the title, section or folder. Pure. */
export function matches(doc, section, q) {
  const hay = `${doc.title} ${doc.folder} ${section}`.toLowerCase()
  return String(q || '').toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w))
}

const KIND = { pdf: 'PDF', docx: 'Word', doc: 'Word', xlsx: 'Excel', xls: 'Excel', pptx: 'PowerPoint', ppt: 'PowerPoint', txt: 'Text', csv: 'CSV' }
const kindOf = name => KIND[(String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()] || 'File'
const when = iso => iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Hobart' }) : ''

function AddDocument({ sections, headers, onDone, onClose }) {
  const [section, setSection] = useState(sections[0]?.section || 'General')
  const [other, setOther] = useState('')
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  useBackLayer(true, onClose)

  async function send(what, body) {
    const res = await fetch(`/api/guides?policies=${what}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error || 'Could not add that document')
    return json
  }

  async function upload(file) {
    if (!file) return
    setError(''); setProgress(0)
    const target = { section: section === '__new' ? other.trim() : section, filename: file.name }
    try {
      let out
      if (file.size <= SMALL) out = await send('upload', { ...target, data: await asBase64(file) })
      else {
        let session = ''
        const parts = pieces(file.size)
        for (let i = 0; i < parts.length; i++) {
          const [start, end] = parts[i]
          const last = i === parts.length - 1
          out = await send('upload-part', { data: await asBase64(file.slice(start, end)), offset: start, session, ...(last ? { last: true, ...target } : {}) })
          if (!last) session = out.session
          setProgress(end / file.size)
        }
      }
      onDone(out)
    } catch (err) { setError(err.message); setProgress(null) }
  }

  return (
    <Overlay>
      <div style={{ position: 'fixed', inset: 0, zIndex: 3200, background: 'rgba(4,39,70,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
        <div data-policy-add onClick={e => e.stopPropagation()}
          style={{ width: '100%', maxWidth: 520, background: colour.surface, borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`, padding: space.lg, display: 'flex', flexDirection: 'column', gap: space.md }}>
          <div style={{ ...text('title'), color: colour.ink }}>Add a document</div>
          <label style={{ ...text('caption'), color: colour.inkMuted }}>
            Section
            <select data-policy-section value={section} onChange={e => setSection(e.target.value)}
              style={{ ...text('field'), display: 'block', width: '100%', marginTop: 4, padding: '10px 12px', border: border.hairline, borderRadius: radius.control }}>
              {sections.map(s => <option key={s.section} value={s.section}>{s.section}</option>)}
              {!sections.some(s => s.section === 'General') && <option value="General">General</option>}
              <option value="__new">A new section…</option>
            </select>
          </label>
          {section === '__new' && (
            <input data-policy-new-section value={other} onChange={e => setOther(e.target.value)} placeholder="e.g. Human Resources"
              style={{ ...text('field'), padding: '10px 12px', border: border.hairline, borderRadius: radius.control }} />
          )}
          {error && <Banner tone="danger">{error}</Banner>}
          {progress != null
            ? <div style={{ ...text('body'), color: colour.inkMuted }} data-policy-progress>Uploading… {Math.round(progress * 100)}%</div>
            : <Button disabled={section === '__new' && !other.trim()} onClick={() => fileRef.current?.click()}>Choose the file</Button>}
          <input ref={fileRef} type="file" accept={ACCEPT} hidden style={{ fontSize: 16 }} onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
          <div style={{ ...text('caption'), color: colour.inkFaint }}>Filed in Dropbox → Admin → Policies and Procedures. A file of the same name is kept, not overwritten.</div>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Overlay>
  )
}

export default function Policies({ user, onBack }) {
  const headers = useMemo(() => ({ Authorization: `Bearer ${user?.token}` }), [user?.token])
  const [data, setData] = useState(() => { try { return JSON.parse(localStorage.getItem(SAVED) || 'null') } catch { return null } })
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [viewing, setViewing] = useState(null)
  const [opening, setOpening] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const keep = d => { setData(d); try { localStorage.setItem(SAVED, JSON.stringify({ sections: d.sections, readAt: d.readAt })) } catch { /* fine */ } }
  const load = useCallback(async (fresh = false) => {
    setError(''); setBusy(true)
    try {
      const res = await fetch(`/api/guides?policies=list${fresh ? '&fresh=1' : ''}`, { headers })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'The policies could not be loaded')
      keep(json)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }, [headers])
  useEffect(() => { load() }, [load])

  async function open(doc) {
    setOpening(doc.path); setError('')
    try {
      if (doc.rev && await hasDoc(doc.path, doc.rev)) { setViewing({ name: doc.name, url: '', path: doc.path, rev: doc.rev }); return }
      const res = await fetch(`/api/guides?policies=open&path=${encodeURIComponent(doc.path)}`, { headers })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not open that document')
      setViewing({ name: doc.name, url: json.url, path: json.path || doc.path, rev: json.rev || '' })
    } catch (err) { setError(err.message) } finally { setOpening('') }
  }

  const sections = (data?.sections || [])
    .map(s => ({ ...s, docs: s.docs.filter(d => matches(d, s.section, q)) }))
    .filter(s => s.docs.length)

  return (
    <Page>
      <Header eyebrow="Staff" title="Policies & procedures" onBack={onBack} />
      <Body>
        <div style={{ maxWidth: 720, display: 'flex', flexDirection: 'column', gap: space.md }}>
          <label style={{ position: 'relative', display: 'block' }}>
            <span style={{ position: 'absolute', left: 12, top: 12, color: colour.inkFaint, display: 'inline-flex' }}><IconSearch size={18} /></span>
            <input data-policy-search value={q} onChange={e => setQ(e.target.value)} placeholder="Find a policy or procedure" aria-label="Find a policy or procedure"
              style={{ ...text('field'), width: '100%', boxSizing: 'border-box', padding: '10px 12px 10px 38px', border: border.hairline, borderRadius: radius.control, background: colour.surface }} />
          </label>
          {data?.canUpload && <Button onClick={() => setAdding(true)}><span data-policy-add-open>Add a document</span></Button>}
          {error && <Banner tone="danger">{error}</Banner>}
          {!data && !error && <><Skeleton height={60} /><Skeleton height={60} /></>}
          {data && !sections.length && (
            <EmptyState icon={IconFile} title={q ? 'Nothing matches' : 'No documents yet'}
              detail={q ? 'Try fewer words.' : 'Documents filed in Dropbox → Admin → Policies and Procedures appear here.'} />
          )}
          {sections.map(s => (
            <section key={s.section} data-policy-group={s.section}>
              <SectionLabel>{s.section} · {s.docs.length}</SectionLabel>
              <Card style={{ padding: 0 }}>
                {s.docs.map((d, n) => (
                  <button key={d.path} type="button" data-policy-doc={d.path} onClick={() => open(d)} disabled={opening === d.path}
                    style={{ display: 'flex', alignItems: 'center', gap: space.md, width: '100%', textAlign: 'left', padding: `${space.md}px ${space.md}px`, background: 'none', border: 'none', borderTop: n ? border.hairlineSoft : 'none', cursor: 'pointer', font: 'inherit', minHeight: 56 }}>
                    <span style={{ color: colour.accentDeep, display: 'inline-flex', flex: 'none' }}><IconFile size={22} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{d.title}</span>
                      <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint }}>
                        {[d.folder, kindOf(d.name), d.modified && `updated ${when(d.modified)}`, d.also?.length ? `also as ${d.also.map(a => kindOf(a.name)).join(', ')}` : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span style={{ ...text('caption'), color: colour.accentDeep, flex: 'none' }}>{opening === d.path ? 'Opening…' : 'Open'}</span>
                  </button>
                ))}
              </Card>
            </section>
          ))}
          {data && (
            <div style={{ ...text('caption'), color: colour.inkFaint, textAlign: 'center' }}>
              From Dropbox → Admin → Policies and Procedures{data.readAt ? ` · checked ${when(data.readAt)}` : ''} ·{' '}
              <button type="button" data-policy-refresh onClick={() => load(true)} disabled={busy}
                style={{ ...text('caption'), color: colour.accentDeep, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                {busy ? 'Looking…' : 'Look in Dropbox again'}
              </button>
            </div>
          )}
        </div>
      </Body>
      {viewing && <DocViewer name={viewing.name} url={viewing.url} path={viewing.path} rev={viewing.rev} onClose={() => setViewing(null)} />}
      {adding && data && (
        <AddDocument sections={data.sections || []} headers={headers} onClose={() => setAdding(false)}
          onDone={out => { keep(out); setAdding(false) }} />
      )}
    </Page>
  )
}
