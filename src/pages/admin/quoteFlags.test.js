import { describe, it, expect } from 'vitest'
import { shownFlags } from './quoteFlags.js'

describe('quote check notes', () => {
  it('never shows the x-for-size code note left on older quotes (Brent, 8 Dec 2026)', () => {
    const flags = [
      { code: 'AB00955-xxxxx', reason: "priced from the list, where the code is written AB0955-xxxxx — correct the template's code in Xero" },
      { code: 'ZZ1', reason: 'not on the price list — template price used' }
    ]
    expect(shownFlags(flags).map(f => f.code)).toEqual(['ZZ1'])
    expect(shownFlags(undefined)).toEqual([])
  })
})
