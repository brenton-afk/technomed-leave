import { describe, it, expect, vi, beforeEach } from 'vitest'
import { leaveForPeriod, cleanToilTaken, toilTakenCheck, runsOf, futureDays, earnsToil, typeFromTitle } from '../src/timesheetLeave.js'

// ─── Leave and TOIL taken on the timesheet (Brent, 12 Nov 2026) ──────────────
// Leave is shown on the timesheet and never sent in it; TOIL taken goes to
// Xero as TOIL leave when the timesheet is approved, never over the balance.
// Invented people's hours only.

const DAYS = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 2 + i)); return d.toISOString().slice(0, 10)
})

describe('the rules', () => {
  it('only Ben, Aimee, Mat, Toni and Erin take TOIL on a timesheet', () => {
    for (const e of ['ben', 'aimee', 'mat', 'toni', 'erin']) expect(earnsToil(`${e}@technomed.com.au`), e).toBe(true)
    for (const e of ['april', 'brenton', 'jeremy']) expect(earnsToil(`${e}@technomed.com.au`), e).toBe(false)
  })

  it('takes the hours from Xero, never from an old portal copy (Toni, 12 Nov 2026)', () => {
    const leave = {
      approved: [
        // Sent to Xero, then removed there: not counted.
        { email: 'toni@technomed.com.au', leaveType: 'SICK', startDate: '2026-11-02', endDate: '2026-11-02', xero: { ok: true, id: 'gone' } },
        // Sent to Xero and still there, but Xero holds 5.5h: Xero's hours.
        { email: 'toni@technomed.com.au', leaveType: 'SICK', startDate: '2026-11-04', endDate: '2026-11-04', xero: { ok: true, id: 'x4' } },
        // Never reached Xero: shown and flagged.
        { email: 'toni@technomed.com.au', leaveType: 'ANNUAL_LEAVE', startDate: '2026-11-05', endDate: '2026-11-05', xero: { ok: false, error: 'refused' } }
      ],
      pending: []
    }
    const xero = [
      { id: 'x2', title: 'Toni Hoppitt', typeName: "Personal/Carer's Leave", start: '2026-11-02', end: '2026-11-02', hours: 5.5 },
      { id: 'x0', title: 'Sick', typeName: "Personal/Carer's Leave", start: '2026-11-02', end: '2026-11-02', hours: 0 },
      { id: 'x4', title: 'Sick', typeName: "Personal/Carer's Leave", start: '2026-11-04', end: '2026-11-04', hours: 5.5 }
    ]
    const out = leaveForPeriod({ leave, xero, xeroRead: true, email: 'toni@technomed.com.au', days: DAYS })
    const personal = out.rows.find(r => r.type === 'SICK')
    expect(personal.byDay).toEqual({ '2026-11-02': 5.5, '2026-11-04': 5.5 })
    expect(personal.inXero).toBe(true)
    // Toni's Thursday is 5.5h, not a standard 7.6.
    expect(out.rows.find(r => r.type === 'ANNUAL_LEAVE')).toMatchObject({ total: 5.5, inXero: false })
    expect(out.notes.join(' ')).toMatch(/no hours/)
    expect(out.notes.join(' ')).toMatch(/no longer in Xero/)
    expect(out.total).toBe(16.5)
  })

  it('spreads Xero hours over the days the person works, and lists pending apart', () => {
    const xero = [
      { id: 'x1', title: 'Aimee - Annual Leave', start: '2026-11-12', end: '2026-11-13', hours: 10.5 }
    ]
    const leave = { approved: [], pending: [{ email: 'aimee@technomed.com.au', leaveType: 'ANNUAL_LEAVE', startDate: '2026-11-10', endDate: '2026-11-10' }] }
    const out = leaveForPeriod({ leave, xero, xeroRead: true, email: 'aimee@technomed.com.au', days: DAYS })
    expect(out.rows[0].byDay).toEqual({ '2026-11-12': 5.25, '2026-11-13': 5.25 })
    expect(out.pending[0]).toMatchObject({ total: 7.6 })
  })

  it('falls back to the portal records only when Xero cannot be read', () => {
    const leave = { approved: [{ email: 'ben@technomed.com.au', leaveType: 'ANNUAL_LEAVE', startDate: '2026-11-03', endDate: '2026-11-03', xero: { ok: true, id: 'x' } }] }
    const out = leaveForPeriod({ leave, xero: [], xeroRead: false, email: 'ben@technomed.com.au', days: DAYS })
    expect(out).toMatchObject({ total: 7.6, source: 'portal' })
  })

  it('cleans the TOIL taken row and splits it into runs of days', () => {
    expect(cleanToilTaken({ '2026-11-03': '2', '2026-11-04': 0, '2027-01-01': 5, '2026-11-05': -1 }, DAYS)).toEqual({ '2026-11-03': 2 })
    expect(runsOf({ '2026-11-03': 2, '2026-11-04': 7.6, '2026-11-06': 1 }).map(r => r.map(d => d.date)))
      .toEqual([['2026-11-03', '2026-11-04'], ['2026-11-06']])
    expect(futureDays({ '2026-11-03': 2, '2026-11-12': 4 }, '2026-11-12')).toEqual({ '2026-11-12': 4 })
    expect(typeFromTitle('Ben - Time off in lieu')).toBe('TOIL')
  })

  it('blocks TOIL over the balance, counting what is already claimed', () => {
    expect(toilTakenCheck({ taken: 8, balance: 10, alreadyClaimed: 0 }).ok).toBe(true)
    const over = toilTakenCheck({ taken: 8, balance: 10, alreadyClaimed: 4 })
    expect(over).toMatchObject({ ok: false, available: 6 })
    expect(over.error).toMatch(/6h of TOIL available/)
    expect(toilTakenCheck({ taken: 1, balance: null }).ok).toBe(false)
  })
})

