import { describe, it, expect, vi, beforeEach } from 'vitest'

// A usage goes to each distributor once (review, 6 Nov 2026). A re-save from a
// phone holding an older copy used to wipe the record of what had been sent,
// and the next Send went to everybody again — the double-up Device cannot tell
// from a second usage. Invented case only.

const records = new Map()
const claims = new Set()
vi.mock('./_redis.js', () => ({
  getUsageRecord: vi.fn(async id => (records.has(id) ? structuredClone(records.get(id)) : null)),
  saveUsageRecord: vi.fn(async r => { records.set(r.id, structuredClone(r)) }),
  getUsageHistory: vi.fn(async () => [...records.values()].filter(r => !r.removed)),
  claimUsageSend: vi.fn(async (id, key) => { const k = `${id}:${key}`; if (claims.has(k)) return false; claims.add(k); return true }),
  releaseUsageSend: vi.fn(async (id, key) => { claims.delete(`${id}:${key}`) }),
  setUsageReviewed: vi.fn(), getUsageReviews: vi.fn(), claimResupply: vi.fn(), saveResupply: vi.fn(),
  getResupply: vi.fn(), getCaseResupplies: vi.fn(), removeUsageRecord: vi.fn()
}))
vi.mock('./_auth.js', () => ({ requireSession: vi.fn(async () => ({ email: 'rep@example.test', name: 'Rep Example' })) }))
const sends = []
const messages = []
vi.mock('./_email.js', () => ({
  sendUsageEmail: vi.fn(async m => { sends.push(m.distributorLabel); messages.push(m); return { from: 'rep@example.test' } }),
  sendBoostTrackingEmail: vi.fn(async () => ({ from: 'rep@example.test' }))
}))
vi.mock('./_usageExcel.js', () => ({ buildUsageWorkbook: vi.fn(async () => Buffer.from('x')) }))
vi.mock('./_usagePdf.js', () => ({ buildScanPdf: vi.fn(async () => Buffer.from('p')) }))
vi.mock('./_googleCalendar.js', () => ({ markAttendance: vi.fn(async () => ({ updated: false })) }))
vi.mock('./_anthropic.js', () => ({ streamClaude: vi.fn() }))
vi.mock('./_dropbox.js', () => ({
  caseFolderPath: vi.fn(() => '/x'), saveUsageFiles: vi.fn(async () => ({ saved: [] })), dropboxConfigured: () => false,
  listFolder: vi.fn(), temporaryLink: vi.fn(), resourcesRoot: vi.fn(), usageRoot: vi.fn(), patientHistory: vi.fn(),
  uploadFile: vi.fn(), caseFoldersOnDay: vi.fn(async () => [])
}))

const { default: handler } = await import('./usage/agent.js')

function call(action, body) {
  return new Promise(resolve => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this }, json(d) { resolve({ status: this.statusCode, data: d }) } }
    handler({ method: 'POST', query: { action }, body, headers: {} }, res)
  })
}

const CASE = {
  id: 'case-1', patientSurname: 'Testcase', date: '2026-11-06', surgeonSurname: 'Thani', hospital: 'CLV',
  folderName: 'Testcase_06112026_Thani_PLIF_CLV', createdAt: '2026-11-06T01:00:00Z', createdByEmail: 'rep@example.test',
  items: [{ id: 'i1', referenceCode: 'AB-1', productName: 'Boost allograft', distributorKey: 'device_boost', quantity: 1 }]
}

// A Boost case is scanned with its tracking form (Brent, 8 Dec 2026).
const TWO_PAGES = [{ mediaType: 'image/jpeg', data: 'A'.repeat(40) }, { mediaType: 'image/jpeg', data: 'B'.repeat(40) }]

beforeEach(() => { records.clear(); claims.clear(); sends.length = 0; messages.length = 0 })

