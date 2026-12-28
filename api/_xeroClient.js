import { redis } from './_redis.js'
import { readXero } from './_xeroResponse.js'
import { hoursByPayPeriod } from '../src/leaveHours.js'

const XERO_API_BASE = 'https://api.xero.com/payroll.xro/1.0'

// Fallback leave type IDs for the TechnoMed AU payroll org, used only if the
// live LeaveTypes lookup fails. Prefer the lookup — IDs differ per org.
export const FALLBACK_LEAVE_TYPE_IDS = {
  ANNUAL_LEAVE: '4b7fb322-1f51-4416-a512-07e9553a1149',
  SICK: 'caf18bdb-6c7f-4b5d-8ab3-233866b534bd'
}

// How each internal leave type is recognised among the org's Xero leave types.
const LEAVE_TYPE_PATTERNS = {
  ANNUAL_LEAVE: /annual/i,
  SICK: /personal|sick/i,
  TOIL: /toil|lieu/i,
  SPECIAL: /special/i
}

// Tokens are stored as four short keys, raw (not base64). Upstash carries
// values in the URL path, and base64 padding/`+` characters were being mangled
// by URL decoding — Xero tokens are already URL-safe, so store them as-is.
async function readStoredTokens() {
  const [access_token, refresh_token, tenant_id, expires_at] = await Promise.all([
    redis('get', 'xero_at'),
    redis('get', 'xero_rt'),
    redis('get', 'xero_tid'),
    redis('get', 'xero_exp')
  ])
  return { access_token, refresh_token, tenant_id, expires_at: parseInt(expires_at || '0', 10) }
}

export async function storeXeroTokens({ access_token, refresh_token, tenant_id, expires_in }) {
  const writes = [
    redis('set', 'xero_at', access_token),
    redis('set', 'xero_rt', refresh_token),
    redis('set', 'xero_exp', String(Date.now() + expires_in * 1000))
  ]
  if (tenant_id) writes.push(redis('set', 'xero_tid', tenant_id))
  await Promise.all(writes)
}

export async function getXeroConnectionStatus() {
  const { access_token, tenant_id, expires_at } = await readStoredTokens()
  if (!access_token) return { connected: false }
  return {
    connected: true,
    tenant_id,
    expires_at: new Date(expires_at).toISOString(),
    expired: Date.now() >= expires_at
  }
}

// Returns a usable access token, refreshing it first when it is close to
// expiry. Callers get the tenant ID from here too — the Redis value is
// authoritative, XERO_TENANT_ID is only a fallback for a fresh deploy.
export async function getXeroToken() {
  const stored = await readStoredTokens()
  if (!stored.access_token) {
    throw new Error('Xero not connected. Please visit /api/xero/connect')
  }

  const tenantId = stored.tenant_id || process.env.XERO_TENANT_ID
  if (!tenantId) throw new Error('No Xero tenant ID stored. Please reconnect via /api/xero/connect')

  if (Date.now() < stored.expires_at - 60_000) {
    return { token: stored.access_token, tenantId }
  }

  if (!stored.refresh_token) {
    throw new Error('Xero access token expired and no refresh token stored. Please reconnect via /api/xero/connect')
  }

  const refreshRes = await fetch('https://identity.xero.com/connect/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${process.env.XERO_CLIENT_ID}:${process.env.XERO_CLIENT_SECRET}`).toString('base64')
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: stored.refresh_token })
  })
  // A refresh that fails takes every other Xero call with it, so its reason
  // has to survive. An expired refresh token answers JSON; a gateway between
  // here and Xero answers HTML, and parsing that as JSON lost the status code
  // that was the only useful part.
  const { data: refreshed, error: refreshError } = await readXero(refreshRes, 'Xero token refresh')
  if (!refreshed.access_token) {
    throw new Error(refreshError || 'Xero token refresh failed')
  }

  await storeXeroTokens({
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || stored.refresh_token,
    tenant_id: tenantId,
    expires_in: refreshed.expires_in
  })

  return { token: refreshed.access_token, tenantId }
}

