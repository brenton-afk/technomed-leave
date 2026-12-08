import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normaliseItem } from './_usageCase.js'
import { quantityGaps, quantityGapMessage } from '../src/usageItemCheck.js'

// Brent, 7 Dec 2026: a usage went to the distributor with no quantities on the
// form. "The usage cannot be sent from portal unless the qtys are on the usage
// form. The portal must stop staff from sending and alert them."

const line = extra => normaliseItem({ productName: 'Diplomat pedicle screw', referenceCode: 'AB0321-65045', size: '6.5 x 45', ...extra }, 0)

describe('a quantity not written on the form', () => {
  it('is caught when the quantity space is blank', () => {
    const item = line({ quantity: '' })
    expect(item.quantityMissing).toBe(true)
    expect(item.reviewReasons).toContain('no quantity written on the form')
  })
  it('is caught when the reader says nothing is written, whatever it guessed', () => {
    expect(line({ quantity: '1', quantityWritten: false }).quantityMissing).toBe(true)
    expect(line({ quantity: '1', quantityWritten: 'false' }).quantityMissing).toBe(true)
  })
  it('is not raised when a quantity is written', () => {
    expect(line({ quantity: 'x2', quantityWritten: true }).quantityMissing).toBe(false)
    expect(line({ quantity: '1' }).quantityMissing).toBe(false)
  })
  it('ignores a line that is excluded from the usage', () => {
    const item = normaliseItem({ productName: 'Floseal', quantity: '' }, 0)
    expect(item.excluded).toBe(true)
    expect(quantityGaps([item])).toEqual([])
  })
  it('stays caught however the review edits the line — typing a number does not clear it', () => {
    const item = { ...line({ quantity: '' }), quantity: 2, manualReview: false, reviewReasons: [] }
    expect(quantityGaps([item])).toHaveLength(1)
  })
  it('tells the rep which items and what to do', () => {
    const msg = quantityGapMessage([line({ quantity: '' }), line({ quantity: '', productName: 'Diplomat rod' })])
    expect(msg).toMatch(/No quantity is written on the form for Diplomat pedicle screw, Diplomat rod/)
    expect(msg).toMatch(/Write the quantity beside every item on the form, then scan it again/)
  })
})

describe('nothing is filed or sent without them', () => {
  const agent = readFileSync(join(__dirname, 'usage/agent.js'), 'utf8')
  const screen = readFileSync(join(__dirname, '../src/pages/UsageScan.jsx'), 'utf8')
  it('the server refuses the save, before anything is filed or emailed', () => {
    const save = agent.indexOf('const noQuantity = quantityGaps(caseRecord.items)')
    expect(save).toBeGreaterThan(0)
    expect(agent.slice(save, save + 300)).toMatch(/status\(400\)\.json\(\{ error: quantityGapMessage\(noQuantity\)/)
    // Before the Dropbox filing and the emails.
    expect(save).toBeLessThan(agent.indexOf('const included = caseRecord.items.filter(i => !i.excluded)'))
  })
  it('asks the reader for the quantity exactly as written, never assumed', () => {
    expect(agent).toMatch(/never assume 1 from a sticker/)
    expect(agent).toMatch(/"quantityWritten"/)
  })
  it('the review says so and the send buttons are off until the form is rescanned or each quantity entered', () => {
    expect(screen).toMatch(/data-qty-missing role="alert"/)
    expect(screen).toMatch(/You forgot the quantities/)
    expect(screen).toMatch(/\|\| noQuantity\.length > 0/)
    expect(screen).toMatch(/data-qty-rescan onClick=\{\(\) => setStep\('capture'\)\}/)
  })
})
