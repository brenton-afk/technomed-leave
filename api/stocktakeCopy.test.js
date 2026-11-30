import { describe, it, expect } from 'vitest'
import ExcelJS from 'exceljs'
import { needsStocktakeCopy, sendStocktakeCopy, sweepStocktake, stocktakeWorkbook, STOCKTAKE_TO } from './_stocktakeCopy.js'

const NOW = new Date('2026-11-30T06:00:00Z') // 5pm Hobart, Mon 30 Nov
const item = (o = {}) => ({ distributorKey: 'signus', productName: 'Diplomat', referenceCode: 'AB0321-45040', lotNumber: 'L1', size: '4.5 x 40', quantity: 2, stock: 'Consignment', ...o })
const rec = (o = {}) => ({
  id: 'u1', folderName: 'Testcase_30112026_Thani_Fixation_CLV', patientSurname: 'Testcase', surgeonName: 'Thani', hospital: 'CLV', date: '2026-11-30',
  items: [item(), item({ distributorKey: 'device', productName: 'Mariner' })],
  emailsSent: [{ key: 'signus', ok: true, sentAt: '2026-11-30T04:10:00Z' }], ...o
})

function fakeDeps(records) {
  const store = new Map(records.map(r => [r.id, r]))
  const sent = []
  const claims = new Set()
  return {
    sent, store,
    send: async m => { sent.push(m) },
    claim: async (id, k) => (claims.has(id + k) ? false : (claims.add(id + k), true)),
    release: async (id, k) => { claims.delete(id + k) },
    getRecord: async id => store.get(id),
    saveRecord: async r => { store.set(r.id, r) },
    history: async () => [...store.values()]
  }
}

describe('stock-take copy of Signus usage to Ben (Brent, 30 Nov 2026)', () => {
  it('wants a copy for a Signus usage sent this week, before 4pm too', () => {
    expect(needsStocktakeCopy(rec(), NOW)).toBe(true)
  })
  it('never for a test, an unsent case, no Signus items, last week, or after 7pm Friday', () => {
    expect(needsStocktakeCopy(rec({ emailsSent: [{ key: 'signus', ok: true, test: true, sentAt: '2026-11-30T04:10:00Z' }] }), NOW)).toBe(false)
    expect(needsStocktakeCopy(rec({ emailsSent: [] }), NOW)).toBe(false)
    expect(needsStocktakeCopy(rec({ items: [item({ distributorKey: 'device' })] }), NOW)).toBe(false)
    expect(needsStocktakeCopy(rec({ emailsSent: [{ key: 'signus', ok: true, sentAt: '2026-11-27T04:00:00Z' }] }), NOW)).toBe(false)
    expect(needsStocktakeCopy(rec(), new Date('2026-12-04T08:01:00Z'))).toBe(false)
    expect(needsStocktakeCopy(rec(), new Date('2026-12-04T07:59:00Z'))).toBe(true)
  })
  it('sends once, to Ben only, with only the Signus lines', async () => {
    const deps = fakeDeps([rec()])
    expect((await sendStocktakeCopy(rec(), deps, NOW)).sent).toBe(true)
    expect(deps.sent).toHaveLength(1)
    expect(deps.sent[0].to).toEqual(STOCKTAKE_TO)
    expect(deps.sent[0].cc).toBeUndefined()
    expect(deps.store.get('u1').stocktakeCopy.items).toBe(2)
    // Again — from the sweep — sends nothing.
    await sweepStocktake(deps, NOW)
    expect(deps.sent).toHaveLength(1)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(deps.sent[0].attachments[0].content, 'base64'))
    const text = JSON.stringify(wb.worksheets[0].getSheetValues())
    expect(text).toContain('Diplomat')
    expect(text).not.toContain('Mariner')
  })
  it('the sweep picks up the week\'s cases still owed', async () => {
    const deps = fakeDeps([rec(), rec({ id: 'u2', stocktakeCopy: { sentAt: 'x' } }), rec({ id: 'u3', emailsSent: [] })])
    const out = await sweepStocktake(deps, NOW)
    expect(out.results.map(r => r.id)).toEqual(['u1'])
  })
  it('the sheet is the simple one: details then code, description, size, lot, qty, stock', async () => {
    const buf = await stocktakeWorkbook(rec(), [item()])
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf)
    const rows = wb.worksheets[0].getSheetValues().filter(Boolean).map(r => r.filter(v => v !== undefined))
    expect(rows.some(r => r[0] === 'Reference' && r[5] === 'Stock')).toBe(true)
  })
})
