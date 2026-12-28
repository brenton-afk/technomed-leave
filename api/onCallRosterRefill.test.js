import { describe, it, expect, vi } from 'vitest'
vi.mock('./_redis.js', async (orig) => ({ ...(await orig()), redis: vi.fn() }))
import { rosterRefill } from './timesheet/agent.js'
import { STAFF } from '../src/staffConfig.js'

const who = n => STAFF.find(s => s.firstName === n)

describe('Christmas on-call refilled once from the roster', () => {
  const draft = {
    periodStart: '2026-12-14', periodEnd: '2026-12-27',
    entries: { ordinary: { '2026-12-15': 8 }, on_call: { '2026-12-19': 24, '2026-12-20': 24, '2026-12-21': 7 } }
  }
  it('takes the old Christmas days off and marks the draft', () => {
    const out = rosterRefill(draft, who('Aimee'))
    expect(out.entries.on_call).toBeUndefined()
    expect(out.entries.ordinary).toEqual({ '2026-12-15': 8 })
    expect(out.onCallRoster).toBe(2)
  })
  it('only once', () => {
    const done = { ...draft, onCallRoster: 2 }
    expect(rosterRefill(done, who('Aimee'))).toBe(done)
  })
  it('not for someone not paid on call, nor a casual typing her own', () => {
    expect(rosterRefill(draft, who('Brent'))).toBe(draft)
    expect(rosterRefill(draft, who('April'))).toBe(draft)
  })
})
