import { advancePayRun, payPeriodNow } from '../_payRun.js'
import { isCron } from '../_guard.js'
import { sendPayRunEmail } from '../_email.js'
import { periodFor as periodForDay } from '../_fortnight.js'
import { commissionsDue } from '../_commissions.js'
import { STAFF } from '../../src/staffConfig.js'
import { getAllTimesheets } from '../_redis.js'
import { currentPeriod, todayAest, periodDue, periodDeadline } from '../_fortnight.js'
import { sendSms, toE164, twilioConfigured } from '../_twilio.js'
import { owingFor, caseLine, leaderEmailFor, casesOn } from '../_usageReminders.js'
import { sendUsageReminderEmail, sendInSituAlert, sendSelfFundingAlert, PORTAL_URL } from '../_email.js'
import { selfFundingAlerts } from '../_selfFundingAlert.js'
import { addFirstNamesToTitles } from '../_firstNameTitles.js'
import { quoteFilePath } from '../_quoteAuto.js'
import { downloadFile, dropboxConfigured } from '../_dropbox.js'
import { inSituAlerts } from '../_inSitu.js'
import { leaderEmailOn } from '../_leaders.js'
import { notify } from '../_push.js'
import { TZ, zonedCivil, toDateStr, addCivilDays, parseDateStr } from '../../src/clinicalPlan/week.js'
import { autoInvoice } from '../_poAuto.js'
import { autoQuotes } from '../_quoteAuto.js'
import { ingestBookings } from '../calendar/today.js'
import { archiveChat } from '../_chatArchive.js'
import { resourceCatalogue } from '../_resources.js'
import { refreshPriceBook } from '../_priceStore.js'
import { sweepStocktakeSoon } from '../_stocktakeCopy.js'
import { sweepCallIns } from '../timesheet/agent.js'
import { checkProjectsInbox, syncInstrumentFiles } from '../_instrumentSheet.js'

// ─── The two daily runs ──────────────────────────────────────────────────────
// Vercel's Hobby plan allows two scheduled jobs, so both share this function
// and say which they are with ?job=:
//
//   evening  07:00 UTC — 6pm in Hobart during daylight saving (5pm in winter).
//            "Usage not sent" reminders to each rep for today's cases (Task 11).
//   morning  22:00 UTC — 9am Hobart in summer (8am in winter).
//            Yesterday's still-unsent usage to the week's team leader, and on
//            Saturday and Sunday the timesheet reminders, as before.
//
// Held in UTC because that is what Vercel takes; a seasonal second pair would
// need more jobs than the plan allows.

function hobartToday() {
  return toDateStr(zonedCivil(new Date(), TZ))
}

function hobartWeekday() {
  return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short' }).format(new Date())
}

// ─── Paused ───────────────────────────────────────────────────────────────────
// "Please pause the usage reminder emails as they are not accurate, since we
// are not yet sending usage from the portal yet." — Brent, 3 Nov 2026.
//
// The reminders count a case as unsent unless the portal sent its usage, so
// while usage still goes out by hand every case reads as owing. Both the 6pm
// email to each rep and the 9am escalation to the team leader are off until
// USAGE_REMINDERS=on is set in Vercel. The timesheet reminders are unaffected.
export function usageRemindersOn() {
  return String(process.env.USAGE_REMINDERS || '').trim().toLowerCase() === 'on'
}

async function usageEvening() {
  const day = hobartToday()
  const { byEmail } = await owingFor(day)
  const sent = []
  const failed = []
  for (const { staff, cases } of byEmail.values()) {
    const lines = cases.map(caseLine)
    try {
      await sendUsageReminderEmail({ to: staff.email, firstName: staff.firstName, lines })
      sent.push(staff.firstName)
    } catch (err) {
      failed.push({ name: staff.firstName, error: err.message })
    }
    await notify([staff.email], {
      title: 'Usage not sent yet', body: lines.join('; '), tag: 'usage-reminder', url: '/'
    }).catch(() => {})
  }
  return { day, reminded: sent, failed }
}

async function usageMorning() {
  const yesterday = toDateStr(addCivilDays(zonedCivil(new Date(), TZ), -1))
  const { owing } = await owingFor(yesterday)
  if (!owing.length) return { day: yesterday, escalated: 0 }
  const leader = await leaderEmailFor(yesterday)
  if (!leader) return { day: yesterday, escalated: 0, skipped: 'no team leader for that week' }
  const lines = owing.map(c => `${caseLine(c)} — ${c.who.join(' + ')}`)
  await sendUsageReminderEmail({ to: leader, lines, escalation: true })
  return { day: yesterday, escalated: owing.length, to: leader }
}

