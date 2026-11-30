import React from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { outriggerApplies, outriggerOptedOut } from '../../clinicalPlan/outrigger.js'

// ─── "Mariner Outrigger not needed" (Brent, 30 Nov 2026) ─────────────────────
// The Outrigger goes on an extension, revision or connecting case by itself
// (outrigger.js). This tick says not for this one: the caller writes the
// opt-out line into the notes and takes the Outrigger off the kit.
export default function OutriggerOptOut({ procedure, notes, onChange }) {
  if (!outriggerApplies(procedure)) return null
  const off = outriggerOptedOut(notes)
  return (
    <label data-no-outrigger style={{
      display: 'flex', alignItems: 'flex-start', gap: space.sm, cursor: 'pointer',
      background: off ? colour.warningSoft : colour.surface,
      border: `1px solid ${off ? colour.warningLine : colour.line}`,
      borderRadius: radius.control, padding: space.sm, marginBottom: space.md
    }}>
      <input type="checkbox" checked={off} onChange={e => onChange(e.target.checked)}
        style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0, accentColor: colour.accent, fontSize: 16 }} />
      <span>
        <span style={{ ...text('bodyStrong'), color: colour.ink, display: 'block' }}>Mariner Outrigger not needed for this case</span>
        <span style={{ ...text('caption'), color: colour.inkFaint }}>
          {off
            ? 'It will not be put on standby, and stays off when the booking is changed.'
            : 'A revision or extension gets the Outrigger on standby (DNO) by itself.'}
        </span>
      </span>
    </label>
  )
}
