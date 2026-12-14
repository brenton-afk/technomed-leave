// ─── Xero timesheet submission ────────────────────────────────────────────────
import { getXeroToken, findEmployee, leaveTypesFromPayItems } from './_xeroClient.js'
import { xeroDate, FORTNIGHT_DAYS } from './_fortnight.js'
import { readXero } from './_xeroResponse.js'
import { redis } from './_redis.js'

const XERO_API_BASE = 'https://api.xero.com/payroll.xro/1.0'

// Xero wants one value per day of the timesheet period. The spec's example
// showed a 7-value array, but a fortnight is 14 days — a 7-value array would
// silently drop the second week — so the length is derived from the period.
export function unitsForCategory(entries, days) {
  return days.map(day => {
    const value = Number(entries?.[day] ?? 0)
    if (!Number.isFinite(value) || value <= 0) return 0
    return Math.round(value * 100) / 100
  })
}

// entries: { [categoryKey]: { [dateStr]: hours } }
export function buildTimesheetLines(entries, categories, days, { salaried = false } = {}) {
  const lines = []
  for (const category of categories) {
    // Every person's hours go to Xero on the timesheet, salaried staff
    // included (Brent, 29 Nov 2026: "The hours must go to xero. Like a
    // timesheet!"). Until then a salaried person's ordinary hours were kept in
    // the portal only. `salaried` is still accepted but no longer changes the
    // lines.
    // A pay item Xero will not take on a timesheet goes in the pay run instead
    // (see timesheetOk in _payItems.js and notOnTimesheet below).
    if (category.timesheetOk === false) continue
    const units = unitsForCategory(entries?.[category.key], days)
    if (units.every(u => u === 0)) continue // don't send empty lines
    lines.push({ EarningsRateID: category.earningsRateID, NumberOfUnits: units })
  }
  return lines
}

/** Entries on pay items Xero will not take on a timesheet: label and total. */
export function notOnTimesheet(entries, categories, days) {
  return categories.filter(c => c.timesheetOk === false).map(c => ({
    key: c.key, label: c.label || c.xeroName, xeroName: c.xeroName,
    total: unitsForCategory(entries?.[c.key], days).reduce((a, b) => a + b, 0)
  })).filter(c => c.total > 0)
}

const REFUSED_RATE = /Earnings Rate ([0-9a-f-]{36}) does not exist or is not valid for timesheets/i

/**
 * Posts a timesheet, and when Xero refuses a pay item for timesheets (Ben,
 * 14 Nov 2026) posts it again without that item's line — whatever the reason
 * Xero gives no detail on. The refused items come back so the portal keeps
 * them for the pay run. Never drops the last line.
 */
export async function postDroppingRefused(post, lines, categories = [], { allowEmpty = false } = {}) {
  let remaining = [...lines]
  const refused = []
  for (;;) {
    try {
      return { result: await post(remaining), refused }
    } catch (err) {
      const id = refusedRateId(err.message, categories)
      const left = remaining.filter(l => l.EarningsRateID !== id)
      // Every line refused (a salaried person with only call-ins): no Xero
      // timesheet at all — the refused items go on the payslip at approval.
      if (id && left.length === 0 && allowEmpty) return { result: null, refused: [...refused, id], empty: true }
      if (!id || left.length === remaining.length || left.length === 0) {
        throw new Error(namedXeroError(err.message, categories))
      }
      // A line typed in Xero's own screen for a rate the API refuses (Aimee's
      // call-in, 29 Nov 2026) is dropped here too — an update replaces every
      // line — and goes onto the payslip at approval instead
      // (addEarningsToPayslip), so nothing is lost.
      refused.push(id)
      remaining = left
    }
  }
}

const REFUSED_NAME = /Earnings Rate "([^"]+)" does not exist or is not valid for timesheets/i

/**
 * The earnings rate id Xero refused — named by id, or (Ben's call-in, 28 Nov
 * 2026) by the rate's name in quotes, which is matched to the pay item.
 */