export default async function handler(req, res) {
  // Vercel signs cron invocations with CRON_SECRET. This used to check the
  // signature only when the secret happened to be set, which meant a missing
  // environment variable silently opened the endpoint — and this endpoint texts
  // every member of staff. An unset secret is now a refusal, not a waiver: a
  // reminder that does not go out is a Monday morning problem, and one anybody
  // on the internet can send at three in the morning is a worse one.
  const secret = process.env.CRON_SECRET
  if (!secret) return res.status(503).json({ error: 'CRON_SECRET is not configured' })
  if (!isCron(req)) {
    return res.status(401).json({ error: 'Unauthorised' })
  }

  const job = String(req.query?.job || '')

  // The draft pay run, hourly (Brent, 29 Nov 2026): made once the fortnight's
  // timesheets are approved, payslips filled, Brent told; balances checked
  // after he posts it. See api/_payRun.js.
  if (job === 'payrun') {
    const today = hobartToday()
    const periods = [...new Set([payPeriodNow(today).start, periodForDay(today).start])]
    const out = {}
    for (const start of periods) {
      try { out[start] = (await advancePayRun(start, { notify: sendPayRunEmail })).step }
      catch (err) { console.error('pay run failed:', err.message); out[start] = { error: err.message } }
    }
    // Ben's stock-take copies of the week's Signus usages (until 7pm Fri 4 Dec 2026).
    const stocktake = await sweepStocktakeSoon().catch(err => ({ error: err.message }))
    // Call-ins owed, logged without anyone opening their timesheet (Brent, 24 Dec 2026).
    const callIns = await sweepCallIns(periods.map(start => periodForDay(start))).catch(err => ({ error: err.message }))
    return res.status(200).json({ ran: 'payrun', periods: out, stocktake, callIns })
  }

  // Overnight (Vercel Pro, Brent 6 Nov 2026): yesterday's chat to the Dropbox
  // archive, with its photos and files.
  if (job === 'nightly') {
    const yesterday = toDateStr(addCivilDays(zonedCivil(new Date(), TZ), -1))
    try {
      const archive = await archiveChat(yesterday)
      // The Resources list, rebuilt while nobody is waiting for it.
      const resources = await resourceCatalogue({ fresh: true }).then(c => c.length).catch(err => ({ error: err.message }))
      // The distributor price lists, read into the portal when the workbook changed.
      const prices = await refreshPriceBook({ by: 'nightly' }).then(r => (r.read ? r.meta.counts : r.unchanged ? 'unchanged' : r.skipped)).catch(err => ({ error: err.message }))
      return res.status(200).json({ ran: 'nightly', archive, resources, prices })
    } catch (err) {
      console.error('chat archive failed:', err.message)
      return res.status(500).json({ error: err.message })
    }
  }

  // Calvary purchase orders into draft Xero invoices, self-funding quotes and
  // bookings@ into Cases → Inbox, at both runs (Brent, 5–6 Nov 2026). Started
  // here and NOT waited on before the reminders: each of the three reads with
  // Claude and together they can take most of the function's 60 seconds, and
  // the reminders used to queue behind them and be cut off. Now the reminders
  // run alongside, and the three are waited on only until 50s in — each is
  // locked and picks up where it left off on the next run. Each in its own
  // catch, so none can cost another (or the reminders) its turn.
  const started = Date.now()
  const work = (job === 'evening' || job === 'morning')
    ? Promise.all([
      autoInvoice({ by: `cron-${job}` }).catch(err => { console.error('po auto-invoice failed:', err.message); return { error: err.message } }),
      autoQuotes({ by: `cron-${job}` }).catch(err => { console.error('quote auto failed:', err.message); return { error: err.message } }),
      ingestBookings().then(({ pending, ...rest }) => rest).catch(err => { console.error('booking inbox check failed:', err.message); return { error: err.message } }),
      // Commissions worked out three business days before they are paid (15 Nov 2026).
      (job === 'morning' ? commissionsDue({ by: 'cron-morning' }) : Promise.resolve(null)).catch(err => { console.error('commissions failed:', err.message); return { error: err.message } }),
      // projects@ read into suggestions for the instrument sheet (Brent, 10 Dec 2026) —
      // nothing reaches the board until someone taps Apply. Locked, and stops by 40s.
      (job === 'morning' ? checkProjectsInbox({ by: 'cron-morning', deadlineMs: 40000 }) : Promise.resolve(null)).catch(err => { console.error('projects@ check failed:', err.message); return { error: err.message } }),
      // New files in the instrument folders attached to their projects (18 Dec 2026).
      (job === 'morning' ? syncInstrumentFiles() : Promise.resolve(null)).catch(err => { console.error('instrument files failed:', err.message); return { error: err.message } })
    ]).then(([po, quotes, bookings, commissions, projectsInbox, instrumentFiles]) => ({ po, quotes, bookings, commissions, projectsInbox, instrumentFiles }))
    : Promise.resolve(null)
  const settled = () => {
    let timer
    return Promise.race([
      work,
      new Promise(resolve => {
        timer = setTimeout(() => resolve({ unfinished: 'still running at the time limit — the next run carries on' }),
          Math.max(1000, 50000 - (Date.now() - started)))
      })
    ]).finally(() => clearTimeout(timer))
  }

  // Each part in its own try, so a calendar that will not answer does not stop
  // the timesheet reminders, and the other way round.
  if (job === 'evening') {
    if (!usageRemindersOn()) return res.status(200).json({ ran: 'evening', usage: 'paused', invoices: await settled() })
    try {
      const usage = await usageEvening()
      return res.status(200).json({ ran: 'evening', usage, invoices: await settled() })
    } catch (err) {
      console.error('usage reminder (evening) failed:', err.message)
      await settled()
      return res.status(500).json({ error: err.message })
    }
  }

  let usage = null
  let inSitu = null
  let selfFunding = null
  if (job === 'morning') {
    try {
      usage = usageRemindersOn() ? await usageMorning() : 'paused'
    } catch (err) {
      console.error('usage reminder (morning) failed:', err.message)
      usage = { error: err.message }
    }
    // What is in situ, a week out, to today's team leader (Brent, 17 Nov 2026).
    try {
      inSitu = await inSituAlerts({
        today: hobartToday(),
        addDays: (d, n) => toDateStr(addCivilDays(parseDateStr(d), n)),
        casesOn, leaderEmailOn, send: sendInSituAlert
      })
    } catch (err) {
      console.error('in situ alerts failed:', err.message)
      inSitu = { error: err.message }
    }
    // A self-funding case tomorrow, to today's team leader (Brent, 9 Dec 2026).
    try {
      selfFunding = await selfFundingAlerts({
        today: hobartToday(),
        addDays: (d, n) => toDateStr(addCivilDays(parseDateStr(d), n)),
        casesOn, leaderEmailOn, send: sendSelfFundingAlert,
        quoteFor: async number => {
          if (!dropboxConfigured()) return null
          const path = await quoteFilePath(number)
          if (!path) return null
          return { filename: `Self funding quote ${number}.pdf`, content: (await downloadFile(path, { portalFiled: true })).toString('base64') }
        }
      })
    } catch (err) {
      console.error('self-funding alerts failed:', err.message)
      selfFunding = { error: err.message }
    }
    // First names on the titles where a surname repeats in a week — catches
    // bookings edited in Google itself (Brent, 21 Dec 2026).
    try {
      await addFirstNamesToTitles({ from: hobartToday(), days: 28 })
    } catch (err) {
      console.error('first names on titles failed:', err.message)
    }
    // Timesheet reminders at the weekend, and on Monday morning for a
    // fortnight due by Monday noon (Erin, 19 Nov 2026).
    const due = periodDue()
    const mondayNoon = hobartWeekday() === 'Mon' && periodDeadline(due.start).noon && due.start !== currentPeriod().start
    if (!['Sat', 'Sun'].includes(hobartWeekday()) && !mondayNoon) {
      return res.status(200).json({ ran: 'morning', usage, inSitu, selfFunding, invoices: await settled(), timesheets: 'not a weekend' })
    }
  }

  try {
    const period = periodDue()
    const all = await getAllTimesheets(100)
    const submitted = new Set(
      all.filter(r => r.periodStart === period.start && r.status !== 'rejected').map(r => r.email)
    )

    const owing = STAFF.filter(s => s.hasTimesheets && !submitted.has(s.email))
    const sent = []
    const skipped = []
    const failed = []

    if (!twilioConfigured()) {
      return res.status(200).json({
        ran: true, usage, invoices: await settled(), period: period.start,
        skippedAll: 'Twilio is not configured',
        owing: owing.map(s => s.name)
      })
    }

    const deadline = periodDeadline(period.start).date
    for (const staff of owing) {
      if (!toE164(staff.mobileNumber)) {
        skipped.push({ name: staff.name, reason: 'no mobile number on file' })
        continue
      }
      const body = `Hi ${staff.name.split(' ')[0]}, your TechnoMed timesheet for `
        + `${period.start} to ${period.end} hasn't been submitted yet. `
        + (periodDeadline(period.start).noon ? `It's due by 12pm Monday ${deadline}. ` : `It's due by end of Sunday ${deadline}. `)
        + `Submit it here: ${PORTAL_URL}`
      try {
        const result = await sendSms(staff.mobileNumber, body)
        sent.push({ name: staff.name, to: result.to })
      } catch (err) {
        failed.push({ name: staff.name, error: err.message })
      }
    }

    const invoices = await settled()
    return res.status(200).json({
      ran: true,
      usage,
      invoices,
      today: todayAest(),
      period: { start: period.start, end: period.end },
      owing: owing.length,
      sent,
      skipped,
      failed
    })
  } catch (err) {
    console.error('timesheet-reminder failed:', err.message)
    await settled()
    return res.status(500).json({ error: err.message })
  }
}
