import React, { useMemo, useState } from 'react'
import { Overlay, Banner } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, card, face } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { IconBack } from '../../design/icons.jsx'
import { codeKey, placeLoc, HOSPITALS, REASONS, locName } from '../../stock/model.js'
import { fieldStyle as fieldBase, btn, chip, when, PlaceDot } from './parts.jsx'
// Every field 16px, so an iPhone never zooms (src/design/noZoom.test.js).
const fieldStyle = { ...fieldBase, fontSize: 16 }

// ─── A stocktake on a phone (Brent, 10 Dec 2026) ─────────────────────────────
// From the mock-ups PhoneStocktake → PhoneCount → PhoneReview: choose a tray
// or place, count each line (pre-filled with what is expected), then say why
// each difference is there. Save applies the counts as one stocktake, logged
// with who and when, and marks the tray counted.

const stepper = { width: 44, height: 44, borderRadius: radius.control, border: border.hairline, background: colour.surface, ...text('title'), color: colour.ink, cursor: 'pointer', flexShrink: 0 }

export default function StockTake({ data, api, onClose, onDone }) {
  const [loc, setLoc] = useState(null)
  const [step, setStep] = useState('choose')
  const [counts, setCounts] = useState({}) // key → number
  const [extra, setExtra] = useState([]) // keys added while counting
  const [why, setWhy] = useState({}) // key → { reason, note }
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(null)

  const close = () => {
    if (step === 'review') setStep('count')
    else if (step === 'count') { setStep('choose'); setLoc(null) }
    else onClose()
  }
  useBackLayer(true, close)

  const lines = useMemo(() => {
    if (!loc) return []
    const here = data.rows.filter(r => r.loc === loc)
    const keys = [...new Set([...here.map(r => r.key), ...extra])]
    return keys.map(key => {
      const r = here.find(x => x.key === key)
      return { key, expected: r ? r.qty : 0, par: r?.par || 0, meta: data.items[key] || { code: key, description: '' } }
    }).sort((a, b) => (a.meta.diameter ?? 0) - (b.meta.diameter ?? 0) || (a.meta.length ?? 0) - (b.meta.length ?? 0) || String(a.meta.description).localeCompare(String(b.meta.description)))
  }, [data, loc, extra])

  const countOf = l => (counts[l.key] ?? l.expected)
  const diffs = lines.filter(l => countOf(l) !== l.expected)
  const unexplained = diffs.filter(l => !why[l.key]?.reason).length

  function choose(next) { setLoc(next); setCounts({}); setExtra([]); setWhy({}); setStep('count'); setSaved(null); setError('') }
  function change(l, n) { setCounts(c => ({ ...c, [l.key]: Math.max(0, n) })) }
  function addLine() {
    const key = codeKey(adding)
    if (!key || !data.items[key]) return
    if (!lines.some(l => l.key === key)) setExtra(e => [...e, key])
    setAdding('')
  }
  async function save() {
    setBusy(true); setError('')
    try {
      const out = await api('take', {
        loc,
        counts: lines.map(l => ({ key: l.key, qty: countOf(l), expected: l.expected, reason: why[l.key]?.reason || '', note: why[l.key]?.note || '' }))
      })
      setSaved(out.take)
      await onDone?.()
      setStep('choose'); setLoc(null)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  // Everything that can be counted, by hospital.
  const choices = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const all = [
      ...data.places.map(p => ({ loc: placeLoc(p.id), name: p.name, sub: 'Restock / shelf', hospital: p.hospital })),
      ...data.trays.map(t => ({ loc: t.loc, name: t.tray, sub: `${t.system} · ${t.kitName}`, hospital: t.at }))
    ].filter(c => words.every(w => `${c.name} ${c.sub} ${HOSPITALS[c.hospital]}`.toLowerCase().includes(w)))
    return ['CLV', 'RHH', 'office'].map(h => ({ h, list: all.filter(c => c.hospital === h) })).filter(g => g.list.length)
  }, [data, q])
  const countedCount = Object.keys(data.counted || {}).length
  const totalPlaces = data.places.length + data.trays.length

  const title = step === 'choose' ? 'Stocktake' : step === 'count' ? locName(loc, data.trays, data.places) : `${diffs.length} difference${diffs.length === 1 ? '' : 's'} to explain`

  return (
    <Overlay>
      <div role="dialog" aria-label="Stocktake" data-stocktake style={{ position: 'fixed', inset: 0, zIndex: 3200, background: colour.canvas, display: 'flex', flexDirection: 'column' }}>
        <div style={{ background: colour.surface, borderBottom: border.hairline, padding: `calc(env(safe-area-inset-top, 0px) + ${space.sm}px) ${space.md}px ${space.sm}px`, display: 'flex', alignItems: 'center', gap: space.sm }}>
          <button type="button" aria-label="Back" onClick={close} style={{ width: 40, height: 40, borderRadius: radius.control, border: 0, ...face.navy, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}><IconBack size={18} /></button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...text('heading'), color: colour.ink, overflowWrap: 'anywhere' }}>{title}</div>
            <div style={{ ...text('caption'), color: colour.inkFaint }}>
              {step === 'choose' ? `${countedCount} of ${totalPlaces} trays and places counted at least once` : step === 'count' ? `${lines.length} lines · ${diffs.length} different from expected` : unexplained ? `${unexplained} still to explain` : 'All explained'}
            </div>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: space.md }}>
          <div style={{ maxWidth: 640, margin: '0 auto' }}>
            {error && <Banner tone="danger">{error}</Banner>}
            {saved && step === 'choose' && <Banner tone="info">✓ {saved.place} counted — {saved.differences} difference{saved.differences === 1 ? '' : 's'} saved.</Banner>}

            {step === 'choose' && (
              <>
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a tray or place" aria-label="Find a tray or place" style={{ ...fieldStyle, marginBottom: space.md }} />
                {choices.map(g => (
                  <div key={g.h} style={{ marginBottom: space.md }}>
                    <div style={{ ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint, marginBottom: space.xs }}>{HOSPITALS[g.h]}</div>
                    <div style={{ ...card(), overflow: 'hidden' }}>
                      {g.list.map((c, i) => {
                        const done = data.counted?.[c.loc]
                        const n = data.rows.filter(r => r.loc === c.loc).length
                        return (
                          <button type="button" key={c.loc} data-take-place={c.loc} onClick={() => choose(c.loc)}
                            style={{ display: 'flex', alignItems: 'center', gap: space.sm, width: '100%', padding: `${space.sm + 2}px ${space.md}px`, border: 0, borderTop: i ? border.hairlineSoft : 0, background: colour.surface, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
                            <PlaceDot hospital={c.hospital} />
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <span style={{ display: 'block', ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{c.name}</span>
                              <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>{c.sub} · {n} line{n === 1 ? '' : 's'}</span>
                            </span>
                            <span style={{ ...text('caption'), fontWeight: 600, color: done ? colour.accentDeep : colour.inkFainter, textAlign: 'right', flexShrink: 0 }}>{done ? `✓ ${when(done.at)}` : 'Not counted'}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}

            {step === 'count' && (
              <>
                {!lines.length && <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.md }}>Nothing is recorded here yet — add each code you find below.</div>}
                {lines.map(l => {
                  const c = countOf(l)
                  const d = c - l.expected
                  return (
                    <div key={l.key} data-count-line={l.key} style={{ ...card(), padding: `${space.sm}px ${space.sm}px ${space.sm}px ${space.md}px`, marginBottom: space.sm, display: 'flex', alignItems: 'center', gap: space.sm, border: d ? `1.5px solid ${d < 0 ? colour.warningLine : colour.accent}` : border.hairline }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{l.meta.description || l.meta.code}</div>
                        <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>
                          {l.meta.code} · expected {l.expected}{d ? <strong style={{ color: d < 0 ? colour.danger : colour.accentDeep }}> · {d > 0 ? '+' : '−'}{Math.abs(d)}</strong> : null}
                        </div>
                      </div>
                      <button type="button" aria-label="One less" onClick={() => change(l, c - 1)} style={stepper}>−</button>
                      <input data-count-qty value={String(c)} inputMode="numeric" aria-label={`Count of ${l.meta.code}`}
                        onChange={e => change(l, Number(e.target.value.replace(/[^0-9]/g, '') || 0))}
                        style={{ ...fieldStyle, width: 52, padding: '8px 4px', textAlign: 'center' }} />
                      <button type="button" aria-label="One more" onClick={() => change(l, c + 1)} style={stepper}>+</button>
                    </div>
                  )
                })}
                <div style={{ display: 'flex', gap: space.sm, marginTop: space.md }}>
                  <input value={adding} onChange={e => setAdding(e.target.value)} list="tm-stock-codes-take" placeholder="Add a code found here" aria-label="Add a code found here" style={{ ...fieldStyle, flex: 1, minWidth: 0 }} />
                  <datalist id="tm-stock-codes-take">{Object.values(data.items).slice(0, 800).map(i => <option key={i.code} value={i.code}>{i.description}</option>)}</datalist>
                  <button type="button" onClick={addLine} disabled={!data.items[codeKey(adding)]} style={btn(false, { opacity: data.items[codeKey(adding)] ? 1 : 0.5 })}>Add</button>
                </div>
                <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 4 }}>A code the portal has never seen goes in with Add stock first.</div>
              </>
            )}

            {step === 'review' && (
              <>
                {!diffs.length && <div style={{ ...text('body'), color: colour.inkMuted }}>Everything is as expected. Save to mark it counted.</div>}
                {diffs.map(l => {
                  const d = countOf(l) - l.expected
                  const w = why[l.key] || {}
                  return (
                    <section key={l.key} data-diff={l.key} style={{ ...card(), padding: space.md, marginBottom: space.sm }}>
                      <div style={{ display: 'flex', gap: space.sm, alignItems: 'flex-start' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ ...text('bodyStrong'), overflowWrap: 'anywhere' }}>{l.meta.description || l.meta.code}</div>
                          <div style={{ ...text('caption'), color: colour.inkFaint }}>{l.meta.code}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ ...text('title'), color: d < 0 ? colour.danger : colour.accentDeep }}>{d > 0 ? '+' : '−'}{Math.abs(d)}</div>
                          <div style={{ ...text('caption'), color: colour.inkFaint }}>expected {l.expected} · counted {countOf(l)}</div>
                        </div>
                      </div>
                      <div role="group" aria-label="Why" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: `${space.sm}px 0` }}>
                        {REASONS.map(r => (
                          <button type="button" key={r} aria-pressed={w.reason === r} data-reason={r}
                            onClick={() => setWhy(x => ({ ...x, [l.key]: { ...w, reason: w.reason === r ? '' : r } }))}
                            style={{ ...chip(w.reason === r), minHeight: 40 }}>{r}</button>
                        ))}
                      </div>
                      <input value={w.note || ''} onChange={e => setWhy(x => ({ ...x, [l.key]: { ...w, note: e.target.value } }))}
                        placeholder={w.reason === 'Other' ? 'What happened?' : 'A note (optional)'} aria-label={`Note for ${l.meta.code}`} style={fieldStyle} />
                    </section>
                  )
                })}
              </>
            )}
          </div>
        </div>

        {step !== 'choose' && (
          <div style={{ background: colour.surface, borderTop: border.hairline, padding: `${space.sm}px ${space.md}px calc(env(safe-area-inset-bottom, 0px) + ${space.sm}px)` }}>
            <div style={{ maxWidth: 640, margin: '0 auto', display: 'flex', gap: space.sm }}>
              {step === 'count' && <>
                <button type="button" onClick={() => setCounts({})} style={btn(false, { flex: 1 })}>All as expected</button>
                <button type="button" data-take-next onClick={() => setStep('review')} style={btn(true, { flex: 1 })}>{diffs.length ? `Review ${diffs.length}` : 'Done'}</button>
              </>}
              {step === 'review' && (
                <button type="button" data-take-save disabled={busy} onClick={save} style={btn(true, { flex: 1 })}>
                  {busy ? 'Saving…' : unexplained ? `Save (${unexplained} without a reason)` : 'Save the count'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Overlay>
  )
}
