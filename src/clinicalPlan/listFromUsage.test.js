import { describe, it, expect } from 'vitest'
import { orderFromUsage, listsOf, placesCollide } from './listPlace.js'
import { byList } from './buildWeekPlan.js'
import { scannedOnTheDay, learnListOrder } from '../../api/_listFromUsage.js'

// Aimee via Brent, 21 Dec 2026. Invented patients.
const am = n => ({ session: 'morning', position: n })
const rhh = [
  { id: 'a', patient: 'Alpha', surgeon: 'Fowler', listPlace: am(1) },
  { id: 'c', patient: 'Gamma', surgeon: 'Fowler', listPlace: am(3) },
  { id: 'b', patient: 'Beta', surgeon: 'Dubey', listPlace: am(2) }
]

describe('one list or several', () => {
  it('a list numbered through by two surgeons is one list, drawn in place order', () => {
    expect(placesCollide(rhh)).toBe(false)
    expect(byList([rhh[0], rhh[2], rhh[1]].sort((x, y) => x.listPlace.position - y.listPlace.position)).map(c => c.id)).toEqual(['a', 'b', 'c'])
  })
  it('two surgeons both with a 1st are two theatres, kept apart', () => {
    const clv = [
      { id: 'j1', surgeon: 'JPW', listPlace: am(1) }, { id: 'i1', surgeon: 'Ibbett', listPlace: am(1) },
      { id: 'j2', surgeon: 'JPW', listPlace: am(2) }, { id: 'i2', surgeon: 'Ibbett', listPlace: am(2) }
    ]
    expect(placesCollide(clv)).toBe(true)
    expect(listsOf(clv)).toHaveLength(2)
    expect(byList(clv).map(c => c.id)).toEqual(['j1', 'j2', 'i1', 'i2'])
  })
  it('one surgeon with places keeps their cases together as before', () => {
    const day = [{ id: 'f1', surgeon: 'Fowler', listPlace: am(1) }, { id: 'd', surgeon: 'Dubey' }, { id: 'f2', surgeon: 'Fowler' }]
    expect(byList(day).map(c => c.id)).toEqual(['f1', 'f2', 'd'])
  })
})

describe('the running order learned from the usages', () => {
  it('a case scanned first takes the first place, the rest move down', () => {
    const moves = orderFromUsage(rhh, [{ surname: 'Gamma', at: '2026-12-21T00:10:00Z' }])
    expect(moves).toEqual([
      { id: 'c', place: am(1) }, { id: 'a', place: am(2) }, { id: 'b', place: am(3) }
    ])
  })
  it('scans in the booked order move nothing', () => {
    expect(orderFromUsage(rhh, [
      { surname: 'Alpha', at: '2026-12-21T00:00:00Z' }, { surname: 'Beta', at: '2026-12-21T01:00:00Z' }
    ])).toEqual([])
  })
  it('two theatres learn apart', () => {
    const clv = [
      { id: 'j1', patient: 'One', surgeon: 'JPW', listPlace: am(1) }, { id: 'i1', patient: 'Two', surgeon: 'Ibbett', listPlace: am(1) },
      { id: 'j2', patient: 'Three', surgeon: 'JPW', listPlace: am(2) }, { id: 'i2', patient: 'Four', surgeon: 'Ibbett', listPlace: am(2) }
    ]
    const moves = orderFromUsage(clv, [{ surname: 'Three', at: '1' }, { surname: 'Two', at: '2' }])
    expect(moves).toEqual([{ id: 'j2', place: am(1) }, { id: 'j1', place: am(2) }])
  })
  it('a surname twice on one list is left alone', () => {
    const day = [...rhh, { id: 'd', patient: 'Gamma', surgeon: 'Fowler', listPlace: am(4) }]
    expect(orderFromUsage(day, [{ surname: 'Gamma', at: '1' }])).toEqual([])
  })
  it('only usages scanned on the case day count', () => {
    const recs = [
      { patientSurname: 'Gamma', date: '2026-12-21', hospital: 'RHH', createdAt: '2026-12-20T23:30:00Z' },
      { patientSurname: 'Alpha', date: '2026-12-21', hospital: 'RHH', createdAt: '2026-12-22T01:00:00Z' },
      { patientSurname: 'Beta', date: '2026-12-21', hospital: 'CLV', createdAt: '2026-12-21T01:00:00Z' }
    ]
    expect(scannedOnTheDay(recs, { date: '2026-12-21', site: 'RHH' }).map(u => u.surname)).toEqual(['Gamma'])
  })
  it('rewrites only the List line of the bookings that move', async () => {
    const written = []
    const cases = rhh.map(c => ({ ...c, description: `Patient: ${c.patient}\nList: ${c.listPlace.position} AM` }))
    const out = await learnListOrder({ date: '2026-12-21', hospital: 'RHH',
      records: [{ patientSurname: 'Gamma', date: '2026-12-21', hospital: 'RHH', createdAt: '2026-12-20T23:30:00Z' }] },
    { dayCases: async () => cases, update: async (id, patch) => { written.push([id, patch.description]) } })
    expect(out.moved).toHaveLength(3)
    expect(written.find(([id]) => id === 'c')[1]).toMatch(/List: 1st/)
    expect(written.find(([id]) => id === 'c')[1]).toMatch(/Patient: Gamma/)
  })
})
