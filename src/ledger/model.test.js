import { describe, it, expect } from 'vitest'
import {
  COLUMNS, parseBookingRows, mergeImport, resupplyState, normaliseHospital, normaliseSurgeonName, surnameKey,
  distributorsOn, distributorStatus, backOrders, commissionsOwing, forViewer, applyEdit, mergeCalendar,
  withScans, matchesSearch, bookingsFromEvents, shown, exportTable, datesIn, needsSomething, OVERDUE_DAYS, mapColumns, isNA
} from './model.js'

// Invented rows only — never a real patient.
const HEADER = COLUMNS.map(c => c.header)
const row = (values = {}) => COLUMNS.map(c => values[c.key] ?? null)

describe('cells', () => {
  it('reads resupply words the way the team writes them', () => {
    expect(resupplyState('6.11.26')).toMatchObject({ state: 'done', date: '2026-11-06' })
    expect(resupplyState('partial 6.11.26, remaining 27.11.26')).toMatchObject({ state: 'done', date: '2026-11-27' })
    expect(resupplyState('partial 6.11.26')).toMatchObject({ state: 'partial' })
    expect(resupplyState('signus backorder: 2 x AB0000-00000')).toMatchObject({ state: 'backorder' })
    expect(resupplyState('NA - LOAN').state).toBe('na')
    expect(resupplyState('').state).toBe('blank')
    expect(isNA('Nathan')).toBe(false)
  })
  it('finds dates in d.m.yy and d/m/yyyy', () => {
    expect(datesIn('3/4/2025 then 1.12.26')).toEqual(['2025-04-03', '2026-12-01'])
  })
  it('normalises hospitals, surgeons and surnames', () => {
    expect(normaliseHospital('Cavlary ').name).toBe('Calvary')
    expect(normaliseHospital('RHh').code).toBe('RHH')
    expect(normaliseHospital('CLV').name).toBe('Calvary')
    expect(normaliseSurgeonName('Nova Thani')).toBe('Thani')
    expect(normaliseSurgeonName('THani ')).toBe('Thani')
    expect(normaliseSurgeonName('Dubey/Gupta')).toBe('Dubey / Gupta')
    expect(normaliseSurgeonName('Someone New')).toBe('Someone New')
    expect(surnameKey('Testperson  ')).toBe('testperson')
  })
})

