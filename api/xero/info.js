import { listInstrumentQuoteEmails, readInstrumentQuote, draftInstrumentQuote, contactsFor } from '../_instrumentQuotes.js'
import { requireAdmin, requireOfficeAdmin, requireSession } from '../_auth.js'
import { mayPreviewStock } from '../_stockPreview.js'
import { brainlabMonth, decide, draftBrainlabInvoice } from '../_brainlabMonth.js'
import { mayUseCommissions, getRules, saveRules, getRun, listRuns, runCommissions, approveRun, uploadBoostReport, assignBoostLine, addAdjustment, removeAdjustment } from '../_commissions.js'
import { nextSalesMonth, paymentDateFor, calcDateFor } from '../../src/commissions/schedule.js'
import { todayStr } from '../../src/clinicalPlan/week.js'
import { listSupplierQuotes, readSupplierQuote, saveSupplierPo, dismissSupplierQuote } from '../_supplierPos.js'
import {
  getXeroConnectionStatus, getXeroToken, findEmployee,
  listEmployees, listLeaveTypes
} from '../_xeroClient.js'
import { readXero } from '../_xeroResponse.js'
import { quoteTemplates, findContacts, listItems, salesInvoicesSince, createDraftInvoice, createDraftQuote } from '../_xeroAccounting.js'
import { listPurchaseOrders, readPurchaseOrder, invoicedByPo, splitOrders } from '../_purchaseOrders.js'
import { autoInvoice, autoRecords, retryPo } from '../_poAuto.js'
import { accountsAudit } from '../_remittances.js'
import { listQuoteRequests } from '../_quoteRequests.js'
import { autoQuotes, quoteRecords, forgetQuoteRequest, planQuote, draftQuoteFromPlan, saveQuoteReply, sendQuoteReply, sendQuoteToRequester, refileQuote } from '../_quoteAuto.js'
import { STAFF } from '../../src/staffConfig.js'
import { mayDoBrainlab } from '../../src/officeAccess.js'
import { getTimesheetDraft, registeredDeviceCount } from '../_redis.js'
import { pushConfigured, pushFault } from '../_push.js'

