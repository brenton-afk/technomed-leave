import { describe, it, expect } from 'vitest'
import { levelCount, withLevels, checkPlan } from './_quoteAuto.js'

describe('quote level wording follows the case (Brent, 16 Dec 2026)', () => {
  it('counts levels', () => {
    expect(levelCount('Single level (L4/5)')).toBe(1)
    expect(levelCount('L4/5 PLIF')).toBe(1)
    expect(levelCount('T9-T11')).toBe(2)
    expect(levelCount('L3-5')).toBe(2)
    expect(levelCount('decompression')).toBe(0)
  })
  it('rewrites a line written for another number of levels', () => {
    expect(withLevels('Diplomat 3 level fixation', 1)).toBe('Diplomat Single level fixation')
    expect(withLevels('PLIF three levels', 2)).toBe('PLIF 2 levels')
    expect(withLevels('Two level kit', 1)).toBe('Single level kit')
    expect(withLevels('Rod 5.5 x 50mm', 1)).toBe('Rod 5.5 x 50mm')
    expect(withLevels('Diplomat 3 level fixation', 0)).toBe('Diplomat 3 level fixation')
  })
  it('applies it in checkPlan', () => {
    const templates = [{ id: 't', lines: [{ code: 'X1', description: 'Pedicle screw 3 level fixation', unitPrice: 10 }] }]
    const r = checkPlan({ templateId: 't', levels: 'Single level (L4/5)', lines: [{ code: 'X1', description: 'Pedicle screw 3 level fixation', quantity: 4 }] }, templates)
    expect(r.lines[0].description).toBe('Pedicle screw Single level fixation')
  })
})
