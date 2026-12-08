// ─── Report an incident, option A (Brent, 1 Dec 2026) ────────────────────────
// Three steps, as the mock-up he chose (claude.ai/artifact/D7cc5b326br3z3w8FVQUbH):
// 1 what happened — the case, the kind, the items from its usage; 2 the story —
// chips tapped once (it happened) or twice (looked for, not seen), photos and a
// note; 3 the report written from the taps, every word editable, what goes
// with it and who hears about it. Save only, or Send. The rules are in
// src/incidents/model.js; the store and the send in api/_incidents.js.

import React, { useEffect, useRef, useState } from 'react'
import { Page, Header, Body, Card, Banner, Button, SectionLabel } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { shrink } from '../../chat/photo.js'
import {
  KINDS, STORY, INCIDENT_DISTRIBUTORS, draftReport, stepOneDone, distributorFromItems, hospitalName, longDate
} from '../../incidents/model.js'

const API = '/api/usage/agent?action=incidents'

const blank = () => ({
  kind: '', caseId: '', noCase: false, case: {}, system: '', items: [], story: {}, notes: '',
  distributor: '', report: { title: '', text: '' }, attach: { scan: true, sheet: true }, tell: { distributor: true, hospital: false }
})

const chipStyle = on => ({
  ...text('bodyStrong'), minHeight: 40, padding: '6px 12px', borderRadius: radius.pill, cursor: 'pointer', font: 'inherit',
  ...(on === 1 ? { background: colour.accentSoft, color: colour.accentDeep, border: `2px solid ${colour.accent}` }
    : on === 2 ? { background: colour.canvas, color: colour.inkFaint, border: `1.5px dashed ${colour.inkFainter}`, textDecoration: 'line-through' }
      : { background: colour.surface, color: colour.ink, border: border.hairline })
})

const readAsDataUrl = blob => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(r.result)
  r.onerror = () => reject(new Error('That photo could not be read'))
  r.readAsDataURL(blob)
})

function Steps({ step }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginBottom: space.lg }} aria-hidden="true">
      {[1, 2, 3].map(n => (
        <div key={n} style={{ height: 4, borderRadius: 2, background: n <= step ? colour.accent : colour.line }} />
      ))}
    </div>
  )
}

