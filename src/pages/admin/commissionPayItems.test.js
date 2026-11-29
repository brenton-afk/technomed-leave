import { describe, it, expect } from 'vitest'
import { payItemsFor, enterFor } from './Commissions.jsx'

// Brent, 29 Nov 2026: "where is the total sales number so i can put the
// commissions into xero" — every pay item shows its total sales.
describe('the numbers to enter in Xero', () => {
  const person = {
    byPayItem: { 'Commissions Spine': 150, 'Commissions Evomed': 1000 },
    lines: [
      { row: 'signus', label: 'Signus', payItem: 'Commissions Spine', base: 'tm', rate: 0.015, sales: 30000, tm: 6000, amount: 90 },
      { row: 'e4', label: 'E4', payItem: 'Commissions Spine', base: 'tm', rate: 0.015, sales: 20000, tm: 4000, amount: 60 },
      { row: 'evomed', label: 'Evomed', payItem: 'Commissions Evomed', base: 'sales', rate: 0.1, sales: 10000, tm: 0, amount: 1000 },
      { row: 'none', label: 'Nuvasive', payItem: 'Commissions Spine', base: 'tm', rate: 0.015, sales: 0, tm: 0, amount: 0 }
    ]
  }
  it('adds up the sales and TechnoMed commission per pay item', () => {
    const [spine, evomed] = payItemsFor(person)
    expect(spine).toMatchObject({ payItem: 'Commissions Spine', sales: 50000, tm: 10000, amount: 150, tmBased: true })
    expect(spine.sections.map(s => s.label)).toEqual(['Signus', 'E4'])
    expect(evomed).toMatchObject({ sales: 10000, amount: 1000, tmBased: false })
  })
  it('gives one figure for Evomed implants and capital at the 10% pay item (29 Nov 2026)', () => {
    const p = {
      byPayItem: { 'Commissions Evomed': 1090 },
      lines: [
        { row: 'evomed', label: 'Evomed', payItem: 'Commissions Evomed', base: 'sales', rate: 0.1, sales: 10000, tm: 1540, amount: 1000 },
        { row: 'evomed_capital', label: 'Evomed Capital', payItem: 'Commissions Evomed', base: 'sales', rate: 0.03, sales: 3000, tm: 210, amount: 90 }
      ]
    }
    const [evomed] = payItemsFor(p)
    expect(evomed.mixed).toBe(true)
    expect(evomed.enterAt).toBe(10900)
    expect(payItemsFor(person)[0].enterAt).toBeNull()
  })
  it('lands on the cent at any rate', () => {
    for (const [c, r] of [[2137.29, 0.015], [189, 0.15], [10151.15, 0.1], [69.01, 0.01]]) {
      expect(Math.round(enterFor(c, r) * r * 100) / 100).toBe(c)
    }
  })
})
