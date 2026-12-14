import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./_xeroClient.js', async (orig) => ({ ...(await orig()), getXeroToken: async () => ({ token: 't', tenantId: 'x' }) }))
const { noDraftReason } = await import('./_timesheetXero.js')

const runs = list => vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ PayRuns: list }) }))

describe('why no draft pay run (14 Dec 2026)', () => {
  beforeEach(() => vi.unstubAllGlobals())
  it('finds the fortnight already posted', async () => {
    vi.stubGlobal('fetch', runs([{ PayRunStatus: 'POSTED', PayRunPeriodStartDate: '/Date(1794787200000+0000)/', PaymentDate: '/Date(1796083200000+0000)/' }]))
    const out = await noDraftReason('2026-11-16')
    expect(out.status).toBe('posted')
  })
  it('is no-draft when nothing is there for that fortnight', async () => {
    vi.stubGlobal('fetch', runs([]))
    expect((await noDraftReason('2026-11-30')).status).toBe('no-draft')
  })
  it('is unreadable when Xero refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, text: async () => '{"Message":"no"}' })))
    expect((await noDraftReason('2026-11-30')).status).toBe('unreadable')
  })
})
