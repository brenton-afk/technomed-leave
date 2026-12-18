import { describe, it, expect } from 'vitest'
import { withScans, awaitingCell, isComplete, resupplyOwed, distributorStatus, shown, RESUPPLY_TRACK_FROM } from './model.js'

// Brent, 18 Dec 2026: "it should mark the resupply as incomplete until
// EVERYTHING is resupplied" — from 2027's cases. Invented cases.
const today = '2027-02-20'
const row = (date = '2027-01-12') => ({ id: 's', date, f: { patient: 'Exampleton', system: 'Diplomat + Global BMD PLIF', hospital: 'Calvary', surgeon: 'Gupta' } })
const usage = (date = '2027-01-12') => [{
  id: 'u1', patientSurname: 'Exampleton', date, hospital: 'CLV',
  items: [{ distributorKey: 'signus' }, { distributorKey: 'e4' }],
  emailsSent: [{ key: 'signus', ok: true, sentAt: `${date}T05:00:00Z` }, { key: 'e4', ok: true, sentAt: `${date}T05:00:00Z` }]
}]
const signusAllBack = { usageId: 'u1', distributorKey: 'signus', documentDate: '2027-01-20', at: '2027-01-20T01:00:00Z', awaiting: [] }

describe('the tracker from 2027', () => {
  it('starts on 1 January 2027', () => expect(RESUPPLY_TRACK_FROM).toBe('2027-01-01'))

  it('says which distributor is still to come, and the case is not complete', () => {
    const out = withScans(row(), usage(), [signusAllBack])
    expect(out.auto.signusResupply).toMatchObject({ state: 'done' })
    expect(out.auto.signusResupply.value).toContain('all back')
    expect(out.auto.e4Resupply).toMatchObject({ value: 'Waiting on E4 resupply', state: 'owed' })
    expect(isComplete(out, { today })).toBe(false)
    expect(resupplyOwed([out], { today }).map(o => o.dist)).toEqual(['e4'])
  })

  it('names the item still awaited, and why', () => {
    const e4 = { usageId: 'u1', distributorKey: 'e4', documentDate: '2027-01-21', at: '2027-01-21T01:00:00Z',
      awaiting: [{ referenceCode: 'BMD-1010', product: 'BMD cage', qty: 1, why: 'not-received' }],
      notice: { status: 'sent', sentAt: '2027-01-21T03:00:00Z' } }
    const out = withScans(row(), usage(), [signusAllBack, e4])
    const v = out.auto.e4Resupply.value
    expect(v).toContain('Still awaiting')
    expect(v).toContain('BMD-1010')
    expect(v).toContain('distributor told 21.1.27')
    expect(v).toContain('to complete this resupply')
    expect(distributorStatus(out, 'e4', { today }).state).toBe('partial')
    expect(out.awaiting.e4).toHaveLength(1)
    expect(isComplete(out, { today })).toBe(false)
    expect(resupplyOwed([out], { today })[0].text).toContain('Still awaiting')
  })

  it('a back order is said as a back order', () => {
    const e4 = { usageId: 'u1', distributorKey: 'e4', documentDate: '2027-01-21', awaiting: [{ referenceCode: 'BMD-1010', product: 'BMD cage', qty: 1, why: 'backorder' }] }
    const out = withScans(row(), usage(), [signusAllBack, e4])
    expect(out.auto.e4Resupply.value).toContain('on back order')
    expect(distributorStatus(out, 'e4', { today }).state).toBe('backorder')
  })

  it('complete only once everything from everyone is back', () => {
    const e4 = { usageId: 'u1', distributorKey: 'e4', documentDate: '2027-01-25', at: '2027-01-25T01:00:00Z', awaiting: [] }
    const out = withScans(row(), usage(), [signusAllBack, e4])
    expect(isComplete(out, { today })).toBe(true)
    expect(resupplyOwed([out], { today })).toEqual([])
  })

  it('what Toni typed wins; clearing it brings the portal back', () => {
    const typed = withScans({ ...row(), f: { ...row().f, e4Resupply: 'n/a — loan' } }, usage(), [signusAllBack])
    expect(shown(typed, 'e4Resupply')).toBe('n/a — loan')
    const cleared = withScans({ ...row(), f: { ...row().f, e4Resupply: '' } }, usage(), [signusAllBack])
    expect(shown(cleared, 'e4Resupply')).toBe('Waiting on E4 resupply')
  })

  it('older cases are read as before', () => {
    const out = withScans(row('2026-12-03'), usage('2026-12-03'), [{ ...signusAllBack, stage: 'complete', documentDate: '2026-12-08' }])
    expect(out.awaiting).toBeUndefined()
    expect(out.auto.e4Resupply).toBeUndefined()
  })

  it('awaitingCell says nothing for a distributor with nothing sent or used', () => {
    expect(awaitingCell('e4', {})).toBeNull()
  })
})