// ─── Over the wire ───────────────────────────────────────────────────────────

const store = { timesheets: new Map(), leave: new Map(), approved: [], drafts: new Map(), kv: new Map() }
const xeroCalls = { timesheets: [], leave: [] }
let toilBalance = 10
let specialBalance = 46
let xeroLeave = []

const key = (email, start) => `${email}|${start}`
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, k, v) => {
    if (cmd === 'get') return store.kv.get(k) ?? null
    if (cmd === 'lpush' && k === 'leave:approved') { store.approved.unshift(v); return 1 }
    return null
  }),
  redisSetBody: vi.fn(async (k, v) => { if (k.startsWith('leave:')) store.leave.set(k.slice(6), JSON.parse(v)); else store.kv.set(k, v) }),
  saveTimesheetDraft: vi.fn(async (email, d) => { store.drafts.set(email, d) }),
  getTimesheetDraft: vi.fn(async email => store.drafts.get(email) || null),
  clearTimesheetDraft: vi.fn(async email => { store.drafts.delete(email) }),
  saveTimesheet: vi.fn(async (kind, r) => { if (kind === 'submitted') store.timesheets.set(key(r.email, r.periodStart), JSON.parse(JSON.stringify(r))) }),
  getTimesheet: vi.fn(async (kind, email, start) => store.timesheets.get(key(email, start)) || null),
  getAllTimesheets: vi.fn(async () => [...store.timesheets.values()]),
  getAllApplications: vi.fn(async () => ({
    pending: [],
    approved: [...store.approved.map(id => store.leave.get(id)), ...[...store.leave.values()].filter(a => a.seeded)].filter(Boolean)
  })),
  getToilOpening: vi.fn(async () => null), setToilOpening: vi.fn()
}))
let who = { email: 'ben@technomed.com.au', name: 'Ben Cassidy' }
vi.mock('./_auth.js', () => ({
  requireSession: vi.fn(async () => who),
  requireAdmin: vi.fn(async () => ({ email: 'erin@technomed.com.au', isAdmin: true }))
}))
const CATS = [
  { key: 'ordinary', label: 'Ordinary Hours', kind: 'ordinary', unit: 'hours', earningsRateID: 'r-ord' },
  { key: 'toil_accrued', label: 'TOIL Accrued', kind: 'toil', unit: 'hours', earningsRateID: 'r-toil' }
]
vi.mock('./_payItems.js', () => ({
  fetchEarningsRates: vi.fn(async () => []), categoriesForStaff: vi.fn(() => CATS), CATEGORY_RULES: [],
  assignedRatesFor: vi.fn(async () => null), unitMismatch: vi.fn(() => null), demoCategories: vi.fn(() => []), isDemo: vi.fn(() => false)
}))
vi.mock('./_timesheetXero.js', async importOriginal => ({
  buildTimesheetLines: (await importOriginal()).buildTimesheetLines,
  notOnTimesheet: (await importOriginal()).notOnTimesheet,
  toilToAccrue: (await importOriginal()).toilToAccrue,
  payslipItems: (await importOriginal()).payslipItems,
  addEarningsToPayslip: vi.fn(async () => ({ status: 'no-draft' })),
  draftPayRunFor: vi.fn(async () => null),
  submitTimesheetToXero: vi.fn(async args => { xeroCalls.timesheets.push(args); return { timesheetID: 'ts1', status: 'DRAFT' } }),
  approveTimesheetInXero: vi.fn(async () => ({ status: 'APPROVED' }))
}))
vi.mock('./_xeroClient.js', () => ({
  FALLBACK_LEAVE_TYPE_IDS: { ANNUAL_LEAVE: 'fb-a', SICK: 'fb-s' }, getEmployee: vi.fn(async () => null),
  getXeroToken: vi.fn(async () => ({ token: 't', tenantId: 'x' })),
  findEmployee: vi.fn(async () => ({ EmployeeID: 'e1', FirstName: 'Ben', LastName: 'Cassidy' })),
  matchEmployee: vi.fn(), listEmployees: vi.fn(async () => []),
  leaveBalances: vi.fn(async () => ({ toil: { parts: [{ name: 'TOIL', hours: toilBalance }] }, all: [{ name: 'Annual Leave', hours: 56.67 }, { name: 'Special Leave (Public Holidays)', hours: specialBalance }] })),
  overlappingXeroLeave: vi.fn(async () => xeroLeave),
  listLeaveTypes: vi.fn(async () => [{ LeaveTypeID: 'lt-a', Name: 'Annual Leave' }]),
  submitToXero: vi.fn(async args => { xeroCalls.leave.push(args); return { leaveApplicationID: `L${xeroCalls.leave.length}` } })
}))
const calendarSyncs = []
vi.mock('./_googleCalendar.js', () => ({
  getGoogleToken: vi.fn(), getCalendarId: vi.fn(), CALENDAR_SCOPE_READONLY: 'r',
  syncToilCalendar: vi.fn(async args => { calendarSyncs.push(args); return { entries: {}, errors: [] } })
}))
vi.mock('./_email.js', () => ({ sendTimesheetSubmittedEmail: vi.fn(), sendTimesheetDecisionEmail: vi.fn() }))

