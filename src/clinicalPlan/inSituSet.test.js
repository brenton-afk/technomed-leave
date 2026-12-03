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
