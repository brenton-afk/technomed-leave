import { describe, it, expect, vi } from 'vitest'

// ─── Any trays from any sets, in one move (Brent, 21 Dec 2026) ──────────────
// "Select ANY tray from ANY of the sets … say we have borrowed torque and
// reduction, pedicle screws, insertion etc and have the emails sent." Invented
// sets and patient.

vi.mock('./_redis.js', () => ({ redis: vi.fn(async () => null), redisSetBody: vi.fn(async () => 'OK') }))
const { draftTraysEmail, traysToMove } = await import('./_kits.js')
const { DEFAULT_CONTACTS } = await import('./_bookingNotices.js')
const { applyMove, placesFromLoc } = await import('../src/kit/trayPlaces.js')

const ibbett = { id: 'd1', name: 'Diplomat 1', kitLabel: 'Ibbett kit', system: 'Diplomat', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Torque & Reduction', 'Pedicle Screws', 'Power'] }
const spares = { id: 'd4', name: 'Diplomat spares', kitLabel: 'Spare trays', system: 'Diplomat', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Insertion 1', 'Insertion 2'] }

describe('trays from several sets', () => {
  it('groups the chosen trays by set and where they are, leaving out any already there', () => {
    const moved = { ...spares, trayAt: { 'Insertion 2': { at: 'RHH' } } }
    const g = traysToMove([ibbett, moved], [{ kitId: 'd1', trays: ['Torque & Reduction', 'Pedicle Screws', 'Not a tray'] }, { kitId: 'd4', trays: ['Insertion 1', 'Insertion 2'] }], 'RHH')
    expect(g.map(x => [x.kit.id, x.from, x.trays])).toEqual([['d1', 'CLV', ['Torque & Reduction', 'Pedicle Screws']], ['d4', 'CLV', ['Insertion 1']]])
  })
  it('one email to both loans teams naming every tray and its set', () => {
    const groups = traysToMove([ibbett, spares], [{ kitId: 'd1', trays: ['Torque & Reduction', 'Pedicle Screws'] }, { kitId: 'd4', trays: ['Insertion 1'] }], 'RHH')
    const e = draftTraysEmail({ groups, to: 'RHH', date: '2026-12-22', today: '2026-12-21', caseDate: '2026-12-22', surname: 'Example', contacts: DEFAULT_CONTACTS, team: ['mat@technomed.com.au'] })
    const rhh = DEFAULT_CONTACTS.find(c => c.id === 'rhh_loans')
    const clv = DEFAULT_CONTACTS.find(c => c.id === 'calvary_loans')
    expect(e.to).toEqual(expect.arrayContaining([...rhh.to, ...clv.to]))
    expect(e.cc).toContain('bookings@technomed.com.au')
    expect(e.subject).toMatch(/^TechnoMed kit transfer — Diplomat to RHH/)
    expect(e.text).toContain('these 3 Diplomat trays from Calvary Lenah Valley to the Royal Hobart Hospital on Tuesday 22 December')
    expect(e.text).toContain('- Torque & Reduction (from the Calvary Ibbett kit set)')
    expect(e.text).toContain('- Insertion 1 (from the Calvary Spare trays set)')
    expect(e.text).toContain('please assign them to pt Example')
  })
  it('trays coming home are a return', () => {
    const groups = [{ kit: ibbett, from: 'RHH', trays: ['Power'] }]
    const e = draftTraysEmail({ groups, to: 'CLV', date: '2026-12-21', today: '2026-12-21', contacts: DEFAULT_CONTACTS, team: [] })
    expect(e.subject).toMatch(/kit return/)
    expect(e.text).toContain('is returning this Diplomat tray from the Royal Hobart Hospital')
    expect(e.text).toContain('closes off the earlier transfer')
  })
  it('each set keeps its other trays; the moved ones are away with their case', () => {
    const loc = applyMove(ibbett, null, { to: 'RHH', trays: ['Torque & Reduction'], meta: { caseDate: '2026-12-22', surname: 'Example' } })
    const p = placesFromLoc(ibbett, loc)
    expect(p.at).toBe('CLV')
    expect(p.trayAt['Torque & Reduction']).toMatchObject({ at: 'RHH', caseDate: '2026-12-22', surname: 'Example' })
  })
})
