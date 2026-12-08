import { describe, it, expect } from 'vitest'
import { partOf, partsBySystem, learnPatterns, partFlags, partsStopping, patternsFor, partsAdded, learnedSummary } from './usageParts.js'

const line = (productName, description, quantity = 1) => ({ productName, description, quantity })

const diplomatFull = () => [
  line('Diplomat', 'Pedicle screw 6.5 x 45', 6),
  line('Diplomat', 'Tulip', 6),
  line('Diplomat', 'Set screw', 6),
  line('Diplomat', 'Curved rod 105', 2)
]

describe('partOf', () => {
  it('tells the parts apart', () => {
    expect(partOf(line('Diplomat', 'Set screw'))).toBe('setscrew')
    expect(partOf(line('Mariner', 'Locking cap'))).toBe('setscrew')
    expect(partOf(line('Diplomat', 'Ped Scr w/o tulip 6.5x45'))).toBe('screw')
    expect(partOf(line('Diplomat', 'Tulip standard'))).toBe('tulip')
    expect(partOf(line('Diplomat', 'Cross link medium'))).toBe('crosslink')
    expect(partOf(line('Diplomat', 'Rod straight 350'))).toBe('rod')
    expect(partOf(line('Dakota', 'Cage 14x12'))).toBe('cage')
    expect(partOf(line('Diplomat', 'K-wire'))).toBe(null)
  })
})

describe('partsBySystem', () => {
  it('counts by quantity and gives a line with no system to the only system', () => {
    const got = partsBySystem([...diplomatFull(), line('', 'Set screw', 2)])
    expect(got.Diplomat).toEqual({ screw: 6, tulip: 6, setscrew: 8, rod: 2 })
  })
  it('leaves out excluded lines', () => {
    expect(partsBySystem([{ ...line('Diplomat', 'Rod', 2), excluded: true }])).toEqual({})
  })
})

describe('the set-screw rule', () => {
  it('stops screws on a screw-and-rod system with no set screws', () => {
    const items = diplomatFull().filter(i => !/set screw/i.test(i.description))
    const flags = partFlags(items)
    expect(flags).toHaveLength(1)
    expect(flags[0]).toMatchObject({ kind: 'rule', stop: true, part: 'setscrew' })
    expect(flags[0].message).toMatch(/6 Diplomat screws and no set screws/)
  })
  it('says, but does not stop, fewer set screws than screws', () => {
    const items = diplomatFull().map(i => /set screw/i.test(i.description) ? { ...i, quantity: 4 } : i)
    const flags = partFlags(items)
    expect(flags).toEqual([expect.objectContaining({ kind: 'count', stop: false })])
    expect(partsStopping(items)).toEqual([])
  })
  it('says nothing for a complete usage', () => {
    expect(partFlags(diplomatFull())).toEqual([])
  })
  it('catches a KT usage that names Firebird, or only Orthofix', () => {
    expect(partFlags([line('Firebird', 'Pedicle screw 6.5x45', 4), line('Orthofix Firebird', 'Rod 80mm', 2)])[0]).toMatchObject({ kind: 'rule', stop: true })
    expect(partFlags([line('Orthofix', 'Polyaxial screw 6.5x45', 4), line('Orthofix', 'Rod 80mm', 2)])[0]).toMatchObject({ kind: 'rule', stop: true })
  })
  it('never asks for set screws on plate screws', () => {
    expect(partFlags([line('Dakota', 'Cage 14x12'), line('Dakota', 'Plate 2 level'), line('Dakota', 'Screw 4.0 x 14', 4)])).toEqual([])
  })
})

describe('what earlier usages say', () => {
  const history = Array.from({ length: 10 }, (_, n) => ({ items: n < 9 ? diplomatFull() : diplomatFull().filter(i => !/tulip/i.test(i.description)) }))
  const patterns = learnPatterns(history)

  it('learns what each system usually has', () => {
    expect(patterns.Diplomat.cases).toBe(10)
    expect(patterns.Diplomat.parts.tulip).toBe(9)
    expect(patterns.Diplomat.parts.screw).toBe(10)
  })
  it('flags tulips missing from a Diplomat usage', () => {
    const items = diplomatFull().filter(i => !/tulip/i.test(i.description))
    const flags = partFlags(items, patterns)
    expect(flags).toEqual([expect.objectContaining({ kind: 'learned', stop: true, system: 'Diplomat', part: 'tulip' })])
    expect(flags[0].message).toBe('No tulips on this Diplomat usage — 9 of the last 10 Diplomat (not revision) usages had them. Check the form.')
  })
  it('needs enough earlier usages before it says anything', () => {
    const few = learnPatterns(history.slice(0, 5))
    expect(partFlags(diplomatFull().filter(i => !/tulip/i.test(i.description)), few)).toEqual([])
  })
  it('does not say set screws twice', () => {
    const flags = partFlags(diplomatFull().filter(i => !/set screw/i.test(i.description)), patterns)
    expect(flags.filter(f => f.part === 'setscrew')).toHaveLength(1)
  })
  it('skips removed usages and keeps only this usage\'s systems for the screen', () => {
    expect(learnPatterns([{ removed: true, items: diplomatFull() }])).toEqual({})
    expect(Object.keys(patternsFor(diplomatFull(), { ...patterns, Dakota: { cases: 9, parts: {} } })).sort()).toEqual(['Diplomat', 'Diplomat|o:primary'])
  })
})

