import { describe, it, expect } from 'vitest'
import { commissionsFor, peopleFor } from './calc.js'
import { DEFAULT_RULES, upgradeRules, ROWS, PEOPLE } from './rules.js'
import { surgeonFor, boostLinesFrom, splitBoost, rateActive, lineKey } from './boost.js'

// November 2026 as Xero has it (commission invoices raised in December) and
// Device's report as its Boost lines read — surgeon, hospital, code, sales.
// No patient: billing docs and rows are invented.
const inv = (id, number, contact, date, reference, lines) => ({ id, number, contact, date, reference, status: 'AUTHORISED', lines })
const l = (description, amount, itemName) => ({ description, amount, itemName })
const NOV = [
  inv('s', 'INV-2075', 'Signus Australia Pty Ltd', '2026-12-17', 'NOV 2026 Sales Comms', [l('Commission on November 2026 Sales of $145,424.50 @ 30%', 43627.35)]),
  inv('d', 'INV-2077', 'Device Technologies Australia Pty. Ltd.', '2026-12-21', 'NOV 2026 Comms', [
    l('Commission on NOVEMBER 2026 MARINER Sales of $47,295.00 @ 25%', 11823.75),
    l('Commission on NOVEMBER 2026 SHORELINE Sales of $12,390.00 @ 22.5%', 2787.75),
    l('Commission on NOVEMBER 2026 BOOST Allograft Product Sales of $69,950.00 @ 12%', 8394)]),
  inv('g', 'INV-2078', 'Globus Medical', '2026-12-21', 'NOV 2026 Sales Comms', [l('Commission on November 2026 Sales of $6,820.00 @ 27%', 1841.4)]),
  inv('e', 'INV-2062', 'E4 Surgical', '2026-12-07', 'NOV 2026 Sales Comms', [l('Commission on November 2026 Sales of $224,346.00 @ 30%', 67303.8)]),
  inv('v', 'INV-2059', 'Evomed', '2026-12-03', 'Clinical Support NOV 2026', [l('Clinical Support for November 2026 (15.4% commissions on total IMPLANT and CONSUMABLE sales of $100,200.18 )', 15430.83)]),
  inv('k', 'INV-2057', 'KT Medical Pty Ltd', '2026-12-03', 'NOV 26 Implant Sales Comms', [l('Clinical Case Support Fee for November 2026, on sales of $71,143.20 @ 25%', 17785.8)]),
  inv('t', 'INV-2067', 'KT Medical Pty Ltd', '2026-12-10', 'NOV 2026 DTBV Sales Comms', [l('Commission on November 2026 Total Sales of $2,246.00 @ 20%', 449.2)]),
  inv('n', 'INV-2069', 'Novus Surgical', '2026-12-14', 'NOV 2026 Sales Commissions', [l('Commission on sales of Xperience in Tasmania for November 2026. [Total sales: $16,800.00 (ex GST) @ 20%]', 3360)]),
  inv('j', 'INV-2053', 'Depuy Synthes (Australia) PTY LTD', '2026-12-03', 'NOV 26 Sales Comms', [
    l('Commissions on November 2026 Trauma Sales of $124,155 @ 19%', 23589),
    l('Commissions on November 2026 Power Tools Consumables Sales of $1,466 @ 10%', 147)]),
  inv('c', 'INV-L1', 'Calvary Lenah Valley Hospital', '2026-11-10', 'LVH1', [
    l('Jackson Spinal Kit (Box of 6)', 6120, 'Jackson Spinal Kit (Box of 6)'),
    l('Shoulder Stabilisation Kit (Box of 6)', 3000, 'Shoulder Stabilisation Kit (Box of 6)'),
    l('Beach Chair Face Mask (Box of 20)', 600, 'Beach Chair Face Mask (Box of 20)'),
    l('Frazier Suction', 141, 'Frazier')])
]
// [surgeon as Device writes it, sales]
const REPORT = [
  ['', 2750], ['DR IMOGEN IBBET', 2750], ['MR RICHARD JAMIESON', 2750], ['DR IMOGEN IBBET', 2750], ['DR ADAM FOWLER', 2750],
  ['MR JENS PETERS-WILKE', 2750], ['MR NOVA THANI', 3800], ['MR ARVIND DUBEY', 7600], ['DR IMOGEN IBBET', 2750], ['MR NOVA THANI', 3800],
  ['ANKUSH GUPTA', 3800], ['MR NOVA THANI', 3800], ['MR NOVA THANI', 2750], ['DR IMOGEN IBBET', 2750], ['MR JENS PETERS-WILKE', 3800],
  ['ANKUSH GUPTA', 3800], ['DR IMOGEN IBBET', 2750], ['DR IMOGEN IBBET', 2750], ['MR NOVA THANI', 3800], ['DR ADAM FOWLER', 2750], ['MR NOVA THANI', 2750]
].map(([surgeon, sales], i) => ({ row: i + 2, invoice: String(9000 + i), invoiceDate: '2026-11-15', surgeon, hospital: 'CLV', code: sales === 2750 ? 'ABT-AB-DT401' : 'ABT-AB-DT402', qty: 1, sales, patient: 'NOT KEPT' }))

