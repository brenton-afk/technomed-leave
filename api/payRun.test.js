import { describe, it, expect, vi, beforeEach } from 'vitest'

// The draft pay run, made by the portal (Brent, 29 Nov 2026).
const store = new Map()
const records = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, key, val, ...rest) => {
    if (cmd === 'get') return store.get(key) ?? null
    if (cmd === 'set') { if (rest.includes('NX') && store.has(key)) return null; store.set(key, val); return 'OK' }
    if (cmd === 'del') { store.delete(key); return 1 }
    return null
  }),
  getTimesheet: vi.fn(async (status, email, start) => records.get(`${email}:${start}`) || null),
  saveTimesheet: vi.fn(async (status, r) => { records.set(`${r.email}:${r.periodStart}`, r) })
}))
const xero = { runs: [], posts: [], status: 'DRAFT' }
vi.mock('./_timesheetXero.js', () => ({
  xeroCall: vi.fn(async (method, path, body) => {
    if (method === 'GET' && path === '/PayRuns') return { PayRuns: xero.runs }
    if (method === 'GET' && path.startsWith('/Employees/')) return { Employees: [{ PayrollCalendarID: 'cal1' }] }
    if (method === 'POST' && path === '/PayRuns') {
      xero.posts.push(body)
      const run = { PayRunID: 'run1', PayRunStatus: 'DRAFT', PayRunPeriodStartDate: '/Date(1763251200000+0000)/' } // 2025-11-16? replaced below
      run.PayRunPeriodStartDate = `/Date(${Date.parse('2026-11-16T00:00:00Z')}+0000)/`
      xero.runs.push(run); return { PayRuns: [run] }
    }
    if (method === 'GET' && path.startsWith('/PayRuns/')) return { PayRuns: [{ PayRunStatus: xero.status }] }
    return {}
  }),
  addToilToPayslip: vi.fn(async () => ({ status: 'added', payRunID: 'run1', lines: [{ leaveType: 'TOIL', hours: 2, before: 5 }] })),
  addEarningsToPayslip: vi.fn(async () => ({ status: 'added' })),
  checkToilBalance: vi.fn(async () => ({ status: 'ok' })),
  mismatchWords: m => `${m.leaveType} ${m.actual}h, ${m.expected}h`
}))
import { readiness, advancePayRun } from './_payRun.js'
import { addToilToPayslip, addEarningsToPayslip, checkToilBalance } from './_timesheetXero.js'

const START = '2026-11-16'
const people = [{ email: 'a@x', name: 'Aimee' }, { email: 'm@x', name: 'Mat' }]
const approved = (email, extra = {}) => ({ email, periodStart: START, status: 'approved', xero: { employeeID: 'e-' + email }, ...extra })
const BEFORE = Date.parse('2026-11-29T01:00:00Z')   // Sun 29 Nov, before the Sunday deadline ends
const AFTER = Date.parse('2026-11-30T03:00:00Z')    // Monday afternoon

beforeEach(() => { store.clear(); records.clear(); xero.runs = []; xero.posts = []; xero.status = 'DRAFT'; vi.clearAllMocks() })

describe('readiness', () => {
  it('waits while anything is with Erin, or someone has not filed before the deadline', () => {
    expect(readiness({ people, records: [approved('a@x'), { status: 'submitted' }], closed: true }).ready).toBe(false)
    expect(readiness({ people, records: [approved('a@x'), null], closed: false }).ready).toBe(false)
    expect(readiness({ people, records: [approved('a@x'), null], closed: true })).toMatchObject({ ready: true, missing: ['Mat'] })
    expect(readiness({ people, records: [approved('a@x'), { status: 'cleared' }], closed: false }).ready).toBe(true)
  })
})

describe('advancePayRun', () => {
  it('does nothing until every timesheet is approved', async () => {
    records.set(`a@x:${START}`, approved('a@x'))
    records.set(`m@x:${START}`, { email: 'm@x', periodStart: START, status: 'submitted' })
    const s = await advancePayRun(START, { now: AFTER, people })
    expect(s.step).toBe('waiting'); expect(xero.posts).toHaveLength(0)
  })
  it('makes the draft pay run, fills the payslips and tells Brent — once', async () => {
    records.set(`a@x:${START}`, approved('a@x', { toilAccrual: { lines: [{ leaveType: 'TOIL', hours: 2 }], done: false } }))
    records.set(`m@x:${START}`, approved('m@x', { payslipExtras: { items: [{ name: 'Call in', earningsRateID: 'r', units: 1 }], done: false } }))
    const notify = vi.fn(async () => {})
    const s = await advancePayRun(START, { now: BEFORE, people, notify })
    expect(s.step).toBe('told')
    expect(xero.posts).toEqual([[{ PayrollCalendarID: 'cal1' }]])
    expect(addToilToPayslip).toHaveBeenCalledTimes(1); expect(addEarningsToPayslip).toHaveBeenCalledTimes(1)
    expect(records.get(`a@x:${START}`).toilAccrual.done).toBe(true)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ready', missing: [] }))
    await advancePayRun(START, { now: BEFORE, people, notify })
    expect(xero.posts).toHaveLength(1); expect(notify).toHaveBeenCalledTimes(1)
  })
  it('uses a draft pay run already in Xero rather than making another', async () => {
    xero.runs = [{ PayRunID: 'mine', PayRunStatus: 'DRAFT', PayRunPeriodStartDate: `/Date(${Date.parse('2026-11-16T00:00:00Z')}+0000)/` }]
    records.set(`a@x:${START}`, approved('a@x')); records.set(`m@x:${START}`, approved('m@x'))
    const s = await advancePayRun(START, { now: BEFORE, people })
    expect(s.payRunID).toBe('mine'); expect(xero.posts).toHaveLength(0)
  })
  it('after Brent posts it, checks the TOIL balances and finishes', async () => {
    records.set(`a@x:${START}`, approved('a@x', { toilAccrual: { lines: [{ leaveType: 'TOIL', hours: 2 }], done: false } }))
    records.set(`m@x:${START}`, approved('m@x'))
    const notify = vi.fn(async () => {})
    await advancePayRun(START, { now: BEFORE, people, notify })
    xero.status = 'POSTED'
    const s = await advancePayRun(START, { now: BEFORE, people, notify })
    expect(s.step).toBe('finished'); expect(checkToilBalance).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1) // no mismatch email
  })
  it('tells Brent once if Xero makes the pay run for another fortnight', async () => {
    records.set(`a@x:2026-11-30`, { ...approved('a@x'), periodStart: '2026-11-30' })
    records.set(`m@x:2026-11-30`, { ...approved('m@x'), periodStart: '2026-11-30' })
    const notify = vi.fn(async () => {})
    const s = await advancePayRun('2026-11-30', { now: AFTER, people, notify })
    expect(s.error).toMatch(/not 2026-11-30/)
    await advancePayRun('2026-11-30', { now: AFTER, people, notify })
    expect(notify).toHaveBeenCalledTimes(1)
  })
})
