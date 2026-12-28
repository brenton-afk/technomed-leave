import React, { useState } from 'react'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, face, site } from '../../design/tokens.js'
import { displayName } from '../../kit/brands.js'
import { matchesSearch } from '../../kit/moveRequest.js'
import { Mic } from '../voice/VoiceSheet.jsx'
import { useBackLayer } from '../../backButton.js'
import { IconBack } from '../../design/icons.jsx'
import TrayList from './TrayList.jsx'
import KitDocs from './KitDocs.jsx'
import { PLACE_ORDER, setLabel, traysByPlace, caseFor, DIST_SHORT } from '../../kit/systems.js'
import { DISTRIBUTOR_NAMES as DIST_NAME } from '../../clinicalPlan/turnAround.js'
import { CasePick, useCasesAt, EmailPreview } from './moveParts.jsx'
import { todayStr } from '../../clinicalPlan/week.js'

// ─── One system: every tray, by the shelf it is on ──────────────────────────
// Brent, 21 Nov 2026, from the layouts he picked ("Inside a system"): a plain
// header — the system's name with Rename, its distributor and tray count,
// + Add a tray and Documents — then one section per place, "On the shelf at
// Calvary · 5". A set's trays are listed where the set is; a tray moved on
// its own is listed where it now is, marked with where it came from and a
// Back button, and its own set says it is away. Each row is a tick, the name
// and what it holds; opening it shows Move, Edit and Print. Tick several and
// the bar at the bottom moves them together.

const PLACES = { CLV: 'Calvary', RHH: 'RHH', office: 'TM office' }