describe('sending a usage', () => {
  it("carries the rep's note and the distributor's greeting (Brent, 17 Nov 2026)", async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id, note: 'One graft opened, not used.', noteFor: ['device_boost'] })
    expect(messages[0]).toMatchObject({ note: 'One graft opened, not used.', greeting: 'Device team' })
    expect(messages[0].record.id).toBe(CASE.id)
  })

  it('leaves the note off a Boost-only email unless it was ticked (Brent, 11 Dec 2026)', async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id, note: '3.5x22mm implant/explant' })
    expect(messages[0].note).toBe('')
  })

  it('goes to a distributor once; a second Send is held', async () => {
    records.set(CASE.id, CASE)
    const first = await call('email', { usageId: CASE.id })
    expect(first.data.results[0].ok).toBe(true)
    const again = await call('email', { usageId: CASE.id })
    expect(again.data.results[0]).toMatchObject({ ok: false, held: true })
    expect(sends).toHaveLength(1)
    // …and holding it does not erase the record that it went.
    expect(records.get(CASE.id).emailsSent[0].ok).toBe(true)
  })

  it('goes again only when the rep says so', async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id })
    await call('email', { usageId: CASE.id, confirmRepeat: true })
    expect(sends).toHaveLength(2)
  })

  it('is not sent twice by a double tap', async () => {
    records.set(CASE.id, CASE)
    const [a, b] = await Promise.all([call('email', { usageId: CASE.id }), call('email', { usageId: CASE.id })])
    expect(sends).toHaveLength(1)
    expect([a, b].flatMap(r => r.data.results).filter(r => r.held && r.key !== 'boost_tracking')).toHaveLength(1)
  })

  it('a re-save from a phone with an old copy keeps the record of what was sent', async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id })
    const stale = { ...CASE, emailsSent: [], createdAt: '2030-01-01T00:00:00Z', createdByEmail: 'someone@example.test', folderName: 'Renamed_06112026_Sample_PLIF_CLV' }
    const saved = await call('save', { case: { ...stale, boostPages: [1] }, pages: TWO_PAGES })
    expect(saved.status).toBe(200)
    const kept = records.get(CASE.id)
    expect(kept.emailsSent.filter(e => e.ok)).toHaveLength(1)
    expect(kept.createdAt).toBe(CASE.createdAt)
    expect(kept.createdByEmail).toBe(CASE.createdByEmail)
    // The distributor's email was titled with the old name; the case keeps it.
    expect(kept.folderName).toBe(CASE.folderName)
    await call('email', { usageId: CASE.id })
    expect(sends).toHaveLength(1)
  })

  it('save with send files and emails in one request (weak hospital wifi, 30 Nov 2026)', async () => {
    const fresh = { ...CASE, id: 'case-2', createdAt: undefined }
    const saved = await call('save', { case: { ...fresh, boostPages: [1] }, pages: TWO_PAGES, send: { note: 'Sent with the save.', noteFor: ['device_boost'] } })
    expect(saved.status).toBe(200)
    expect(saved.data.emailed.results[0]).toMatchObject({ ok: true })
    expect(sends).toHaveLength(1)
    expect(messages[0].note).toBe('Sent with the save.')
    expect(records.get('case-2').emailsSent.filter(e => e.ok && e.key !== 'boost_tracking')).toHaveLength(1)
    // The phone retrying the old second step sends nothing twice.
    await call('email', { usageId: 'case-2' })
    expect(sends).toHaveLength(1)
  })

  it('save without send emails nobody, as before', async () => {
    const saved = await call('save', { case: { ...CASE, id: 'case-3', createdAt: undefined , boostPages: [1] }, pages: TWO_PAGES })
    expect(saved.status).toBe(200)
    expect(saved.data.emailed).toBeUndefined()
    expect(sends).toHaveLength(0)
  })

  it('a test sent with the save goes to the rep only', async () => {
    const saved = await call('save', { case: { ...CASE, id: 'case-4', createdAt: undefined , boostPages: [1] }, pages: TWO_PAGES, send: { testOnly: true } })
    expect(saved.data.emailed.sentTo).toBe('rep@example.test')
    expect(messages[0].to).toEqual(['rep@example.test'])
    expect(records.get('case-4').emailsSent || []).toHaveLength(0)
  })

  it('a scan removed as a duplicate is neither saved nor sent again', async () => {
    records.set(CASE.id, { ...CASE, removed: { by: 'Admin', at: '2026-11-06' } })
    expect((await call('email', { usageId: CASE.id })).status).toBe(410)
    expect((await call('save', { case: CASE, pages: [{ mediaType: 'image/jpeg', data: 'A'.repeat(40) }] })).status).toBe(410)
    expect(sends).toHaveLength(0)
  })
})

describe('amending a usage', () => {
  it('sends a correction only to distributors that had the usage', async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id })
    sends.length = 0
    const items = [
      { ...CASE.items[0], quantity: 2 },
      { productName: 'Interbody cage', referenceCode: 'ZZ-9', quantity: 1, distributorKey: 'e4' }
    ]
    const r = await call('amend', { usageId: CASE.id, items })
    const byKey = Object.fromEntries(r.data.results.map(x => [x.key, x]))
    expect(byKey.device_boost.ok).toBe(true)
    expect(byKey.e4).toMatchObject({ ok: false, needsFirstSend: true })
    expect(sends).toEqual([expect.stringMatching(/Boost/)])
    // The case keeps its name and the record of what was sent.
    const kept = records.get(CASE.id)
    expect(kept.folderName).toBe(CASE.folderName)
    expect(kept.emailsSent.filter(e => e.ok)).toHaveLength(1)
  })

  // Brent, 2 Dec 2026: "Mat needs to be able to rescan the new form in amend."
  it('sends the rescanned form with the correction, and none when there is no rescan', async () => {
    records.set(CASE.id, CASE)
    await call('email', { usageId: CASE.id })
    messages.length = 0
    const items = [{ ...CASE.items[0], quantity: 2 }]
    const r = await call('amend', { usageId: CASE.id, items, pages: [{ mediaType: 'image/jpeg', data: 'A'.repeat(40) }] })
    expect(r.data.scanAttached).toBe(true)
    expect(messages[0].scanPdf).toBeTruthy()
    expect(messages[0].scanPdfFilename).toMatch(/_Usage_Scan_corrected\.pdf$/)
    expect(records.get(CASE.id).amendments.at(-1).rescanned).toBe(1)
    messages.length = 0
    await call('amend', { usageId: CASE.id, items: [{ ...CASE.items[0], quantity: 3 }] })
    expect(messages[0].scanPdf).toBeUndefined()
  })
})