function CaseFinder({ user, onPick }) {
  const [q, setQ] = useState('')
  const [found, setFound] = useState([])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/usage/agent?action=resupply-find&q=${encodeURIComponent(q.trim())}`,
          { headers: { Authorization: `Bearer ${user?.token}` } })
        const d = await r.json()
        setFound(d.cases || [])
      } catch { setFound([]) }
    }, 300)
    return () => clearTimeout(t)
  }, [q, user?.token])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space.sm }}>
      <label style={{ ...text('caption'), color: colour.inkMuted }}>
        Find the case by patient surname or surgeon
        <input data-incident-find value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. Atallah"
          style={{ ...text('field'), display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, padding: '10px 12px', border: border.hairline, borderRadius: radius.control }} />
      </label>
      {found.map(c => (
        <button key={c.id} type="button" data-incident-case={c.id} onClick={() => onPick(c)}
          style={{ textAlign: 'left', padding: space.md, background: colour.surface, border: border.hairline, borderRadius: radius.control, cursor: 'pointer', font: 'inherit' }}>
          <div style={{ ...text('bodyStrong'), color: colour.ink }}>Pt {c.patientSurname}</div>
          <div style={{ ...text('caption'), color: colour.inkFaint }}>{[c.surgeonSurname, c.hospital, c.date && longDate(c.date)].filter(Boolean).join(' · ')}</div>
        </button>
      ))}
    </div>
  )
}

export default function ReportIncident({ user, id, onClose, onSaved }) {
  const [inc, setInc] = useState(blank)
  const [step, setStep] = useState(1)
  const [usage, setUsage] = useState(null) // { items, scanFiled }
  const [chosenItems, setChosenItems] = useState(new Set())
  const [newPhotos, setNewPhotos] = useState([]) // [{name, data}]
  const [photos, setPhotos] = useState([]) // saved: [{path, name}]
  const [removePhotos, setRemovePhotos] = useState([])
  const [recordId, setRecordId] = useState(id || '')
  const [sent, setSent] = useState(null)
  const [mayEdit, setMayEdit] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [edited, setEdited] = useState(false)
  const fileRef = useRef(null)
  useBackLayer(true, onClose)

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token}` }
  const set = patch => setInc(i => ({ ...i, ...patch }))

  const loadCase = async caseId => {
    const r = await fetch(`${API}&op=case&id=${encodeURIComponent(caseId)}`, { headers })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error || 'That case could not be read')
    setUsage({ items: d.items || [], scanFiled: d.scanFiled })
    return d
  }

  // An existing report: everything as saved.
  useEffect(() => {
    if (!id) return
    ;(async () => {
      try {
        const r = await fetch(`${API}&op=get&id=${encodeURIComponent(id)}`, { headers })
        const d = await r.json()
        if (!r.ok) throw new Error(d.error || 'That report could not be opened')
        const i = d.incident
        setInc({ ...blank(), ...i })
        setPhotos(i.photos || [])
        setSent(i.status === 'sent' ? i.sent : null)
        setMayEdit(d.mayEdit !== false)
        setEdited(Boolean(i.report?.text))
        setStep(i.status === 'sent' || i.report?.text ? 3 : 1)
        if (i.caseId) {
          const u = await loadCase(i.caseId).catch(() => null)
          if (u) setChosenItems(new Set((u.items || []).map((it, n) => n).filter(n => (i.items || []).some(x => x.referenceCode === u.items[n].referenceCode && x.description === u.items[n].description))))
        }
      } catch (err) { setError(err.message) }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const pickCase = async c => {
    setError('')
    try {
      await loadCase(c.id)
      set({ caseId: c.id, noCase: false, case: { patientSurname: c.patientSurname, surgeonSurname: c.surgeonSurname, hospital: c.hospital, date: c.date, folderName: c.folderName }, items: [] })
      setChosenItems(new Set())
    } catch (err) { setError(err.message) }
  }

  const toggleItem = n => {
    const next = new Set(chosenItems)
    if (next.has(n)) next.delete(n); else next.add(n)
    setChosenItems(next)
    const items = (usage?.items || []).filter((_, k) => next.has(k))
    set({ items, distributor: distributorFromItems(items) || inc.distributor, system: items[0]?.description?.split(/\s+/).slice(0, 3).join(' ') || '' })
  }

  const tap = chip => set({ story: { ...inc.story, [chip]: ((inc.story[chip] || 0) + 1) % 3 || undefined } })

  const addPhotos = async files => {
    setError('')
    try {
      const out = []
      for (const f of Array.from(files || []).slice(0, 6)) {
        const { blob } = await shrink(f)
        out.push({ name: (f.name || 'photo.jpg').replace(/\.[^.]+$/, '') + '.jpg', data: await readAsDataUrl(blob) })
      }
      setNewPhotos(p => [...p, ...out].slice(0, 6))
    } catch (err) { setError(err.message) }
  }

  const save = async incident => {
    const r = await fetch(`${API}&op=save`, {
      method: 'POST', headers,
      body: JSON.stringify({ id: recordId || undefined, incident, photos: newPhotos, removePhotos })
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'The report could not be saved')
    setRecordId(d.incident.id)
    setPhotos(d.incident.photos || [])
    setNewPhotos([]); setRemovePhotos([])
    onSaved?.()
    return d.incident
  }

  const toStepThree = async () => {
    setError('')
    const next = edited ? inc : { ...inc, report: draftReport(inc) }
    setInc(next)
    setBusy('save')
    try { await save(next); setStep(3) } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  const sendIt = async () => {
    const who = inc.tell?.distributor !== false && inc.distributor
      ? INCIDENT_DISTRIBUTORS.find(d => d.key === inc.distributor)?.name : 'Brent and the clinical team'
    if (!window.confirm(`Send this report to ${who} now?`)) return
    setError(''); setBusy('send')
    try {
      const saved = await save(inc)
      const r = await fetch(`${API}&op=send`, { method: 'POST', headers, body: JSON.stringify({ id: saved.id }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'The report could not be sent')
      setSent(d.incident.sent)
      onSaved?.()
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  const readOnly = Boolean(sent) || !mayEdit
  const groups = STORY[inc.kind] || []
  const distName = INCIDENT_DISTRIBUTORS.find(d => d.key === inc.distributor)?.name
  const hosp = String(inc.case?.hospital || '').toUpperCase()
  const titles = { 1: 'Report an incident', 2: 'Tell the story', 3: sent ? 'Incident report' : 'Check and send' }

  return (
    <Page>
      <Header eyebrow={sent ? 'Sent' : `Step ${step} of 3`} title={titles[step]}
        onBack={() => (step > 1 && !readOnly ? setStep(step - 1) : onClose())} />
      <Body>
        <div data-incident-step={step} style={{ maxWidth: 640 }}>
          <Steps step={step} />
          {error && <div style={{ marginBottom: space.md }}><Banner tone="danger">{error}</Banner></div>}

          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: space.lg }}>
              <section>
                <SectionLabel>Which case?</SectionLabel>
                {inc.caseId ? (
                  <Card style={{ display: 'flex', alignItems: 'center', gap: space.md }}>
                    <div data-incident-chosen-case style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...text('heading'), color: colour.ink }}>Pt {inc.case.patientSurname}</div>
                      <div style={{ ...text('caption'), color: colour.inkFaint }}>
                        {[inc.case.surgeonSurname, inc.case.hospital, inc.case.date && longDate(inc.case.date)].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <button type="button" onClick={() => { set({ caseId: '', case: {}, items: [] }); setUsage(null) }}
                      style={{ ...text('bodyStrong'), color: colour.accentDeep, background: 'none', border: 'none', cursor: 'pointer', minHeight: 44 }}>Change</button>
                  </Card>
                ) : (
                  <>
                    {!inc.noCase && <CaseFinder user={user} onPick={pickCase} />}
                    <label style={{ display: 'flex', alignItems: 'center', gap: space.sm, marginTop: space.sm, ...text('body'), color: colour.inkMuted }}>
                      <input type="checkbox" data-incident-no-case checked={inc.noCase} onChange={e => set({ noCase: e.target.checked })}
                        style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent }} />
                      Not about a patient's case
                    </label>
                  </>
                )}
                <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 6 }}>Found from the usage scans. The usage for the case is added for you.</div>
              </section>

              <section>
                <SectionLabel>What happened?</SectionLabel>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: space.sm }}>
                  {KINDS.map(k => (
                    <button key={k.id} type="button" data-incident-kind={k.id} aria-pressed={inc.kind === k.id}
                      onClick={() => set({ kind: k.id, story: inc.kind === k.id ? inc.story : {} })}
                      style={{ ...text('bodyStrong'), minHeight: 52, padding: '8px 10px', textAlign: 'left', borderRadius: radius.control, cursor: 'pointer', font: 'inherit',
                        ...(inc.kind === k.id ? { background: colour.accentSoft, color: colour.accentDeep, border: `2px solid ${colour.accent}` } : { background: colour.surface, color: colour.ink, border: border.hairline }) }}>
                      {k.label}
                    </button>
                  ))}
                </div>
              </section>

              {usage && (
                <section>
                  <SectionLabel>Which items? From the usage</SectionLabel>
                  {usage.items.length ? (
                    <Card style={{ padding: 0 }}>
                      {usage.items.map((it, n) => (
                        <label key={n} data-incident-item={n} style={{ display: 'flex', alignItems: 'center', gap: space.md, padding: `${space.sm + 2}px ${space.md}px`, borderTop: n ? border.hairlineSoft : 'none', ...text('body'), color: colour.ink }}>
                          <input type="checkbox" checked={chosenItems.has(n)} onChange={() => toggleItem(n)} style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent, flex: 'none' }} />
                          <span style={{ flex: 1, minWidth: 0 }}>
                            {[it.description, it.size].filter(Boolean).join(' ')}
                            <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint }}>{[it.referenceCode, `×${it.quantity || 1}`, it.distributor].filter(Boolean).join(' · ')}</span>
                          </span>
                        </label>
                      ))}
                    </Card>
                  ) : <div style={{ ...text('caption'), color: colour.inkFaint }}>No items on this usage.</div>}
                </section>
              )}

              <Button disabled={!stepOneDone(inc)} onClick={() => setStep(2)}>Next: tell the story</Button>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: space.lg }}>
              <div style={{ ...text('caption'), color: colour.inkFaint }}>Tap once if it happened. Tap twice if it was looked for and not seen. A third tap clears it.</div>
              {groups.map(g => (
                <section key={g.title}>
                  <SectionLabel>{g.title}</SectionLabel>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {g.chips.map(c => (
                      <button key={c} type="button" data-incident-chip={c} data-state={inc.story[c] || 0} onClick={() => tap(c)} style={chipStyle(inc.story[c])}>{c}</button>
                    ))}
                  </div>
                </section>
              ))}

              <section>
                <SectionLabel>Whose product?</SectionLabel>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[...INCIDENT_DISTRIBUTORS, { key: '', name: 'None' }].map(d => (
                    <button key={d.key || 'none'} type="button" data-incident-distributor={d.key || 'none'} onClick={() => set({ distributor: d.key })}
                      style={chipStyle(inc.distributor === d.key ? 1 : 0)}>{d.name}</button>
                  ))}
                </div>
              </section>

              <section>
                <SectionLabel>Photos and notes</SectionLabel>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm }}>
                  {photos.filter(p => !removePhotos.includes(p.path)).map(p => (
                    <span key={p.path} style={{ ...text('caption'), padding: '6px 10px', borderRadius: radius.control, background: colour.canvas, border: border.hairline }}>
                      {p.name} <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setRemovePhotos(r => [...r, p.path])} style={{ border: 'none', background: 'none', cursor: 'pointer', color: colour.inkFaint }}>✕</button>
                    </span>
                  ))}
                  {newPhotos.map((p, n) => (
                    <span key={n} style={{ position: 'relative', display: 'inline-flex' }}>
                      <img src={p.data} alt={p.name} style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: radius.control }} />
                      <button type="button" aria-label="Remove photo" onClick={() => setNewPhotos(list => list.filter((_, k) => k !== n))}
                        style={{ ...text('micro'), marginLeft: 4, border: border.hairline, background: colour.surface, borderRadius: radius.pill, cursor: 'pointer', alignSelf: 'flex-start' }}>✕</button>
                    </span>
                  ))}
                  <button type="button" data-incident-add-photo onClick={() => fileRef.current?.click()} aria-label="Add a photo"
                    style={{ ...text('title'), width: 64, height: 64, borderRadius: radius.control, border: `1.5px dashed ${colour.inkFainter}`, background: colour.surface, color: colour.inkMuted, cursor: 'pointer' }}>+</button>
                  <input ref={fileRef} type="file" accept="image/*" multiple hidden style={{ fontSize: 16 }} onChange={e => { addPhotos(e.target.files); e.target.value = '' }} />
                </div>
                <label style={{ ...text('caption'), color: colour.inkMuted }}>
                  Anything else
                  <textarea data-incident-notes value={inc.notes} onChange={e => set({ notes: e.target.value })} rows={4}
                    placeholder="e.g. Anterior column reconstruction planned in one week."
                    style={{ ...text('field'), display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, padding: '10px 12px', border: border.hairline, borderRadius: radius.control, resize: 'vertical' }} />
                </label>
              </section>

              <Button disabled={busy === 'save'} onClick={toStepThree}>{busy === 'save' ? 'Saving…' : 'Next: check the report'}</Button>
            </div>
          )}

          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: space.lg }}>
              {sent && (
                <Banner tone="success">
                  Sent {new Date(sent.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Hobart' })}
                  {sent.byName ? ` by ${sent.byName}` : ''} to {(sent.told || []).join(' and ') || 'Brent and the clinical team'}.
                  {(sent.missed || []).length ? ` Not attached: ${sent.missed.join(', ')}.` : ''}
                </Banner>
              )}
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm }}>
                  <span style={{ ...text('micro'), color: colour.accentDeep }}>INCIDENT REPORT</span>
                  {!readOnly && (
                    <button type="button" data-incident-redraft onClick={() => { set({ report: draftReport(inc) }); setEdited(false) }}
                      style={{ ...text('caption'), color: colour.accentDeep, background: 'none', border: 'none', cursor: 'pointer', minHeight: 32 }}>Write it again from my taps</button>
                  )}
                </div>
                <input data-incident-title value={inc.report.title} readOnly={readOnly} aria-label="Report title"
                  onChange={e => { setEdited(true); set({ report: { ...inc.report, title: e.target.value } }) }}
                  style={{ ...text('field'), fontWeight: 650, width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: readOnly ? 'none' : border.hairline, borderRadius: radius.control, marginBottom: space.sm, color: colour.ink }} />
                <textarea data-incident-text value={inc.report.text} readOnly={readOnly} aria-label="Report"
                  onChange={e => { setEdited(true); set({ report: { ...inc.report, text: e.target.value } }) }}
                  rows={14}
                  style={{ ...text('field'), width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: readOnly ? 'none' : border.hairline, borderRadius: radius.control, resize: 'vertical', color: colour.ink }} />
                {!readOnly && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 6 }}>Written from your taps. Every word can be changed.</div>}
              </Card>

              <Card>
                <SectionLabel>Attached</SectionLabel>
                <div style={{ display: 'flex', flexDirection: 'column', gap: space.sm }}>
                  <div style={{ ...text('body'), color: colour.ink }}>
                    {photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}: ${photos.map(p => p.name).join(', ')}` : 'No photos'}
                  </div>
                  {inc.caseId && (
                    <>
                      <label style={{ display: 'flex', gap: space.sm, alignItems: 'center', ...text('body') }}>
                        <input type="checkbox" data-incident-attach="scan" disabled={readOnly || !usage?.scanFiled} checked={Boolean(inc.attach.scan && usage?.scanFiled)}
                          onChange={e => set({ attach: { ...inc.attach, scan: e.target.checked } })} style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent }} />
                        Usage scan{inc.case.date ? ` · ${longDate(inc.case.date)}` : ''}{usage && !usage.scanFiled ? ' (not filed by the portal)' : ''}
                      </label>
                      <label style={{ display: 'flex', gap: space.sm, alignItems: 'center', ...text('body') }}>
                        <input type="checkbox" data-incident-attach="sheet" disabled={readOnly} checked={inc.attach.sheet}
                          onChange={e => set({ attach: { ...inc.attach, sheet: e.target.checked } })} style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent }} />
                        Usage sheet{distName ? ` (${distName}'s items)` : ''}
                      </label>
                    </>
                  )}
                </div>
              </Card>

              <Card>
                <SectionLabel>Who hears about it</SectionLabel>
                <div style={{ display: 'flex', flexDirection: 'column', gap: space.sm }}>
                  {distName && (
                    <label style={{ display: 'flex', gap: space.sm, alignItems: 'center', ...text('body') }}>
                      <input type="checkbox" data-incident-tell="distributor" disabled={readOnly} checked={inc.tell.distributor}
                        onChange={e => set({ tell: { ...inc.tell, distributor: e.target.checked } })} style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent }} />
                      {distName}
                    </label>
                  )}
                  {(hosp === 'RHH' || hosp === 'CLV') && (
                    <label style={{ display: 'flex', gap: space.sm, alignItems: 'center', ...text('body') }}>
                      <input type="checkbox" data-incident-tell="hospital" disabled={readOnly} checked={inc.tell.hospital}
                        onChange={e => set({ tell: { ...inc.tell, hospital: e.target.checked } })} style={{ width: 20, height: 20, fontSize: 16, accentColor: colour.accent }} />
                      {hosp === 'RHH' ? 'RHH CSD' : 'Calvary CSSD'} ({hospitalName(hosp)})
                    </label>
                  )}
                  <div style={{ ...text('caption'), color: colour.inkFaint }}>
                    Brent (incident log) and the clinical team are always copied. Kept in the incident log. Brent decides on any TGA report.
                  </div>
                </div>
              </Card>

              {!readOnly && (
                <div style={{ display: 'flex', gap: space.sm }}>
                  <Button variant="secondary" style={{ flex: 1 }} disabled={Boolean(busy)}
                    onClick={async () => { setError(''); setBusy('save'); try { await save(inc); onClose() } catch (err) { setError(err.message) } finally { setBusy('') } }}>
                    {busy === 'save' ? 'Saving…' : 'Save only'}
                  </Button>
                  <Button style={{ flex: 2 }} disabled={Boolean(busy) || !inc.report.text.trim()} onClick={sendIt}>
                    <span data-incident-send>{busy === 'send' ? 'Sending…' : 'Send report'}</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Body>
    </Page>
  )
}

