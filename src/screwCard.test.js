import { describe, it, expect } from 'vitest'
import { cleanCard, cleanSize, cardScrews, cardLevelText, cardVsUsage, usageScrews } from './screwCard.js'

// Brent, 15 Dec 2026: the card staff fill in as screws go in, read from a photo
// into the registrar text. Invented sizes, shaped like his example card.
const raw = {
  levels: [
    { level: 'C3', left: '3.5x 16', right: '3.5x18' },
    { level: 'c4', left: '3.5 x 16', right: '3.5 x 16' },
    { level: 'C5', left: '3.5 x 14', right: '3.5 x 16' },
    { level: 'C6', left: '3.5 x 16', right: '3.5 x 18' },
    { level: 'C7', left: 'X', right: 'x' },
    { level: 'T1', left: '4.0x30', right: '4.0 x 30' },
    { level: 'T2', left: '4.0 x 32', right: '4.0 x 32' },
    { level: 'Z9', left: '1 x 1', right: '' }
  ]
}

describe('screw card', () => {
  it('reads sizes as the registrar reads them and an X as no screw', () => {
    expect(cleanSize('3.5x 16')).toBe('3.5 x 16mm')
    expect(cleanSize('4.0 × 30mm')).toBe('4.0 x 30mm')
    expect(cleanSize('X')).toBe('')
    expect(cleanSize('-')).toBe('')
  })

  it('keeps real levels in spine order, X rows included', () => {
    const card = cleanCard(raw)
    expect(card.levels.map(l => l.level)).toEqual(['C3', 'C4', 'C5', 'C6', 'C7', 'T1', 'T2'])
    expect(card.levels[4]).toEqual({ level: 'C7', left: '', right: '' })
  })

  it('fills the form boxes and the level range', () => {
    const card = cleanCard(raw)
    const screws = cardScrews(card)
    expect(screws['C3 Left']).toBe('3.5 x 16mm')
    expect(screws['T2 Right']).toBe('4.0 x 32mm')
    expect(screws).not.toHaveProperty('C7 Left')
    expect(cardLevelText(card)).toBe('C3-T2')
  })

  it('flags where the card and the usage disagree, size by size', () => {
    const card = cleanCard(raw)
    const items = [
      { productName: 'Reform lateral mass screw', size: '3.5 x 16mm', quantity: 4 },
      { productName: 'Reform screw', size: '3.5 x 18mm', quantity: 2 },
      { productName: 'Reform screw', size: '3.5 x 14mm', quantity: 1 },
      { productName: 'Reform pedicle screw', description: '4.0 x 30', quantity: 2 },
      { productName: 'Reform screw', size: '4.0 x 32mm', quantity: '2' },
      { productName: 'Reform set screw', size: '4.0 x 32mm', quantity: 12 },
      { productName: 'Rod', size: '120mm', quantity: 2 }
    ]
    expect(usageScrews(items)['4x32']).toBe(2)
    expect(cardVsUsage(card, items)).toEqual([{ size: '3.5x16', card: 5, usage: 4 }])
    expect(cardVsUsage(card, [])).toEqual([])
  })
})
