// Case tracker: one distributor's status as a chip. Dashed when it comes
// from a scan or the booking rather than being typed.
import React from 'react'
import { colour, text, radius } from '../design/tokens.js'

export const TONES = {
  done: { bg: colour.successSoft, fg: colour.accentDeep, line: 'rgba(24,154,133,0.28)' },
  partial: { bg: colour.warningSoft, fg: colour.warning, line: colour.warningLine },
  backorder: { bg: colour.warningSoft, fg: colour.warning, line: colour.warningLine },
  noted: { bg: colour.warningSoft, fg: colour.warning, line: colour.warningLine },
  owed: { bg: colour.dangerSoft, fg: colour.danger, line: colour.dangerLine },
  sent: { bg: colour.accentSoft, fg: colour.accentDeep, line: 'rgba(24,154,133,0.28)' },
  booked: { bg: colour.canvas, fg: colour.inkMuted, line: colour.line },
  none: { bg: colour.canvas, fg: colour.inkMuted, line: colour.line },
  na: { bg: colour.canvas, fg: colour.inkFainter, line: colour.lineSoft }
}

export function Chip({ status, small }) {
  const t = TONES[status.state] || TONES.none
  return (
    <span data-dist-chip={status.dist} data-state={status.state} title={status.from ? `From the ${status.from === 'resupply' ? 'resupply scan' : status.from === 'usage' ? 'usage scan' : 'booking'}` : undefined}
      style={{ ...text('caption'), display: 'inline-block', padding: small ? '1px 7px' : '2px 8px', borderRadius: radius.pill,
        background: t.bg, color: t.fg, border: `1px ${status.from ? 'dashed' : 'solid'} ${t.line}`, whiteSpace: 'nowrap', fontWeight: 600 }}>
      {status.label}
    </span>
  )
}


// A complete case (Brent, 15 Dec 2026: "make the case green … but the Thani
// and Gupta colours are also green"): the row fades and carries this solid
// green tick, a stronger green than any surgeon's wash.
export const COMPLETE_GREEN = '#15803d'
export function CompleteBadge({ small }) {
  return (
    <span data-complete-badge style={{ ...text('caption'), display: 'inline-flex', alignItems: 'center', gap: 4, padding: small ? '1px 8px' : '2px 10px',
      borderRadius: radius.pill, background: COMPLETE_GREEN, color: '#ffffff', fontWeight: 800, whiteSpace: 'nowrap', letterSpacing: 0.3 }}>
      ✓ COMPLETE
    </span>
  )
}
