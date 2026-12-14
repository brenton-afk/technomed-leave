import { describe, it, expect } from 'vitest'
import { reconcile, partFamily, cellMonth, invoicedWords } from './_salesReconcile.js'

// Toni's cross check of Device's November report (14 Dec 2026), with invented
// patients: a case billed again after it was paid, one part billed twice, a
// line with no patient, and cases from earlier months on no report at all.

const row = (id, date, f) => ({ id, date, f: { surgeon: 'Gupta', ...f }, calendar: {} })
const rows = [
  row('a', '2026-10-23', { patient: 'Alpha', hospital: 'RHH', system: 'Shoreline + Boost', deviceComms: 'Oct 26', boostComms: 'Oct 26' }),
  row('b', '2026-11-09', { patient: 'Bravo', hospital: 'Calvary', surgeon: 'Thani', system: 'Mariner MIS' }),
  row('c', '2026-09-15', { patient: 'Charlie', hospital: 'Calvary', surgeon: 'Thani', system: 'Boost' }),
  row('d', '2026-11-05', { patient: 'Delta', hospital: 'RHH', system: 'Mariner' }),
  row('e', '2026-11-03', { patient: 'Echo', hospital: 'RHH', system: 'Mariner' }),
  row('f', '2026-08-28', { patient: 'Foxtrot', hospital: 'RHH', system: 'Mariner', deviceComms: 'n/a' }),
  row('g', '2026-11-02', { patient: 'Golf', hospital: 'RHH', system: 'Diplomat' })
]
const usage = [
  { id: 'u1', patientSurname: 'Bravo', date: '2026-11-09', hospital: 'Calvary', items: [{ referenceCode: 'SEA-99-1015-12', quantity: 2, distributorKey: 'device' }], emailsSent: [{ key: 'device', ok: true }] },
  { id: 'u2', patientSurname: 'Charlie', date: '2026-09-15', hospital: 'Calvary', items: [{ referenceCode: 'ABT-AB-DT401', productName: 'Boost Ultrafibres', quantity: 1, distributorKey: 'device_boost' }], emailsSent: [{ key: 'device_boost', ok: true }] }
]
const line = (invoice, patient, code, product, extra = {}) => ({
  invoice, invoiceDate: '2026-11-20', procedureDate: '', hospital: 'RHH', surgeon: 'DR ANKUSH GUPTA', patient, code, product, qty: 1, sales: 1000, type: '', customer: '', ...extra
})
const lines = [
  line('940301', 'ALPHA 123', 'ABT-AB-DT401', '2.5G BOOST ULTRAFIBRES', { procedureDate: '2026-10-23' }),
  line('940297', 'BRAVO', 'SEA-99-1015-14', 'MARINER CONNECTOR', { hospital: 'CLV', surgeon: 'MR NOVA THANI', qty: 2, sales: 1410, procedureDate: '2026-11-09' }),
  line('940389', 'BRAVO', 'SEA-99-1015-12', 'MARINER CONNECTOR', { hospital: 'CLV', surgeon: 'MR NOVA THANI', qty: 2, sales: 1410, procedureDate: '2026-11-09' }),
  line('940429', '', 'ABT-AB-DT401', '2.5G BOOST ULTRAFIBRES', { hospital: 'CLV', surgeon: '', sales: 2750 }),
  line('940111', 'ECHO', 'SEA-MF1-255050', 'MARINER SCREW', { procedureDate: '2026-11-03' })
]

describe('a sales report against every case still owed', () => {
  const out = reconcile({ lines, rows, usage, today: '2026-12-14' })

  it('knows whose report and which month', () => {
    expect(out.family).toBe('device')
    expect(out.month).toBe('2026-11')
    expect(out.invoicedAs).toBe('Nov 26')
  })

  it('catches a case billed again after it was paid', () => {
    const a = out.invoices.find(i => i.invoice === '940301')
    expect(a.flags.map(f => f.kind)).toContain('repeat')
    expect(a.flags.find(f => f.kind === 'repeat').text).toMatch(/Already marked Boost invoiced \(Oct 26\)/)
  })

  it('catches one part billed twice on two invoices', () => {
    const both = out.invoices.filter(i => i.case?.patient === 'Bravo')
    expect(both).toHaveLength(2)
    for (const i of both) expect(i.flags.find(f => f.kind === 'double')?.text).toMatch(/Billed twice: 2 × SEA-99-1015-14 on 940297 and 2 × SEA-99-1015-12 on 940389 — the usage has 2/)
    expect(out.raise.map(i => i.invoice).sort()).toEqual(['940297', '940301', '940389'])
  })

  it('lists a line with no patient, with the owed cases it could be', () => {
    expect(out.unidentified.map(u => u.invoice)).toEqual(['940429'])
    expect(out.unidentified[0].maybe.map(m => m.patient)).toEqual(['Charlie'])
  })

  it('carries every case still owed, from earlier months too', () => {
    const owed = out.owed.map(o => `${o.patient}:${o.dist}`)
    expect(owed).toContain('Charlie:boost')
    expect(owed).toContain('Delta:device')
    expect(out.owed.find(o => o.patient === 'Charlie')).toMatchObject({ earlier: true, usageSent: true })
    expect(owed).not.toContain('Foxtrot:device') // n/a
    expect(owed).not.toContain('Echo:device') // paid by this report
    expect(owed.some(o => o.startsWith('Golf'))).toBe(false) // not Device's
    expect(owed.some(o => o.startsWith('Alpha'))).toBe(false)
  })

  it('offers only clean matches to mark invoiced', () => {
    expect(out.markable.map(m => `${m.patient}:${m.field}`)).toEqual(['Echo:deviceComms'])
  })
})

describe('helpers', () => {
  it('a part family drops the size', () => {
    expect(partFamily('SEA-99-1015-14')).toBe('SEA-99-1015')
    expect(partFamily('ABT-AB-DT401')).toBe('ABT-AB')
  })
  it('reads the month typed in a commission cell', () => {
    expect(cellMonth('Oct 26')).toBe('2026-10')
    expect(cellMonth('October 2026')).toBe('2026-10')
    expect(cellMonth('10/26')).toBe('2026-10')
    expect(cellMonth('yes')).toBe('')
    expect(invoicedWords('2026-11')).toBe('Nov 26')
  })
})