const { default: handler } = await import('./timesheet/agent.js')
const call = async (action, method, body, query = {}) => {
  const res = { statusCode: 0, payload: null, status(c) { this.statusCode = c; return this }, json(d) { this.payload = d; return this } }
  await handler({ method, query: { action, ...query }, body, headers: {} }, res)
  return res
}

beforeEach(() => {
  store.timesheets.clear(); store.leave.clear(); store.approved.length = 0; store.drafts.clear(); store.kv.clear()
  xeroCalls.timesheets.length = 0; xeroCalls.leave.length = 0; calendarSyncs.length = 0
  toilBalance = 10
  specialBalance = 46
  xeroLeave = []
  who = { email: 'ben@technomed.com.au', name: 'Ben Cassidy' }
})

const fortnight = (extra = {}) => ({
  periodStart: '2026-11-02',
  entries: { ordinary: Object.fromEntries(DAYS.filter((d, i) => i % 7 < 5).map(d => [d, 7.6])), ...extra }
})

describe('submitting and approving', () => {
  it('keeps approved leave with the timesheet and never sends it in the Xero timesheet', async () => {
    store.leave.set('a1', { seeded: true, email: 'ben@technomed.com.au', leaveType: 'ANNUAL_LEAVE',
      startDate: '2026-11-05', endDate: '2026-11-06', xero: { ok: true, id: 'x9' } })
    xeroLeave = [{ id: 'x9', title: 'Ben', leaveTypeId: 'lt-a', start: '2026-11-05', end: '2026-11-06', hours: 15.2 }]
    const res = await call('submit', 'POST', fortnight())
    expect(res.statusCode).toBe(200)
    expect(res.payload.record.leave.rows[0]).toMatchObject({ type: 'ANNUAL_LEAVE', total: 15.2 })
    const sent = xeroCalls.timesheets[0]
    expect(Object.keys(sent.entries)).not.toContain('toil_taken')
    expect(JSON.stringify(sent)).not.toMatch(/ANNUAL/)
  })

  it('a later submission replaces one still waiting, in the portal and in Xero (Brent, 13 Dec 2026)', async () => {
    expect((await call('submit', 'POST', fortnight())).statusCode).toBe(200)
    const again = await call('submit', 'POST', fortnight({ ordinary: { '2026-11-02': 5 } }))
    expect(again.statusCode).toBe(200)
    expect(xeroCalls.timesheets).toHaveLength(2)
    expect(again.payload.record.totals.totalHours).toBe(5)
    expect(again.payload.record.replaced).toHaveLength(1)
    // Once approved it is payroll's — returned first.
    await call('decide', 'POST', { email: 'ben@technomed.com.au', periodStart: '2026-11-02', decision: 'approve' })
    const late = await call('submit', 'POST', fortnight())
    expect(late.statusCode).toBe(409)
    expect(late.payload.error).toMatch(/return it/)
  })

  it('refuses TOIL taken over the balance', async () => {
    toilBalance = 4
    const res = await call('submit', 'POST', fortnight({ toil_taken: { '2026-11-03': 7.6 } }))
    expect(res.statusCode).toBe(400)
    expect(res.payload.error).toMatch(/4h of TOIL available/)
    expect(xeroCalls.timesheets).toHaveLength(0)
  })

  it('only those who earn TOIL can take it', async () => {
    who = { email: 'april@technomed.com.au', name: 'April Foale' }
    const res = await call('submit', 'POST', fortnight({ toil_taken: { '2026-11-03': 99 } }))
    expect(res.statusCode).toBe(200)
    expect(res.payload.record.toilTaken).toEqual({})
  })

  it('sends TOIL taken to Xero as TOIL leave only when the timesheet is approved, once per run of days', async () => {
    const submitted = await call('submit', 'POST', fortnight({ toil_taken: { '2026-11-03': 2, '2026-11-04': 2, '2026-11-10': 3.6 } }))
    expect(submitted.statusCode).toBe(200)
    expect(submitted.payload.record.toilTaken).toEqual({ '2026-11-03': 2, '2026-11-04': 2, '2026-11-10': 3.6 })
    expect(xeroCalls.leave).toHaveLength(0)

    const approved = await call('decide', 'POST', { email: 'ben@technomed.com.au', periodStart: '2026-11-02', decision: 'approve' })
    expect(approved.statusCode).toBe(200)
    expect(xeroCalls.leave.map(l => [l.leaveType, l.startDate, l.endDate, l.hours.map(h => h.hours)])).toEqual([
      ['TOIL', '2026-11-03', '2026-11-04', [2, 2]],
      ['TOIL', '2026-11-10', '2026-11-10', [3.6]]
    ])
    expect(approved.payload.record.toilLeave.ok).toBe(true)
    // Kept as TOIL leave in the portal too, so the balance counts it.
    const kept = [...store.leave.values()].filter(a => a.source === 'timesheet')
    expect(kept.map(a => a.totalHours)).toEqual([4, 3.6])
  })

  it('does not send TOIL when the timesheet is returned', async () => {
    await call('submit', 'POST', fortnight({ toil_taken: { '2026-11-03': 2 } }))
    const returned = await call('decide', 'POST', { email: 'ben@technomed.com.au', periodStart: '2026-11-02', decision: 'reject', reason: 'Wrong day' })
    expect(returned.statusCode).toBe(200)
    expect(xeroCalls.leave).toHaveLength(0)
  })

  it('clears an old timesheet off the list — no email, no Xero (Brent, 23 Nov 2026)', async () => {
    const { sendTimesheetDecisionEmail } = await import('./_email.js')
    sendTimesheetDecisionEmail.mockClear()
    await call('submit', 'POST', fortnight({ toil_taken: { '2026-11-03': 2 } }))
    const sent = xeroCalls.timesheets.length
    const cleared = await call('decide', 'POST', { email: 'ben@technomed.com.au', periodStart: '2026-11-02', decision: 'clear' })
    expect(cleared.statusCode).toBe(200)
    expect(cleared.payload.record).toMatchObject({ status: 'cleared', clearedReason: 'Dealt with outside the portal' })
    expect(xeroCalls.timesheets).toHaveLength(sent)
    expect(xeroCalls.leave).toHaveLength(0)
    expect(sendTimesheetDecisionEmail).not.toHaveBeenCalled()
    const list = await call('list', 'GET')
    expect(list.payload.submitted).toHaveLength(0)
    expect(list.payload.cleared).toHaveLength(1)
    // Once cleared it cannot be approved by mistake.
    const again = await call('decide', 'POST', { email: 'ben@technomed.com.au', periodStart: '2026-11-02', decision: 'approve' })
    expect(again.statusCode).toBe(409)
  })

  it('puts TOIL for today or later on the leave calendar when the draft is saved, not past days', async () => {
    await call('draft', 'POST', { periodStart: '2026-11-02', entries: { toil_taken: { '2026-11-03': 2 } } })
    // 3 Nov is past: nothing written.
    expect(calendarSyncs).toHaveLength(0)
  })
})

