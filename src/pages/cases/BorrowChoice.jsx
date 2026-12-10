import React from 'react'
import { colour, text, space, radius } from '../../design/tokens.js'
import { askBeforeBorrowing } from '../../clinicalPlan/inventory.js'
import { parseKitSupplies } from '../../clinicalPlan/kitSupply.js'
import { kitWithSupplyFor } from '../../clinicalPlan/traumaKits.js'

/**
 * Every system on a kit line with no supply yet whose answer is the question
 * — this case past the hospital's shelf that day (`nth`), with only the other
 * hospital's trauma kit in reach. Choosing writes that supply into the line.
 */
export function KitBorrowQuestions({ kit, hospital, nth = 1, onChange }) {
  const asks = parseKitSupplies(kit)
    .filter(e => !e.supply && !e.navigation)
    .map(e => ({ entry: e, ask: askBeforeBorrowing(e.system, hospital, nth) }))
    .filter(x => x.ask)
  if (!asks.length) return null
  return (
    <div data-kit-borrow-questions style={{
      background: colour.warningSoft, border: `1px solid ${colour.warningLine}`,
      borderRadius: radius.control, padding: space.sm, marginBottom: space.xs
    }}>
      {asks.map(({ entry, ask }) => (
        <div key={entry.system}>
          <div style={{ ...text('caption'), color: colour.ink }}>{ask.reason}</div>
          <BorrowChoice system={entry.system} question={ask.question} choices={ask.choices}
            onChoose={option => onChange(kitWithSupplyFor(kit, entry.system, option))} />
        </div>
      ))}
    </div>
  )
}

/**
 * "Do you want to book a Distributor loan kit, or borrow the RHH kit?" with
 * its two answers as buttons (Brent, 10 Dec 2026: RHH's Mariner and Reform
 * are trauma kits — never taken for a Calvary case unless somebody says so).
 * Used by Add booking, the Inbox card, the kit buttons and Edit booking.
 *
 * `labels` may rename an answer ("Keep the RHH kit" in Edit booking).
 */
export default function BorrowChoice({ question, choices = [], value = '', onChoose, labels = {}, system = '' }) {
  return (
    <div data-borrow-question={system || ''} style={{ marginTop: space.xs }}>
      <div style={{ ...text('caption'), fontWeight: 700, color: colour.ink, marginBottom: 4 }}>
        {system ? `${system}: ` : ''}{question}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {choices.map(option => {
          const on = value === option
          return (
            <button key={option} type="button" aria-pressed={on} data-borrow-choice={option}
              onClick={() => onChoose(option)}
              style={{
                flex: '1 1 40%', minHeight: 36, cursor: 'pointer', borderRadius: radius.control,
                border: `1px solid ${on ? colour.accent : colour.line}`,
                background: on ? colour.accentSoft : colour.surface,
                ...text('caption'), fontWeight: 700, color: on ? colour.accentDeep : colour.ink
              }}>
              {labels[option] || (option === 'Distributor Loan' ? 'Book a Distributor loan' : `Borrow the ${option.replace(' Loan', '')} kit`)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
