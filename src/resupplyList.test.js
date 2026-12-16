import { describe, it, expect } from 'vitest'
import { resupplyRows, matchesResupply, filedPathOf } from './resupplyList.js'

const record = { id: 'u1', patientSurname: 'Testcase', surgeonSurname: 'Thani', hospital: 'CLV', date: '2026-12-01', dropboxPath: '/ALL SURGEON USAGE/SPINE/Thani/December 2026/Testcase_01122026_Thani_PLIF_CLV/' }
const entries = [
  { id: 'r1', usageId: 'u1', at: '2026-12-03T01:00:00Z', distributor: 'Signus', stage: 'partial', owingAfter: 2, filed: 'Testcase partial Signus resupply.pdf',
    lines: [{ referenceCode: 'AB0955-00085', description: 'Rod curved 85mm', quantity: 2, backordered: 1, listed: 'listed' }], scannedBy: 'Toni' },
  { id: 'r2', usageId: null, at: '2026-12-05T01:00:00Z', distributor: 'E4 Surgical', stage: '', filed: '', lines: [] }
]

describe('Past resupplies', () => {
  it('lists newest first, with the case and no prices', () => {
    const rows = resupplyRows(entries, { u1: record })
    expect(rows.map(r => r.id)).toEqual(['r2', 'r1'])
    const r1 = rows[1]
    expect(r1.case).toMatchObject({ patientSurname: 'Testcase', surgeonSurname: 'Thani', hospital: 'CLV' })
    expect(r1).toMatchObject({ units: 2, backordered: 1, canOpen: true, stage: 'partial' })
    expect(JSON.stringify(rows)).not.toMatch(/price|listed/i)
    expect(rows[0]).toMatchObject({ case: null, canOpen: false })
  })

  it('finds the filed document beside the usage', () => {
    expect(filedPathOf(entries[0], record)).toBe('/ALL SURGEON USAGE/SPINE/Thani/December 2026/Testcase_01122026_Thani_PLIF_CLV/Testcase partial Signus resupply.pdf')
    expect(filedPathOf({ filedPath: '/x/y.pdf' }, null)).toBe('/x/y.pdf')
    expect(filedPathOf(entries[1], null)).toBe('')
  })

  it('searches every word across patient, surgeon, distributor and codes', () => {
    const [, r1] = resupplyRows(entries, { u1: record })
    expect(matchesResupply(r1, 'testcase signus')).toBe(true)
    expect(matchesResupply(r1, 'AB0955')).toBe(true)
    expect(matchesResupply(r1, 'thani e4')).toBe(false)
  })
})
