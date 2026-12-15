import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Ben, 24 Nov 2026: a BMD cage's size had to be scrolled across on the review.
// The size gets the room, the quantity is a narrow box, and the size box grows.
const src = readFileSync(join(__dirname, 'UsageScan.jsx'), 'utf8')

describe('usage review: size and quantity', () => {
  it('puts size beside a narrow quantity box', () => {
    expect(src).toMatch(/data-size-row[^>]*gridTemplateColumns: 'minmax\(0, 1fr\) 76px'/)
    expect(src).toMatch(/<GrowField label="Size"/)
  })
  it('lets the size box grow instead of scrolling, and drops a typed newline', () => {
    expect(src).toMatch(/el\.style\.height = `\$\{el\.scrollHeight\}px`/)
    expect(src).toMatch(/replace\(\/\\s\*\\n\\s\*\/g, ' '\)/)
  })
  // Brent, 24 Nov 2026: "We can't have situations where the names of things are chopped off."
  it('makes every plain text field grow to show its whole value', () => {
    expect(src).toMatch(/if \(!options && type === 'text'\) return <GrowField/)
    expect(src).toMatch(/overflowWrap: 'anywhere'/)
    expect(src).toMatch(/<Field label="Procedure" wide/)
  })
})

// Aimee, 7 Dec 2026: the review showed the reader's guess at her handwritten
// name ("form reads 'Aimee Vulmovich'"), spelt differently every time.
describe('usage review: the rep', () => {
  it('shows the signed-in rep only, never the name read off the form', () => {
    expect(src).toMatch(/data-rep-name[^\n]*\{caseRecord\.repName\}/)
    expect(src).not.toMatch(/form reads "\$\{caseRecord\.repNameOnForm\}"/)
  })
})

// Aimee, 7 Dec 2026 (Brent: "build your suggestions"): a blank quantity can be
// entered on the review instead of rescanning, marked so the filed form says so.
describe('usage review: a quantity entered in the portal', () => {
  it('offers a box per item and marks the line as entered', () => {
    expect(src).toMatch(/<QuantityEntry key=\{it\.id\} item=\{it\} onEnter=\{v => enterQuantity\(it\.id, v\)\} \/>/)
    expect(src).toMatch(/quantity: n, quantityMissing: false, quantityEntered: true/)
    expect(src).toMatch(/data-qty-use disabled=\{!ok\}/)
  })
})

// Brent, 15 Dec 2026: Aimee's Forza XP code "28-31065" for 28-3140 — "flag it
// with Aimee … that's why you have the price list to cross check".
describe('usage review: codes put right from the price list', () => {
  it('lists each one up front, the form\'s code beside the list\'s', () => {
    expect(src).toMatch(/it\.codeAsRead && it\.referenceCode && it\.codeAsRead !== it\.referenceCode/)
    expect(src).toMatch(/data-codes-corrected/)
    expect(src).toMatch(/the form says <b>\{c\.from\}<\/b>, which is not on the price list\. The portal has put it right to <b>\{c\.to\}<\/b>/)
    // …and the rep answers each before Confirm (same day: "Verify with rep before they continue").
    expect(src).toMatch(/codesToConfirm\(caseRecord\.items\)/)
    expect(src).toMatch(/\|\| toConfirm\.length > 0/)
    expect(src).toMatch(/data-code-ok/)
    expect(src).toMatch(/data-code-keep/)
  })
})
