import { describe, it, expect } from 'vitest'
import { operationClass, levelCount, distributorsForKit, learnModel, estimate, forecastBilling, usageFor } from './forecast.js'
import { handleBilling } from '../../api/_billingRoute.js'

// Invented prices, rates and cases only — never real figures.
const BOOK = {
  meta: { file: 'Invented.xlsx' },
  lists: {
    signus: [
      { code: 'SCR1', price: 100, setting: 'All', description: 'Screw', range: 'Fake' },
      { code: 'ROD1', price: 50, setting: 'All', description: 'Rod', range: 'Fake' },
      { code: 'CAGE1', price: 400, setting: 'All', description: 'Cage', range: 'Fake' }
    ]
  }
}
const RULES = [{ id: 'signus', label: 'Invented', tmRate: 0.3 }]
const sig = (code, quantity) => ({ distributorKey: 'signus', referenceCode: code, quantity })
let n = 0
function plif(levels, surname, date) {
  const range = { 2: 'L4-5', 3: 'L3-5', 4: 'L2-5' }[levels]
  return {
    id: `u${++n}`, patientSurname: surname, date, procedure: `${range} PLIF`, hospital: 'CLV',
    emailsSent: [{ key: 'signus', ok: true }],
    items: [sig('SCR1', levels * 2), sig('ROD1', 2), sig('CAGE1', levels - 1)]
  }
}
const HISTORY = [plif(2, 'Aa', '2026-10-01'), plif(2, 'Bb', '2026-10-02'), plif(2, 'Cc', '2026-10-03'), plif(3, 'Dd', '2026-10-04')]

describe('case billing forecast', () => {
  it('reads the operation, its levels and the kit', () => {
    expect(operationClass('L3-5 PLIF')).toBe('plif')
    expect(operationClass('C5/6 ACDF')).toBe('acdf')
    expect(operationClass('T10-L2 posterior fixation')).toBe('fixation')
    expect(operationClass('Craniotomy')).toBe('other')
    expect(levelCount('L3-5 PLIF')).toBe(3)
    expect(distributorsForKit('Diplomat (Consignment)')).toEqual(['signus'])
    expect(distributorsForKit('Mariner MIS, Mariner Outrigger (DNO), Boost')).toEqual(['device', 'device_boost'])
  })

  it('learns from priced usage; more levels bill more', () => {
    const r = forecastBilling([], HISTORY, BOOK, { rows: RULES, today: '2026-12-18' })
    expect(r.learned).toEqual({ signus: 4 })
    const samples = learnModel([{ procedure: 'L4-5 PLIF', byDistributor: [{ key: 'signus', amount: 900, commission: 270, lines: 3, priced: 3 }] }])
    expect(samples.signus[0]).toMatchObject({ op: 'plif', levels: 2, amount: 900 })
    const s = learnModel(HISTORY.map(h => ({ procedure: h.procedure, byDistributor: [{ key: 'signus', amount: h.items.reduce((t, i) => t + ({ SCR1: 100, ROD1: 50, CAGE1: 400 })[i.referenceCode] * i.quantity, 0), commission: null, lines: 1, priced: 1 }] })))
    expect(estimate(s, 'signus', 'plif', 2).amount).toBe(900)
    expect(estimate(s, 'signus', 'plif', 4).amount).toBeGreaterThan(900)
    expect(estimate(s, 'e4', 'alif', 1).amount).toBe(0)
  })

  it('prices a done case from its usage, a booked one from similar cases, drops cancelled', () => {
    const done = plif(3, 'Done', '2026-12-15')
    const cases = [
      { id: 'b1', date: '2026-12-15', patient: 'Done', surgeon: 'Thani', procedure: 'L3-5 PLIF', hospital: 'Calvary', kit: 'Diplomat' },
      { id: 'b2', date: '2026-12-22', patient: 'Next', surgeon: 'Gupta', procedure: 'L4-5 PLIF', hospital: 'Calvary', kit: 'Diplomat' },
      { id: 'b3', date: '2026-12-23', patient: 'Gone', procedure: 'L4-5 PLIF', kit: 'Diplomat', cancelled: true }
    ]
    const r = forecastBilling(cases, [...HISTORY, done], BOOK, { rows: RULES, today: '2026-12-18' })
    expect(r.cases.map(c => c.source)).toEqual(['usage', 'booked'])
    expect(r.cases[0].amount).toBe(600 + 100 + 800)
    expect(r.cases[0].commission).toBe(450)
    expect(r.cases[1].amount).toBe(900)
    expect(r.cases[1].commission).toBe(270)
    expect(r.totals).toMatchObject({ cases: 2, amount: 2400, commission: 720, estimated: 1 })
    expect(r.weeks.map(w => w.key)).toEqual(['2026-12-14', '2026-12-21'])
    expect(usageFor({ patient: 'done', date: '2026-12-16' }, [done])).toBe(done)
  })

  it('is served to Case billing users only', async () => {
    const deps = {
      loadRecords: async () => HISTORY, loadRecord: async () => null, loadBook: async () => BOOK, loadRules: async () => RULES,
      loadCases: async () => [{ id: 'b2', date: '2099-01-05', patient: 'Next', procedure: 'L4-5 PLIF', hospital: 'Calvary', kit: 'Diplomat' }],
      memo: new Map(), now: () => 0
    }
    const run = async email => {
      const r = { headers: {} }
      r.status = c => { r.code = c; return r }; r.json = b => { r.body = b; return r }; r.setHeader = () => {}
      await handleBilling({ query: { billing: 'forecast', from: '2099-01-01', to: '2099-01-31' }, method: 'GET' }, r, { email }, deps)
      return r
    }
    const ok = await run('brenton@technomed.com.au')
    expect(ok.code).toBe(200)
    expect(ok.body.totals.commission).toBe(270)
    expect((await run('mat@technomed.com.au')).code).toBe(404)
  })
})

describe('the forecast on the Case billing screen', () => {
  it('offers next week from the Monday after this one', async () => {
    const { forecastRanges } = await import('../pages/billing/BillingForecast.jsx')
    const r = forecastRanges('2026-12-18')
    expect(r[0]).toMatchObject({ id: 'next-week', from: '2026-12-21', to: '2026-12-27' })
    expect(r[3]).toMatchObject({ from: '2026-12-01', to: '2027-01-31' })
  })
})
