import React, { useMemo, useRef, useState } from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { registrarDraft, registrarMessage, levelsFrom, discLevelsFrom, isScrewFixation, smsLink } from '../../usageText.js'
import { systemsInKit } from '../../clinicalPlan/systems.js'
import { inventoryFor } from '../../clinicalPlan/inventory.js'
import { cardScrews, cardLevelText, cardVsUsage, sizeWords } from '../../screwCard.js'
import { shrink } from '../../chat/photo.js'

/** A Blob's base64, without the data: prefix. */
function base64Of(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(new Error('That photo could not be read'))
    reader.readAsDataURL(blob)
  })
}

// ─── The text for the registrar ──────────────────────────────────────────────
// Brent, 4 Nov 2026: "really basic … Pt, system name, screws used (the portal
// should automatically give the rep a list of the levels based on the booking
// … then the rep can add 6.5 x 45mm etc to each level), then the rod length
// used, then if a cross connector was used and if bone graft was used. Also
// include cages (just the sizes)."
//
// A small form that writes the text as it is filled in. Levels come from the
// booking's procedure and can be corrected in the Levels box; a level side left
// blank is left out. Still a draft, never a send: the phone's own messaging app
// opens with it, and the rep chooses who it goes to.

export default function RegistrarText({ caseRecord, booking, user }) {
  const start = useMemo(
    () => registrarDraft(caseRecord, caseRecord?.items || [], booking, { systemsInKit, inventoryFor }),
    [caseRecord, booking])
  const [d, setD] = useState(start)
  const [levelText, setLevelText] = useState(booking?.procedure || caseRecord?.procedure || '')
  const [copied, setCopied] = useState(false)
  // Screw levels are for pedicle / lateral mass fixation only — an ACDF or
  // ALIF gets none unless the rep asks for them (Brent, 9 Nov 2026).
  const [screwRows, setScrewRows] = useState(() => isScrewFixation(booking?.procedure || caseRecord?.procedure || ''))
  const set = (key, value) => { setCopied(false); setD(c => ({ ...c, [key]: value })) }

  // The screw card (Brent, 15 Dec 2026): a photo of the card staff fill in as
  // the screws go in, read into the levels below. The photo is not kept.
  const cardInput = useRef(null)
  const [card, setCard] = useState({ busy: false, error: '', read: null })
  const readCard = async file => {
    if (!file) return
    setCard({ busy: true, error: '', read: null })
    try {
      const { blob } = await shrink(file, { maxSide: 1800, quality: 0.85 })
      const res = await fetch('/api/usage/agent?action=screw-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user?.token || ''}` },
        body: JSON.stringify({ page: { mediaType: 'image/jpeg', data: await base64Of(blob) } })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.card) throw new Error(data.error || 'The card could not be read — try again, or type the sizes in.')
      const read = data.card
      if (!read.levels?.length) throw new Error(read.unsure || 'No levels were found on that photo — try again, or type the sizes in.')
      setCopied(false)
      setScrewRows(true)
      setLevelText(cardLevelText(read))
      setD(c => ({ ...c, screws: cardScrews(read) }))
      setCard({ busy: false, error: '', read })
    } catch (err) {
      setCard({ busy: false, error: err.message || 'The card could not be read.', read: null })
    }
  }
  const mismatch = card.read ? cardVsUsage(card.read, caseRecord?.items || []) : []
  const levels = screwRows ? levelsFrom(levelText) : []
  // An ACDF / ALIF reads by disc level, no sides (Aimee, 7 Dec 2026).
  const discs = screwRows ? [] : discLevelsFrom(levelText)
  const message = registrarMessage({ ...d, levels, discs })
  const addPart = (disc, part) => {
    const now = String(d.atLevel?.[disc] || '').trim()
    set('atLevel', { ...d.atLevel, [disc]: now ? `${now}, ${part}` : part })
  }

  const input = {
    width: '100%', boxSizing: 'border-box', minWidth: 0, minHeight: 40, padding: `6px ${space.sm}px`,
    border: `1px solid ${colour.line}`, borderRadius: radius.control, background: colour.surface,
    ...text('field'), color: colour.ink
  }
  const label = { ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint, display: 'block', marginBottom: 3 }
  const field = (key, name, placeholder) => (
    <label style={{ display: 'block', marginBottom: space.sm }}>
      <span style={label}>{name}</span>
      <input value={d[key] || ''} placeholder={placeholder} onChange={e => set(key, e.target.value)} style={input} />
    </label>
  )

  return (
    <div style={{ background: colour.surface, borderRadius: radius.card, padding: space.md, marginBottom: space.md, border: `1px solid ${colour.line}` }}>
      <div style={{ ...label, marginBottom: space.sm }}>Send to the registrar</div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: space.sm }}>
        {field('patient', 'Patient')}
        {field('consultant', 'Consultant', 'e.g. Mr Fowler')}
      </div>
      {field('system', 'System', 'e.g. Signus Diplomat')}

      <input ref={cardInput} type="file" accept="image/*" capture="environment" hidden style={{ fontSize: 16 }}
        data-screw-card-input onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; readCard(f) }} />
      <button type="button" data-read-screw-card disabled={card.busy} onClick={() => cardInput.current?.click()} style={{
        width: '100%', minHeight: 44, marginBottom: space.sm, borderRadius: radius.control, cursor: card.busy ? 'default' : 'pointer',
        border: `1px dashed ${colour.accent}`, background: colour.accentSoft, ...text('bodyStrong'), color: colour.accent
      }}>{card.busy ? 'Reading the card…' : (card.read ? '📷 Read another screw card' : '📷 Read my screw card')}</button>
      {card.error && (
        <div data-screw-card-error style={{ ...text('caption'), color: colour.danger, marginBottom: space.sm }}>{card.error}</div>
      )}
      {card.read && (
        <div data-screw-card-read style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.sm }}>
          ✓ {card.read.levels.length} level{card.read.levels.length === 1 ? '' : 's'} read from the card — check each box below. The photo is not kept.
          {card.read.unsure ? <div style={{ color: colour.warning }}>Not sure of: {card.read.unsure}</div> : null}
        </div>
      )}
      {mismatch.length > 0 && (
        <div data-screw-card-mismatch style={{
          padding: space.sm, marginBottom: space.sm, borderRadius: radius.control,
          background: colour.warningSoft, border: `1px solid ${colour.warning}`, ...text('caption'), color: colour.ink
        }}>
          <b>The card and the usage don't match</b> — check the card and the usage form:
          {mismatch.map(m => (
            <div key={m.size}>{sizeWords(m.size)}: {m.card} on the card, {m.usage} on the usage</div>
          ))}
        </div>
      )}

      {!screwRows && (
        <button type="button" data-add-screw-levels onClick={() => { setCopied(false); setScrewRows(true) }} style={{
          display: 'block', marginBottom: space.sm, padding: 0, border: 'none', background: 'none', cursor: 'pointer',
          ...text('caption'), color: colour.accent
        }}>+ Add screw levels (fixation only)</button>
      )}
      {(screwRows || discs.length > 0) && (
      <label style={{ display: 'block', marginBottom: space.sm }}>
        <span style={label}>Levels</span>
        <input value={levelText} placeholder={screwRows ? 'e.g. T12-L2' : 'e.g. C5/6, C6/7'} onChange={e => { setCopied(false); setLevelText(e.target.value) }} style={input} />
      </label>
      )}
      {levels.length > 0 && (
        <div style={{ marginBottom: space.sm }}>
          <span style={label}>Screws — leave a side blank if none</span>
          {levels.map(level => (
            <div key={level} style={{ display: 'grid', gridTemplateColumns: '36px repeat(2, minmax(0, 1fr))', gap: space.xs, alignItems: 'center', marginBottom: space.xs }}>
              <span style={{ ...text('bodyStrong'), color: colour.ink }}>{level}</span>
              {['Left', 'Right'].map(side => (
                <input key={side} aria-label={`${level} ${side}`} placeholder={side}
                  value={d.screws?.[`${level} ${side}`] || ''}
                  onChange={e => set('screws', { ...d.screws, [`${level} ${side}`]: e.target.value })}
                  style={input} />
              ))}
            </div>
          ))}
        </div>
      )}

      {discs.length > 0 && (
        <div data-disc-levels style={{ marginBottom: space.sm }}>
          <span style={label}>At each level — tap what went in</span>
          {discs.map(disc => (
            <div key={disc} data-disc-level={disc} style={{ marginBottom: space.sm }}>
              <div style={{ display: 'grid', gridTemplateColumns: '52px minmax(0, 1fr)', gap: space.xs, alignItems: 'center' }}>
                <span style={{ ...text('bodyStrong'), color: colour.ink }}>{disc}</span>
                <input aria-label={disc} placeholder="e.g. cage 16 x 14mm, 2 screws 4.0 x 14mm"
                  value={d.atLevel?.[disc] || ''}
                  onChange={e => set('atLevel', { ...d.atLevel, [disc]: e.target.value })}
                  style={input} />
              </div>
              {(d.parts || []).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, paddingLeft: 56 }}>
                  {d.parts.map(part => (
                    <button key={part} type="button" data-add-part onClick={() => addPart(disc, part)} style={{
                      padding: '4px 8px', borderRadius: radius.pill, cursor: 'pointer',
                      border: `1px solid ${colour.line}`, background: colour.canvas, ...text('caption'), color: colour.ink
                    }}>+ {part}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {field('rods', 'Rods', 'e.g. 150mm straight Ti')}
      <label style={{ display: 'flex', alignItems: 'center', gap: space.sm, minHeight: 40, marginBottom: space.sm, ...text('body'), color: colour.ink }}>
        <input type="checkbox" checked={Boolean(d.crossConnector)} onChange={e => set('crossConnector', e.target.checked)}
          style={{ width: 20, height: 20, fontSize: 16 }} />
        Cross connector used
      </label>
      {field('graft', 'Bone graft', 'e.g. Boost DBM Allograft')}
      {field('cages', 'Cages', 'Sizes only, e.g. 10 x 26mm')}

      <pre style={{
        margin: `${space.xs}px 0 ${space.sm}px`, padding: space.sm, background: colour.canvas, borderRadius: radius.control,
        ...text('caption'), color: colour.ink, whiteSpace: 'pre-wrap', fontFamily: 'inherit'
      }}>{message}</pre>
      <div style={{ display: 'flex', gap: space.sm }}>
        <a href={smsLink(message)} style={{
          flex: 1, textAlign: 'center', padding: `${space.sm}px 0`, borderRadius: radius.control,
          background: colour.accent, color: 'white', ...text('bodyStrong'), textDecoration: 'none'
        }}>Text it</a>
        <button type="button" onClick={() => navigator.clipboard?.writeText(message).then(() => setCopied(true), () => setCopied(false))}
          style={{
            flex: 1, padding: `${space.sm}px 0`, borderRadius: radius.control, cursor: 'pointer',
            border: `1px solid ${colour.line}`, background: 'transparent', ...text('bodyStrong'), color: colour.ink
          }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  )
}