// Read-only Xero lookups, routed by ?action=. These were three separate
// functions (status, balances, debug); they were merged to stay under the
// 12-function Hobby cap when the timesheet module was added. Nothing in the
// frontend referenced the old paths.
//
//   /api/xero/info?action=status
//   /api/xero/info?action=balances&name=April%20Foale
//   /api/xero/info?action=debug            (admin only)
export default async function handler(req, res) {
  const action = req.query.action || 'status'

  try {
    // ── Stock on hand preview (Brent only, 22 Nov 2026) ──
    // The stock-on-hand mock-ups as working screens with sample data, for
    // Brent to try before anything is built. Everyone else: a plain 404.
    if (action === 'stock-preview-access') {
      const session = await requireSession(req, res)
      if (!session) return
      if (!mayPreviewStock(session.email)) return res.status(404).json({ error: 'Not found' })
      return res.status(200).json({ ok: true })
    }

    // ── Commissions (Brent only, 15 Nov 2026) ──
    // Anyone not on COMMISSION_USERS gets a plain 404, as if there were none.
    if (String(action).startsWith('commission')) {
      const session = await requireSession(req, res)
      if (!session) return
      if (!mayUseCommissions(session.email)) return res.status(404).json({ error: 'Not found' })
      return await handleCommissions(action, req, res, session)
    }

    // ── Invoices and quotes (Admin → Invoices) ──
    // Admin only, every one. Reading accounts@ and writing drafts into Xero.
    if (INVOICE_ACTIONS.has(action)) {
      // Admins and office admins (Toni, 15 Dec 2026: invoices and POs).
      const session = await requireOfficeAdmin(req, res)
      if (!session) return
      // The Brainlab invoice: Brent and Toni only (16 Dec 2026), not every admin.
      if (action.startsWith('brainlab-') && !mayDoBrainlab(session.email)) return res.status(404).json({ error: 'Not found' })
      return await handleInvoices(action, req, res, session)
    }

    if (action === 'status') {
      return res.status(200).json(await getXeroConnectionStatus())
    }

    if (action === 'balances') {
      const { name } = req.query
      if (!name) return res.status(400).json({ error: 'Name required' })
      const { token, tenantId } = await getXeroToken()
      const employee = await findEmployee(token, tenantId, name)
      const detailRes = await fetch(
        `https://api.xero.com/payroll.xro/1.0/Employees/${employee.EmployeeID}`,
        { headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' } }
      )
      const { ok, data, error } = await readXero(detailRes, 'Xero employee')
      if (!ok) return res.status(502).json({ error })
      const emp = data.Employees?.[0]
      if (!emp) return res.status(404).json({ error: 'Employee data not found' })
      return res.status(200).json((emp.LeaveBalances || []).map(b => ({
        leaveType: b.LeaveName,
        leaveTypeID: b.LeaveTypeID,
        balanceHours: parseFloat(b.BalanceHours || 0).toFixed(1)
      })))
    }

    // Which integrations are actually configured on this deployment. Reports
    // presence only — never a value — so a missing or wrongly-scoped Vercel
    // environment variable can be diagnosed from the app instead of guessed at.
    // ── What Xero actually holds, when its own screens will not show you ──
    //
    // Brent's Xero timesheet page started answering 500 and the reasonable
    // worry was that this app had written something malformed into it. Their
    // API stayed healthy while the page did not, so the way to settle that is
    // to read the records back rather than reason about them.
    //
    // Read-only and admin-only. It lists what is there, by employee and
    // period, so a duplicate or a stray draft is visible as a fact.
    if (action === 'timesheets') {
      // Payroll records. Admin only, like the rest of this file's write and
      // diagnostic actions — it was added in a hurry this morning without it.
      if (!(await requireAdmin(req, res))) return
      const { token, tenantId } = await getXeroToken()
      const timesheetsRes = await fetch(
        'https://api.xero.com/payroll.xro/1.0/Timesheets',
        { headers: { Authorization: `Bearer ${token}`, 'Xero-tenant-id': tenantId, Accept: 'application/json' } }
      )
      const { ok, data, error } = await readXero(timesheetsRes, 'Xero timesheets')
      if (!ok) return res.status(502).json({ error })

      // Whose it is, by name. A Xero employee ID answers nobody's question —
      // the point of this panel is working out who submitted what, and a UUID
      // makes that a second lookup in a system that may not be loading.
      const employees = await listEmployees(token, tenantId).catch(() => [])
      const nameOf = id => {
        const match = employees.find(e => (e.EmployeeID || e.employeeID) === id)
        return match ? `${match.FirstName} ${match.LastName}`.trim() : null
      }

      const sheets = (Array.isArray(data) ? data : data.Timesheets || []).map(t => ({
        id: t.TimesheetID,
        employeeID: t.EmployeeID,
        who: nameOf(t.EmployeeID),
        start: String(t.StartDate || ''),
        end: String(t.EndDate || ''),
        status: t.Status,
        lines: (t.TimesheetLines || []).length,
        // The totals, so an obviously wrong one stands out without opening it.
        hours: (t.TimesheetLines || []).reduce(
          (n, l) => n + (l.NumberOfUnits || []).reduce((a, b) => a + (Number(b) || 0), 0), 0)
      }))

      // Same employee, same fortnight, more than once — the shape a retry
      // after a failure would leave behind, and the thing most likely to
      // upset a page that assumes one.
      const seen = new Map()
      for (const t of sheets) {
        const key = `${t.employeeID}|${t.start}`
        seen.set(key, (seen.get(key) || 0) + 1)
      }
      const duplicates = sheets.filter(t => seen.get(`${t.employeeID}|${t.start}`) > 1)

      // Who is part-way through one, from this app's own records.
      //
      // A submission that fails never reaches our store — the record is
      // written after Xero accepts it — so a failed attempt leaves no trace
      // there at all. The draft does, because it is saved as somebody types.
      // That is what answers "who was trying to submit" when the submission
      // is exactly the thing that broke, and it is why this is here: the app
      // knew all along and had nowhere to say it.
      const drafts = (await Promise.all(
        STAFF.filter(p => p.hasTimesheets).map(async person => {
          const draft = await getTimesheetDraft(person.email).catch(() => null)
          if (!draft) return null
          return {
            name: person.name,
            periodStart: draft.periodStart || null,
            savedAt: draft.savedAt || null
          }
        })
      )).filter(Boolean)

      return res.status(200).json({ count: sheets.length, duplicates, timesheets: sheets, drafts })
    }

    // ── Removing a timesheet from Xero ──
    //
    // Destructive, admin-only, and here because Brent's payroll is blocked
    // and Xero's own screens will not load to let him do it there.
    //
    // Xero has no DELETE verb for a payroll timesheet: you post the same
    // timesheet back with its status set to DELETED. It has to carry the ID,
    // or it is read as a new one — which is the bug that created this mess in
    // the first place.
    if (action === 'delete-timesheet' && req.method === 'POST') {
      const session = await requireAdmin(req, res)
      if (!session) return
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
      const id = String(body.timesheetID || '').trim()
      if (!id) return res.status(400).json({ error: 'A timesheet ID is needed' })

      const { token, tenantId } = await getXeroToken()
      const del = await fetch('https://api.xero.com/payroll.xro/1.0/Timesheets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Xero-tenant-id': tenantId,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        // A bare array at the root, like every other AU payroll post.
        body: JSON.stringify([{ TimesheetID: id, Status: 'DELETED' }])
      })
      const { ok, error } = await readXero(del, 'Xero timesheet delete')
      if (!ok) return res.status(502).json({ error })
      // Said out loud in the log, because deleting a payroll record should
      // leave a trace somewhere other than the person's memory.
      console.log(`Xero timesheet ${id} deleted by ${session.email}`)
      return res.status(200).json({ ok: true, deleted: id })
    }

    if (action === 'env') {
      const session = await requireAdmin(req, res)
      if (!session) return

      const required = {
        UPSTASH_REDIS_REST_URL: 'Redis (everything)',
        UPSTASH_REDIS_REST_TOKEN: 'Redis (everything)',
        ANTHROPIC_API_KEY: 'Usage scanning + meeting analysis',
        RESEND_API_KEY: 'All email',
        GOOGLE_SERVICE_ACCOUNT_JSON: 'Calendar read/write',
        XERO_CLIENT_ID: 'Xero',
        XERO_CLIENT_SECRET: 'Xero',
        XERO_REDIRECT_URI: 'Xero OAuth callback',
        DROPBOX_ACCESS_TOKEN: 'Usage filing to Dropbox',
        TWILIO_ACCOUNT_SID: 'Timesheet SMS reminders',
        TWILIO_AUTH_TOKEN: 'Timesheet SMS reminders',
        TWILIO_FROM_NUMBER: 'Timesheet SMS reminders',
        EMAIL_FROM: 'Email sender — required, must be on the verified domain',
        CRON_SECRET: 'Cron authentication',
        // Push was absent from this list, which is the other half of why it
        // went unnoticed: the screen that answers "what is this deploy
        // missing" did not consider notifications a thing that could be
        // missing.
        VAPID_PUBLIC_KEY: 'Push notifications',
        VAPID_PRIVATE_KEY: 'Push notifications',
        VAPID_SUBJECT: 'Push notifications (mailto: or https: URL)'
      }

      const configured = {}
      const missing = []
      for (const [key, purpose] of Object.entries(required)) {
        const present = Boolean(process.env[key])
        configured[key] = present
        if (!present) missing.push({ key, purpose })
      }

      // Push gets its own line rather than three variable names, because
      // "VAPID_SUBJECT is set" and "notifications work" are different facts —
      // a subject that is not a URL is set and still switches push off. And
      // because a count of registered devices is the only thing that
      // distinguishes "configured" from "actually reaching anybody".
      const devices = await registeredDeviceCount().catch(() => null)

      return res.status(200).json({
        deployment: {
          env: process.env.VERCEL_ENV || 'unknown',
          commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'unknown'
        },
        configured,
        missing,
        push: {
          on: pushConfigured(),
          fault: pushFault(),
          devices
        }
      })
    }

    if (action === 'debug') {
      // Exposes staff names and payroll configuration — admin only.
      const session = await requireAdmin(req, res)
      if (!session) return

      const status = await getXeroConnectionStatus()
      if (!status.connected) return res.status(200).json({ connected: false })

      const { token, tenantId } = await getXeroToken()
      const [employees, leaveTypes] = await Promise.all([
        listEmployees(token, tenantId),
        listLeaveTypes(token, tenantId)
      ])
      return res.status(200).json({
        connected: true,
        tenantId,
        expiresAt: status.expires_at,
        employees: employees.map(e => `${e.FirstName} ${e.LastName}`),
        leaveTypes: leaveTypes.map(lt => ({ name: lt.Name, id: lt.LeaveTypeID }))
      })
    }

    return res.status(400).json({ error: 'Unknown action' })
  } catch (err) {
    if (action === 'status') return res.status(200).json({ connected: false, error: err.message })
    return res.status(500).json({ error: err.message })
  }
}

