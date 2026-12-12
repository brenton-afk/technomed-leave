import { describe, it, expect, vi, afterEach } from 'vitest'

process.env.UPSTASH_REDIS_REST_URL ||= 'https://redis.example'
process.env.UPSTASH_REDIS_REST_TOKEN ||= 'test'

// Brent, 13 Dec 2026: Aimee's and Mat's call-ins listed twice in the pay-run
// checklist — approval saves one record under the submitted and the approved key.
const REC = { email: 'aimee@technomed.com.au', periodStart: '2026-11-16', status: 'approved' }
const store = {
  'timesheet:approved:aimee@technomed.com.au:2026-11-16': JSON.stringify(REC),
  'timesheet:submitted:aimee@technomed.com.au:2026-11-16': JSON.stringify(REC)
}

afterEach(() => vi.unstubAllGlobals())

describe('getAllTimesheets', () => {
  it('lists one person’s fortnight once', async () => {
    vi.stubGlobal('fetch', async url => {
      const [, command, ...rest] = new URL(url).pathname.split('/')
      const result = command === 'lrange' ? Object.keys(store) : store[decodeURIComponent(rest[0])] ?? null
      return { ok: true, json: async () => ({ result }) }
    })
    const { getAllTimesheets } = await import('./_redis.js')
    const all = await getAllTimesheets()
    expect(all).toHaveLength(1)
  })
})