function xeroHeaders(token, tenantId) {
  return { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' }
}

async function xeroGet(path, token, tenantId) {
  // Xero allows five calls at once per organisation and sixty a minute, and
  // answers anything over that with 429. A screen that asks about the whole
  // team trips it easily, so a 429 is waited out and tried again rather than
  // shown to somebody as an error.
  let res
  for (let attempt = 0; ; attempt += 1) {
    res = await fetch(`${XERO_API_BASE}${path}`, { headers: xeroHeaders(token, tenantId) })
    if (res.status !== 429 || attempt >= 2) break
    const wait = Math.min(Number(res.headers?.get?.('retry-after')) || 1, 3)
    await new Promise(resolve => setTimeout(resolve, wait * 1000))
  }
  const { ok, data, error } = await readXero(res, `Xero ${path}`)
  if (!ok) throw new Error(error)
  return data
}

export async function listEmployees(token, tenantId) {
  const data = await xeroGet('/Employees', token, tenantId)
  return data.Employees || []
}

export async function findEmployee(token, tenantId, name) {
  return matchEmployee(await listEmployees(token, tenantId), name)
}

/** findEmployee against a list already fetched, so a team costs one call. */
export function matchEmployee(employees, name) {
  const nameLower = String(name).toLowerCase().trim()
  const lastName = nameLower.split(' ').pop()
  const match = employees.find(e => {
    const full = `${e.FirstName} ${e.LastName}`.toLowerCase()
    return full === nameLower || full.includes(nameLower) || String(e.LastName || '').toLowerCase() === lastName
  })
  if (!match) {
    const available = employees.map(e => `${e.FirstName} ${e.LastName}`).join(', ')
    throw new Error(`Employee "${name}" not found in Xero. Available: ${available || 'none'}`)
  }
  return match
}

/**
 * One employee in full, including their pay template.
 *
 * The list endpoint returns a summary with no PayTemplate on it, so the
 * earnings rates somebody is actually assigned can only be had one employee at
 * a time. Nine people, once per timesheet load — not free, and far cheaper
 * than a table of entitlements kept by hand in the code.
 */
export async function getEmployee(token, tenantId, employeeId) {
  const data = await xeroGet(`/Employees/${employeeId}`, token, tenantId)
  // Xero wraps a single employee in the same array as the list.
  return (data.Employees || [])[0] || null
}

/**
 * The earnings rates an employee's pay template assigns them.
 *
 * This is the entitlement, maintained by whoever runs payroll, in the system
 * that actually pays people. Returns null — not an empty list — when there is
 * no template to read, because "nothing assigned" and "could not tell" need
 * different answers: the first is a payroll setup to fix, the second must fall
 * back rather than present somebody an empty timesheet.
 */
export async function assignedEarningsRateIds(token, tenantId, employeeId) {
  const employee = await getEmployee(token, tenantId, employeeId)
  const lines = employee?.PayTemplate?.EarningsLines
  if (!Array.isArray(lines) || lines.length === 0) return null
  const ids = lines.map(l => l.EarningsRateID || l.earningsRateID).filter(Boolean)
  return ids.length ? [...new Set(ids)] : null
}

/**
 * The TOIL hours Xero currently holds for somebody, or null if it holds none.
 *
 * Null rather than zero on purpose: "Xero has not been told" and "Xero says
 * none" look the same as a number and are not the same fact, and only one of
 * them means an adjustment is outstanding.
 */
export async function toilBalanceInXero(token, tenantId, employeeId) {
  const balances = await leaveBalances(token, tenantId, employeeId)
  // Classified the same way the portal's three balances are, so TOIL cannot
  // mean one thing on the timesheet screen and another on the leave screen.
  return balances?.toil?.hours ?? null
}

/** Every TOIL balance Xero holds for somebody, each named — Toni has two. */
export async function toilPartsInXero(token, tenantId, employeeId) {
  const balances = await leaveBalances(token, tenantId, employeeId)
  return balances?.toil?.parts || []
}

/**
 * Every leave balance Xero holds for somebody, named and sorted.
 *
 * Xero keeps these on the employee record as a free list — whatever leave
 * types payroll has set up — so they are classified by name rather than by a
 * fixed set of IDs. Annual, personal/sick and TOIL are the three that matter
 * here; anything else payroll has configured comes back under `other` rather
 * than being dropped, because a balance nobody expected is still a balance and
 * silently hiding one is how a screen comes to disagree with payroll.
 *
 * Hours, not days. Xero stores hours, a standard day here is 7.6, and dividing
 * in the API would bake that assumption into the wire — the portal can say
 * "about three days" if it wants to, from a number that is still the truth.
 */
export function classifyLeave(name) {
  const text = String(name || '').toLowerCase()
  if (/toil|lieu/.test(text)) return 'toil'
  // Before annual: "Special Leave (Public Holidays)" has "holiday" in it and
  // is not annual leave (28 Dec 2026).
  if (/special/.test(text)) return 'other'
  if (/annual|holiday/.test(text)) return 'annual'
  // Xero's standard type is "Personal/Carer's Leave"; people call it sick
  // leave. Both spellings have to land in the same bucket or the portal shows
  // an empty sick balance beside a full one with a different name.
  if (/personal|carer|sick/.test(text)) return 'sick'
  return 'other'
}

export async function leaveBalances(token, tenantId, employeeId) {
  const employee = await getEmployee(token, tenantId, employeeId)
  // Null, not an empty list: "Xero could not be read" and "Xero says this
  // person has no leave set up" must not look the same on a screen somebody
  // is about to approve leave from.
  if (!employee) return null

  const lines = employee.LeaveBalances || employee.leaveBalances || []
  const balances = lines.map(line => {
    const name = line.LeaveName || line.leaveName || ''
    const hours = Number(line.NumberOfUnits ?? line.BalanceHours
      ?? line.numberOfUnits ?? line.balanceHours)
    return {
      name,
      kind: classifyLeave(name),
      hours: Number.isFinite(hours) ? hours : null,
      // Xero reports the unit alongside, and it is not always hours — a type
      // set up in days would otherwise read as a wildly large hours figure.
      units: line.TypeOfUnits || line.typeOfUnits || 'Hours'
    }
  })

  const of = kind => balances.find(b => b.kind === kind) || null
  // TOIL can be more than one leave type. Toni has one per role — admin and
  // science — and taking the first of them showed 12h of her 25.5. Every TOIL
  // line is added up, and the parts kept so the screen can say where it sits.
  const toilLines = balances.filter(b => b.kind === 'toil')
  const toil = toilLines.length
    ? {
      name: toilLines.length === 1 ? toilLines[0].name : 'TOIL',
      kind: 'toil',
      hours: toilLines.some(b => b.hours !== null)
        ? Math.round(toilLines.reduce((s, b) => s + (b.hours || 0), 0) * 10000) / 10000
        : null,
      units: toilLines[0].units,
      parts: toilLines.map(b => ({ name: b.name, hours: b.hours }))
    }
    : null
  return {
    annual: of('annual'),
    sick: of('sick'),
    toil,
    other: balances.filter(b => b.kind === 'other'),
    all: balances
  }
}

// Payroll AU 1.0 has no /LeaveTypes endpoint — it answers 404 (29 Nov 2026:
// Mat's TOIL taken "Xero /LeaveTypes failed (404)"; every lookup had been
// falling back to FALLBACK_LEAVE_TYPE_IDS, which holds no TOIL). Leave types
// come back from /PayItems beside the earnings rates. /LeaveTypes is tried
// only if /PayItems carries none.
export function leaveTypesFromPayItems(payload) {
  const items = payload?.PayItems ?? payload
  const types = items?.LeaveTypes ?? items?.leaveTypes
  return Array.isArray(types) ? types : null
}

export async function listLeaveTypes(token, tenantId) {
  let firstError = null
  try {
    const types = leaveTypesFromPayItems(await xeroGet('/PayItems', token, tenantId))
    if (types) return types
  } catch (err) { firstError = err }
  try {
    const data = await xeroGet('/LeaveTypes', token, tenantId)
    return data.LeaveTypes || []
  } catch (err) { throw firstError || err }
}

// Resolves an internal leave type to a Xero LeaveTypeID by matching on name,
// so TOIL and any future type work without hardcoded UUIDs.
// Xero's exact names (Claude in Chrome's audit, 15 Nov 2026). A loose match
// found "Annual Leave PT" before "Annual Leave"; the exact name is tried first,
// archived types never.
export const LEAVE_TYPE_NAMES = { ANNUAL_LEAVE: 'Annual Leave', SICK: "Personal/Carer's Leave", TOIL: 'TOIL', SPECIAL: 'Special Leave (Public Holidays)' }
const plainName = n => String(n || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim()
const isCurrent = t => (t?.CurrentRecord ?? t?.currentRecord) !== false

export async function getLeaveTypeId(token, tenantId, leaveType, { exactName } = {}) {
  const pattern = LEAVE_TYPE_PATTERNS[leaveType]
  if (!pattern) throw new Error(`Unknown leave type "${leaveType}"`)

  let leaveTypes = null
  try {
    leaveTypes = await listLeaveTypes(token, tenantId)
  } catch (err) {
    // The lookup needs payroll.settings scope; fall back if it is unavailable.
    const fallback = FALLBACK_LEAVE_TYPE_IDS[leaveType]
    if (fallback) return fallback
    throw err
  }

  const current = leaveTypes.filter(isCurrent)
  const wanted = plainName(exactName || LEAVE_TYPE_NAMES[leaveType])
  const exact = current.find(lt => plainName(lt.Name) === wanted)
  if (exact) return exact.LeaveTypeID
  if (exactName) throw new Error(`No Xero leave type called "${exactName}"`)
  const match = current.find(lt => pattern.test(lt.Name || ''))
  if (match) return match.LeaveTypeID

  const fallback = FALLBACK_LEAVE_TYPE_IDS[leaveType]
  if (fallback) return fallback

  const available = leaveTypes.map(lt => lt.Name).join(', ')
  throw new Error(`No Xero leave type matching "${leaveType}". Available in Xero: ${available || 'none'}`)
}

// Xero's legacy payroll API expects dates in /Date(ms+0000)/ form.
function xeroDate(dateStr) {
  const ms = new Date(`${dateStr}T00:00:00Z`).getTime()
  if (Number.isNaN(ms)) throw new Error(`Invalid date "${dateStr}"`)
  return `/Date(${ms}+0000)/`
}

/** A /Date(ms+0000)/ value back to YYYY-MM-DD. */
export function fromXeroDate(value) {
  const ms = Number(/\/Date\((-?\d+)/.exec(String(value || ''))?.[1])
  if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10)
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || ''))?.[1]
  return iso || null
}

