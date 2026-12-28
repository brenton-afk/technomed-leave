// Brent, 21 Dec 2026: Thani Google Calendar's Sage, Gupta its Basil, in the case tracker.
import { describe, it, expect } from 'vitest'
import { surgeonColours } from './CaseTracker.jsx'

describe('case tracker surgeon colours', () => {
  it("gives Thani Google's Sage and Gupta its Basil, never the same", () => {
    const t = surgeonColours('Thani'), g = surgeonColours('Gupta')
    expect(t.bar).toBe('#33B679')
    expect(g.bar).toBe('#0B8043')
    expect(t.wash).not.toBe(g.wash)
  })
  it('leaves everyone else on the portal colours', () => {
    expect(surgeonColours('Ibbett').bar).toBeTruthy()
    expect(surgeonColours('Ibbett').bar).not.toBe('#33B679')
  })
})
