import { describe, it, expect } from 'vitest'
import { pickBookingsFile } from './_ledger.js'
import { distributorsOn } from '../src/ledger/model.js'

// Brent, 18 Dec 2026: Toni saves a dated copy of the bookings workbook and
// moves the old ones to Superseded, so the import reads the newest one.
describe('the bookings workbook the import reads', () => {
  const f = (name, modified) => ({ kind: 'file', name, path: `/admin/bookings/${name.toLowerCase()}`, modified })
  it('takes the newest Spine_Booking_Doc_Reconciliation workbook in the folder', () => {
    const got = pickBookingsFile([
      f('Spine_Booking_Doc_Reconciliation_4 - CALENDAR SYNC.xlsx', '2026-12-18T01:00:00Z'),
      f('Spine_Booking_Doc_Reconciliation_10Dec2026.xlsx', '2026-12-10T01:00:00Z'),
      f('Spine_Booking_Doc_Reconciliation_17Dec2026_v2.xlsx', '2026-12-17T01:00:00Z'),
      f('Brainlab Booking Doc 8 Dec 2026.xlsx', '2026-12-18T02:00:00Z'),
      { kind: 'folder', name: 'Superseded Bookings Spreadsheets' }
    ])
    expect(got.name).toBe('Spine_Booking_Doc_Reconciliation_17Dec2026_v2.xlsx')
  })
  it('finds nothing in an empty folder', () => {
    expect(pickBookingsFile([])).toBeNull()
  })
})

describe('systems from Toni\'s commission engine', () => {
  const on = system => distributorsOn({ f: { system } })
  it('knows Introx and cement are Signus, icotec and Reef Device, Pillar and Blackstone KT, ACP Globus', () => {
    expect(on('Introx')).toContain('signus')
    expect(on('Kyphon cement')).toContain('signus')
    expect(on('icotec')).toContain('device')
    expect(on('Reef')).toContain('device')
    expect(on('Pillar SA')).toContain('kt')
    expect(on('Blackstone')).toContain('kt')
    expect(on('ACP plate')).toContain('globus')
  })
})