/**
 * Leave Xero already holds for this employee that overlaps these dates.
 *
 * "On 27 Oct 2026 the portal created a SICK request for Toni on top of her own
 * three single-day Xero requests and it was paid twice in the draft pay run."
 * The portal never looked. Now it does, and an overlap stops it.
 */
export async function overlappingXeroLeave(token, tenantId, employeeId, startDate, endDate) {
  const where = encodeURIComponent(`EmployeeID==Guid("${employeeId}")`)
  const data = await xeroGet(`/LeaveApplications?where=${where}`, token, tenantId)
  return (data.LeaveApplications || [])
    .filter(app => app.EmployeeID === undefined || app.EmployeeID === employeeId)
    // A rejected application (cancelled leave the portal took out of Xero) is
    // not leave any more.
    .filter(app => !isRejectedLeave(app))
    .map(app => ({
      id: app.LeaveApplicationID,
      title: app.Title || '',
      leaveTypeId: app.LeaveTypeID || null,
      start: fromXeroDate(app.StartDate),
      end: fromXeroDate(app.EndDate),
      hours: (app.LeavePeriods || []).reduce((s, p) => s + Number(p.NumberOfUnits || 0), 0)
    }))
    .filter(app => app.start && app.end && app.start <= endDate && app.end >= startDate)
}

