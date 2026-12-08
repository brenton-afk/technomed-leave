import React, { useState } from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { selfFundingQuote } from '../../clinicalPlan/parse.js'

/**
 * A self-funding booking's quote, opened from Edit booking (Toni via Brent,
 * 8 Dec 2026: "the quote could also be hyperlinked to the portal entry").
 * Shown only when the notes carry "Self funding: QU-0492", the line the
 * portal writes once the quote is sent (api/_quoteAuto.js).
 */
export default function SelfFundingQuote({ notes, auth }) {
  const number = selfFundingQuote(notes)
  const [state, setState] = useState('')
  if (!number) return null

  async function open() {
    // Opened inside the tap, or a phone blocks it; pointed at the quote once known.
    const win = typeof window !== 'undefined' ? window.open('', '_blank') : null
    setState('busy')
    try {
      const res = await fetch(`/api/calendar/today?action=quote-file&number=${encodeURIComponent(number)}`, { headers: auth })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error || 'The quote could not be opened')
      if (win) win.location.href = data.url
      else window.location.href = data.url
      setState('')
    } catch (err) {
      if (win) win.close()
      setState(err.message)
    }
  }

  return (
    <div data-self-funding-quote style={{
      display: 'flex', alignItems: 'center', gap: space.sm, flexWrap: 'wrap',
      background: colour.warningSoft, border: `1px solid ${colour.warningLine}`,
      borderRadius: radius.control, padding: space.sm, marginBottom: space.sm
    }}>
      <span style={{ ...text('bodyStrong'), color: colour.ink, flex: '1 1 auto' }}>
        Self funding — quote {number} sent
      </span>
      <button type="button" data-open-quote onClick={open} disabled={state === 'busy'}
        style={{
          ...text('bodyStrong'), padding: `6px ${space.sm}px`, cursor: 'pointer',
          background: 'white', color: colour.accentDeep,
          border: `1px solid ${colour.accent}`, borderRadius: radius.control
        }}>
        {state === 'busy' ? 'Opening…' : 'Open the quote'}
      </button>
      {state && state !== 'busy' && (
        <span style={{ ...text('caption'), color: colour.danger, flexBasis: '100%' }}>{state}</span>
      )}
    </div>
  )
}