const boost = { lines: boostLinesFrom(REPORT) }
const blank = lineKey(boost.lines[0])
const WILKINSON = { id: 'a1', email: 'jeremy@technomed.com.au', payItem: 'Commissions Boost Ortho', tm: 456, rate: 0.2,
  reason: 'Boost, orthopaedic, Aug 2026 (Device amended report)', paidCase: { billingDoc: '93965466', code: 'ABT-AB-DT402' }, by: 'brenton@technomed.com.au', byName: 'Brenton Lovering' }

describe('November 2026: Boost split by surgeon, Wilkinson from MOVES', () => {
  // Wilkinson is MOVES' INV-2019 entry; the Jamieson move stands aside
  // because the report is uploaded and the split covers it.
  const run = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES, boost, assignments: { [blank]: 'spine' } })
  const who = name => run.people.find(p => p.name.startsWith(name))
  it('pays Mat $12,926.47, Jeremy $201.30 and Toni $504.00', () => {
    expect(who('Mat').total).toBe(12926.47)
    expect(who('Jeremy').total).toBe(201.3)
    expect(who('Toni').total).toBe(504)
  })
  it('gives Jeremy 20% of the orthopaedic Boost ($330) and Wilkinson ($456) under Commissions Boost Ortho', () => {
    const j = who('Jeremy')
    expect(j.byPayItem['Commissions Boost Ortho']).toBe(157.2)
    expect(j.lines.find(x => x.row === 'boost_ortho')).toMatchObject({ tm: 786, adjustments: ['INV-2019 (2026-08)'] })
    expect(run.moved).toEqual(['move:INV-2019:boost_ortho:456'])
  })
  it('is the same without the report (the Jamieson move stands in), but cannot be approved', () => {
    const plain = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES })
    expect(plain.people.map(p => p.total)).toEqual(run.people.map(p => p.total))
    expect(plain.blockers[0]).toMatch(/Upload Device's sales report/)
  })
  it('an adjustment on the run adds to it, with who added it', () => {
    const more = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES, boost, assignments: { [blank]: 'spine' }, adjustments: [WILKINSON] })
    expect(more.people.find(p => p.name.startsWith('Jeremy')).lines.find(x => x.adjustmentId === 'a1')).toMatchObject({ tm: 456, amount: 91.2, addedBy: 'Brenton Lovering' })
  })
  it('takes the orthopaedic Boost out of Mat\'s spine and the split adds up to Xero', () => {
    expect(who('Mat').byPayItem['Commissions Spine']).toBe(2305.25)
    expect(run.boost.report).toEqual({ sales: 69950, tm: 8394 })
    expect(run.boost.difference).toEqual({ sales: 0, tm: 0 })
    expect(run.boost.spine + run.boost.ortho).toBe(8394)
    expect(run.blockers).toEqual([])
  })
  it('never keeps the patient', () => {
    expect(JSON.stringify(boost)).not.toMatch(/NOT KEPT/)
    expect(boost.lines[0]).not.toHaveProperty('patient')
  })
})