/** Every period of the application rejected: Xero will not pay it. */
export function isRejectedLeave(app) {
  const periods = app?.LeavePeriods || []
  return periods.length > 0 && periods.every(p => String(p.LeavePeriodStatus || '').toUpperCase() === 'REJECTED')
}

const XERO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Take leave out of Xero (Brent, 12 Dec 2026: "I don't want to have to update
 * Xero separately to the portal"). Payroll AU's
 * POST /LeaveApplications/{id}/reject — the leave stays on record in Xero as
 * rejected and is not paid. A leave period already processed in a pay run is
 * Xero's to refuse; the error says so.
 */
export async function rejectXeroLeave(leaveApplicationID, auth = null) {
  if (!XERO_ID.test(String(leaveApplicationID || ''))) throw new Error('This leave has no Xero record to take out')
  const { token, tenantId } = auth || await getXeroToken()
  const res = await fetch(`${XERO_API_BASE}/LeaveApplications/${leaveApplicationID}/reject`, {
    method: 'POST',
    headers: { ...xeroHeaders(token, tenantId), 'Content-Type': 'application/json' }
  })
  const { ok, error } = await readXero(res, 'Taking the leave out of Xero')
  if (!ok) throw new Error(error)
  return { removed: true, leaveApplicationID }
}

/** Thrown when Xero already has leave over these dates. Not sent; nothing doubled. */
export class XeroLeaveExists extends Error {
  constructor(existing, name) {
    const list = existing.map(e =>
      `${e.title || 'Leave'} ${e.start}${e.end !== e.start ? ` to ${e.end}` : ''}${e.hours ? ` (${e.hours}h)` : ''}`).join('; ')
    super(`Not sent to Xero — it already has leave for ${name} on these dates: ${list}. `
      + 'Check it in Xero; nothing was added, so nothing is paid twice.')
    this.code = 'duplicate'
    this.existing = existing
  }
}

export async function submitToXero({ name, startDate, endDate, leaveType, leaveTypeName, reason, hours }) {
  const { token, tenantId } = await getXeroToken()
  const employee = await findEmployee(token, tenantId, name)
  const leaveTypeId = await getLeaveTypeId(token, tenantId, leaveType, { exactName: leaveTypeName })

  // Exact hours per pay period where the portal knows them. The dates sent are
  // the first and last day that carry hours, not the whole range asked for.
  const periods = Array.isArray(hours) && hours.length ? hoursByPayPeriod(hours) : null
  const from = periods ? hours[0].date : startDate
  const to = periods ? hours[hours.length - 1].date : endDate

  // Fails closed. If Xero cannot be asked what it already holds, nothing is
  // sent: a request somebody has to add by hand is a nuisance, a second one
  // on top of theirs is a double payment.
  let existing
  try {
    existing = await overlappingXeroLeave(token, tenantId, employee.EmployeeID, from, to)
  } catch (err) {
    throw Object.assign(new Error('Not sent to Xero — could not check it for leave already lodged on these '
      + `dates (${err.message}). Add it in Xero by hand after checking there is none.`), { code: 'unchecked' })
  }
  if (existing.length) throw new XeroLeaveExists(existing, `${employee.FirstName} ${employee.LastName}`)

  const leaveApp = {
    EmployeeID: employee.EmployeeID,
    LeaveTypeID: leaveTypeId,
    StartDate: xeroDate(from),
    EndDate: xeroDate(to),
    Title: `${name} - ${leaveType}`,
    Description: reason || '',
    // Never left to Xero: it would spread the weekly hours evenly over
    // Monday to Friday, days off included. See src/leaveHours.js.
    ...(periods ? {
      LeavePeriods: periods.map(p => ({
        PayPeriodStartDate: xeroDate(p.start),
        PayPeriodEndDate: xeroDate(p.end),
        NumberOfUnits: p.hours
      }))
    } : {})
  }

  const submitRes = await fetch(`${XERO_API_BASE}/LeaveApplications`, {
    method: 'POST',
    headers: { ...xeroHeaders(token, tenantId), 'Content-Type': 'application/json' },
    // A bare array, for the same reason as the timesheet post: Xero's AU
    // payroll endpoints take the collection at the root of the body, and the
    // wrapped form is rejected with a deserialisation complaint.
    //
    // This one had never been seen to fail, because an approval catches the
    // Xero error and carries on — the leave still reaches the calendar and
    // the email still goes out. Worth confirming against a real approval
    // rather than assumed from the timesheet's behaviour.
    body: JSON.stringify([leaveApp])
  })
  const { ok, data: result, error } = await readXero(submitRes, 'Xero leave application')
  if (!ok) throw new Error(error)

  const created = Array.isArray(result) ? result[0] : result.LeaveApplications?.[0]
  return {
    leaveApplicationID: created?.LeaveApplicationID,
    employeeName: `${employee.FirstName} ${employee.LastName}`
  }
}

/**
 * Changes leave already in Xero to new dates and hours (Brent, 11 Nov 2026:
 * amending an approved application). The same LeaveApplicationID is sent back
 * with the new dates and, always, the hours per pay period — an amendment is
 * made in hours, so Xero is never left to spread them. Leave Xero holds on
 * those dates other than this application stops it, as for a new one.
 */
export async function amendXeroLeave({ leaveApplicationID, name, leaveType, reason, hours }) {
  if (!leaveApplicationID) throw new Error('This leave has no Xero record to change — send it to Xero instead')
  if (!Array.isArray(hours) || !hours.length) throw new Error('An amendment needs the hours for each day')
  const { token, tenantId } = await getXeroToken()
  const employee = await findEmployee(token, tenantId, name)
  const leaveTypeId = await getLeaveTypeId(token, tenantId, leaveType)
  const periods = hoursByPayPeriod(hours)
  const from = hours[0].date
  const to = hours[hours.length - 1].date

  let existing
  try {
    existing = (await overlappingXeroLeave(token, tenantId, employee.EmployeeID, from, to))
      .filter(e => e.id !== leaveApplicationID)
  } catch (err) {
    throw Object.assign(new Error(`Not changed in Xero — could not check it for other leave on these dates (${err.message}).`), { code: 'unchecked' })
  }
  if (existing.length) throw new XeroLeaveExists(existing, `${employee.FirstName} ${employee.LastName}`)

  const res = await fetch(`${XERO_API_BASE}/LeaveApplications`, {
    method: 'POST',
    headers: { ...xeroHeaders(token, tenantId), 'Content-Type': 'application/json' },
    body: JSON.stringify([{
      LeaveApplicationID: leaveApplicationID,
      EmployeeID: employee.EmployeeID,
      LeaveTypeID: leaveTypeId,
      StartDate: xeroDate(from),
      EndDate: xeroDate(to),
      Title: `${name} - ${leaveType}`,
      Description: reason || '',
      LeavePeriods: periods.map(p => ({
        PayPeriodStartDate: xeroDate(p.start),
        PayPeriodEndDate: xeroDate(p.end),
        NumberOfUnits: p.hours
      }))
    }])
  })
  const { ok, error } = await readXero(res, 'Xero leave amendment')
  if (!ok) throw new Error(error)
  return { leaveApplicationID, employeeName: `${employee.FirstName} ${employee.LastName}` }
}
