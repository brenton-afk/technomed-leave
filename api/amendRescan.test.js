import { describe, it, expect, vi, beforeEach } from 'vitest'

// Brent, 2 Dec 2026: "The rescanning process should also overwrite the
// incorrect file in the Dropbox folder." Invented case only.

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
vi.mock('./_usagePdf.js', () => ({ buildScanPdf: vi.fn(async () => Buffer.from('p')), markAmended: vi.fn(async () => Buffer.from('marked')) }))
vi.mock('./_googleCalendar.js', () => ({ markAttendance: vi.fn(async () => ({ updated: false })) }))
vi.mock('./_anthropic.js', () => ({ streamClaude: vi.fn() }))
vi.mock('./_dropbox.js', () => ({
  caseFolderPath: vi.fn(() => '/x'), saveUsageFiles: vi.fn(async () => ({ saved: [] })), dropboxConfigured: () => true,
  listFolder: vi.fn(), temporaryLink: vi.fn(), resourcesRoot: vi.fn(), usageRoot: vi.fn(), patientHistory: vi.fn(),
  uploadFile: vi.fn(async () => ({})), caseFoldersOnDay: vi.fn(async () => []), downloadFile: vi.fn(async () => Buffer.from('pdf'))
}))

const { default: handler } = await import('./usage/agent.js')

function call(action, body) {
  return new Promise(resolve => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this }, json(d) { resolve({ status: this.statusCode, data: d }) } }
    handler({ method: 'POST', query: { action }, body, headers: {} }, res)
  })
}

const { uploadFile } = await import('./_dropbox.js')
const FOLDER = '/ALL SURGEON USAGE/SPINE/Thani/November 2026/Testcase_06112026_Thani_PLIF_CLV'
const CASE = {
  id: 'case-1', patientSurname: 'Testcase', date: '2026-11-06', surgeonSurname: 'Thani', hospital: 'CLV',
  folderName: 'Testcase_06112026_Thani_PLIF_CLV', createdAt: '2026-11-06T01:00:00Z', createdByEmail: 'rep@example.test',
  dropboxPath: FOLDER, filesSaved: ['Testcase_06112026_Thani_PLIF_CLV_Usage_Scan.pdf'],
  emailsSent: [{ key: 'device_boost', ok: true, sentAt: '2026-11-06T02:00:00Z' }],
  items: [{ id: 'i1', referenceCode: 'AB-1', productName: 'Boost allograft', distributorKey: 'device_boost', quantity: 1 }]
}

describe('a rescan in Amend', () => {
  it('writes over the case scan in Dropbox, and lists it once', async () => {
    records.set(CASE.id, CASE)
    const r = await call('amend', { usageId: CASE.id, items: [{ ...CASE.items[0], quantity: 2 }], pages: [{ mediaType: 'image/jpeg', data: 'A'.repeat(40) }] })
    expect(r.data.scanFiled).toBe('Testcase_06112026_Thani_PLIF_CLV_Usage_Scan.pdf')
    const scanWrite = uploadFile.mock.calls.find(([path]) => path.endsWith('.pdf'))
    expect(scanWrite[0]).toBe(`${FOLDER}/Testcase_06112026_Thani_PLIF_CLV_Usage_Scan.pdf`)
    expect(scanWrite[2]).toBeUndefined() // overwrite, not keep
    const files = records.get(CASE.id).filesSaved
    expect(files.filter(f => f.endsWith('_Usage_Scan.pdf'))).toHaveLength(1)
    expect(sends).toHaveLength(1)
  })
})

describe('a rescan with no item changed (Mat, 2 Dec 2026)', () => {
  it('previews and sends the new form to whoever had the usage', async () => {
    records.set(CASE.id, CASE)
    sends.length = 0
    const preview = await call('amend', { usageId: CASE.id, items: CASE.items, preview: true, rescan: true })
    expect(preview.data.changes).toEqual([expect.objectContaining({ key: 'device_boost', formOnly: true })])
    const r = await call('amend', { usageId: CASE.id, items: CASE.items, pages: [{ mediaType: 'image/jpeg', data: 'A'.repeat(40) }] })
    expect(r.status).toBe(200)
    expect(r.data.scanAttached).toBe(true)
    expect(sends).toHaveLength(1)
  })
  it('without a rescan, nothing changed is still nothing to send', async () => {
    records.set(CASE.id, CASE)
    const r = await call('amend', { usageId: CASE.id, items: CASE.items })
    expect(r.status).toBe(400)
  })
})

describe('a rescan after a correction goes where the correction went (Brent, 2 Dec 2026)', () => {
  it('sends the form to Device only, not E4, when the last correction was Device\'s', async () => {
    records.set(CASE.id, {
      ...CASE,
      emailsSent: [{ key: 'device_boost', ok: true }, { key: 'e4', ok: true }],
      items: [...CASE.items, { id: 'i2', referenceCode: 'BMD-1', productName: 'BMD PLIF cage', distributorKey: 'e4', quantity: 2 }],
      amendments: [{ at: '2026-12-02T01:00:00Z', results: [{ key: 'device_boost', ok: true }] }]
    })
    const preview = await call('amend', { usageId: CASE.id, items: records.get(CASE.id).items, preview: true, rescan: true })
    expect(preview.data.changes.map(c => c.key)).toEqual(['device_boost'])
  })
})

describe('a rescan leaves DTBV alone (Brent, 15 Dec 2026)', () => {
  it('sends the new chargeable form to Signus, not DTBV, when nothing of DTBV\'s changed', async () => {
    records.set(CASE.id, {
      ...CASE,
      emailsSent: [{ key: 'signus', ok: true }, { key: 'dtbv', ok: true }],
      items: [
        { id: 'i1', referenceCode: 'AB-1', productName: 'Diplomat screw', distributorKey: 'signus', quantity: 4 },
        { id: 'i2', referenceCode: 'DTBVCBM1', productName: 'CBM', distributorKey: 'dtbv', quantity: 1 }
      ]
    })
    const preview = await call('amend', { usageId: CASE.id, items: records.get(CASE.id).items, preview: true, rescan: true })
    expect(preview.data.changes.map(c => c.key)).toEqual(['signus'])
  })
})

describe('an amendment without a rescan marks the filed scan (Brent, 15 Dec 2026)', () => {
  it('reads the filed scan, marks it AMENDED and writes it back over itself', async () => {
    const dbx = await import('./_dropbox.js')
    records.set(CASE.id, CASE)
    dbx.downloadFile.mockClear()
    const r = await call('amend', { usageId: CASE.id, items: [{ ...CASE.items[0], quantity: 2 }] })
    expect(r.status).toBe(200)
    expect(dbx.downloadFile).toHaveBeenCalledWith(`${FOLDER}/Testcase_06112026_Thani_PLIF_CLV_Usage_Scan.pdf`, { portalFiled: true })
    expect(r.data.results[0].ok).toBe(true)
    expect(r.data.scanMarked).toBe(true)
    const write = uploadFile.mock.calls.filter(([p]) => p.endsWith('_Usage_Scan.pdf')).at(-1)
    expect(String(write[1])).toBe('marked')
  })
  it('a test send marks nothing', async () => {
    const dbx = await import('./_dropbox.js')
    records.set(CASE.id, CASE)
    dbx.downloadFile.mockClear()
    await call('amend', { usageId: CASE.id, items: [{ ...CASE.items[0], quantity: 2 }], testOnly: true })
    expect(dbx.downloadFile).not.toHaveBeenCalled()
  })
})
