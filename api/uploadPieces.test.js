import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Aimee, 30 Nov 2026: "Kit room resources upload a file doesn't seem to be
// working today, no progress on uploading and cancel not working very well."
// A file over 2.8 MB went through Vercel Blob, which hung. It now goes straight
// to Dropbox in 2 MB pieces through the portal: an upload session.

vi.mock('./_redis.js', () => ({ redis: vi.fn(async () => null), redisSetBody: vi.fn() }))
const { uploadSessionStart, uploadSessionAppend, uploadSessionFinish } = await import('./_dropbox.js')
const { pieces, PART } = await import('../src/pages/Resources.jsx')

describe('the pieces a big file goes up in', () => {
  it('2 MB each, the last one short, nothing lost', () => {
    const size = 2 * PART + 123
    const p = pieces(size)
    expect(p).toEqual([[0, PART], [PART, 2 * PART], [2 * PART, size]])
  })
  it('a small file is one piece', () => {
    expect(pieces(10)).toEqual([[0, 10]])
  })
})

describe('the Dropbox upload session', () => {
  const calls = []
  beforeEach(() => {
    process.env.DROPBOX_ACCESS_TOKEN = 'test-token'
    delete process.env.DROPBOX_APP_KEY
    calls.length = 0
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push({ url, arg: JSON.parse(init.headers['Dropbox-API-Arg']), bytes: init.body.length })
      const body = url.endsWith('/start') ? { session_id: 'sess-123456' } : url.endsWith('/finish') ? { path_display: '/Distributors/Signus/MOBIS/x.pdf' } : null
      return { ok: true, text: async () => (body ? JSON.stringify(body) : 'null') }
    })
  })
  afterEach(() => { delete process.env.DROPBOX_ACCESS_TOKEN })

  it('starts, appends at the offset, finishes at the path without overwriting', async () => {
    const id = await uploadSessionStart(Buffer.alloc(5))
    expect(id).toBe('sess-123456')
    await uploadSessionAppend(id, 5, Buffer.alloc(5))
    const done = await uploadSessionFinish(id, 10, Buffer.alloc(3), '/Distributors/Signus/MOBIS/x.pdf')
    expect(done.path_display).toBe('/Distributors/Signus/MOBIS/x.pdf')
    expect(calls.map(c => c.url.split('/').pop())).toEqual(['start', 'append_v2', 'finish'])
    expect(calls[1].arg.cursor).toEqual({ session_id: 'sess-123456', offset: 5 })
    expect(calls[2].arg.commit).toMatchObject({ path: '/Distributors/Signus/MOBIS/x.pdf', mode: 'add', autorename: true })
  })

  it('a refusal says what failed, not what was in the file', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error_summary: 'incorrect_offset/..' }) }))
    await expect(uploadSessionAppend('sess-123456', 5, Buffer.alloc(1))).rejects.toThrow(/take the next piece \(409\): incorrect_offset/)
  })
})