describe('"Try it as…" (Brent, 15 Nov 2026)', () => {
  it('lets an admin dry-run someone else\'s timesheet — nothing sent, nothing saved', async () => {
    who = { email: 'brenton@technomed.com.au', name: 'Brenton Lovering' }
    const res = await call('submit', 'POST', { ...fortnight(), as: 'april@technomed.com.au', dryRun: true })
    expect(res.statusCode).toBe(200)
    expect(res.payload.error).toBeUndefined()
    expect(res.payload.dryRun).toBe(true)
    expect(res.payload.staffName).toBe('April Foale')
    expect(res.payload.lines[0].total).toBe(76)
    // Ben is salaried, and his hours go to Xero like everyone's (29 Nov 2026).
    const ben = await call('submit', 'POST', { ...fortnight(), as: 'ben@technomed.com.au', dryRun: true })
    expect(ben.payload.salaried).toBe(true)
    expect(ben.payload.lines[0].total).toBe(76)
    expect(xeroCalls.timesheets).toHaveLength(0)
    expect(store.timesheets.size).toBe(0)
  })
  it('over the fortnight is banked as TOIL even when an old screen asks to keep it paid (29 Nov 2026)', async () => {
    who = { email: 'brenton@technomed.com.au', name: 'Brenton Lovering' }
    const base = fortnight()
    const first = DAYS.find(d => base.entries.ordinary[d])
    const entries = { ordinary: { ...base.entries.ordinary, [first]: 11.6 } } // 80h
    const res = await call('submit', 'POST', { periodStart: base.periodStart, entries, as: 'ben@technomed.com.au', dryRun: true, bankToil: false, overflowAs: 'paid' })
    expect(res.statusCode).toBe(200)
    expect(res.payload.toilBanked).toBe(4)
  })
  it('files it for real for them, saying who did', async () => {
    who = { email: 'brenton@technomed.com.au', name: 'Brenton Lovering' }
    const res = await call('submit', 'POST', { ...fortnight(), as: 'ben@technomed.com.au' })
    expect(res.statusCode).toBe(200)
    expect(res.payload.record.email).toBe('ben@technomed.com.au')
    expect(res.payload.record.submittedBy.email).toBe('brenton@technomed.com.au')
  })
  it('refuses anyone who is not an admin, and never saves a draft for them', async () => {
    who = { email: 'ben@technomed.com.au', name: 'Ben Cassidy' }
    expect((await call('submit', 'POST', { ...fortnight(), as: 'aimee@technomed.com.au', dryRun: true })).statusCode).toBe(403)
    who = { email: 'brenton@technomed.com.au', name: 'Brenton Lovering' }
    expect((await call('draft', 'POST', { ...fortnight(), as: 'ben@technomed.com.au' })).statusCode).toBe(403)
  })
})

