import { describe, it, expect } from 'vitest'
import { noteGoesTo, defaultNoteFor } from './usageNote.js'

// Brent, 11 Dec 2026: a note about implants reached Device's Boost desk.
describe("who the rep's note goes to", () => {
  it('goes to implant distributors, not the graft-only emails, unless chosen', () => {
    expect(noteGoesTo('signus')).toBe(true)
    expect(noteGoesTo('device')).toBe(true)
    expect(noteGoesTo('device_boost')).toBe(false)
    expect(noteGoesTo('dtbv')).toBe(false)
  })
  it('follows what the rep ticked', () => {
    expect(noteGoesTo('device_boost', ['device_boost'])).toBe(true)
    expect(noteGoesTo('signus', ['device_boost'])).toBe(false)
    expect(noteGoesTo('signus', [])).toBe(false)
  })
  it('starts with the implant distributors ticked', () => {
    expect(defaultNoteFor(['signus', 'device_boost', 'signus', 'dtbv'])).toEqual(['signus'])
  })
})