describe('a line with no surgeon, or one the list does not know', () => {
  it('blocks approval until it is assigned, and is never guessed', () => {
    const run = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES, boost })
    expect(run.boost.unassigned).toEqual([blank])
    expect(run.blockers[0]).toMatch(/1 Boost line has no surgeon/)
    expect(surgeonFor('DR SOMEONE NEW')).toBeNull()
  })
  it('without the report, Boost is not split and the month cannot be approved', () => {
    const run = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES, moves: [] })
    expect(run.blockers[0]).toMatch(/Upload Device's sales report/)
    expect(run.people.find(p => p.name.startsWith('Mat')).byPayItem['Commissions Spine']).toBe(2310.2)
  })
})

describe('surgeons are matched by name or alias, whole words only', () => {
  it.each([['DR IMOGEN IBBET', 'Ibbett'], ['MR JENS PETERS-WILKE', 'Peters-Willke'], ['ANKUSH GUPTA', 'Gupta'], ['MR RICHARD JAMIESON', 'Jamieson'], ['Dr Sillifant', 'Sillifant']])('%s → %s', (raw, name) => {
    expect(surgeonFor(raw).name).toBe(name)
  })
  it('a list Brent edited is used', () => {
    expect(surgeonFor('DR NEWBY', [{ name: 'Newby', specialty: 'ortho', aliases: [] }]).specialty).toBe('ortho')
  })
})

describe('CMF Boost', () => {
  const cmfReport = { lines: boostLinesFrom([{ row: 2, invoice: '1', invoiceDate: '2027-01-12', surgeon: 'DR CARTER', code: 'ABT-AB-DT402', qty: 1, sales: 3800 }]) }
  const xero = [inv('d', 'INV-1', 'Device Technologies Australia Pty. Ltd.', '2027-02-20', 'JAN 2027 Comms', [l('Commission on JANUARY 2027 BOOST Allograft Product Sales of $3,800.00 @ 12%', 456)])]
  it('goes to Mat at 30% under Commissions Boost CMF from January 2027', () => {
    const run = commissionsFor({ salesMonth: '2027-01', invoices: xero, rules: DEFAULT_RULES, boost: cmfReport })
    expect(run.people.find(p => p.name.startsWith('Mat')).byPayItem['Commissions Boost CMF']).toBe(136.8)
  })
  it('stays in spine before then', () => {
    const decReport = { lines: cmfReport.lines.map(x => ({ ...x, billingDate: '2026-12-12' })) }
    const dec = xero.map(i => ({ ...i, reference: 'DEC 2026 Comms', lines: [l('Commission on DECEMBER 2026 BOOST Allograft Product Sales of $3,800.00 @ 12%', 456)] }))
    const run = commissionsFor({ salesMonth: '2026-12', invoices: dec, rules: DEFAULT_RULES, boost: decReport })
    const mat = run.people.find(p => p.name.startsWith('Mat'))
    expect(mat.byPayItem['Commissions Boost CMF']).toBeUndefined()
    expect(run.boost.spine).toBe(456)
  })
})

describe('Jeremy\'s Boost rule can be switched off with an end date', () => {
  it('after `until`, orthopaedic Boost pays nobody — never Mat', () => {
    const rules = { ...DEFAULT_RULES, people: DEFAULT_RULES.people.map(p => p.name.startsWith('Jeremy') ? { ...p, rates: p.rates.map(r => r.row === 'boost_ortho' ? { ...r, until: '2026-10-31' } : r) } : p) }
    const run = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules, boost, assignments: { [blank]: 'spine' } })
    expect(run.people.find(p => p.name.startsWith('Jeremy')).byPayItem['Commissions Boost Ortho']).toBeUndefined()
    expect(run.people.find(p => p.name.startsWith('Mat')).byPayItem['Commissions Spine']).toBe(2305.25)
  })
  it('rateActive reads from / until against the sales month', () => {
    expect(rateActive({ from: '2027-01-01' }, '2026-12')).toBe(false)
    expect(rateActive({ from: '2027-01-01' }, '2027-01')).toBe(true)
    expect(rateActive({ until: '2026-11-30' }, '2026-12')).toBe(false)
    expect(rateActive({}, '2026-12')).toBe(true)
  })
})