describe('the importer', () => {
  const rows = [
    row({ date: 'Week commencing 01/12/26' }),
    row({ date: new Date('2026-12-01T00:00:00Z'), patient: 'Exampleton ', procedure: 'L4/5 PLIF', system: 'Diplomat + E4 BMD', hospital: 'Calvary ', surgeon: 'Thani ', signusPo: 'PO-1', signusResupply: 'partial 6.12.26', allResupplied: 'BO' }),
    row({ date: new Date('2026-12-01T00:00:00Z'), patient: 'Exampleton', procedure: 'ACDF', system: 'Dakota', hospital: 'Calvary', surgeon: 'Gupta' }),
    row({}),
    row({ date: new Date('2026-12-02T00:00:00Z'), procedure: 'no patient' })
  ]
  it('skips headings and blanks, keeps every case, numbers repeats', () => {
    const out = parseBookingRows(HEADER, rows)
    expect(out.cases).toHaveLength(2)
    expect(out.skipped).toEqual({ blank: 1, weekHeading: 1, noPatient: 1 })
    expect(out.cases[0].f).toMatchObject({ patient: 'Exampleton', hospital: 'Calvary', surgeon: 'Thani', signusPo: 'PO-1' })
    expect(out.cases[1].importKey).toMatch(/#2$/)
    expect(out.missing).toEqual([])
  })
  it('maps columns by header even when they move', () => {
    const shuffled = [...HEADER].reverse()
    expect(mapColumns(shuffled).at.patient).toBe(HEADER.length - 2)
  })
  it('re-importing never duplicates and never overwrites a portal edit', () => {
    const first = parseBookingRows(HEADER, rows).cases
    let n = 0
    const held = mergeImport([], first, { newId: () => `id${++n}` }).cases
    const edited = applyEdit(held[0], { field: 'signusResupply', value: '9.12.26', by: 'Toni', at: '2026-12-10T00:00:00Z' }).row
    const again = parseBookingRows(HEADER, rows.map((r, i) => i === 2 ? row({ ...Object.fromEntries(COLUMNS.map((c, j) => [c.key, r[j]])), notes: 'new note' }) : r)).cases
    const merged = mergeImport([edited, held[1]], again, { newId: () => 'never' })
    expect(merged.cases).toHaveLength(2)
    expect(merged.added).toBe(0)
    expect(merged.cases[0].f.signusResupply).toBe('9.12.26')
    expect(merged.cases[1].f.notes).toBe('new note')
  })
})

describe('distributors and status', () => {
  const c = { date: '2026-11-02', f: { patient: 'Exampleton', system: 'Mariner + E4 BMD', hospital: 'RHH', deviceResupply: '6.11.26', e4Resupply: 'partial 9.11.26', boostResupply: '' } }
  it('finds every distributor named', () => {
    expect(distributorsOn(c)).toEqual(['device', 'e4'])
  })
  it('says where each stands', () => {
    expect(distributorStatus(c, 'device', { today: '2026-12-10' }).label).toBe('Device ✓ 6 Nov')
    expect(distributorStatus(c, 'e4', { today: '2026-12-10' }).state).toBe('partial')
    expect(distributorStatus({ ...c, date: '2026-12-20' }, 'kt', { today: '2026-12-10' }).state).toBe('booked')
  })
  it('lists back orders until all is resupplied', () => {
    expect(backOrders([c])).toHaveLength(1)
    expect(backOrders([{ ...c, f: { ...c.f, allResupplied: 'YES' } }])).toHaveLength(0)
  })
  it('owes commission from 1 Jan 2026, overdue past 75 days', () => {
    expect(OVERDUE_DAYS).toBe(75)
    const owing = commissionsOwing([c], { today: '2027-01-20' })
    expect(owing.map(o => o.dist)).toEqual(['device', 'e4'])
    expect(owing[0].overdue).toBe(true)
    expect(commissionsOwing([{ ...c, date: '2025-06-01' }], { today: '2026-12-10' })).toHaveLength(0)
    expect(commissionsOwing([{ ...c, f: { ...c.f, deviceComms: 'NOV-26', e4Comms: 'NOV-26' } }], { today: '2026-12-10' })).toHaveLength(0)
    expect(needsSomething(c, { today: '2026-12-10' })).toBe(true)
  })
})

describe('who sees what', () => {
  it('drops every admin field, its edits and its history for a non-admin', () => {
    const c = { id: 'a', date: '2026-12-01', f: { patient: 'Exampleton', signusPo: 'PO-9', signusComms: 'NOV-26', billed: 'yes', allPos: 'yes', signusResupply: '1.12.26' },
      edited: { signusPo: { at: 'x' } }, history: [{ field: 'signusPo', from: '', to: 'PO-9' }, { field: 'notes', from: '', to: 'n' }] }
    const v = forViewer(c, false)
    expect(Object.keys(v.f)).toEqual(['patient', 'signusResupply'])
    expect(v.edited).toEqual({})
    expect(v.history).toHaveLength(1)
    expect(JSON.stringify(v)).not.toContain('PO-9')
    expect(forViewer(c, true).f.signusPo).toBe('PO-9')
    expect(exportTable([c], { isAdmin: false }).header).not.toContain('Signus PO')
  })
})

describe('editing', () => {
  const c = { id: 'a', date: '2026-12-01', f: { notes: 'old' } }
  it('refuses a change made against an old value', () => {
    expect(applyEdit(c, { field: 'notes', value: 'mine', expect: 'older', by: 'B', at: 't' })).toEqual({ conflict: true, current: 'old' })
  })
  it('keeps who changed what', () => {
    const out = applyEdit(c, { field: 'notes', value: 'new', expect: 'old', by: 'Toni', at: 't' }).row
    expect(out.f.notes).toBe('new')
    expect(out.edited.notes.by).toBe('Toni')
    expect(out.history[0]).toMatchObject({ from: 'old', to: 'new', by: 'Toni' })
  })
  it('refuses an unknown field and a bad date', () => {
    expect(applyEdit(c, { field: 'nope', value: 'x' }).error).toBeTruthy()
    expect(applyEdit(c, { field: 'date', value: 'tomorrow' }).error).toBeTruthy()
  })
})

describe('the calendar and the scans', () => {
  const booking = { eventId: 'ev1', date: '2026-12-03', patient: 'Exampleton', procedure: 'ACDF', system: 'Dakota', supply: 'Dakota (Consignment)', hospital: 'Calvary', surgeon: 'Gupta', cancelled: false, selfFundingQuote: 'QU-0001' }
  it('makes a row for a booking with none, and links one that matches', () => {
    const rows = mergeCalendar([], [booking])
    expect(rows[0]).toMatchObject({ virtual: true, id: 'cal-ev1' })
    expect(rows[0].auto.procedure.value).toBe('ACDF')
    expect(rows[0].auto.funding.value).toContain('QU-0001')
    const stored = { id: 's', date: '2026-12-03', f: { patient: 'Exampleton', hospital: 'Calvary' } }
    const linked = mergeCalendar([stored], [{ ...booking, cancelled: true }])
    expect(linked).toHaveLength(1)
    expect(linked[0]).toMatchObject({ eventId: 'ev1', calendar: { cancelled: true } })
  })
  it('fills a blank resupply from the resupply scan, shown as such', () => {
    const r = { id: 's', date: '2026-12-03', f: { patient: 'Exampleton', system: 'Dakota', hospital: 'Calvary' } }
    const usage = [{ id: 'u1', patientSurname: 'Exampleton', date: '2026-12-04', hospital: 'CLV', items: [{ distributorKey: 'e4' }], emailsSent: [{ key: 'e4', ok: true, sentAt: '2026-12-04T01:00:00Z' }] }]
    const resup = [{ usageId: 'u1', distributorKey: 'e4', stage: 'partial', documentDate: '2026-12-08', lines: [{ backordered: true }] }]
    const out = withScans(r, usage, resup)
    expect(out.auto.e4Resupply).toEqual({ value: 'backorder — partial 8.12.26', from: 'resupply' })
    expect(out.scans.e4.sent).toBe('2026-12-04')
    expect(withScans(r, [{ ...usage[0], date: '2026-12-09' }], resup).auto?.e4Resupply).toBeUndefined()
    expect(withScans({ ...r, f: { ...r.f, e4Resupply: '9.12.26' } }, usage, resup).auto.e4Resupply).toBeUndefined()
  })
  it('searches every word', () => {
    const r = { date: '2026-12-03', f: { patient: 'Exampleton', surgeon: 'Gupta', system: 'Dakota', hospital: 'RHH' } }
    expect(matchesSearch(r, 'gupta dakota')).toBe(true)
    expect(matchesSearch(r, 'gupta mariner')).toBe(false)
    expect(matchesSearch(r, 'E4')).toBe(true)
  })
})

// Brent, 20 Dec 2026: "the tracker must maintain sync with the portal case
// page". Invented cases.
describe('the tracker follows the booking', () => {
  const event = (summary, description) => ({ id: 'ev1', colorId: '4', summary, location: 'RHH',
    start: { dateTime: '2026-12-22T09:00:00+11:00' }, end: { dateTime: '2026-12-22T10:00:00+11:00' }, description })
  it("reads the system from the kit line, never the title's leftover words", () => {
    const [b] = bookingsFromEvents([event('Acdf EXAMPLETON / JOHN / SHORELINE - JPW',
      'Surgeon: JPW\nPatient: EXAMPLETON\nDate: 22/12/2026\nHospital: RHH\nProcedure: C4/5 ACDF\nKit: Shoreline (Consignment)')])
    expect(b.system).toBe('Shoreline')
    expect(b.supply).toBe('Shoreline (Consignment)')
  })
  const booking = { eventId: 'ev1', date: '2026-12-22', patient: 'Exampleton', system: 'Mariner MIS', procedure: 'L4/5 PLIF', hospital: 'Calvary', surgeon: 'Thani' }
  it('a value seeded earlier gives way to the booking as it now stands', () => {
    const stored = { id: 'c1', eventId: 'ev1', date: '2026-12-22', source: 'calendar', f: { patient: 'Exampleton', system: 'Diplomat', notes: 'PO 123' } }
    const [row] = mergeCalendar([stored], [booking], { today: '2026-12-20' })
    expect(shown(row, 'system')).toBe('Mariner MIS')
    expect(row.auto.system.from).toBe('calendar')
    expect(shown(row, 'notes')).toBe('PO 123')
  })
  it('a value typed in the tracker stays', () => {
    const stored = { id: 'c1', eventId: 'ev1', date: '2026-12-22', source: 'calendar', f: { system: 'Diplomat (swapped)' }, edited: { system: { at: 'x', by: 'Toni' } } }
    const [row] = mergeCalendar([stored], [booking], { today: '2026-12-20' })
    expect(shown(row, 'system')).toBe('Diplomat (swapped)')
  })
  it("an imported past case keeps Toni's words", () => {
    const stored = { id: 'c1', eventId: 'ev1', date: '2026-12-22', source: 'import', f: { system: 'Diplomat (changed to Mariner)' } }
    const [row] = mergeCalendar([stored], [booking], { today: '2027-01-05' })
    expect(shown(row, 'system')).toBe('Diplomat (changed to Mariner)')
  })
  it('typing over a booking value is never a conflict', () => {
    const stored = { id: 'c1', date: '2026-12-22', source: 'calendar', f: { system: 'Diplomat' } }
    const out = applyEdit(stored, { field: 'system', value: 'Mariner MIS + Outrigger', expect: '', by: 'Toni', at: 'now' })
    expect(out.row.f.system).toBe('Mariner MIS + Outrigger')
  })
})