const INVOICE_ACTIONS = new Set(['instr-quotes', 'instr-quote-read', 'instr-quote-contacts', 'instr-quote-draft', 'supplier-quotes', 'supplier-quote-read', 'supplier-po-save', 'supplier-quote-dismiss', 'quote-auto', 'quote-retry', 'quote-plan', 'quote-draft', 'quote-reply-save', 'quote-reply', 'quote-send', 'quote-refile', 'quote-requests', 'quote-templates', 'accounts-audit', 'po-list', 'po-read', 'po-auto', 'po-retry', 'sales-lookup', 'invoice-create', 'quote-create', 'brainlab-month', 'brainlab-decide', 'brainlab-invoice'])

async function handleInvoices(action, req, res, session) {
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  try {
    if (action === 'quote-requests') {
      const found = await listQuoteRequests()
      const records = await quoteRecords(found.requests.map(r => r.id)).catch(() => ({}))
      for (const r of found.requests) if (records[r.id]) r.auto = records[r.id]
      return res.status(200).json(found)
    }
    // Purchase orders TO suppliers, from their quotes (Brent, 9 Nov 2026) — see api/_supplierPos.js.
    if (action === 'supplier-quotes') return res.status(200).json(await listSupplierQuotes())
    if (action === 'supplier-quote-read') {
      const id = String(req.query.id || '')
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return res.status(400).json({ error: 'Which email?' })
      return res.status(200).json(await readSupplierQuote(String(req.query.mailbox || ''), id))
    }
    if (action === 'quote-templates') return res.status(200).json({ templates: await quoteTemplates() })
    if (action === 'accounts-audit') return res.status(200).json(await accountsAudit())
    if (action === 'po-list') {
      const orders = await listPurchaseOrders()
      // One read of Xero's sales invoices from two months before the oldest
      // PO, then each PO is matched by number. Only a PO Xero has no invoice
      // for is offered; if Xero cannot be asked, none is (splitOrders).
      const times = orders.map(o => Date.parse(o.receivedAt)).filter(Number.isFinite)
      const from = new Date((times.length ? Math.min(...times) : Date.now() - 120 * 864e5) - 60 * 864e5)
      const since = from.toISOString().slice(0, 10)
      let invoiced = null
      let xero = 'ok'
      try { invoiced = invoicedByPo(await salesInvoicesSince(since)) } catch (err) {
        xero = err.code === 'permission' ? 'permission' : 'error'
        console.error('po-list: Xero check failed', err.message)
      }
      const split = splitOrders(orders, invoiced)
      // What the automation did with each: drafted, or held and why.
      const auto = await autoRecords([...split.outstanding, ...split.invoiced].map(o => o.poNumber)).catch(() => ({}))
      for (const o of [...split.outstanding, ...split.invoiced]) if (auto[o.poNumber]) o.auto = auto[o.poNumber]
      return res.status(200).json({ ...split, xero, since })
    }
    if (action === 'po-read') {
      const id = String(req.query.id || '')
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return res.status(400).json({ error: 'Which email?' })
      return res.status(200).json({ order: await readPurchaseOrder(id) })
    }
    if (action === 'sales-lookup') {
      const [contacts, items] = await Promise.all([findContacts(String(req.query.q || '')), listItems()])
      return res.status(200).json({ contacts: contacts.slice(0, 50), items })
    }
    // ── The Brainlab invoice from the bookings (Brent, 22 Nov 2026) ──
    if (action === 'brainlab-month') return res.status(200).json(await brainlabMonth(String(req.query.month || '')))
    // A read: before the POST-only line below (Brent, 9 Dec 2026: "method not allowed").
    if (action === 'instr-quotes') return res.status(200).json(await listInstrumentQuoteEmails())
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    if (action === 'brainlab-decide') {
      const change = {}
      if ('attended' in body) change.attended = body.attended
      if ('kind' in body) change.kind = body.kind
      await decide(String(body.month || ''), String(body.id || ''), change, session.email)
      return res.status(200).json(await brainlabMonth(String(body.month || '')))
    }
    if (action === 'brainlab-invoice') return res.status(200).json(await draftBrainlabInvoice(String(body.month || ''), session.email, { refresh: body.refresh === true }))
    if (action === 'quote-auto') return res.status(200).json(await autoQuotes({ by: session.email, first: String(body.first || '') }))
    if (action === 'quote-retry') {
      const id = String(body.id || '')
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return res.status(400).json({ error: 'Which request?' })
      await forgetQuoteRequest(id)
      // Read it again now, this request alone, so the screen shows the answer.
      return res.status(200).json({ ok: true, ...(await autoQuotes({ by: session.email, first: id, max: 1 })) })
    }
    // Prepare a quote by hand, and reply to the requester (Brent, 8 Dec 2026).
    if (['quote-plan', 'quote-draft', 'quote-reply-save', 'quote-reply', 'quote-send', 'quote-refile'].includes(action)) {
      const id = String(body.id || '')
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return res.status(400).json({ error: 'Which request?' })
      if (action === 'quote-plan') return res.status(200).json(await planQuote(id, { instruction: String(body.instruction || ''), amend: body.amend === true }))
      if (action === 'quote-refile') return res.status(200).json(await refileQuote(id))
      if (action === 'quote-draft') return res.status(200).json(await draftQuoteFromPlan(id, body, session.email))
      if (action === 'quote-reply-save') return res.status(200).json({ record: await saveQuoteReply(id, body.text) })
      if (action === 'quote-send') return res.status(200).json({ record: await sendQuoteToRequester(id, body.text, session.email) })
      return res.status(200).json({ record: await sendQuoteReply(id, body.text, session.email) })
    }
    if (action === 'po-auto') return res.status(200).json(await autoInvoice({ by: session.email }))
    if (action === 'po-retry') {
      const po = String(body.po || '').toUpperCase()
      if (!/^[A-Z0-9]{5,20}$/.test(po)) return res.status(400).json({ error: 'Which PO?' })
      await retryPo(po)
      return res.status(200).json({ ok: true })
    }
    if (action === 'supplier-po-save') return res.status(200).json(await saveSupplierPo({ ...body, by: session.email }))
    if (action === 'supplier-quote-dismiss') return res.status(200).json(await dismissSupplierQuote(body.messageId, session.email))
    if (action === 'invoice-create') return res.status(200).json({ invoice: await createDraftInvoice(body) })
    if (action === 'quote-create') return res.status(200).json({ quote: await createDraftQuote(body) })
    // Instrument quotes read from the email (Brent, 9 Dec 2026) — see api/_instrumentQuotes.js.
    if (['instr-quote-read', 'instr-quote-draft'].includes(action)) {
      const id = String(body.id || req.query.id || '')
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return res.status(400).json({ error: 'Which email?' })
      if (action === 'instr-quote-read') return res.status(200).json(await readInstrumentQuote(id))
      return res.status(200).json(await draftInstrumentQuote(id, body, session.email))
    }
    if (action === 'instr-quote-contacts') return res.status(200).json({ contacts: await contactsFor(String(body.customer || req.query.customer || '')) })
  } catch (err) {
    const code = err.code === 'permission' ? 403 : (err.code === 'duplicate' || err.code === 'billed' || err.code === 'not-sent' || err.code === 'busy') ? 409 : err.code === 'missing' ? 404 : 400
    return res.status(code).json({ error: err.message, code: err.code || null, existing: err.existing || null })
  }
}