export function refusedRateId(message, categories = []) {
  const text = String(message || '')
  const id = text.match(REFUSED_RATE)?.[1]
  if (id) return id
  const name = text.match(REFUSED_NAME)?.[1]?.trim().toLowerCase()
  if (!name) return undefined
  const hit = categories.find(c => c.earningsRateID &&
    [c.xeroName, c.label].some(n => String(n || '').trim().toLowerCase() === name))
  return hit?.earningsRateID
}

/** Xero's error with any earnings rate id named as the pay item it is. */
export function namedXeroError(message, categories = []) {
  let text = String(message || '')
  for (const c of categories) {
    if (c.earningsRateID && text.includes(c.earningsRateID)) {
      text = text.split(c.earningsRateID).join(`"${c.xeroName || c.label}"`)
    }
  }
  return text
}

export function buildTimesheetPayload({ employeeID, timesheetID, start, end, lines, status }) {
  const payload = {
    EmployeeID: employeeID,
    StartDate: xeroDate(start),
    EndDate: xeroDate(end),
    Status: status,
    TimesheetLines: lines
  }
  // Including the ID turns the same POST into an update, which is how approval
  // moves an already-submitted timesheet to APPROVED.
  if (timesheetID) payload.TimesheetID = timesheetID
  return payload
}

/**
 * Every timesheet post and Xero's answer, kept short (Brent, 29 Nov 2026: a
 * refused submit left no trace of what was sent). Pay item names and units
 * per day — no patient data is ever on a timesheet. `timesheet:xerolog`, last
 * 200. Off under vitest unless XERO_LOG=on; a log that cannot be written
 * never stops the post.
 */
export function xeroAttempt(payload, categories = [], outcome = {}) {
  const byId = new Map((categories || []).map(c => [c.earningsRateID, c.xeroName || c.label]))
  return {
    at: new Date().toISOString(),
    employeeID: payload.EmployeeID,
    start: payload.StartDate,
    end: payload.EndDate,
    status: payload.Status,
    update: Boolean(payload.TimesheetID),
    lines: (payload.TimesheetLines || []).map(l => ({
      payItem: byId.get(l.EarningsRateID) || l.EarningsRateID,
      id: l.EarningsRateID,
      units: l.NumberOfUnits
    })),
    ok: Boolean(outcome.ok),
    ...(outcome.error ? { error: String(outcome.error).slice(0, 500) } : {}),
    ...(outcome.timesheetID ? { timesheetID: outcome.timesheetID } : {})
  }
}

async function logAttempt(entry) {
  if (process.env.VITEST && process.env.XERO_LOG !== 'on') return
  try {
    await redis('lpush', 'timesheet:xerolog', JSON.stringify(entry))
    await redis('ltrim', 'timesheet:xerolog', '0', '199')
  } catch { /* the post matters, the log does not */ }
}

async function postTimesheet(payload, categories = []) {
  const { token, tenantId } = await getXeroToken()
  const res = await fetch(`${XERO_API_BASE}/Timesheets`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Xero-tenant-id': tenantId,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    // A bare array, not { Timesheets: [...] }.
    //
    // Xero's AU payroll endpoints take the collection at the root of the body.
    // Wrapped, it answered:
    //
    //   Cannot deserialize the current JSON object into type
    //   UpdateTimesheetRequest because the type requires a JSON array.
    //   Path 'Timesheets', line 1, position 14.
    //
    // Position 14 being exactly where `{"Timesheets":` ends. The reply still
    // comes back wrapped, which is the asymmetry that made this easy to get
    // wrong — see below.
    body: JSON.stringify([payload])
  })
  // Through readXero, because Xero answers errors with XML and `res.json()`
  // threw on the angle bracket — replacing the real message with a parse
  // error that told a staff member nothing at all.
  const { ok, data, error } = await readXero(res, 'Xero timesheet')
  if (!ok) {
    await logAttempt(xeroAttempt(payload, categories, { ok: false, error }))
    throw new Error(error)
  }
  await logAttempt(xeroAttempt(payload, categories, {
    ok: true, timesheetID: (Array.isArray(data) ? data[0] : data?.Timesheets?.[0])?.TimesheetID
  }))
  // The request takes a bare array and the response comes back wrapped, so
  // both shapes are accepted rather than assuming the one we happened to see.
  const created = Array.isArray(data) ? data[0] : data.Timesheets?.[0]
  return { timesheetID: created?.TimesheetID, status: created?.Status }
}

