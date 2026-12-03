import React, { useState } from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { inSituSet, inSituFor, notesWithInSitu } from '../../clinicalPlan/priorImplants.js'

// ─── What is in situ, set by hand (Brent, 3 Dec 2026: "Need to be able to
// adjust Insitu in the booking somewhere") ───────────────────────────────────
// The card's "In situ?" comes from the booking's words (an extension, a
// revision …). Here it is answered: a system or maker tapped or typed writes
// "In situ: Diplomat" into the notes (the card then says "Diplomat in situ"),
// "Nothing in situ" takes the tag off, Clear goes back to what the words say.
// Saved with the booking, like every other notes line.
const CHOICES = ['Diplomat', 'Mariner', 'Reform', 'Lonestar', 'Firebird', 'Dakota', 'Medtronic', 'Stryker', 'Synthes', 'Globus']

const pill = on => ({
  ...text('caption'), fontWeight: 700, cursor: 'pointer', minHeight: 36,
  padding: '6px 12px', borderRadius: 999,
  background: on ? colour.accentSoft : colour.surface,
  color: on ? colour.ink : colour.inkMuted,
  border: `1px solid ${on ? colour.accent : colour.line}`
})

export default function InSituPicker({ words = '', notes = '', kit = '', onChange }) {
  const set = inSituSet(notes)
  // The same answer the card gives, a removal's own kit included.
  const found = inSituFor({ operation: words, notes: String(notes || '').split('\n'), kit })
  const reason = found.inSitu
  const fromWords = !set.what && !set.nothing ? found.note : null
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')

  const summary = set.what ? `${set.what} in situ`
    : set.nothing ? 'Nothing in situ'
    : fromWords || (reason ? `In situ? — ${reason}, not checked` : 'Nothing noted')
  const apply = v => onChange(notesWithInSitu(notes, v))

  return (
    <div data-in-situ-edit style={{
      marginBottom: space.md, padding: `${space.sm}px ${space.md}px`,
      borderRadius: radius.control, background: colour.surface,
      border: `1px solid ${reason && !set.what && !set.nothing && !fromWords ? colour.warningLine : colour.line}`
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space.sm }}>
        <span style={{ ...text('micro'), textTransform: 'uppercase', color: colour.inkFaint }}>In situ</span>
        <span data-in-situ-summary style={{ ...text('bodyStrong'), color: colour.ink, flex: 1 }}>{summary}</span>
        <button type="button" data-in-situ-change aria-label="Change what is in situ" onClick={() => setOpen(o => !o)} style={pill(open)}>
          {open ? 'Done' : 'Change'}
        </button>
      </div>
      {open && (
        <div style={{ marginTop: space.sm }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {CHOICES.map(c => (
              <button key={c} type="button" data-in-situ-choice={c} aria-pressed={set.what === c}
                onClick={() => apply(set.what === c ? {} : { what: c })} style={pill(set.what === c)}>{c}</button>
            ))}
            <button type="button" data-in-situ-nothing aria-pressed={set.nothing}
              onClick={() => apply(set.nothing ? {} : { nothing: true })} style={pill(set.nothing)}>Nothing in situ</button>
            {(set.what || set.nothing) && (
              <button type="button" data-in-situ-clear onClick={() => apply({})} style={pill(false)}>Clear</button>
            )}
          </div>
          <form style={{ display: 'flex', gap: 6, marginTop: space.sm }}
            onSubmit={e => { e.preventDefault(); if (typed.trim()) { apply({ what: typed }); setTyped('') } }}>
            <input data-in-situ-typed value={typed} onChange={e => setTyped(e.target.value)}
              placeholder="Something else — e.g. Medtronic CD Horizon"
              style={{ ...text('body'), flex: 1, minWidth: 0, fontSize: 16, padding: '8px 10px',
                borderRadius: radius.control, border: `1px solid ${colour.line}` }} />
            <button type="submit" disabled={!typed.trim()} style={pill(false)}>Set</button>
          </form>
          <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 6 }}>
            Saved in the notes when you tap Save.
          </div>
        </div>
      )}
    </div>
  )
}