// Brent, 28 Dec 2026: "so that she can take a special leave day on her
// timesheet. She needs her own category that aligns with the Xero pay category."
describe('special leave on the timesheet (Erin)', () => {
  const NAME = 'Special Leave (Public Holidays)'
  const erin = (special, extra = {}) => ({ periodStart: '2026-11-02',
    entries: { ordinary: { '2026-11-03': 8, '2026-11-04': 8 }, special_taken: special, ...extra } })
  beforeEach(() => { who = { email: 'erin@technomed.com.au', name: 'Erin Smallbon' } })

  it('reads as special leave, never annual, whatever is in the name', () => {
    expect(typeFromTitle(NAME)).toBe('SPECIAL')
    expect(typeFromTitle('Annual Leave')).toBe('ANNUAL_LEAVE')
  })

  it('is kept apart from the Xero timesheet and sent as her own Xero leave type on approval, once', async () => {
    const sub = await call('submit', 'POST', erin({ '2026-11-05': 7.67, '2026-11-06': 7.67, '2026-11-10': 4 }))
    expect(sub.statusCode).toBe(200)
    expect(sub.payload.record.specialTaken).toEqual({ '2026-11-05': 7.67, '2026-11-06': 7.67, '2026-11-10': 4 })
    expect(sub.payload.record.totals.totalHours).toBe(16)
    expect(Object.keys(xeroCalls.timesheets[0].entries)).toEqual(['ordinary'])
    expect(xeroCalls.leave).toHaveLength(0)
    const ok = await call('decide', 'POST', { email: who.email, periodStart: '2026-11-02', decision: 'approve' })
    expect(ok.statusCode).toBe(200)
    expect(xeroCalls.leave.map(l => [l.leaveType, l.leaveTypeName, l.startDate, l.endDate])).toEqual([
      ['SPECIAL', NAME, '2026-11-05', '2026-11-06'], ['SPECIAL', NAME, '2026-11-10', '2026-11-10']])
    expect(ok.payload.record.specialLeave.ok).toBe(true)
    expect(ok.payload.record.toilLeave).toBeUndefined()
    await call('toilretry', 'POST', { email: who.email, periodStart: '2026-11-02' })
    expect(xeroCalls.leave).toHaveLength(2)
    // Xero's copy of it is not a second leave row.
    xeroLeave = [{ id: 'L1', title: 'Erin Smallbon - SPECIAL', leaveTypeId: 'x', start: '2026-11-05', end: '2026-11-06', hours: 15.34 }]
    const days = await call('leavedays', 'GET', null, { periodStart: '2026-11-02' })
    expect(days.payload.leave.rows).toEqual([])
  })

  it('offers what is left, and refuses more than the balance', async () => {
    specialBalance = 6
    const days = await call('leavedays', 'GET', null, { periodStart: '2026-11-02' })
    expect(days.payload.special).toEqual({ balance: 6, claimed: 0, available: 6 })
    const res = await call('submit', 'POST', erin({ '2026-11-05': 7.67 }))
    expect(res.statusCode).toBe(400)
    expect(res.payload.error).toMatch(/6h of special leave available/)
    expect(xeroCalls.timesheets).toHaveLength(0)
  })

  it('refuses a day that already carries TOIL or other leave', async () => {
    const toil = await call('submit', 'POST', erin({ '2026-11-05': 4 }, { toil_taken: { '2026-11-05': 3 } }))
    expect(toil.statusCode).toBe(400)
    xeroLeave = [{ id: 'x1', title: 'Erin', leaveTypeId: 'lt-a', start: '2026-11-05', end: '2026-11-05', hours: 7.6 }]
    const annual = await call('submit', 'POST', erin({ '2026-11-05': 4 }))
    expect(annual.statusCode).toBe(400)
    expect(annual.payload.error).toMatch(/already leave/)
  })

  it('counts toward her fortnight, so approval banks the right TOIL', async () => {
    // Her portal fortnight is 48h: 44 worked + 7.67 special = 51.67, so 3.67 over.
    const worked = Object.fromEntries(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-09', '2026-11-10'].map(d => [d, 8.8]))
    const sub = await call('submit', 'POST', { periodStart: '2026-11-02', entries: { ordinary: worked, special_taken: { '2026-11-06': 7.67 } } })
    expect(sub.payload.record.toilOverflow.excess).toBe(3.67)
    const ok = await call('decide', 'POST', { email: who.email, periodStart: '2026-11-02', decision: 'approve' })
    expect(ok.payload.record.entries).toEqual(sub.payload.record.entries)
    expect(ok.payload.record.recalculated).toBeUndefined()
  })

  it('nobody else can take it', async () => {
    who = { email: 'ben@technomed.com.au', name: 'Ben Cassidy' }
    const res = await call('submit', 'POST', fortnight({ special_taken: { '2026-11-03': 7.6 } }))
    expect(res.statusCode).toBe(200)
    expect(res.payload.record.specialTaken).toBeUndefined()
    const days = await call('leavedays', 'GET', null, { periodStart: '2026-11-02' })
    expect(days.payload.special).toBeNull()
  })
})
