import React from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { cageApplies, cageOptedOut } from '../../clinicalPlan/autoCage.js'

// ─── "No cage for this case" (Brent, 15 Dec 2026) ───────────────────────────
// A PLIF / TLIF gets the surgeon's cage by itself (autoCage.js). This tick
// says not for this one: the caller writes the opt-out line into the notes and
// takes the cage off the kit, so the next save does not put it back.
export default function CageOptOut({ procedure, notes, onChange }) {
  if (!cageApplies(procedure)) return null
  const off = cageOptedOut(notes)
  return (
    <label data-no-cage style={{
      display: 'flex', alignItems: 'flex-start', gap: space.sm, cursor: 'pointer',
      background: off ? colour.warningSoft : colour.surface,
      border: `1px solid ${off ? colour.warningLine : colour.line}`,
      borderRadius: radius.control, padding: space.sm, marginBottom: space.md
    }}>
      <input type="checkbox" checked={off} onChange={e => onChange(e.target.checked)}
        style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0, accentColor: colour.accent, fontSize: 16 }} />
      <span>
        <span style={{ ...text('bodyStrong'), color: colour.ink, display: 'block' }}>No cage for this case</span>
        <span style={{ ...text('caption'), color: colour.inkFaint }}>
          {off
            ? 'No cage will be added, and it stays off when the booking is changed.'
            : 'A PLIF or TLIF gets a cage by itself. Tick this to leave it off.'}
        </span>
      </span>
    </label>
  )
}
