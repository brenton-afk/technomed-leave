import { describe, it, expect } from 'vitest'
import { othersOn, peopleOn, isAssignedTo, whoShort } from './model.js'
import { STAFF } from '../staffConfig.js'

// More than one person on a task (Brent, 29 Nov 2026). Invented tasks only.
describe('a task with more than one person', () => {
  const erin = STAFF.find(s => s.firstName === 'Erin')
  const mat = STAFF.find(s => s.firstName === 'Mat')
  const toni = STAFF.find(s => s.firstName === 'Toni')
  const task = { assignee: erin.name, alsoAssigned: [mat.name, erin.name, mat.name, 'Unassigned'] }

  it('lists the lead first and each other once', () => {
    expect(othersOn(task)).toEqual([mat.name])
    expect(peopleOn(task)).toEqual([erin.name, mat.name])
    expect(peopleOn({ assignee: 'Unassigned' })).toEqual([])
  })
  it('is everyone on it’s own task', () => {
    expect(isAssignedTo(task, erin)).toBe(true)
    expect(isAssignedTo(task, mat)).toBe(true)
    expect(isAssignedTo(task, toni)).toBe(false)
    expect(isAssignedTo({ assignee: 'Unassigned', alsoAssigned: [toni.name] }, toni)).toBe(true)
  })
  it('says who in a few words', () => {
    expect(whoShort({ assignee: erin.name })).toBe('Erin')
    expect(whoShort(task)).toBe('Erin + Mat')
    expect(whoShort({ ...task, alsoAssigned: [mat.name, toni.name] })).toBe('Erin + 2')
    expect(whoShort({ assignee: 'Unassigned' })).toBe('')
  })
})