describe('a case an adjustment paid ahead is not paid again', () => {
  it('a later report line with that billing doc goes to nobody', () => {
    const later = { lines: boostLinesFrom([{ row: 2, invoice: '93965466', invoiceDate: '2027-02-10', surgeon: 'DR WILKINSON', code: 'ABT-AB-DT402', qty: 1, sales: 3800 }]) }
    const xero = [inv('d', 'INV-9', 'Device Technologies Australia Pty. Ltd.', '2027-03-20', 'FEB 2027 Comms', [l('Commission on FEBRUARY 2027 BOOST Allograft Product Sales of $3,800.00 @ 12%', 456)])]
    // MOVES' Wilkinson entry names doc 93965466, so nothing else is needed.
    const run = commissionsFor({ salesMonth: '2027-02', invoices: xero, rules: DEFAULT_RULES, boost: later })
    expect(run.boost.lines[0]).toMatchObject({ to: 'paid', paidIn: { month: '2026-11' } })
    expect(run.people.find(p => p.name.startsWith('Jeremy')).byPayItem['Commissions Boost Ortho'] || 0).toBe(0)
    expect(run.boost.spine).toBe(0)
  })
})

describe('rules saved before the split are brought up to it', () => {
  const OLD = { version: 7, rows: ROWS.filter(r => !r.split), people: PEOPLE.map(p => p.name.startsWith('Jeremy')
    ? { ...p, rates: [{ row: 'jj_capital', rate: 0.3, base: 'tm', payItem: 'Commissions J&J Capital' }, { row: 'boost_ultrafibres', rate: 0.1, base: 'tm', payItem: 'Commissions Boost Ultrafibres' }] }
    : p.name.startsWith('Mat') ? { ...p, rates: p.rates.filter(r => !['boost_ultrafibres', 'boost_cmf'].includes(r.row)) } : p) }
  const up = upgradeRules(OLD)
  it('replaces Jeremy\'s Ultrafibres 10% with Boost Ortho 20%, adds Mat\'s CMF and Ultrafibres-in-spine, keeps the version', () => {
    const j = up.people.find(p => p.name.startsWith('Jeremy')).rates
    expect(j.map(r => r.row)).toEqual(['jj_capital', 'boost_ortho'])
    const m = up.people.find(p => p.name.startsWith('Mat')).rates
    expect(m.find(r => r.row === 'boost_cmf')).toMatchObject({ rate: 0.3, from: '2027-01-01' })
    expect(m.find(r => r.row === 'boost_ultrafibres')).toMatchObject({ rate: 0.015, payItem: 'Commissions Spine' })
    expect(up.version).toBe(7)
    expect(up.surgeons.length).toBeGreaterThan(10)
    expect(upgradeRules(up)).toBe(up)
  })
})

describe('peopleFor works a stored run out again without Xero', () => {
  it('gives the same people as the full run', () => {
    const full = commissionsFor({ salesMonth: '2026-11', invoices: NOV, rules: DEFAULT_RULES })
    const again = peopleFor({ salesMonth: '2026-11', sources: full.sources, rules: DEFAULT_RULES, boost, assignments: { [blank]: 'spine' } })
    // Worked out first without the report (Jamieson by move), then again
    // with it (Jamieson by the split): same totals, nothing paid twice.
    expect(again.people.map(p => p.total)).toEqual(full.people.map(p => p.total))
    expect(splitBoost({ salesMonth: '2026-11', report: null }).uploaded).toBe(false)
  })
})
