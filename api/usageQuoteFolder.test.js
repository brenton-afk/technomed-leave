import { describe, it, expect, vi } from 'vitest'

// Brent, 8 Dec 2026: "The quote should go to a folder the same as a case usage
// folder … everything for that patient lives in one place." A self-funding
// quote filed before the case made the case folder; the usage is filed into
// it, not stopped as "already filed". Invented case.

const records = new Map()
vi.mock('./_redis.js', () => ({
  getUsageRecord: vi.fn(async id => (records.has(id) ? structuredClone(records.get(id)) : null)),
  saveUsageRecord: vi.fn(async r => { records.set(r.id, structuredClone(r)) }),
  getUsageHistory: vi.fn(async () => []),
  claimUsageSend: vi.fn(async () => true), releaseUsageSend: vi.fn(async () => {}),
  setUsageReviewed: vi.fn(), getUsageReviews: vi.fn(), claimResupply: vi.fn(), saveResupply: vi.fn(),
  getResupply: vi.fn(), getCaseResupplies: vi.fn(), removeUsageRecord: vi.fn()
}))
vi.mock('./_auth.js', () => ({ requireSession: vi.fn(async () => ({ email: 'rep@example.test', name: 'Rep Example' })), requireAdmin: vi.fn() }))
vi.mock('./_email.js', () => ({ sendUsageEmail: vi.fn(async () => ({})), sendBoostTrackingEmail: vi.fn(async () => ({})) }))
vi.mock('./_usageExcel.js', () => ({ buildUsageWorkbook: vi.fn(async () => Buffer.from('x')) }))
vi.mock('./_usagePdf.js', () => ({ buildScanPdf: vi.fn(async () => Buffer.from('p')) }))
vi.mock('./_googleCalendar.js', () => ({ markAttendance: vi.fn() }))
vi.mock('./_anthropic.js', () => ({ streamClaude: vi.fn() }))
const QUOTE_FOLDER = 'Testcase_15122026_Ibbett_Fixation_CLV'
vi.mock('./_quoteAuto.js', () => ({ quoteMadeFolders: vi.fn(async names => names.filter(n => n === QUOTE_FOLDER)) }))
vi.mock('./_dropbox.js', () => ({
  caseFolderPath: vi.fn(c => `/ALL SURGEON USAGE/SPINE/Ibbett/December 2026/${c.folderName}`),
  saveUsageFiles: vi.fn(async () => ({ saved: ['scan', 'sheet'] })), dropboxConfigured: () => true, listFolder: vi.fn(), temporaryLink: vi.fn(),
  resourcesRoot: vi.fn(), usageRoot: vi.fn(), patientHistory: vi.fn(), caseFoldersOnDay: vi.fn(async () => [QUOTE_FOLDER]),
  uploadFile: vi.fn(async () => {})
}))

const { default: handler } = await import('./usage/agent.js')
const call = (action, body) => new Promise(resolve => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this }, json(d) { resolve({ status: this.statusCode, data: d }) } }
  handler({ method: 'POST', query: { action }, body, headers: {} }, res)
})

describe('a usage after its self-funding quote', () => {
  it('is filed in the folder the quote made', async () => {
    const page = { mediaType: 'image/jpeg', data: 'x'.repeat(40) }
    const { status, data } = await call('save', { case: {
      patientSurname: 'Testcase', date: '2026-12-15', surgeonSurname: 'Ibbett', hospital: 'CLV', procedure: 'PSF T9-T11',
      folderName: 'Testcase_15122026_Ibbett_PSF_CLV',
      items: [{ id: 'i1', referenceCode: 'AB-1', productName: 'Diplomat set screw', distributorKey: 'signus', quantity: 6, size: '' }]
    }, pages: [page], partsChecked: true })
    expect(status).toBe(200)
    expect(data.record.folderName).toBe(QUOTE_FOLDER)
  })
})