// Staff submission: lands in Xero as DRAFT so payroll can review before it is
// picked up by a pay run.

/**
 * The timesheet Xero already holds for this person and fortnight, if any.
 *
 * The app checked its own records for a duplicate and never asked Xero, which
 * was fine until a submission failed in a way that left Xero holding one and
 * the app holding nothing. That is exactly what this morning's errors did: the
 * post reached Xero, the reply could not be read, and the staff member was
 * told it had failed. It had not.
 *
 * Returns null rather than throwing when the lookup itself fails — not being
 * able to check is not the same as there being nothing, and the submit below
 * still gets Xero's own answer either way.
 */
async function existingTimesheet(token, tenantId, employeeID, start) {
  try {
    const wanted = String(start).slice(0, 10)
    // Xero answers 100 timesheets a page, oldest first. Reading only the first
    // page found nothing once the org had more than 100 — every person, every
    // fortnight since June — and a resubmission then posted a second one.
    for (let page = 1; page <= 30; page++) {
      const res = await fetch(`${XERO_API_BASE}/Timesheets?page=${page}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Xero-tenant-id': tenantId,
          Accept: 'application/json'
        }
      })
      const { ok, data } = await readXero(res, 'Xero timesheets')
      if (!ok) return null
      const all = Array.isArray(data) ? data : data.Timesheets || []
      const found = all.find(t =>
        t.EmployeeID === employeeID
        && xeroDateToIso(t.StartDate) === wanted)
      if (found) return found
      if (all.length < 100) return null
    }
    return null
  } catch {
    return null
  }
}

/** Xero answers dates as /Date(1234567890000+0000)/ — back to YYYY-MM-DD. */
function xeroDateToIso(value) {
  const ms = /\/Date\((-?\d+)/.exec(String(value || ''))
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10)
  return String(value || '').slice(0, 10)
}

export async function submitTimesheetToXero({ staffName, start, end, entries, categories, days, salaried = false }) {
  const { token, tenantId } = await getXeroToken()
  const employee = await findEmployee(token, tenantId, staffName)

  const lines = buildTimesheetLines(entries, categories, days, { salaried })
  if (lines.length === 0 && salaried) {
    // Nothing on top of the salary: no Xero timesheet, so the pay run pays
    // the salary. One already in Xero for the fortnight would replace it.
    const already = await existingTimesheet(token, tenantId, employee.EmployeeID, start)
    return {
      skipped: true, salaried: true, employeeID: employee.EmployeeID,
      employeeName: `${employee.FirstName} ${employee.LastName}`,
      existingDraft: already ? { id: already.TimesheetID, status: already.Status } : null
    }
  }
  if (lines.length === 0) throw new Error('There are no hours to submit')

  // Xero refuses a second timesheet for the same person and fortnight —
  // "This timesheet already exists, please provide the timesheet ID" — and it
  // is right to. Sending the ID turns the same post into an update, which is
  // what somebody resubmitting actually means.
  const already = await existingTimesheet(token, tenantId, employee.EmployeeID, start)

  // Unless payroll has already dealt with it. Overwriting an approved or
  // processed timesheet is changing what somebody has been paid, and that is
  // not a thing a resubmission should do quietly. PROCESSED (in a pay run —
  // paid) used to be on the allowed list, which was exactly backwards; only a
  // draft, or one payroll sent back, may be replaced.
  if (already && !['DRAFT', 'REJECTED'].includes(String(already.Status || '').toUpperCase())) {
    throw new Error(
      `Xero already has this fortnight marked ${String(already.Status).toLowerCase()}. `
      + 'Ask Brent or Erin to reopen it before resubmitting.')
  }

  let posted
  try {
    posted = await postDroppingRefused(sendLines => postTimesheet(buildTimesheetPayload({
      employeeID: employee.EmployeeID,
      timesheetID: already?.TimesheetID,
      start,
      end,
      lines: sendLines,
      status: 'DRAFT'
    }), categories), lines, categories, { allowEmpty: Boolean(salaried) })
  } catch (err) {
    // A timesheet the person made themselves in Xero (Xero Me) cannot be
    // changed by anyone else (Brent's test of Mat's, 15 Nov 2026).
    if (/employee created timesheets/i.test(err.message)) {
      throw new Error(`${employee.FirstName} already has a timesheet in Xero for this fortnight that they made themselves, and Xero will not let the portal change it. Delete it in Xero (Payroll → Timesheets), then submit again.`)
    }
    throw err
  }
  const { result, refused } = posted
  // Every extra refused (Brent, 29 Nov 2026: salaried staff "MUST be able to
  // submit hours"): the submit still goes through — the hours are the
  // portal's record and the refused items go on the payslip. An older draft
  // in Xero for the fortnight (Ben's on-call one) used to make this throw.
  if (posted.empty) {
    return {
      skipped: true, salaried: true, employeeID: employee.EmployeeID,
      employeeName: `${employee.FirstName} ${employee.LastName}`,
      refusedRateIds: refused,
      existingDraft: already ? { id: already.TimesheetID, status: already.Status } : null
    }
  }
  const refusedCats = categories.filter(c => refused.includes(c.earningsRateID))
    .map(c => ({ ...c, timesheetOk: false }))

  return {
    ...result,
    employeeID: employee.EmployeeID,
    employeeName: `${employee.FirstName} ${employee.LastName}`,
    lineCount: lines.length,
    notOnTimesheet: notOnTimesheet(entries, categories.map(c => refusedCats.find(r => r.key === c.key) || c), days),
    // Kept so approval leaves the same lines off.
    refusedRateIds: refused,
    dayCount: days.length,
    // Recorded so a resubmission is distinguishable from a first one when
    // somebody asks later why Xero has a different number.
    replaced: Boolean(already),
    salaried: Boolean(salaried)
  }
}

// Admin approval: flips the existing Xero timesheet to APPROVED so it is picked
// up by the pay run.
export async function approveTimesheetInXero(record, categories) {
  // Salaried with nothing on top of the salary: there is no Xero timesheet.
  if (record.xero?.skipped) return { status: 'NONE', skipped: true, refusedRateIds: record.xero?.refusedRateIds || [] }
  if (!record.xero?.timesheetID) {
    throw new Error('This timesheet has no Xero timesheet ID — it was never submitted to Xero')
  }
  const days = record.days || []
  // Every line is tried again, including any Xero refused at submit (Brent,
  // 29 Nov 2026: "Call in" was refused until it was put back on the pay
  // templates). One still refused is dropped and named, as at submit.
  const lines = buildTimesheetLines(record.entries, categories, days, { salaried: Boolean(record.xero?.salaried) })
  const { result, refused } = await postDroppingRefused(sendLines => postTimesheet(buildTimesheetPayload({
    employeeID: record.xero.employeeID,
    timesheetID: record.xero.timesheetID,
    start: record.periodStart,
    end: record.periodEnd,
    lines: sendLines,
    status: 'APPROVED'
  }), categories), lines, categories, { allowEmpty: true })
  if (!result) return { status: 'NONE', refusedRateIds: refused, emptyAtApproval: true }
  return { ...result, refusedRateIds: refused }
}

export { FORTNIGHT_DAYS }

// ─── The pay run and banked TOIL (Claude in Chrome's audit, 15 Nov 2026) ──────
// "A draft pay run only picks up timesheets approved before it was created",
// and "the TOIL … Accrued timesheet lines pay $0 but don't add to the TOIL
// leave balance" — every TOIL leave type is set to no automatic calculation.
// So on approval the portal says whether a draft pay run already exists, and
// lists the banked hours as a leave accrual for Erin to add to the payslip.

/** The draft pay run covering a period, or null. Read only. */
export async function draftPayRunFor(periodStart) {
  try {
    const { token, tenantId } = await getXeroToken()
    const res = await fetch(`${XERO_API_BASE}/PayRuns?where=${encodeURIComponent('PayRunStatus=="DRAFT"')}`, {
      headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' }
    })
    const { ok, data } = await readXero(res, 'Xero pay runs')
    if (!ok) return null
    const runs = Array.isArray(data) ? data : data.PayRuns || []
    const run = runs.find(r => String(r.PayRunStatus || '').toUpperCase() === 'DRAFT'
      && xeroDateToIso(r.PayRunPeriodStartDate) === String(periodStart).slice(0, 10))
    return run ? { id: run.PayRunID, paymentDate: xeroDateToIso(run.PaymentDate) } : null
  } catch {
    return null
  }
}

/**
 * Why there is no draft pay run for the period (Brent, 14 Dec 2026: "Add to
 * payslip button doesn't actually do anything" — it found no draft and said
 * nothing new). 'posted': that fortnight's pay run was already posted, so the
 * line has to go in a later pay run; 'unreadable': Xero could not be asked;
 * else 'no-draft' — the draft is not made yet. `at` is when it looked.
 */
export async function noDraftReason(periodStart) {
  const at = new Date().toISOString()
  try {
    const { token, tenantId } = await getXeroToken()
    const res = await fetch(`${XERO_API_BASE}/PayRuns`, {
      headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' }
    })
    const { ok, data, error } = await readXero(res, 'Xero pay runs')
    if (!ok) return { status: 'unreadable', error: error || 'Xero would not list the pay runs', at }
    const runs = Array.isArray(data) ? data : data.PayRuns || []
    const posted = runs.find(r => String(r.PayRunStatus || '').toUpperCase() === 'POSTED'
      && xeroDateToIso(r.PayRunPeriodStartDate) === String(periodStart).slice(0, 10))
    if (posted) return { status: 'posted', paymentDate: xeroDateToIso(posted.PaymentDate), at }
    return { status: 'no-draft', at }
  } catch (err) {
    return { status: 'unreadable', error: err.message, at }
  }
}

/** Xero's TOIL leave type for each TOIL pay item. */
export const TOIL_LEAVE_FOR = { toil_accrued: 'TOIL', toil_toni_admin: 'TOIL - Admin', toil_toni_scientific: 'TOIL - Science' }

/** Banked TOIL on an approved timesheet, per Xero leave type: [{ leaveType, hours }]. Pure. */
export function toilToAccrue(entries) {
  const out = []
  for (const [key, leaveType] of Object.entries(TOIL_LEAVE_FOR)) {
    const hours = Math.round(Object.values(entries?.[key] || {}).reduce((s, v) => s + Number(v || 0), 0) * 100) / 100
    if (hours > 0) out.push({ leaveType, hours })
  }
  return out
}

// ─── Banked TOIL onto the draft payslip (Brent's amendment, 15 Nov 2026) ─────
// "Xero draft payslips have a leave accrual section … for banked TOIL, as well
// as the $0 TOIL Accrued timesheet line, write a leave accrual line to the
// employee's payslip in the DRAFT pay run against the matching leave type …
// After posting, read the balance back and flag any mismatch."

export async function xeroCall(method, path, body) {
  const { token, tenantId } = await getXeroToken()
  const res = await fetch(`${XERO_API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })
  const { ok, data, error } = await readXero(res, `Xero ${path.split('?')[0]}`)
  if (!ok) throw new Error(error)
  return data
}

const plainType = n => String(n || '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
const unitsOf = l => Number(l?.NumberOfUnits ?? 0)

/**
 * What to post to the payslip's leave accrual lines. Pure. Keeps every line
 * already there (Xero's own annual and personal accruals) and adds one per
 * banked TOIL type — unless that type already has a line, which is left alone
 * and reported (Erin may have added it by hand; adding again would double it).
 */
export function accrualLinesFor(existing, wanted, { add = false } = {}) {
  const lines = (existing || []).map(l => ({ LeaveTypeID: l.LeaveTypeID, NumberOfUnits: unitsOf(l), AutoCalculate: Boolean(l.AutoCalculate) }))
  const added = []
  const already = []
  for (const w of wanted) {
    const there = lines.find(l => l.LeaveTypeID === w.leaveTypeID)
    if (add && there && there.NumberOfUnits > 0) {
      there.NumberOfUnits = Math.round((there.NumberOfUnits + w.hours) * 100) / 100; there.AutoCalculate = false
      added.push({ ...w, expect: there.NumberOfUnits }); continue
    }
    if (there && there.NumberOfUnits > 0) { already.push({ ...w, onPayslip: there.NumberOfUnits }); continue }
    if (there) { there.NumberOfUnits = w.hours; there.AutoCalculate = false } else lines.push({ LeaveTypeID: w.leaveTypeID, NumberOfUnits: w.hours, AutoCalculate: false })
    added.push({ ...w, expect: w.hours })
  }
  return { lines, added, already }
}

/** Current TOIL leave type ids by name. */
async function toilTypeIds() {
  // From /PayItems — payroll 1.0 has no /LeaveTypes (404, 29 Nov 2026).
  const data = await xeroCall('GET', '/PayItems')
  const types = (leaveTypesFromPayItems(data) || []).filter(t => (t.CurrentRecord ?? true) !== false)
  return name => types.find(t => plainType(t.Name) === plainType(name))?.LeaveTypeID || null
}

/** Each leave type's balance by name, for the before/after check. */
async function balancesByName(employeeID) {
  const data = await xeroCall('GET', `/Employees/${employeeID}`)
  const emp = (data.Employees || [])[0] || {}
  const out = {}
  for (const b of emp.LeaveBalances || []) out[plainType(b.LeaveName)] = Number(b.NumberOfUnits ?? 0)
  return out
}

/**
 * Writes banked TOIL onto the person's payslip in the draft pay run for the
 * period. lines: [{ leaveType, hours }]. Returns { status } — 'added',
 * 'no-draft' (no draft pay run yet: try again once Erin creates it),
 * 'not-on-payslip', or 'already' (a line of that type is on it already).
 */
export async function addToilToPayslip({ employeeID, periodStart, lines, add = false }) {
  const run = await draftPayRunFor(periodStart)
  if (!run) return await noDraftReason(periodStart)
  const runData = await xeroCall('GET', `/PayRuns/${run.id}`)
  const slip = ((runData.PayRuns || [])[0]?.Payslips || []).find(p => p.EmployeeID === employeeID)
  if (!slip) return { status: 'not-on-payslip', payRunID: run.id }

  const idFor = await toilTypeIds()
  const wanted = []
  for (const l of lines) {
    const leaveTypeID = idFor(l.leaveType)
    if (!leaveTypeID) throw new Error(`No current Xero leave type called "${l.leaveType}"`)
    wanted.push({ ...l, leaveTypeID })
  }
  const before = await balancesByName(employeeID)
  const slipData = await xeroCall('GET', `/Payslip/${slip.PayslipID}`)
  const { lines: post, added, already } = accrualLinesFor(slipData.Payslip?.LeaveAccrualLines, wanted, { add })
  if (added.length) await xeroCall('POST', `/Payslip/${slip.PayslipID}`, [{ LeaveAccrualLines: post }])

  // Read it back: the line is there, at the hours, or it is not done.
  const after = await xeroCall('GET', `/Payslip/${slip.PayslipID}`)
  const onSlip = after.Payslip?.LeaveAccrualLines || []
  const missing = added.filter(w => !onSlip.some(l => l.LeaveTypeID === w.leaveTypeID && Math.abs(unitsOf(l) - w.expect) < 0.01))
  if (missing.length) throw new Error(`Xero did not keep the TOIL accrual on the payslip (${missing.map(m => m.leaveType).join(', ')})`)
  return {
    status: already.length && !added.length ? 'already' : 'added',
    payRunID: run.id, payslipID: slip.PayslipID,
    lines: wanted.map(w => ({ leaveType: w.leaveType, hours: w.hours, before: before[plainType(w.leaveType)] ?? null })),
    already: already.map(a => ({ leaveType: a.leaveType, hours: a.hours, onPayslip: a.onPayslip })),
    at: new Date().toISOString()
  }
}

/**
 * Once the pay run is posted, each TOIL balance should be what it was before
 * plus what was banked, less TOIL taken in the same pay run. Pure.
 */
export function toilBalanceMismatches(lines, after, takenByType = {}) {
  return lines.filter(l => l.before !== null && l.before !== undefined).map(l => {
    const expected = Math.round((l.before + l.hours - Number(takenByType[l.leaveType] || 0)) * 100) / 100
    const actual = after[plainType(l.leaveType)]
    return { leaveType: l.leaveType, expected, actual: actual ?? null }
  }).filter(m => m.actual === null || Math.abs(m.actual - m.expected) > 0.01)
}

/**
 * The payslip check (Brent, 14 Dec 2026: Mat's "Xero 0.96h, expected 6.96h").
 * The old check took the balance Xero showed when the TOIL went on the draft
 * payslip, added what was banked and took off only TOIL typed on the
 * timesheet. That snapshot is not the balance before the pay run — Xero had
 * already taken some of the fortnight's TOIL off it (Mat's read 4.36h against
 * 12.56h on 29 Nov) — and TOIL applied for in advance was never taken off at
 * all. So now: what the portal is answerable for is the TOIL accrual on the
 * posted payslip, and that is what is checked. Xero's balance after the pay
 * run is reported beside it, for the eye. Pure.
 */
export function toilPayslipMismatches(lines, onPayslip, after = {}) {
  return (lines || []).map(l => {
    const units = onPayslip[plainType(l.leaveType)]
    return { leaveType: l.leaveType, what: 'accrual', expected: Math.round(Number(l.hours) * 100) / 100,
      actual: units === undefined ? null : Math.round(units * 100) / 100, balance: after[plainType(l.leaveType)] ?? null }
  }).filter(m => m.actual === null || Math.abs(m.actual - m.expected) > 0.01)
}

/** One mismatch in words, for the screen and the email. */
export function mismatchWords(m) {
  return m.what === 'accrual'
    ? `${m.leaveType} accrual on the posted payslip ${m.actual ?? 'none'}h, the portal banked ${m.expected}h`
    : `${m.leaveType} Xero ${m.actual ?? 'none'}h, expected ${m.expected}h`
}

/** After the pay run is posted: reads the payslip's TOIL accrual back. */
export async function checkToilBalance({ employeeID, payRunID, payslipID, lines, takenByType }) {
  const runData = await xeroCall('GET', `/PayRuns/${payRunID}`)
  const run = (runData.PayRuns || [])[0] || {}
  const status = String(run.PayRunStatus || '').toUpperCase()
  if (status !== 'POSTED') return { status: 'not-posted', payRunStatus: status || 'unknown' }
  const after = await balancesByName(employeeID)
  const slipID = payslipID || (run.Payslips || []).find(p => p.EmployeeID === employeeID)?.PayslipID
  if (!slipID) {
    const mismatches = toilBalanceMismatches(lines, after, takenByType)
    return { status: mismatches.length ? 'mismatch' : 'ok', mismatches, checkedAt: new Date().toISOString() }
  }
  const slip = await xeroCall('GET', `/Payslip/${slipID}`)
  const idFor = await toilTypeIds()
  const onPayslip = {}
  for (const l of lines || []) {
    const id = idFor(l.leaveType)
    const line = (slip.Payslip?.LeaveAccrualLines || []).find(a => a.LeaveTypeID === id)
    if (line) onPayslip[plainType(l.leaveType)] = unitsOf(line)
  }
  const mismatches = toilPayslipMismatches(lines, onPayslip, after)
  const balances = (lines || []).map(l => ({ leaveType: l.leaveType, after: after[plainType(l.leaveType)] ?? null }))
  return { status: mismatches.length ? 'mismatch' : 'ok', how: 'payslip', mismatches, balances, checkedAt: new Date().toISOString() }
}


// ─── Pay items Xero's API refuses on a timesheet go on the payslip ───────────
// (Brent, 29 Nov 2026.) Xero's own timesheet screen takes "Call in", its API
// refuses it — a rate Xero converted from the old overtime "Call in Spinal"
// to an allowance. Rather than leave a note to add it in the pay run, approval
// puts it on the person's draft payslip as an earnings line, the way banked
// TOIL goes on as a leave accrual.

/**
 * What to post to the payslip's earnings lines. Pure. Keeps every line already
 * there and adds one per item — unless that rate already has units there
 * (added by hand, or by an earlier try), which is left alone and reported.
 */
export function earningsLinesFor(existing, items, { add = false } = {}) {
  const lines = (existing || []).map(l => {
    const keep = { EarningsRateID: l.EarningsRateID }
    for (const k of ['NumberOfUnits', 'RatePerUnit', 'FixedAmount', 'Amount']) if (l[k] !== undefined && l[k] !== null) keep[k] = l[k]
    return keep
  })
  const added = []
  const already = []
  for (const it of items) {
    const there = lines.find(l => l.EarningsRateID === it.earningsRateID)
    // Carried from a fortnight already paid (14 Dec 2026): added on top of
    // whatever this payslip has for the rate, never instead of it.
    if (add && there && Number(there.NumberOfUnits) > 0) {
      there.NumberOfUnits = Math.round((Number(there.NumberOfUnits) + it.units) * 100) / 100
      added.push({ ...it, expect: there.NumberOfUnits }); continue
    }
    if (there && (Number(there.NumberOfUnits) > 0 || Number(there.FixedAmount) > 0)) { already.push({ ...it, onPayslip: Number(there.NumberOfUnits) || 0 }); continue }
    if (there) there.NumberOfUnits = it.units
    else lines.push({ EarningsRateID: it.earningsRateID, NumberOfUnits: it.units })
    added.push({ ...it, expect: it.units })
  }
  return { lines, added, already }
}

/** Puts the items on the person's payslip in the draft pay run for the period. */
export async function addEarningsToPayslip({ employeeID, periodStart, items, add = false }) {
  const run = await draftPayRunFor(periodStart)
  if (!run) return await noDraftReason(periodStart)
  const runData = await xeroCall('GET', `/PayRuns/${run.id}`)
  const slip = ((runData.PayRuns || [])[0]?.Payslips || []).find(p => p.EmployeeID === employeeID)
  if (!slip) return { status: 'not-on-payslip', payRunID: run.id }
  const slipData = await xeroCall('GET', `/Payslip/${slip.PayslipID}`)
  const { lines, added, already } = earningsLinesFor(slipData.Payslip?.EarningsLines, items, { add })
  if (added.length) await xeroCall('POST', `/Payslip/${slip.PayslipID}`, [{ EarningsLines: lines }])
  const after = await xeroCall('GET', `/Payslip/${slip.PayslipID}`)
  const onSlip = after.Payslip?.EarningsLines || []
  const missing = added.filter(it => !onSlip.some(l => l.EarningsRateID === it.earningsRateID && Math.abs(Number(l.NumberOfUnits) - it.expect) < 0.01))
  if (missing.length) throw new Error(`Xero did not keep ${missing.map(m => m.name).join(', ')} on the payslip`)
  return { status: already.length && !added.length ? 'already' : 'added', payRunID: run.id, payslipID: slip.PayslipID,
    already: already.map(a => ({ name: a.name, units: a.units, onPayslip: a.onPayslip })), at: new Date().toISOString() }
}

/** The pay items to put on the payslip: refused by Xero, or never sendable. Pure. */
export function payslipItems(record, categories, refusedIds = []) {
  const days = record.days || []
  const out = []
  for (const c of categories || []) {
    if (!(refusedIds.includes(c.earningsRateID) || c.timesheetOk === false)) continue
    const units = Math.round(unitsForCategory(record.entries?.[c.key], days).reduce((a, b) => a + b, 0) * 100) / 100
    if (units > 0) out.push({ key: c.key, earningsRateID: c.earningsRateID, name: c.xeroName || c.label, units })
  }
  return out
}