async function handleCommissions(action, req, res, session) {
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  try {
    if (action === 'commission-access') return res.status(200).json({ ok: true, stock: mayPreviewStock(session.email) })
    if (action === 'commission-runs') {
      const next = nextSalesMonth(todayStr())
      return res.status(200).json({ runs: await listRuns(), next: { salesMonth: next, paymentDate: paymentDateFor(next), calcDate: calcDateFor(next) } })
    }
    if (action === 'commission-run') {
      const month = String(req.query.month || body.month || '')
      if (req.method === 'POST') return res.status(200).json({ run: await runCommissions(month, { by: session.email }) })
      return res.status(200).json({ run: await getRun(month) })
    }
    if (action === 'commission-approve' && req.method === 'POST') {
      return res.status(200).json({ run: await approveRun(String(body.month || ''), { by: session.email }) })
    }
    // Boost by surgeon and adjustments (Brent, 28 Dec 2026).
    if (action === 'commission-boost' && req.method === 'POST') {
      const month = String(body.month || '')
      const buffer = Buffer.from(String(body.file || ''), 'base64')
      if (!buffer.length) return res.status(400).json({ error: 'Choose the report' })
      return res.status(200).json({ run: await uploadBoostReport(month, buffer, { by: session.email, file: body.name }) })
    }
    if (action === 'commission-boost-assign' && req.method === 'POST') {
      return res.status(200).json({ run: await assignBoostLine(String(body.month || ''), String(body.key || ''), String(body.specialty || ''), { by: session.email }) })
    }
    if (action === 'commission-adjust' && req.method === 'POST') {
      const month = String(body.month || '')
      if (body.remove) return res.status(200).json({ run: await removeAdjustment(month, String(body.remove), { by: session.email }) })
      const me = STAFF.find(p => p.email === session.email)
      return res.status(200).json({ run: await addAdjustment(month, body.adjustment, { by: session.email, byName: me?.name }) })
    }
    if (action === 'commission-rules') {
      if (req.method === 'PUT') return res.status(200).json({ rules: await saveRules(body.rules, session.email) })
      return res.status(200).json({ rules: await getRules() })
    }
    return res.status(404).json({ error: 'Not found' })
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message })
  }
}
