import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Instrument Projects Register as the Engineering board (Brent, 29 Nov 2026).
const kv = new Map()
const projects = new Map()
const items = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, key, value, ...rest) => {
    if (cmd === 'get') return kv.get(key) ?? null
    if (cmd === 'del') { kv.delete(key); return 1 }
    if (cmd === 'set') { if (rest.includes('NX') && kv.has(key)) return null; kv.set(key, value); return 'OK' }
    return null
  }),
  saveProject: vi.fn(async p => { projects.set(p.id, p) }),
  saveWorklistItem: vi.fn(async i => { items.set(i.id, i) }),
  getWorklistItem: vi.fn(async id => items.get(id) || null),
  getProjects: vi.fn(async () => [...projects.values()])
}))

const { applyProjectSeeds, resetSeedMemo, INSTRUMENT_REGISTER, INSTRUMENT_UPDATE, INSTRUMENT_UPDATE_2, ENGINEERING_COLUMNS } = await import('./_projectSeeds.js')
const { divisionOf, DIVISIONS, normaliseProject, isAssignedTo } = await import('../src/projects/model.js')
const { STAFF } = await import('../src/staffConfig.js')

beforeEach(() => { kv.clear(); projects.clear(); items.clear(); resetSeedMemo() })

describe('the instrument projects board', () => {
  it('is added once, as an Engineering project with its pipeline', async () => {
    expect(await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER] })).toEqual(['instrument-register-2026-11-20'])
    const p = normaliseProject(projects.get('prj-instruments'))
    expect(p).toMatchObject({ division: 'Engineering', owner: 'Ben Cassidy' })
    expect(p.columns.map(c => c.label)).toEqual(ENGINEERING_COLUMNS.map(c => c.label))
    expect(items.size).toBe(28)
    expect([...items.values()].every(i => i.projectId === 'prj-instruments')).toBe(true)
    expect([...items.values()].filter(i => i.column === 'confirm')).toHaveLength(10)
    expect([...items.values()].filter(i => i.status === 'done')).toHaveLength(3)
    resetSeedMemo()
    expect(await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER] })).toEqual([])

  })

  it('never writes over a project that is already there', async () => {
    projects.set('prj-instruments', { id: 'prj-instruments', name: 'Mine' })
    expect(await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER] })).toEqual([])
    expect(projects.get('prj-instruments').name).toBe('Mine')
    expect(JSON.parse(kv.get('projects:seeded'))).toContain('instrument-register-2026-11-20')
  })

  it('carries no prices and no outside contact details (the repo is public)', () => {
    const all = JSON.stringify([INSTRUMENT_REGISTER, INSTRUMENT_UPDATE, INSTRUMENT_UPDATE_2])
    expect(all).not.toMatch(/\$\s?\d|AUD|\+ ?GST|\binc\b/i)
    expect(all).not.toMatch(/@(?!technomed)[a-z0-9.-]+\.[a-z]/i)
    expect(all).not.toMatch(/\+61|\b04\d{2}\s?\d{3}\s?\d{3}\b/)
  })

  it('names only staff, and Ben is on almost all of it', () => {
    const names = new Set(STAFF.map(s => s.name))
    const ben = STAFF.find(s => s.firstName === 'Ben')
    for (const t of [...INSTRUMENT_REGISTER.tasks, ...INSTRUMENT_UPDATE.tasks, ...INSTRUMENT_UPDATE_2.tasks]) {
      expect(names.has(t.assignee), t.task).toBe(true)
      for (const n of t.alsoAssigned || []) expect(names.has(n), t.task).toBe(true)
    }
    expect(INSTRUMENT_REGISTER.tasks.filter(t => isAssignedTo(t, ben)).length).toBeGreaterThan(24)
  })

  it('keeps its tasks in Engineering even when they name a spine system', () => {
    expect(DIVISIONS).toContain('Engineering')
    const project = normaliseProject(INSTRUMENT_REGISTER.project)
    const diplomat = INSTRUMENT_REGISTER.tasks.find(t => /Diplomat Thani/.test(t.task))
    expect(divisionOf(diplomat, project, STAFF)).toBe('Engineering')
    expect(divisionOf(diplomat, { division: 'Operations' }, STAFF)).toBe('Spine')
  })

  // Brought up to date from projects@ (Brent, 10 Dec 2026).
  describe('the projects@ update', () => {
    it('runs after the register, once, adding the new projects and the sheet fields', async () => {
      expect(await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER, INSTRUMENT_UPDATE] })).toEqual(['instrument-register-2026-11-20', 'instrument-update-2026-12-10'])
      expect(items.size).toBe(33)
      expect(items.get('instr-02').column).toBe('production')
      expect(items.get('instr-02').instrument).toMatchObject({ maker: 'MAC Surgical' })
      expect(items.get('instr-02').comments).toHaveLength(1)
      expect(items.get('instr-29').instrument.theirQuote).toBe('QUOTE0012712')
      resetSeedMemo()
      expect(await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER, INSTRUMENT_UPDATE] })).toEqual([])
      expect(items.get('instr-02').comments).toHaveLength(1)
    })

    // 17 Dec: the bed arm repair and the bone funnel, and fields brought up to date.
    it('the 17 Dec update adds two projects and refreshes what the last update said', async () => {
      await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER, INSTRUMENT_UPDATE] })
      items.set('instr-11', { ...items.get('instr-11'), instrument: { ...items.get('instr-11').instrument, nextAction: 'Typed by Ben' } })
      resetSeedMemo()
      expect(await applyProjectSeeds()).toEqual(['instrument-update-2026-12-17'])
      expect(items.size).toBe(35)
      expect(items.get('instr-34').instrument.maker).toMatch(/MAC/)
      expect(items.get('instr-03').column).toBe('maker')
      expect(items.get('instr-03').instrument.nextAction).toMatch(/22 Dec/)
      expect(items.get('instr-08').instrument.leadTime).toMatch(/Christmas/)
      expect(items.get('instr-11').instrument.nextAction).toBe('Typed by Ben')
      expect(items.get('instr-11').comments).toHaveLength(2)
    })

    it('never writes over what someone changed in the portal', async () => {
      await applyProjectSeeds({ seeds: [INSTRUMENT_REGISTER] })
      items.set('instr-02', { ...items.get('instr-02'), column: 'done', status: 'done', instrument: { maker: 'Someone else' } })
      items.set('instr-06', { ...items.get('instr-06'), column: 'customer' })
      resetSeedMemo()
      await applyProjectSeeds()
      expect(items.get('instr-02').column).toBe('done')
      expect(items.get('instr-02').instrument.maker).toBe('Someone else')
      expect(items.get('instr-02').instrument.customer).toBe('Dr Nova Thani (Calvary)')
      expect(items.get('instr-06').column).toBe('customer')
    })

    it('waits for the board when it is not there yet', async () => {
      expect(await applyProjectSeeds({ seeds: [INSTRUMENT_UPDATE] })).toEqual([])
      expect(kv.get('projects:seeded') || '[]').not.toContain('instrument-update')
    })
  })
})
