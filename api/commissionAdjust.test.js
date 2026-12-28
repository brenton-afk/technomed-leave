import { describe, it, expect, vi, beforeEach } from 'vitest'
import ExcelJS from 'exceljs'

// Adjustments and the Boost split on the server (Brent, 28 Dec 2026). An
// in-memory Redis; invented figures; no patients.
const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, k, v) => {
    if (cmd === 'get') return store.get(k) ?? null
    if (cmd === 'set') { store.set(k, v); return 'OK' }
    if (cmd === 'lrange') return []
    return null
  }),
  redisSetBody: vi.fn(async (k, v) => { store.set(k, v) })
}))
vi.mock('./_xeroAccounting.js', () => ({ salesInvoicesWithLines: vi.fn(async () => [
  { id: 'd', number: 'INV-1', contact: 'Device Technologies Australia Pty. Ltd.', date: '2026-12-21', reference: 'NOV 2026 Comms', status: 'AUTHORISED',
    lines: [{ description: 'Commission on NOVEMBER 2026 BOOST Allograft Product Sales of $2,000.00 @ 12%', amount: 240 }] }
]) }))
const uploads = []
vi.mock('./_dropbox.js', () => ({ uploadFile: vi.fn(async (path, buf) => { uploads.push({ path, buf }); return { path_display: path } }) }))
const { runCommissions, addAdjustment, removeAdjustment, approveRun, uploadBoostReport, assignBoostLine } = await import('./_commissions.js')

async function report(rows) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Sheet1')
  ws.addRow(['Billing Doc', 'Billing Date', 'Bill-To-Party', 'Surgeon', 'Patient', 'Product Code', 'Description', 'Qty', 'Sales'])
  for (const r of rows) ws.addRow(r)
  return Buffer.from(await wb.xlsx.writeBuffer())
}
const by = { by: 'brenton@technomed.com.au', byName: 'Brenton Lovering' }

beforeEach(() => { store.clear(); uploads.length = 0 })

describe('a draft run with the Boost report, assignments and adjustments', () => {
  it('blocks approval until Boost is split, then pays the ortho line to Jeremy and files the adjustment with who added it', async () => {
    await runCommissions('2026-11', by)
    await expect(approveRun('2026-11', by)).rejects.toThrow(/Upload Device's sales report/)
    let run = await uploadBoostReport('2026-11', await report([
      ['90001', new Date('2026-11-12'), 'CALVARY LENAH VALLEY', 'MR RICHARD JAMIESON', 'INVENTED PERSON', 'ABT-AB-DT401', 'Boost', 1, 1000],
      ['90002', new Date('2026-11-13'), 'CALVARY LENAH VALLEY', '', 'INVENTED PERSON', 'ABT-AB-DT401', 'Boost', 1, 1000]
    ]), { by: by.by, file: 'Technomed Agent.xlsx' })
    expect(store.get('commission:boost:2026-11')).not.toMatch(/INVENTED/)
    expect(run.blockers[0]).toMatch(/no surgeon/)
    run = await assignBoostLine('2026-11', run.boost.unassigned[0], 'spine', by)
    expect(run.blockers).toEqual([])
    run = await addAdjustment('2026-11', { email: 'jeremy@technomed.com.au', payItem: 'Commissions Boost Ortho', tm: 456, rate: 0.2, reason: 'Aug case', paidCase: { billingDoc: '93965466', code: 'abt-ab-dt402' } }, by)
    const jeremy = run.people.find(p => p.email === 'jeremy@technomed.com.au')
    expect(jeremy.total).toBe(115.2) // 120 × 20% + 456 × 20%
    expect(run.adjustments[0]).toMatchObject({ by: by.by, byName: 'Brenton Lovering', paidCase: { billingDoc: '93965466', code: 'ABT-AB-DT402' } })
    // Reading Xero again keeps the adjustment and the assignment.
    run = await runCommissions('2026-11', by)
    expect(run.adjustments).toHaveLength(1)
    expect(run.people.find(p => p.email === 'jeremy@technomed.com.au').total).toBe(115.2)
    const approved = await approveRun('2026-11', by)
    expect(approved.status).toBe('approved')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(uploads.find(u => /Jeremy/.test(u.path)).buf)
    const text = JSON.stringify(wb.worksheets[0].getSheetValues())
    expect(text).toMatch(/Adjustment — Aug case/)
    expect(text).toMatch(/Added by Brenton Lovering/)
    expect(text).toMatch(/BOOST BY SURGEON/)
    expect(text).not.toMatch(/INVENTED/)
    await expect(addAdjustment('2026-11', { email: 'jeremy@technomed.com.au', payItem: 'X', tm: 1, rate: 0.1, reason: 'late' }, by)).rejects.toThrow(/approved/)
  })
  it('refuses an adjustment without a reason, and removes one', async () => {
    await runCommissions('2026-11', by)
    await expect(addAdjustment('2026-11', { email: 'mat@technomed.com.au', payItem: 'Commissions Spine', tm: -330, rate: 0.015 }, by)).rejects.toThrow(/Say why/)
    const run = await addAdjustment('2026-11', { email: 'mat@technomed.com.au', payItem: 'Commissions Spine', tm: -330, rate: 0.015, reason: 'moved' }, by)
    const after = await removeAdjustment('2026-11', run.adjustments[0].id, by)
    expect(after.adjustments).toEqual([])
    expect(after.removedAdjustments[0].by).toBe(by.by)
  })
})
