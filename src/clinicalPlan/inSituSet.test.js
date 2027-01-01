import { describe, it, expect } from 'vitest'
import { inSituReason, inSituNote, inSituNoted, inSituSet, notesWithInSitu } from './priorImplants.js'

describe('in situ set by hand in Edit booking', () => {
  it('writes one line and replaces it', () => {
    let n = notesWithInSitu('Bring the long rods', { what: 'Diplomat' })
    expect(n).toBe('Bring the long rods\nIn situ: Diplomat')
    n = notesWithInSitu(n, { what: 'Medtronic CD Horizon' })
    expect(n).toBe('Bring the long rods\nIn situ: Medtronic CD Horizon')
    n = notesWithInSitu(n, { nothing: true })
    expect(n).toBe('Bring the long rods\nNothing in situ')
    expect(notesWithInSitu(n, {})).toBe('Bring the long rods')
  })

  it('the card shows what was set, and no In situ? tag', () => {
    const lines = ['L3-5 extension of fixation', 'In situ: Diplomat']
    expect(inSituNote(lines)).toBe('Diplomat in situ')
    expect(inSituNoted(lines)).toBe(true)
    expect(inSituSet(lines)).toEqual({ what: 'Diplomat', nothing: false })
  })

  it('a typed maker the rules do not know still shows', () => {
    expect(inSituNote(['Revision', 'In situ: Old Testa screws'])).toBe('Old Testa screws in situ')
  })

  it('Nothing in situ takes the tag off', () => {
    expect(inSituReason('L4-5 revision PLIF')).toBe('revision')
    expect(inSituReason('L4-5 revision PLIF\nNothing in situ')).toBe(null)
    expect(inSituNote(['L4-5 revision', 'Nothing in situ'])).toBe(null)
    expect(inSituNoted(['L4-5 revision', 'Nothing in situ'])).toBe(true)
  })
})

import { removalInSitu, inSituFor } from './priorImplants.js'

describe('a removal says what is in situ from its own kit', () => {
  it('removal of a Mariner construct with Mariner booked', () => {
    expect(removalInSitu('T12-L4 pedical screw & rod removal', 'Mariner (Consignment)')).toBe('Mariner in situ')
    const s = inSituFor({ title: 'Testa T12-L4 pedical screw & rod removal - Atallah',
      operation: 'T12-L4 pedical screw & rod removal', notes: [], kit: 'Mariner (Consignment)' })
    expect(s).toEqual({ inSitu: null, note: 'Mariner in situ' })
  })

  it('not when something new goes in', () => {
    expect(removalInSitu('Removal of hardware and L4-5 fusion', 'Diplomat')).toBe(null)
    expect(removalInSitu('L2-3 extension of fixation', 'Mariner')).toBe(null)
    const s = inSituFor({ operation: 'L2-3 extension of fixation', kit: 'Mariner' })
    expect(s.inSitu).toBe('extension')
  })

  it('our own kits and the Outrigger never say what is in there', () => {
    expect(removalInSitu('Removal of screws', 'TM Screw Removal')).toBe(null)
    expect(inSituFor({ operation: 'Removal of screws', kit: 'TM Screw Removal' }).inSitu).toBe('removal')
  })

  it('a hand-set answer wins over the kit', () => {
    expect(inSituFor({ operation: 'Rod removal', notes: ['In situ: Medtronic'], kit: 'Mariner' }).note).toBe('Medtronic in situ')
    expect(inSituFor({ operation: 'Rod removal', notes: ['Nothing in situ'], kit: 'Mariner' })).toEqual({ inSitu: null, note: null })
  })
})

import { inSituReason as reasonForSpineOnly } from './priorImplants.js'
import { isCranialCase as cranialForAbscess } from './cranial.js'
describe('in situ is only for spine cases (Brent, 2 Jan 2027)', () => {
  it('a redo needle aspiration of a cerebral abscess is never asked', () => {
    expect(reasonForSpineOnly('Redo needle aspiration of cerebral abscess')).toBe(null)
    expect(cranialForAbscess('Redo needle aspiration of cerebral abscess')).toBe(true)
  })
  it('anything not spinal is never asked', () => {
    expect(reasonForSpineOnly('Redo carpal tunnel release')).toBe(null)
  })
  it('a spine revision still is', () => {
    expect(reasonForSpineOnly('Revision L4/5 PLIF')).toBeTruthy()
    expect(reasonForSpineOnly('Extension of Diplomat construct')).toBeTruthy()
  })
})
