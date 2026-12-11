import { describe, it, expect } from 'vitest'
import { mayUseDraft } from './draftAccess.js'

describe('draft modules access', () => {
  it('lets in Brent and Erin and nobody else', () => {
    expect(mayUseDraft('BRENTON@technomed.com.au', {})).toBe(true)
    expect(mayUseDraft('erin@technomed.com.au', {})).toBe(true)
    for (const e of ['mat@technomed.com.au', 'toni@technomed.com.au', 'ben@technomed.com.au', '', null]) expect(mayUseDraft(e, {})).toBe(false)
  })
  it('opens to every signed-in person with DRAFT_OPEN=on', () => {
    expect(mayUseDraft('ben@technomed.com.au', { DRAFT_OPEN: 'on' })).toBe(true)
    expect(mayUseDraft('', { DRAFT_OPEN: 'on' })).toBe(false)
  })
})
