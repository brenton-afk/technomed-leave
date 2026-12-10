import { describe, it, expect } from 'vitest'
import { mayUseDraft } from './draftAccess.js'

describe('draft modules access', () => {
  it('lets in the four people and nobody else', () => {
    for (const e of ['brenton@technomed.com.au', 'erin@technomed.com.au', 'mat@technomed.com.au', 'TONI@technomed.com.au']) expect(mayUseDraft(e, {})).toBe(true)
    for (const e of ['ben@technomed.com.au', 'aimee@technomed.com.au', '', null]) expect(mayUseDraft(e, {})).toBe(false)
  })
  it('opens to every signed-in person with DRAFT_OPEN=on', () => {
    expect(mayUseDraft('ben@technomed.com.au', { DRAFT_OPEN: 'on' })).toBe(true)
    expect(mayUseDraft('', { DRAFT_OPEN: 'on' })).toBe(false)
  })
})
