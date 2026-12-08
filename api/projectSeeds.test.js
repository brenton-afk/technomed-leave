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
  getProjects: vi.fn(async () => [...projects.values()])
}))

const { applyProjectSeeds, resetSeedMemo, INSTRUMENT_REGISTER, ENGINEERING_COLUMNS } = await import('./_projectSeeds.js')
const { divisionOf, DIVISIONS, normaliseProject, isAssignedTo } = await import('../src/projects/model.js')
const { STAFF } = await import('../src/staffConfig.js')

beforeEach(() => { kv.clear(); projects.clear(); items.clear(); resetSeedMemo() })

describe('the instrument projects board', () => {
  it('is added once, as an Engineering project with its pipeline', async () => {
    expect(await applyProjectSeeds()).toEqual(['instrument-register-2026-11-20'])
    const p = normaliseProject(projects.get('prj-instruments'))
    expect(p).toMatchObject({ division: 'Engineering', owner: 'Ben Cassidy' })
    expect(p.columns.map(c => c.label)).toEqual(ENGINEERING_COLUMNS.map(c => c.label))
    expect(items.size).toBe(28)
    expect([...items.values()].every(i => i.projectId === 'prj-instruments')).toBe(true)
    expect([...items.values()].filter(i => i.column === 'confirm')).toHaveLength(10)
    expect([...items.values()].filter(i => i.status === 'done')).toHaveLength(3)

    resetSeedMemo(); items.clear()
    expect(await applyProjectSeeds()).toEqual([])
    expect(items.size).toBe(0)
  })

  it('never writes over a project that is already there', async () => {
    projects.set('prj-instruments', { id: 'prj-instruments', name: 'Mine' })
    expect(await applyProjectSeeds()).toEqual([])
    expect(projects.get('prj-instruments').name).toBe('Mine')
    expect(JSON.parse(kv.get('projects:seeded'))).toContain('instrument-register-2026-11-20')
  })

  it('carries no prices and no outside contact details (the repo is public)', () => {
    const all = JSON.stringify(INSTRUMENT_REGISTER)
    expect(all).not.toMatch(/\$\s?\d|AUD|\+ ?GST|\binc\b/i)
    expect(all).not.toMatch(/@(?!technomed)[a-z0-9.-]+\.[a-z]/i)
    expect(all).not.toMatch(/\+61|\b04\d{2}\s?\d{3}\s?\d{3}\b/)
  })

  it('names only staff, and Ben is on almost all of it', () => {
    const names = new Set(STAFF.map(s => s.name))
    const ben = STAFF.find(s => s.firstName === 'Ben')
    for (const t of INSTRUMENT_REGISTER.tasks) {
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
})
