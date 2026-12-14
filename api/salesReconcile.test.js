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

// Better than one month by eye (Brent, 14 Dec 2026: "It needs to be better"):
// prices against our list, the hospital, cancelled bookings, invoices seen on
// earlier reports, and what was used but never billed.
describe('the checks a person cannot do from one report', () => {
  const book = { lists: { device: [
    { code: 'SEA-MF1-255050', price: 500, setting: 'All', notes: '', supply: '', range: 'Mariner', description: 'Mariner screw 5.5 x 50' },
    { code: 'SEA-99-1015-12', price: 705, setting: 'All', notes: '', supply: '', range: 'Mariner', description: 'Connector' },
    { code: 'SEA-MR2-102010', price: 0, setting: 'All', notes: '', supply: '', range: 'Fathom', description: 'Fathom clip' }
  ] } }
  const r2 = [
    row('h', '2026-11-12', { patient: 'Hotel', hospital: 'RHH', system: 'Mariner' }),
    row('i', '2026-10-02', { patient: 'India', hospital: 'Calvary', surgeon: 'Thani', system: 'Boost' }),
    row('j', '2026-11-16', { patient: 'Juliet', hospital: 'RHH', system: 'Mariner' }),
    { ...row('k', '2026-11-18', { patient: 'Kilo', hospital: 'RHH', system: 'Mariner' }), calendar: { cancelled: true } },
    row('l', '2026-10-20', { patient: 'Lima', hospital: 'RHH', system: 'Mariner' })
  ]
  const u2 = [
    { id: 'u3', patientSurname: 'Hotel', date: '2026-11-12', hospital: 'RHH', items: [
      { referenceCode: 'SEA-MF1-255050', quantity: 4, distributorKey: 'device' },
      { referenceCode: 'SEA-99-1015-12', quantity: 2, distributorKey: 'device' },
      { referenceCode: 'SEA-MR2-102010', quantity: 1, distributorKey: 'device' }
    ], emailsSent: [{ key: 'device', ok: true }] },
    { id: 'u4', patientSurname: 'India', date: '2026-10-02', hospital: 'Calvary', items: [{ referenceCode: 'ABT-AB-DT401', productName: 'Boost', quantity: 1, distributorKey: 'device_boost' }], emailsSent: [{ key: 'device_boost', ok: true }] }
  ]
  const L = [
    line('950001', 'HOTEL', 'SEA-MF1-255050', 'MARINER SCREW', { qty: 4, sales: 2400, procedureDate: '2026-11-12' }),
    line('950002', 'INDIA', 'ABT-AB-DT401', 'BOOST', { hospital: 'CLV', surgeon: 'THANI', procedureDate: '2026-10-02' }),
    line('950003', 'JULIET', 'SEA-MF1-255050', 'MARINER SCREW', { hospital: 'CLV', sales: 500, procedureDate: '2026-11-16' }),
    line('950004', 'KILO', 'SEA-MF1-255050', 'MARINER SCREW', { sales: 500, procedureDate: '2026-11-18' }),
    line('950005', 'HOTEL', 'SEA-MR2-102010', 'FATHOM CLIP', { sales: 40, procedureDate: '2026-11-12' })
  ]
  // October's report billed India's Boost and Lima's screws; the comms cells were never filled.
  const register = { invoices: {
    940158: { month: '2026-10', date: '2026-10-20', ref: { key: '2026-10|i', date: '2026-10-02', surname: 'india' }, lines: [{ code: 'ABT-AB-DT401', qty: 1, sales: 1000, dist: 'boost' }] },
    940160: { month: '2026-10', date: '2026-10-28', ref: { key: 'gone', eventId: null, date: '2026-10-20', surname: 'lima' }, lines: [{ code: 'SEA-MF1-255050', qty: 2, sales: 1000, dist: 'device' }] }
  } }
  const out = reconcile({ lines: L, rows: r2, usage: u2, today: '2026-12-14', book, register })
  const flags = no => out.invoices.find(i => i.invoice === no).flags

  it('checks every price against our list, at the case\'s hospital', () => {
    expect(flags('950001').find(f => f.kind === 'price').text).toMatch(/billed \$600\.00 each, our .* says \$500\.00 at the RHH \(over by \$400\.00\)/)
    expect(flags('950003').some(f => f.kind === 'price')).toBe(false)
    expect(flags('950005').find(f => f.kind === 'price').text).toMatch(/SEA-MR2-102010 billed \$40\.00 each — the list says No charge/)
  })

  it('catches the wrong hospital and a cancelled booking', () => {
    expect(flags('950003').find(f => f.kind === 'hospital').text).toMatch(/Billed to Calvary but the case was at the RHH/)
    expect(flags('950004').find(f => f.kind === 'cancelled')).toBeTruthy()
  })

  it('catches a repeat from an earlier report even when no cell was filled', () => {
    expect(flags('950002').find(f => f.kind === 'repeat').text).toMatch(/already billed for this case on 940158 \(Oct 2026 report/)
    expect(out.earlierReports).toEqual(['2026-10'])
  })

  it('lists what was used but not billed, leaving out no-charge items', () => {
    const h = out.partly.find(p => p.patient === 'Hotel')
    expect(h.short).toEqual([{ code: 'SEA-99-1015-12', qty: 2 }])
    expect(flags('950001').find(f => f.kind === 'missing').text).toMatch(/Used but not billed yet: 2 × SEA-99-1015-12/)
  })

  it('does not count a case paid on an earlier report as owed', () => {
    expect(out.owed.some(o => o.patient === 'Lima')).toBe(false)
  })

  it('raises price, hospital, cancelled and repeat; marks none of them', () => {
    expect(out.raise.map(i => i.invoice).sort()).toEqual(['950001', '950002', '950003', '950004', '950005'])
    expect(out.markable).toEqual([])
  })

  it('remembers this report, and checking it again flags nothing new', () => {
    expect(Object.keys(out.registerUpdate).sort()).toEqual(['950001', '950002', '950003', '950004', '950005'])
    const again = reconcile({ lines: L, rows: r2, usage: u2, today: '2026-12-14', book, register: { invoices: { ...register.invoices, ...out.registerUpdate } } })
    const juliet = again.invoices.find(i => i.invoice === '950003')
    expect(juliet.flags.some(f => f.kind === 'repeat')).toBe(false)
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