export default function SystemDetail({ system, distributor = '', canEdit, user, post, onClose, onChanged, onMoveTray, onMoveTrays, onMoveKit, onAddTray, onKitDetails, onRenamed, onSayMove, place = 'all' }) {
  useBackLayer(true, onClose)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [docs, setDocs] = useState(false)
  // Keep a set where it is for the next case (Brent, 30 Nov 2026).
  const [keeping, setKeeping] = useState('')
  // Rename the system itself — the name on its tile (Brent, 21 Nov 2026).
  const [naming, setNaming] = useState(null)
  async function rename() {
    const to = String(naming || '').trim()
    if (!to || to === system.name) { setNaming(null); return }
    setBusy('rename'); setError('')
    try { await post('rename-system', { from: system.name, to }); setNaming(null); onRenamed?.(to); await onChanged?.() } catch (err) { setError(err.message) }
    setBusy('')
  }
  // Opened from a hospital's filter, the system shows that hospital's trays
  // only (Brent, 20 Nov 2026); the rest are one tap away.
  const [showAll, setShowAll] = useState(!place || place === 'all')
  // Find a tray quickly to move it (Brent, 21 Nov 2026): every word must be in
  // the tray's name, its set or where it is — "torque rhh". A search looks at
  // every place.
  const [find, setFind] = useState('')
  const searching = find.trim().length > 0
  const here = p => showAll || searching || p === place
  // Ticked trays, from any of the system's sets (Brent, 21 Dec 2026: "select
  // ANY tray from ANY of the sets and transfer them individually"):
  // { kitId: [tray, …] }. One set's trays go through the ordinary move sheet;
  // trays from several sets go as one move with one email.
  const [picked, setPicked] = useState({})
  const toggle = (kit, tray) => setPicked(p => {
    const now = p[kit.id] || []
    const trays = now.includes(tray) ? now.filter(t => t !== tray) : [...now, tray]
    const out = { ...p, [kit.id]: trays }
    if (!trays.length) delete out[kit.id]
    return out
  })
  const selectedFor = kit => new Set(picked[kit.id] || [])
  const pickedParts = system.kits.filter(k => picked[k.id]?.length).map(k => ({ kit: k, trays: picked[k.id] }))
  const pickedCount = pickedParts.reduce((n, p) => n + p.trays.length, 0)

  const awayFrom = kit => Object.keys(kit.trayAt || {})
  const when = iso => (iso ? new Date(iso).toLocaleDateString('en-AU', { timeZone: 'Australia/Hobart', weekday: 'short', day: 'numeric', month: 'short' }) : '')
  // A TM loan set has no hospital of its own: it is "the TM loan set" wherever it is.
  // A set with a kit label is that kit: "Calvary · Ibbett kit" (Brent, 2 Dec 2026).
  const setName = kit => (kit.kitLabel ? `${PLACES[kit.home] || kit.home} · ${kit.kitLabel}` : kit.kind === 'floating'
    ? `${setLabel(kit) ? `${setLabel(kit)} ` : ''}TM loan set`
    : kit.kind === 'loan' ? `${DIST_SHORT[kit.distributor] || 'Distributor'} loan set`
    : `${PLACES[kit.home] || kit.home}${setLabel(kit) ? ` ${setLabel(kit)}` : ''} set`)
  const counts = traysByPlace(system.kits)
  // What is at a place, said as kits (Brent, 2 Dec 2026: "The number 38 is
  // useless. We need to know the number of diplomat kits"): each set there is
  // a kit, the spares set counts its trays, and trays moved in are counted apart.
  const shelfWords = (sets, movedIn) => {
    const kits = sets.filter(k => !k.spares).length
    const spare = sets.filter(k => k.spares).reduce((n, k) => n + (k.trays || []).filter(t => !(k.trayAt || {})[t]).length, 0)
    const moved = movedIn.reduce((n, g) => n + g.trays.length, 0)
    return [kits ? `${kits} ${kits === 1 ? 'kit' : 'kits'}` : '', spare ? `${spare} spare ${spare === 1 ? 'tray' : 'trays'}` : '',
      moved ? `${moved} ${moved === 1 ? 'tray' : 'trays'} moved in` : ''].filter(Boolean).join(' · ')
  }
  const trayCount = system.kits.reduce((n, k) => n + (k.trays || []).length, 0)

  // Each place: the sets that are there, and trays from other sets moved in.
  const hit = (kit, tray, p) => !searching || matchesSearch(find, `${system.name} ${setName(kit)} ${PLACES[p] || p} ${p} ${tray}`)
  const shownHere = (kit, p) => (kit.trays || []).filter(t => !(kit.trayAt || {})[t] && hit(kit, t, p))
  const places = PLACE_ORDER.filter(here).map(p => ({
    place: p,
    sets: system.kits.filter(k => k.at === p && (!searching || shownHere(k, p).length
      || Object.keys(k.trayAt || {}).some(t => hit(k, t, k.trayAt[t].at)))),
    movedIn: system.kits.filter(k => k.at !== p)
      .map(kit => ({ kit, trays: Object.entries(kit.trayAt || {}).filter(([t, at]) => at.at === p && hit(kit, t, p)).map(([t]) => t) }))
      .filter(g => g.trays.length)
  })).filter(x => x.sets.length || x.movedIn.length)

  async function check(kit) {
    setBusy(kit.id); setError('')
    try { await post('check', { kitId: kit.id, at: kit.at }); await onChanged?.() } catch (err) { setError(err.message) }
    setBusy('')
  }

  const pillBtn = on => ({ ...text('caption'), fontWeight: 600, padding: '6px 12px', borderRadius: radius.pill, cursor: 'pointer', whiteSpace: 'nowrap', ...(on ? face.primary : face.secondary) })
  const bigBtn = on => ({ ...text('bodyStrong'), padding: `${space.sm + 2}px ${space.md}px`, borderRadius: radius.control, cursor: 'pointer', ...(on ? face.navy : face.secondary) })
  const amber = { background: colour.warningSoft, border: `1px solid ${colour.warningLine}`, borderRadius: radius.control }
  // A set belongs to a hospital when it lives there and is not a loan set; at
  // the office every TechnoMed set is at home.
  const isOwn = (kit, p) => kit.kind !== 'loan' && (p === 'office' ? kit.home === 'office' : kit.home === p && kit.kind !== 'floating')
  const setNote = (kit, p) => (kit.longTerm && kit.home === p ? `TechnoMed long-term loan set — lives at ${PLACES[p]}`
    : kit.kind === 'loan'
    ? `${DIST_NAME[kit.distributor] || 'Distributor'} loan set at ${PLACES[p]} — goes back to ${DIST_NAME[kit.distributor] || 'them'}`
    : kit.kind === 'floating'
    ? (p === 'office' ? 'TechnoMed loan set, at home' : `TechnoMed loan set, on loan to ${PLACES[p]}`)
    : kit.home === p ? `Consigned to ${PLACES[p]}` : `Borrowed from ${PLACES[kit.home] || kit.home}`)
  const setCard = loan => ({ background: colour.surface, borderRadius: radius.card, overflow: 'clip',
    border: loan ? `1.5px solid ${colour.warningLine}` : border.hairline, boxShadow: '0 1px 2px rgba(4,39,70,0.06)' })
  const setHead = loan => ({ padding: `${space.sm + 2}px ${space.md}px`, marginBottom: space.xs,
    background: loan ? colour.warningSoft : colour.accentSoft, borderBottom: loan ? `1px solid ${colour.warningLine}` : border.hairlineSoft })
  const kindChip = loan => ({ ...text('micro'), padding: '3px 8px', borderRadius: radius.pill, whiteSpace: 'nowrap',
    background: loan ? colour.warning : colour.accent, color: '#fff' })

  return (
    <Overlay>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 3100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <div role="dialog" aria-label={system.name} className="tm-sheet" style={{
          background: colour.canvas, width: '100%', maxWidth: 560, borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`,
          display: 'flex', flexDirection: 'column', overflowX: 'hidden'
        }}>
          <div style={{ padding: space.md, background: colour.surface, borderBottom: border.hairline, display: 'flex', flexDirection: 'column', gap: space.sm }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
              {/* A solid navy button with a bold arrow (Brent, 22 Nov 2026: "so the arrow is a bit more noticeable") */}
              <button onClick={onClose} aria-label="Back to the kit room" data-system-back style={{
                ...face.navy, width: 44, height: 44, padding: 0, borderRadius: radius.control, flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
              }}><IconBack size={24} strokeWidth={2.6} colour="#fff" /></button>
              <div style={{ flex: 1, minWidth: 0 }}>
                {naming === null ? (
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
                    <div style={{ ...text('title'), color: colour.ink }}>{displayName(system.name)}</div>
                    {canEdit && <button onClick={() => setNaming(system.name)} data-rename-system
                      style={{ background: 'none', border: 'none', padding: 0, ...text('caption'), fontWeight: 600, color: colour.accentDeep, cursor: 'pointer' }}>Rename</button>}
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: space.sm, alignItems: 'center' }}>
                    <input value={naming} onChange={e => setNaming(e.target.value)} aria-label="System name" autoFocus
                      onKeyDown={e => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setNaming(null) }}
                      style={{ flex: 1, minWidth: 0, padding: '8px 10px', ...text('field'), border: border.hairline, borderRadius: radius.control, background: colour.surface, color: colour.ink }} />
                    <button onClick={rename} disabled={busy === 'rename'} style={pillBtn(true)}>{busy === 'rename' ? '…' : 'Save'}</button>
                  </div>
                )}
                <div style={{ ...text('caption'), color: colour.inkFaint }}>
                  {distributor ? `${distributor} · ` : ''}{trayCount} {trayCount === 1 ? 'tray' : 'trays'}
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: canEdit ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: space.sm }}>
              {canEdit && <button onClick={onAddTray} data-add-tray aria-label={`Add a tray to ${system.name}`} style={bigBtn(true)}>+ Add a tray</button>}
              <button onClick={() => setDocs(d => !d)} aria-expanded={docs} data-system-docs style={bigBtn(false)}>{docs ? 'Hide documents' : 'Documents'}</button>
            </div>
            <div style={{ display: 'flex', gap: space.sm }}>
              <input value={find} onChange={e => setFind(e.target.value)} placeholder={`Find a ${system.name} tray`} aria-label="Find a tray" data-find-tray
                type="search" style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '10px 12px', ...text('field'), border: border.hairline, borderRadius: radius.control, background: colour.surface, color: colour.ink }} />
              {onSayMove && (
                <button onClick={onSayMove} aria-label="Say a move" data-say-move-open title="Say a move" style={{
                  width: 44, flexShrink: 0, borderRadius: radius.control, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', ...face.secondary, color: colour.accentDeep
                }}><Mic size={20} /></button>
              )}
            </div>
          </div>

          <div style={{ padding: space.md, overflowY: 'auto', overflowX: 'hidden', flex: 1 }}>
            {error && <div role="alert" style={{ ...text('caption'), color: colour.danger, marginBottom: space.sm }}>{error}</div>}

            {docs && (
              <section data-docs-panel style={{ marginBottom: space.lg, display: 'flex', flexDirection: 'column', gap: space.md }}>
                {system.kits.map(kit => (
                  <div key={kit.id} style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, padding: space.md }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
                      <div style={{ flex: 1, ...text('bodyStrong'), color: colour.ink }}>{setName(kit)}</div>
                      <button onClick={() => onKitDetails?.(kit)} style={pillBtn(false)}>Set details</button>
                    </div>
                    <TrayList kit={kit} canEdit={canEdit} user={user} post={post} onSaved={onChanged} rows={false} />
                    <KitDocs kit={kit} user={user} post={post} onChanged={onChanged} />
                  </div>
                ))}
              </section>
            )}

            {places.map(({ place: p, sets, movedIn }) => {
              const look = site[p] || site.office
              return (
                <section key={p} data-place-section={p} style={{ marginBottom: space.lg, display: 'flex', flexDirection: 'column', gap: space.xs }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: space.sm, paddingBottom: 2 }}>
                    <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: look.ink }} />
                    <h3 data-shelf-heading style={{ margin: 0, flex: 1, ...text('heading'), color: look.ink }}>On the shelf at {PLACES[p]}{shelfWords(sets, movedIn) ? ` · ${shelfWords(sets, movedIn)}` : ''}</h3>
                  </div>

                  {/* Brent, 21 Nov 2026: "The Calvary set is too small … If there's a
                      loan set at Calvary that needs to be really clear … a
                      consignment section and a loan section." Each set is its
                      own card under a coloured header; what belongs to the
                      hospital first, anything on loan to it after. */}
                  {[
                    { key: 'own', title: p === 'office' ? 'At the office' : 'Consignment', note: p === 'office' ? 'TechnoMed’s own and loan sets' : `${PLACES[p]}’s own sets`, kits: sets.filter(k => isOwn(k, p)), moved: [] },
                    // A TM set that lives at a hospital (Brent, 13 Dec 2026: Diplomat MIS at RHH).
                    { key: 'longterm', title: 'Long-term TM loan', note: 'Lives here — stays after a case', kits: sets.filter(k => !isOwn(k, p) && k.longTerm && k.home === p), moved: [] },
                    { key: 'loan', title: 'On loan here', note: 'Brought in for a case — goes back afterwards', kits: sets.filter(k => !isOwn(k, p) && !(k.longTerm && k.home === p)), moved: movedIn }
                  ].filter(g => g.kits.length || g.moved.length).map(g => (
                    <div key={g.key} data-set-group={g.key} style={{ display: 'flex', flexDirection: 'column', gap: space.sm, marginTop: space.xs }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
                        <span style={{ ...text('micro'), textTransform: 'uppercase', color: g.key === 'loan' ? colour.warning : colour.accentDeep }}>{g.title}</span>
                        <span style={{ ...text('caption'), color: colour.inkFaint }}>{g.note}</span>
                      </div>
                      {g.kits.map(kit => (
                        <div key={kit.id} data-system-set={kit.id} style={{ ...setCard(g.key === 'loan') }}>
                          <div data-set-header style={{ ...setHead(g.key === 'loan') }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ ...text('heading'), color: colour.ink }}>{setName(kit)}</div>
                                <div style={{ ...text('caption'), color: colour.inkMuted }}>
                                  {setNote(kit, p)}{kit.away ? ` · here since ${when(kit.away.since)}` : ''}
                                </div>
                                {kit.kitNote && <div data-kit-note style={{ ...text('caption'), color: colour.warning, fontWeight: 600, marginTop: 2 }}>{kit.kitNote}</div>}
                                {caseFor(kit.away || kit.heldFor) && (
                                  <div data-set-case style={{ ...text('bodyStrong'), color: g.key === 'loan' ? colour.warning : colour.ink, marginTop: 2 }}>
                                    For {caseFor(kit.away || kit.heldFor)}
                                  </div>
                                )}
                              </div>
                              <span data-set-kind style={{ ...kindChip(g.key === 'loan') }}>{kit.kind === 'loan' ? `${DIST_SHORT[kit.distributor] || ''} LOAN`.trim() : g.key === 'loan' ? 'LOAN' : kit.kind === 'floating' ? 'TM LOAN' : 'CONSIGNMENT'}</span>
                            </div>
                            <div style={{ display: 'flex', gap: space.sm, flexWrap: 'wrap', marginTop: space.sm }}>
                              {!kit.away && (kit.checkedAt
                                ? <span style={{ ...text('caption'), color: colour.accentDeep, fontWeight: 600, alignSelf: 'center' }}>✓ Checked</span>
                                : <button disabled={busy === kit.id} onClick={() => check(kit)} aria-label={`${setName(kit)}: it's here`}
                                    style={{ ...pillBtn(false), border: `1px solid ${colour.accent}`, color: colour.accentDeep }}>{busy === kit.id ? '…' : "It's here"}</button>)}
                              <button onClick={() => onMoveKit?.(kit)} aria-label={`Move all of the ${setName(kit)}`} style={pillBtn(false)}>{g.key === 'loan' && kit.kind !== 'loan' ? 'Send it back' : 'Move all'}</button>
                              {kit.away && canEdit && (
                                <button data-keep-for-case={kit.id} onClick={() => setKeeping(k => (k === kit.id ? '' : kit.id))}
                                  style={pillBtn(false)}>Keep it here for another case</button>
                              )}
                            </div>
                            {keeping === kit.id && kit.away && (
                              <KeepForCase kit={kit} user={user} post={post}
                                onDone={async () => { setKeeping(''); await onChanged?.() }} onCancel={() => setKeeping('')} />
                            )}
                          </div>
                          <div style={{ padding: `0 ${space.sm}px ${space.sm}px`, display: 'flex', flexDirection: 'column', gap: space.xs }}>
                            <TrayList kit={kit} canEdit={canEdit} user={user} post={post} onSaved={onChanged} compact showWhere={false}
                              except={awayFrom(kit)} only={searching ? shownHere(kit, p) : null} selected={selectedFor(kit)} onSelect={t => toggle(kit, t)}
                              onMoveTray={tray => onMoveTray?.(kit, [tray])} />
                            {awayFrom(kit).filter(t => hit(kit, t, kit.trayAt[t].at)).map(t => (
                              <div key={t} data-away-tray style={{ ...amber, display: 'flex', alignItems: 'center', gap: space.sm, padding: `${space.sm}px ${space.md}px` }}>
                                <span style={{ flex: 1, minWidth: 0, ...text('caption'), color: colour.ink }}>
                                  <strong>{t}</strong> is at {PLACES[kit.trayAt[t].at]}{kit.trayAt[t].byName ? ` · moved by ${kit.trayAt[t].byName}` : ''}{kit.trayAt[t].since ? `, ${when(kit.trayAt[t].since)}` : ''}
                                </span>
                                <button onClick={() => onMoveTray?.(kit, [t], kit.at)} aria-label={`Bring ${t} back`} style={pillBtn(true)}>Back</button>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                      {g.moved.map(({ kit, trays }) => (
                        <div key={kit.id} data-transferred style={{ ...setCard(true) }}>
                          <div data-set-header style={{ ...setHead(true), display: 'flex', alignItems: 'center', gap: space.sm }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ ...text('heading'), color: colour.ink }}>{trays.length === 1 ? trays[0] : `${trays.length} trays`}</div>
                              <div style={{ ...text('caption'), color: colour.inkMuted }}>
                                From the {setName(kit)}{kit.trayAt[trays[0]]?.byName ? ` · moved by ${kit.trayAt[trays[0]].byName}` : ''}{kit.trayAt[trays[0]]?.since ? `, ${when(kit.trayAt[trays[0]].since)}` : ''}
                              </div>
                              {caseFor(kit.trayAt[trays[0]]) && (
                                <div data-set-case style={{ ...text('bodyStrong'), color: colour.warning, marginTop: 2 }}>For {caseFor(kit.trayAt[trays[0]])}</div>
                              )}
                            </div>
                            <button onClick={() => onMoveTray?.(kit, trays, kit.at)} aria-label={`Send ${trays.join(', ')} back to ${PLACES[kit.at]}`} style={pillBtn(true)}>Back</button>
                          </div>
                          <div style={{ padding: `0 ${space.sm}px ${space.sm}px` }}>
                            <TrayList kit={kit} canEdit={canEdit} user={user} post={post} onSaved={onChanged} compact only={trays} showWhere={false}
                              selected={selectedFor(kit)} onSelect={t => toggle(kit, t)}
                              onMoveTray={tray => onMoveTray?.(kit, [tray])} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              )
            })}

            {searching && places.length === 0 && (
              <div data-find-none style={{ ...text('body'), color: colour.inkMuted, textAlign: 'center', padding: space.lg }}>No {system.name} tray matches “{find.trim()}”.</div>
            )}
            {!showAll && !searching && system.kits.some(k => k.at !== place || Object.values(k.trayAt || {}).some(p => p.at !== place)) && (
              <button onClick={() => setShowAll(true)} data-show-all-places
                style={{ ...pillBtn(false), width: '100%', padding: '10px 14px' }}>
                Also show {system.name} at the other places
              </button>
            )}
          </div>
          {pickedCount > 0 && (
            <div data-selection-bar style={{ padding: space.md, borderTop: border.hairline, display: 'flex', gap: space.sm, alignItems: 'center', background: colour.surface }}>
              <div style={{ flex: 1, minWidth: 0, ...text('caption'), color: colour.inkMuted }}>
                {pickedCount} {pickedCount === 1 ? 'tray' : 'trays'} ticked{pickedParts.length > 1 ? ` from ${pickedParts.length} sets` : ''}
              </div>
              <button onClick={() => setPicked({})} style={pillBtn(false)}>Clear</button>
              <button data-move-ticked onClick={() => {
                const parts = pickedParts
                setPicked({})
                if (parts.length === 1) onMoveTray?.(parts[0].kit, parts[0].trays)
                else onMoveTrays?.(parts)
              }}
                style={{ ...pillBtn(true), padding: '10px 16px' }}>Move {pickedCount} {pickedCount === 1 ? 'tray' : 'trays'}</button>
            </div>
          )}
        </div>
      </div>
    </Overlay>
  )
}

// ─── Keep it here for another case (Brent, 30 Nov 2026) ─────────────────────
// "Keep this kit on site at RHH and reallocate it to another case for
// Wednesday." The set stays where it is; only the case it is for changes.
// Nothing moves and no email goes.
export function KeepForCase({ kit, user, post, onDone, onCancel }) {
  const [caseId, setCaseId] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [email, setEmail] = useState(null)
  const [body, setBody] = useState('')
  const cases = useCasesAt(kit.at, todayStr(), user?.token)
  const chosen = (cases || []).find(c => c.id === caseId)
  const which = chosen ? { kitId: kit.id, caseDate: chosen.date, surname: chosen.surname, surgeon: chosen.surgeon } : null
  async function draft() {
    if (!which) return
    setSaving(true); setErr('')
    try {
      const r = await post('keep-for-case', { ...which, preview: true })
      if (r?.email) { setEmail(r.email); setBody(r.email.text) } else setErr('No loans contact for this hospital — keep it without an email, or add one in Admin → Supplier notices.')
    } catch (e) { setErr(e.message) }
    setSaving(false)
  }
  async function save(send) {
    if (!which) return
    setSaving(true); setErr('')
    try {
      await post('keep-for-case', send ? { ...which, send: true, text: body } : which)
      await onDone?.()
    } catch (e) { setErr(e.message) }
    setSaving(false)
  }
  const btn = (primaryFace, off) => ({ ...(primaryFace ? face.primary : face.secondary), ...text('bodyStrong'), padding: `${space.sm}px ${space.md}px`, borderRadius: radius.control, opacity: off ? 0.5 : 1, cursor: off ? 'default' : 'pointer' })
  return (
    <div data-keep-sheet style={{ padding: `0 ${space.md}px ${space.md}px` }}>
      {!email && <CasePick to={kit.at} cases={cases} value={caseId} onChange={setCaseId} />}
      {email && (
        <div data-keep-email>
          <EmailPreview email={email} body={body} onBody={setBody} />
        </div>
      )}
      {err && <div style={{ ...text('caption'), color: colour.danger, marginTop: space.xs }}>{err}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>
        {!email ? (
          <>
            <button data-keep-draft disabled={!chosen || saving} onClick={draft} style={btn(true, !chosen || saving)}>
              {saving ? 'Drafting…' : 'Next: email the loans team'}
            </button>
            <button data-keep-save disabled={!chosen || saving} onClick={() => save(false)} style={btn(false, !chosen || saving)}>
              Keep it here without an email
            </button>
          </>
        ) : (
          <>
            <button data-keep-send disabled={saving} onClick={() => save(true)} style={btn(true, saving)}>
              {saving ? 'Sending…' : 'Send and keep it here'}
            </button>
            <button data-keep-save disabled={saving} onClick={() => save(false)} style={btn(false, saving)}>
              Keep it here without an email
            </button>
          </>
        )}
        <button onClick={onCancel} style={btn(false, false)}>Cancel</button>
      </div>
      <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.xs }}>
        Nothing moves. The email is sent only when you tap Send.
      </div>
    </div>
  )
}