describe('it keeps learning (Brent, 8 Dec 2026)', () => {
  const noTulips = () => diplomatFull().filter(i => !/tulip/i.test(i.description))
  const rec = (surgeonSurname, procedure, items) => ({ surgeonSurname, procedure, items })

  it('judges by the surgeon and operation once they have enough cases', () => {
    const history = [
      ...Array.from({ length: 8 }, () => rec('Thani', 'L4-5 PSF', diplomatFull())),
      ...Array.from({ length: 8 }, () => rec('Gupta', 'Revision L3-4', noTulips()))
    ]
    const patterns = learnPatterns(history)
    expect(patterns['Diplomat|s:thani|o:primary'].cases).toBe(8)
    // Gupta's revisions never have tulips: nothing to say.
    expect(partFlags(noTulips(), patterns, { surgeon: 'Gupta', procedure: 'Revision L2-3' })).toEqual([])
    // Thani's fusions always do.
    const flags = partFlags(noTulips(), patterns, { surgeon: 'Thani', procedure: 'L5-S1 PSF' })
    expect(flags[0].message).toMatch(/8 of the last 8 Thani's Diplomat \(not revision\) usages had them/)
  })

  it('softens a warning staff keep saying is right, unless amendments proved it', () => {
    const patterns = learnPatterns(Array.from({ length: 10 }, () => ({ items: diplomatFull() })))
    const items = noTulips()
    const quiet = partFlags(items, patterns, { feedback: { 'Diplomat|tulip|dismissed': '6' } })[0]
    expect(quiet.stop).toBe(false)
    expect(quiet.message).toMatch(/Staff have usually said this is right \(6 times\)/)
    const firm = partFlags(items, patterns, { feedback: { 'Diplomat|tulip|dismissed': '6', 'Diplomat|tulip|confirmed': '2' } })[0]
    expect(firm.stop).toBe(true)
  })

  it('is firmer about a part an amendment had to add', () => {
    const history = Array.from({ length: 10 }, (_, n) => ({ items: n < 7 ? diplomatFull() : diplomatFull().filter(i => !/cross/i.test(i.description)) }))
    const items = [...diplomatFull()]
    const withLinks = history.map((h, n) => n < 7 ? { items: [...h.items, line('Diplomat', 'Cross link medium', 1)] } : h)
    const patterns = learnPatterns(withLinks)
    expect(partFlags(items, patterns).some(f => f.part === 'crosslink')).toBe(false)
    expect(partFlags(items, patterns, { feedback: { 'Diplomat|crosslink|confirmed': '1' } }).some(f => f.part === 'crosslink')).toBe(true)
  })

  it('knows what an amendment added', () => {
    const before = diplomatFull().filter(i => !/set screw/i.test(i.description))
    expect(partsAdded(before, diplomatFull())).toEqual([{ system: 'Diplomat', part: 'setscrew' }])
    expect(partsAdded(diplomatFull(), diplomatFull())).toEqual([])
  })
})

describe('what it has learned, for Admin', () => {
  it('lists each system with its scopes, usual parts and what staff said', () => {
    const patterns = learnPatterns(Array.from({ length: 9 }, () => ({ surgeonSurname: 'Thani', procedure: 'PSF', items: diplomatFull() })))
    const [row] = learnedSummary(patterns, { 'Diplomat|tulip|dismissed': 6 })
    expect(row.system).toBe('Diplomat')
    expect(row.cases).toBe(9)
    expect(row.scopes[0].key).toBe('Diplomat')
    expect(row.scopes[0].parts.find(p => p.part === 'tulip')).toMatchObject({ had: 9, usual: true })
    expect(row.said).toEqual([{ part: 'tulip', dismissed: 6, confirmed: 0, quiet: true }])
  })
})
