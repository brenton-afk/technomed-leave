import React from 'react'
import { colour, text, radius } from '../../design/tokens.js'

// ─── Loan implants, an add-on beside the instruments' supply ─────────────────
// "Occasionally we require an implant bank of implants only (without
// instruments) … Some cases we might use consignment instruments and loan
// implants" (Brent, 18 Dec 2026). One toggle per system: the instruments keep
// their own supply, and the distributor is asked for the implants only.
export default function LoanImplantsToggle({ system, on, onChange }) {
  return (
    <button type="button" data-loan-implants-toggle={system} aria-pressed={Boolean(on)}
      aria-label={`${system}: plus loan implants`}
      onClick={() => onChange(!on)}
      style={{
        marginTop: 6, width: '100%', minHeight: 36, cursor: 'pointer', padding: '0 8px',
        borderRadius: radius.control,
        border: `1px ${on ? 'solid' : 'dashed'} ${on ? colour.accent : colour.line}`,
        background: on ? colour.accentSoft : colour.surface,
        ...text('caption'), fontWeight: on ? 700 : 400,
        color: on ? colour.accentDeep : colour.inkMuted, textAlign: 'left'
      }}>
      {on ? '✓ ' : '+ '}Loan implants (implant bank, no instruments)
    </button>
  )
}
