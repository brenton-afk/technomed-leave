// Brent, 16 Dec 2026: Thani true sage, Gupta a darker basil, in the case tracker.
import { describe, it, expect } from 'vitest'
import { surgeonColours } from './CaseTracker.jsx'

describe('case tracker surgeon colours', () => {
  it('gives Thani a true sage and Gupta a darker basil, never the same', () => {
    const t = surgeonColours('Thani'), g = surgeonColours('Gupta')
    expect(t.bar).toBe('#87A96B')
    expect(g.bar).toBe('#0B6E3A')
    expect(t.wash).not.toBe(g.wash)
  })
  it('leaves everyone else on the portal colours', () => {
    expect(surgeonColours('Ibbett').bar).toBeTruthy()
    expect(surgeonColours('Ibbett').bar).not.toBe('#87A96B')
  })
})
