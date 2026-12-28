import React, { useState } from 'react'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { trayPlace } from '../../kit/trayPlaces.js'
import { PLACES, useCasesAt, label, field, primary, secondary, CasePick, EmailPreview, CourierStep } from './moveParts.jsx'

// ─── Trays from any sets, in one move (Brent, 21 Dec 2026) ──────────────────
// "Select ANY tray from ANY of the sets and transfer them individually …
// borrowed torque and reduction, pedicle screws, insertion etc and have the
// emails sent." The same two steps as a kit move — where and when, then the
// exact email, editable — and the courier step after. Each tray keeps the set
// it belongs to, so the kit room shows it as transferred and asks for it back.

const setName = kit => (kit.kitLabel ? `${PLACES[kit.home] || kit.home} · ${kit.kitLabel}` : kit.name)

export default function MoveTraysSheet({ system, picks, user, emailsOn, today, post, onClose, onDone, onMoved, couriers = [], initialTo = '' }) {
  useBackLayer(true, onClose)
  const [chosen, setChosen] = useState(() => picks.map(p => ({ kit: p.kit, trays: [...p.trays] })))
  const [to, setTo] = useState(initialTo)
  const [date, setDate] = useState(today || '')
  const [caseChoice, setCaseChoice] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState(null)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moved, setMoved] = useState(null)
  const [called, setCalled] = useState('')

  const all = picks.flatMap(p => p.trays.map(t => ({ kit: p.kit, tray: t })))
  const ticked = chosen.flatMap(p => p.trays.map(t => ({ kit: p.kit, tray: t })))
  const isOn = (kit, tray) => chosen.some(p => p.kit.id === kit.id && p.trays.includes(tray))
  const flip = (kit, tray) => setChosen(cs => cs.map(p => p.kit.id !== kit.id ? p
    : { ...p, trays: p.trays.includes(tray) ? p.trays.filter(t => t !== tray) : [...p.trays, tray] }))
  const allThere = p => ticked.length > 0 && ticked.every(x => trayPlace(x.kit, x.tray) === p)
  const isReturn = to && ticked.length > 0 && ticked.every(x => x.kit.home === to)
  const cases = useCasesAt(to, today, user?.token, isReturn)
  const chosenCase = (cases || []).find(c => c.id === caseChoice)
  const name = `${system} trays`

  async function next() {
    setBusy(true); setError('')
    try {
      const result = await post('move-trays', {
        parts: chosen.filter(p => p.trays.length).map(p => ({ kitId: p.kit.id, trays: p.trays })),
        to, date, note,
        caseDate: chosenCase?.date || '', surname: chosenCase?.surname || '', surgeon: chosenCase?.surgeon || ''
      })
      setPreview(result); setBody(result.email?.text || '')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  async function confirm(send) {
    setBusy(true); setError('')
    try {
      const result = await post('confirm-trays', { id: preview.id, send, text: body })
      const trays = preview.groups.flatMap(g => g.trays)
      setMoved({ emailed: Boolean(result?.emailed), to: preview.to, from: preview.groups[0]?.from, trays, date: preview.date })
      onMoved?.()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  function callCourier(c) {
    setCalled(c.id)
    const kitId = preview?.groups?.[0]?.kitId
    if (kitId) post('courier-called', { kitId, courierId: c.id }).catch(() => {})
  }

  return (
    <Overlay>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 3250, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <div role="dialog" aria-label={`Move ${name}`} data-move-trays-sheet className="tm-sheet" style={{
          background: colour.canvas, width: '100%', maxWidth: 520, borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`,
          display: 'flex', flexDirection: 'column'
        }}>
          <div style={{ padding: space.md, borderBottom: border.hairline, display: 'flex', alignItems: 'baseline', gap: space.sm }}>
            <div style={{ flex: 1, ...text('heading'), color: colour.ink }}>
              {moved ? 'Book a courier' : preview ? 'Check before it goes' : `Move ${ticked.length} ${system} ${ticked.length === 1 ? 'tray' : 'trays'}`}
            </div>
            <button onClick={moved ? onDone : onClose} style={{ background: 'none', border: 'none', ...text('bodyStrong'), color: colour.inkFaint, cursor: 'pointer' }}>{moved ? 'Close' : 'Cancel'}</button>
          </div>

          <div style={{ padding: space.md, overflowY: 'auto', overflowX: 'hidden', flex: 1 }}>
            {error && <div role="alert" style={{ ...text('caption'), color: colour.danger, marginBottom: space.sm }}>{error}</div>}

            {!moved && !preview && (
              <>
                <div style={{ ...label, marginTop: 0 }}>Trays going · {ticked.length} of {all.length}</div>
                <div style={{ background: colour.surface, border: border.hairline, borderRadius: radius.control }}>
                  {all.map(({ kit, tray }, i) => (
                    <label key={`${kit.id}|${tray}`} data-move-tray={tray} style={{ display: 'flex', gap: space.sm, alignItems: 'center', padding: `${space.sm}px ${space.md}px`, borderTop: i ? border.hairlineSoft : 'none' }}>
                      <input type="checkbox" checked={isOn(kit, tray)} onChange={() => flip(kit, tray)} style={{ width: 18, height: 18, fontSize: 16 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', ...text('body'), color: colour.ink }}>{tray}</span>
                        <span style={{ ...text('caption'), color: colour.inkFaint }}>{setName(kit)} set · now at {PLACES[trayPlace(kit, tray)]}</span>
                      </span>
                    </label>
                  ))}
                </div>

                <div style={label}>Going to</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: space.sm }}>
                  {Object.keys(PLACES).map(p => {
                    const there = allThere(p)
                    const on = to === p
                    return (
                      <button key={p} disabled={there} onClick={() => setTo(p)} aria-pressed={on} data-move-to={p}
                        style={{
                          padding: `${space.md}px ${space.sm}px`, borderRadius: radius.control, cursor: there ? 'default' : 'pointer',
                          border: on ? `2px solid ${colour.accent}` : border.hairline, background: on ? colour.accentSoft : colour.surface,
                          opacity: there ? 0.45 : 1, ...text('bodyStrong'), color: colour.ink
                        }}>
                        {PLACES[p]}
                        <div style={{ ...text('caption'), color: colour.inkFaint }}>{there ? 'there now' : ticked.length && ticked.every(x => x.kit.home === p) ? 'return home' : ''}</div>
                      </button>
                    )
                  })}
                </div>
                {isReturn && (
                  <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.sm }}>
                    A return: the trays go back to their own set, and the hospitals are emailed to close off the transfer.
                  </div>
                )}

                {to && (
                  <>
                    <div style={label}>When</div>
                    <input type="date" value={date} min={today} onChange={e => setDate(e.target.value)} style={{ ...field, fontSize: 16 }} aria-label="Date of the move" />
                    {!isReturn && (to === 'CLV' || to === 'RHH') && <CasePick to={to} cases={cases} value={caseChoice} onChange={setCaseChoice} />}
                    <div style={label}>Note (optional)</div>
                    <textarea value={note} onChange={e => setNote(e.target.value)} rows={2}
                      placeholder="e.g. Going by Jet courier, double bagged" style={{ ...field, fontSize: 16, resize: 'vertical', fontFamily: 'inherit' }} />
                  </>
                )}
              </>
            )}

            {moved && <CourierStep name={system} moved={moved} couriers={couriers} called={called} onCall={callCourier} />}

            {!moved && preview && !preview.email && (
              <div style={{ ...text('body'), color: colour.ink }}>
                These trays move to {PLACES[preview.to]}. No hospital is involved, so nobody is emailed.
              </div>
            )}
            {!moved && preview?.email && (
              <>
                {!emailsOn && (
                  <div style={{ ...text('caption'), background: colour.warningSoft, color: colour.warning, border: `1px solid ${colour.warningLine}`, borderRadius: radius.control, padding: space.sm, marginBottom: space.md }}>
                    Hospital emails are off, so this will <strong>not</strong> be sent. It is what would go once they are turned on.
                  </div>
                )}
                <EmailPreview email={preview.email} body={body} onBody={setBody} />
              </>
            )}
          </div>

          <div style={{ padding: space.md, borderTop: border.hairline, display: 'grid', gap: space.sm }}>
            {moved && <button onClick={onDone} style={primary(false)} data-courier-done>{called ? 'Done' : 'No courier needed'}</button>}
            {!moved && !preview && (
              <button disabled={!to || busy || !ticked.length} onClick={next} style={primary(!to || busy || !ticked.length)} data-move-trays-next>
                {busy ? 'Working…' : 'Next: check the email'}
              </button>
            )}
            {!moved && preview && preview.email && emailsOn && (
              <button disabled={busy} onClick={() => confirm(true)} style={primary(busy)} data-move-trays-send>{busy ? 'Sending…' : 'Send email and move'}</button>
            )}
            {!moved && preview && (
              <button disabled={busy} onClick={() => confirm(false)} style={preview.email && emailsOn ? secondary : primary(busy)}>
                {preview.isReturn ? 'Mark returned' : preview.email ? 'Move without emailing' : 'Move'}
              </button>
            )}
            {!moved && preview && (
              <button disabled={busy} onClick={() => setPreview(null)} style={{ ...secondary, border: 'none', background: 'none' }}>Back</button>
            )}
          </div>
        </div>
      </div>
    </Overlay>
  )
}
