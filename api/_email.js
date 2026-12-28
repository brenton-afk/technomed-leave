import { STAFF, leaveApprovers } from '../src/staffConfig.js'
import { recordEmail } from './_emailLog.js'
import { copyToSent, copyOwner, newMessageId, sentCopyOn } from './_sentCopy.js'
import { usageEmailContent } from './_usageEmailBody.js'
import { EMAIL_LOGO_PNG_BASE64 } from './_emailLogo.js'
import { emailShell, para, factsPanel, bullets, button, aside, signoff, shellFromText, LOGO_CID } from './_emailLayout.js'

const LEAVE_LABELS = {
  'ANNUAL_LEAVE': 'Annual Leave',
  'SICK': 'Personal / Sick Leave',
  'TOIL': 'Time Off In Lieu (TOIL)',
  'SPECIAL': 'Special Leave'
}

const VARIANTS = {
  submitted: { heading: 'Leave Application', label: 'Leave request', badge: '#e6f4f2', badgeText: '#1a7a6e', banner: null },
  approved: {
    heading: 'Leave Approved',
    label: 'Leave approved',
    tone: 'success',
    badge: '#e6f4f2',
    badgeText: '#1a7a6e',
    banner: { bg: '#e6f4f2', text: '#1a7a6e', label: '✅ This leave has been approved.' }
  },
  amended: {
    heading: 'Leave Amended',
    label: 'Leave amended',
    tone: 'warning',
    badge: '#e6f4f2',
    badgeText: '#1a7a6e',
    banner: { bg: '#fff4e5', text: '#8a5200', label: '✏️ This leave has been changed — the details below replace the earlier ones.' }
  },
  cancelled: {
    heading: 'Leave Cancelled',
    label: 'Leave cancelled',
    tone: 'danger',
    badge: '#fdecea',
    badgeText: '#c0392b',
    banner: { bg: '#fdecea', text: '#c0392b', label: 'This leave has been cancelled.' }
  },
  declined: {
    heading: 'Leave Declined',
    label: 'Leave declined',
    tone: 'danger',
    badge: '#fdecea',
    badgeText: '#c0392b',
    banner: { bg: '#fdecea', text: '#c0392b', label: '❌ This leave request was declined.' }
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Who sees a leave application.
 *
 * Derived from the roster rather than read from EMAIL_TO_1..3, because those
 * are environment variables that *override* the defaults written here. The
 * code said Erin and Brenton all along; production said whatever was typed
 * into Vercel months ago, and the two had quietly diverged — which is how an
 * application can be submitted, recorded, acknowledged, and never reach the
 * person who approves it.
 *
 * isAdmin on the roster is already exactly Brenton and Erin, and it is the
 * same flag that gates the admin portal where leave is approved. One fact,
 * one place: adding an approver means adding them to the roster, and they get
 * the mail and the screen together rather than one without the other.
 *
 * The environment can still add — a forwarding address, a shared inbox — but
 * it can no longer remove. Nobody responsible for approving leave should be
 * droppable by an env var nobody can read back.
 */
export function adminRecipients() {
  const fromRoster = STAFF.filter(s => s.isAdmin).map(s => s.email)
  const extra = [process.env.EMAIL_TO_1, process.env.EMAIL_TO_2, process.env.EMAIL_TO_3]
    .filter(Boolean)
  const seen = new Set()
  return [...fromRoster, ...extra].filter(address => {
    const key = String(address).trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Applications submitted before `email` was persisted fall back to the roster.
function employeeEmail(application) {
  if (application.email) return application.email
  return STAFF.find(s => s.name === application.name)?.email || null
}

function buildEmailHtml(application, variant, declineReason) {
  const { name, division, startDate, endDate, returnDate, leaveType, reason } = application
  const v = VARIANTS[variant]
  const leaveLabel = LEAVE_LABELS[leaveType] || leaveType

  const rows = [
    ['Employee', name],
    ['Division', division],
    ['First day', formatDate(startDate)],
    ['Last day', formatDate(endDate)],
    ['Return date', formatDate(returnDate)],
    // Part-time staff: the hours, day by day, which is what Xero is sent.
    ...(application.totalHours ? [['Hours', `${application.totalHours}h — `
      + (application.hours || []).map(d => `${formatDate(d.date)} ${d.hours}h`).join(', ')]] : []),
    ['Reason', reason]
  ]
  if (variant === 'declined' && declineReason) rows.push(['Decline reason', declineReason])
  // For an amendment, `declineReason` carries what changed and who changed it.
  if (variant === 'amended' && declineReason) rows.push(['Changed', declineReason])
  if (variant === 'cancelled' && declineReason) rows.push(['Note', declineReason])

  // The portal's one letterhead (api/_emailLayout.js), labelled LEAVE.
  return emailShell({
    label: v.label,
    banner: v.banner ? { tone: v.tone, title: v.banner.label.replace(/^[^A-Za-z]+/, '') } : null,
    body: [
      para(v.heading, { strong: true }),
      factsPanel([['Leave type', leaveLabel], ...rows]),
      variant === 'submitted' ? button('Approve or decline', APPROVE_URL) : '',
      signoff()
    ].join('\n')
  })
}

// ─── Who an email comes from ─────────────────────────────────────────────────
// Rewritten after every outgoing email failed in production with a Resend 403.
// Two faults, and only one of them was a bug:
//
//   · EMAIL_FROM pointed at Resend's test address, which can only ever deliver
//     to the Resend account's own owner. Every leave email to anybody else was
//     refused. That is configuration, and the fix is in Vercel, not here.
//
//   · A rejected sender was quietly retried as the fallback and reported as
//     success. That was written as a kindness — "the usage still goes out" —
//     and it was the wrong call. Toni: "distributors must be able to reply
//     directly to a usage email, so a noreply sender is not acceptable." A send
//     that silently becomes something the recipient cannot reply to has not
//     succeeded; it has failed quietly, which is worse, because nobody knows to
//     go and fix it. It is gone.
//
// technomed.com.au is a verified domain in Resend now, so a rep's own address
// is a legitimate sender and a distributor hitting reply reaches the person who
// was in the theatre. That is the whole point, and it needs no Reply-To.

const VERIFIED_DOMAIN = /@technomed\.com\.au\s*>?\s*$/i

/** Resend's test addresses, which deliver to one inbox and look like a bug. */
const TEST_ADDRESS = /@resend\.dev/i

/**
 * An email that did not send.
 *
 * `message` is what a person reads, and is deliberately the same short sentence
 * every time. Every existing caller already shows `err.message` to staff, so
 * making the friendly line the message is what keeps raw Resend JSON off a
 * phone screen without having to touch eight call sites.
 *
 * `detail` is the technical cause. It goes to the server log and the sent-email
 * log, and nowhere near a user.
 */
export class EmailNotSent extends Error {
  constructor(detail) {
    super('Email not sent — please contact Brenton.')
    this.name = 'EmailNotSent'
    this.detail = String(detail || '')
  }
}

/**
 * The address an email is sent from.
 *
 * A staff member on the verified domain sends as themselves. Everything else —
 * leave decisions, timesheet notices, meeting minutes — comes from the portal,
 * at whatever EMAIL_FROM names.
 */
export function fromAddress(sender) {
  if (sender?.email && VERIFIED_DOMAIN.test(sender.email)) {
    // Stripped of the characters that would end the display name early and let
    // the rest of it be read as an address of its own.
    const name = String(sender.name || '').replace(/[<>"@,;]/g, '').trim()
    return name ? `${name} <${sender.email}>` : sender.email
  }

  const configured = String(process.env.EMAIL_FROM || '').trim()
  if (!configured) {
    throw new EmailNotSent('EMAIL_FROM is not set. Set it to an address on the '
      + 'verified domain, e.g. "TechnoMed Portal <portal@technomed.com.au>".')
  }
  // Caught here rather than at Resend, because the message Resend gives for it
  // ("you can only send testing emails to your own email address") reads like a
  // broken feature rather than a setting nobody has updated.
  if (TEST_ADDRESS.test(configured)) {
    throw new EmailNotSent(`EMAIL_FROM is ${configured}, which is Resend's test `
      + 'address and can only deliver to the Resend account owner. Set it to an '
      + 'address on technomed.com.au.')
  }
  return configured
}

// Kinds whose subject carries no patient detail, so it can stand in for the
// label in the log. Usage and booking emails name the patient in the subject
// and pass a label of their own instead.
const SUBJECT_IS_SAFE = new Set(['leave', 'timesheet', 'meeting', 'pin'])

async function send({
  to, cc, subject, html, text, attachments, sender, replyTo, kind, caseId, label, headers
}) {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) throw new EmailNotSent('RESEND_API_KEY not configured')

  const recipients = (to || []).filter(Boolean)
  if (recipients.length === 0) throw new EmailNotSent('No recipients for email')

  const from = fromAddress(sender)
  const copies = (cc || []).filter(Boolean)

  const payload = { from, to: recipients, subject, html, text }
  if (replyTo) payload.reply_to = replyTo
  if (copies.length) payload.cc = copies
  // A reply in the requester's own thread (a quote reply, 8 Dec 2026).
  if (headers && Object.keys(headers).length) payload.headers = headers
  // Every email wears the letterhead (api/_emailLayout.js), whose logo travels
  // inside the message — attached here once, whoever built the email.
  const files = [...(attachments || [])]
  if (String(html || '').includes(`cid:${LOGO_CID}`) && !files.some(a => a?.content_id === LOGO_CID)) files.unshift(signatureLogo())
  if (files.length) payload.attachments = files
  // Sent as a staff member: a copy is filed in their own Gmail Sent
  // (api/_sentCopy.js). Resend's own Message-ID is left alone — overriding it
  // through Resend has not been checked, and a header it refused would stop
  // every email — so the copy carries its own.
  const owner = sentCopyOn() ? copyOwner(from, sender) : ''
  const messageHeader = owner ? newMessageId() : ''

  const note = (status, extra) => recordEmail({
    kind,
    label: label || (SUBJECT_IS_SAFE.has(kind) ? subject : ''),
    sentByEmail: sender?.email,
    from,
    to: recipients,
    cc: copies,
    caseId,
    status,
    ...extra
  })

  let res
  let body = ''
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    body = await res.text()
  } catch (err) {
    const failure = new EmailNotSent(`Could not reach Resend: ${err.message}`)
    await note('failed', { detail: failure.detail })
    throw failure
  }

  if (!res.ok) {
    const failure = new EmailNotSent(`Resend ${res.status}: ${body.slice(0, 300)}`)
    // Recorded before it is thrown, so a failure is on the record even though
    // the caller is about to turn this into one line on a screen.
    await note('failed', { detail: failure.detail })
    // The cause, where somebody reading a server log can act on it. Never the
    // patient: the subject carries a surname, so the subject is not in here.
    console.error(`Email failed (${kind || 'unknown'}): Resend ${res.status}`)
    throw failure
  }

  let messageId = ''
  try {
    messageId = JSON.parse(body)?.id || ''
  } catch {
    // Resend accepted it; an unparseable body costs us the id and nothing else.
  }

  // A copy in the sender's Gmail Sent folder (Brent, 26 Nov 2026). The email
  // has gone; this never fails it.
  let sentCopy = ''
  if (owner) {
    try {
      const { getGoogleToken } = await import('./_googleCalendar.js')
      sentCopy = await copyToSent({
        messageId: messageHeader, from, to: recipients, cc: copies, replyTo,
        subject, html, text, attachments: files
      }, owner, { getToken: getGoogleToken })
    } catch {
      sentCopy = 'failed'
    }
    if (sentCopy !== 'filed') console.warn(`Sent copy not filed (${kind || 'email'}): ${sentCopy}`)
  }

  await note('sent', { messageId, ...(sentCopy ? { sentCopy } : {}) })
  return { sent: true, recipients, from, messageId, ...(sentCopy ? { sentCopy } : {}) }
}

function summaryText(application, prefix, extra = '') {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  return `${prefix}\nEmployee: ${application.name}\nLeave type: ${leaveLabel}\nDivision: ${application.division}\nFrom: ${application.startDate}\nTo: ${application.endDate}\nReturn: ${application.returnDate}\nReason: ${application.reason}${extra}`
}

/**
 * Where the portal is, for every link an email carries.
 *
 * leave.technomed.com.au was never pointed at the app — Erin's Approve button
 * landed on "can't reach this page" (DNS_PROBE_FINISHED_NXDOMAIN, 4 Nov 2026).
 * The address that works is the Vercel one. Once the custom domain is set up in
 * Vercel and DNS, set PORTAL_URL and every email follows.
 */
export const PORTAL_URL = String(process.env.PORTAL_URL || 'https://technomed-leave.vercel.app').replace(/\/+$/, '')

/** Where the approver lands from the email: Admin → Leave. */
export const APPROVE_URL = `${PORTAL_URL}/?go=approvals`

// Sent to the approver (Erin) when a new application is lodged. Only her:
// "Erin is the only approver so email can go to her when a leave application
// is placed." It used to go to every admin, which is two people each assuming
// the other had it.
export async function sendNotificationEmail(application) {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  const approvers = leaveApprovers()
  return send({
    kind: 'leave',
    to: approvers.length ? approvers : adminRecipients(),
    subject: `Leave to approve — ${application.name} (${leaveLabel})`,
    html: buildEmailHtml(application, 'submitted'),
    text: summaryText(application, `New leave application from ${application.name}`,
      `\n\nApprove or decline: ${APPROVE_URL}`)
  })
}

// Sent to the employee (cc approvers) once an application is approved.
export async function sendApprovalEmail(application) {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  return send({
    kind: 'leave',
    to: [employeeEmail(application), ...adminRecipients()],
    subject: `Leave Approved — ${application.name} (${leaveLabel})`,
    html: buildEmailHtml(application, 'approved'),
    text: summaryText(application, `Leave approved for ${application.name}`)
  })
}

// Sent to the employee (cc approvers) when an application is declined.
export async function sendDeclineEmail(application, declineReason = '') {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  return send({
    kind: 'leave',
    to: [employeeEmail(application), ...adminRecipients()],
    subject: `Leave Declined — ${application.name} (${leaveLabel})`,
    html: buildEmailHtml(application, 'declined', declineReason),
    text: summaryText(
      application,
      `Leave declined for ${application.name}`,
      declineReason ? `\nDecline reason: ${declineReason}` : ''
    )
  })
}

// Sent to the employee (cc approvers) when an admin amends their leave
// (Brent, 11 Nov 2026: "Aimee wants to amend her annual leave … to 10.5 hours").
export async function sendLeaveAmendedEmail(application, change = '') {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  return send({
    kind: 'leave',
    to: [employeeEmail(application), ...adminRecipients()],
    subject: `Leave Amended — ${application.name} (${leaveLabel})`,
    html: buildEmailHtml(application, 'amended', change),
    text: summaryText(application, `Leave amended for ${application.name}`,
      `${application.totalHours ? `\nHours: ${application.totalHours}` : ''}${change ? `\nChanged: ${change}` : ''}`)
  })
}

// Sent to the employee (cc approvers) when an admin cancels their leave
// (Erin, 1 Dec 2026). `note` is the admin's note, with who cancelled it.
export async function sendLeaveCancelledEmail(application, note = '') {
  const leaveLabel = LEAVE_LABELS[application.leaveType] || application.leaveType
  return send({
    kind: 'leave',
    to: [employeeEmail(application), ...adminRecipients()],
    subject: `Leave Cancelled — ${application.name} (${leaveLabel})`,
    html: buildEmailHtml(application, 'cancelled', note),
    text: summaryText(application, `Leave cancelled for ${application.name}`, note ? `\nNote: ${note}` : '')
  })
}

// ─── PIN RESET REQUESTS ────────────────────────────────────

// Sent when someone taps "I don't know my PIN". Grants nothing — it just tells
// the admins to clear it, so a locked-out staff member is not a dead end.
export async function sendPinResetRequestEmail(staff) {
  const approvers = ['brenton@technomed.com.au', 'erin@technomed.com.au']
  const html = emailShell({
    label: 'PIN reset',
    body: [
      para(`${staff.name} can't sign in and has asked for their PIN to be reset.`, { strong: true }),
      para(`Open the portal → Admin → Staff PINs → ${staff.name.split(' ')[0]} → Reset PIN. They'll then be able to create a new one next time they sign in.`),
      signoff()
    ].join('\n')
  })

  return send({
    kind: 'pin',
    to: approvers,
    subject: `PIN reset requested — ${staff.name}`,
    html,
    text: `${staff.name} cannot sign in and has requested a PIN reset.\n\nAdmin → Staff PINs → ${staff.name} → Reset PIN.`
  })
}

// The one-time code for a first sign-in (api/_pinSecurity.js). Goes only to
// the staff member's own address, which is the whole point: whoever reads that
// inbox is the person the account belongs to.
// purpose: 'setup' (a first PIN), 'device' (a PIN on a phone or computer
// not used before) or 'stepup' (the PIN was wrong too often today) —
// api/_guard.js. The code is the same; the words say why it was sent.
const CODE_WHY = {
  setup: ['to finish setting your PIN', 'somebody tried to set up your account'],
  device: ['to sign in on this phone or computer — it is the first time it has been used, and it will be remembered after this', 'somebody who knows your PIN tried to sign in on another device'],
  stepup: ['to sign in — your PIN was entered wrongly several times today, so a code is needed as well', 'somebody may be guessing your PIN']
}

export async function sendSignInCodeEmail(staff, code, purpose = 'setup') {
  const [why, warn] = CODE_WHY[purpose] || CODE_WHY.setup
  const html = emailShell({
    label: 'Sign-in code',
    body: [
      para(`Hi ${staff.firstName || staff.name.split(' ')[0]}, enter this code in the portal ${why}:`),
      `<div style="margin:6px 0 18px;font-size:30px;font-weight:700;letter-spacing:8px;color:#042746">${escapeHtml(code)}</div>`,
      aside(`It works for 15 minutes. If you did not ask for it, tell Brenton — ${warn}.`),
      signoff()
    ].join('\n')
  })
  return send({
    kind: 'pin',
    to: [staff.email],
    subject: 'Your TechnoMed portal sign-in code',
    html,
    text: `Your TechnoMed portal sign-in code is ${code}. It works for 15 minutes. If you did not ask for it, tell Brenton.`
  })
}

// ─── TIMESHEETS ────────────────────────────────────────────

const TIMESHEET_APPROVERS = ['brenton@technomed.com.au', 'erin@technomed.com.au']

function timesheetSummaryRows(record) {
  const t = record.totals || {}
  return [
    ['Staff', record.staffName],
    ['Pay period', `${formatDate(record.periodStart)} — ${formatDate(record.periodEnd)}`],
    ['Total hours', `${t.totalHours ?? 0}`],
    ['Week 1 / Week 2', `${t.weekHours?.[0] ?? 0}h / ${t.weekHours?.[1] ?? 0}h`],
    ...(t.callouts ? [['Call-ins', `${t.callouts}`]] : [])
  ]
}

function timesheetHtml({ heading, banner, record, extraRows = [] }) {
  // The portal's one letterhead (api/_emailLayout.js), labelled TIMESHEET.
  return emailShell({
    label: 'Timesheet',
    banner: banner ? { tone: banner.bg === '#fdecea' ? 'danger' : 'success', title: banner.text.replace(/^[^A-Za-z]+/, '') } : null,
    body: [
      para(heading, { strong: true }),
      factsPanel([...timesheetSummaryRows(record), ...extraRows]),
      signoff()
    ].join('\n')
  })
}

export async function sendTimesheetSubmittedEmail(record) {
  return send({
    kind: 'timesheet',
    to: TIMESHEET_APPROVERS,
    subject: `Timesheet submitted — ${record.staffName} (${record.periodStart} to ${record.periodEnd})`,
    html: timesheetHtml({ heading: 'Timesheet submitted for approval', record }),
    text: `${record.staffName} submitted a timesheet for ${record.periodStart} to ${record.periodEnd}.\nTotal hours: ${record.totals?.totalHours ?? 0}\nApprove it in the Admin portal.`
  })
}

export async function sendTimesheetDecisionEmail(record, decision, reason = '') {
  const approved = decision === 'approved'
  return send({
    kind: 'timesheet',
    to: [record.email, ...TIMESHEET_APPROVERS],
    subject: `Timesheet ${approved ? 'approved' : 'returned'} — ${record.periodStart} to ${record.periodEnd}`,
    html: timesheetHtml({
      heading: approved ? 'Timesheet approved' : 'Timesheet returned for changes',
      banner: approved
        ? { bg: '#e6f4f2', fg: '#189a85', text: '✅ Approved and sent to Xero for the pay run.' }
        : { bg: '#fdecea', fg: '#c0392b', text: '❌ Returned — please correct and resubmit.' },
      record,
      extraRows: !approved && reason ? [['Reason', reason]] : []
    }),
    text: approved
      ? `Your timesheet for ${record.periodStart} to ${record.periodEnd} has been approved.`
      : `Your timesheet for ${record.periodStart} to ${record.periodEnd} was returned.\nReason: ${reason || 'no reason given'}`
  })
}

// ─── SURGEON USAGE ─────────────────────────────────────────

// One email per distributor, carrying only that distributor's items. The
// subject is the case folder name so the distributor's filing matches ours.
// Deliberately plain: distributors reconcile from the attachment, and the body
// must not carry patient identifiers to an external party.
/**
 * @param {object} o
 * @param {Buffer} o.xlsx            the distributor's own items
 * @param {Buffer} [o.scanPdf]       the scanned form, all pages merged into one
 * @param {string} [o.scanPdfFilename]
 */
export async function sendUsageEmail({
  to, cc, subject, distributorLabel, xlsx, xlsxFilename,
  scanPdf, scanPdfFilename, test, sender, caseId, correction,
  greeting, record, items, note, extraAttachments = [], selfFunding = '', selfFundingAttached = true, forInformation = false
}) {
  // A test send goes to the person testing and nowhere else, and has to be
  // impossible to mistake for the real thing — in the inbox list, in the subject,
  // and at the top of the body. Someone forwarding one on by accident is the
  // failure being designed against.
  // A correction to a usage already sent (api/_usageAmend.js): said in the
  // subject and first in the body, with exactly what changed — item lines only,
  // never patient detail.
  const sentOn = correction?.sentOn ? new Date(`${correction.sentOn}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  const fix = correction
    ? `Correction — this replaces the usage sent${sentOn ? ` on ${sentOn}` : ''}. ${correction.lines.join('. ')}.`
      + (xlsx ? ` The corrected usage sheet${scanPdf ? ' and the corrected form' : ''} ${scanPdf ? 'are' : 'is'} attached.` : ' Nothing of yours remains on this usage.')
    : ''
  const funded = selfFunding ? `SELF FUNDING – ${subject}` : subject
  const named = correction ? `CORRECTION – ${funded}` : funded
  const heading = test ? `[TEST] ${named}` : named
  const wouldHaveGone = test && to.length
    ? `Would have gone to: ${test.wouldSendTo.join(', ')}`
    : ''
  // Personal from both ends (Brent, 17 Nov 2026, option B): "Hi {greeting},"
  // for the distributor, the rep's own note and signature. See _usageEmailBody.js.
  const { html, text } = usageEmailContent({
    greeting: greeting || (distributorLabel ? `${distributorLabel} team` : 'team'),
    record: record || {},
    items: items || [],
    note,
    sender,
    scanAttached: Boolean(scanPdf),
    logoCid: SIGNATURE_LOGO_CID,
    correctionText: fix,
    selfFunding,
    selfFundingAttached,
    forInformation,
    banner: test
      ? { tone: 'warning', title: 'TEST — not sent to the distributor. The attachments are the ones that would have gone to them.', detail: wouldHaveGone }
      : null
  })

  return send({
    to,
    cc,
    kind: 'usage',
    caseId,
    label: [test ? 'Usage (test)' : correction ? 'Usage correction' : forInformation ? 'Self-funding usage' : 'Usage', distributorLabel].filter(Boolean).join(' · '),
    subject: heading,
    html,
    text,
    attachments: [
      ...(xlsx ? [{ filename: xlsxFilename, content: xlsx.toString('base64') }] : []),
      // The scanned form, where the pages were supplied. Most distributors need
      // the signed original for traceability, not only the transcription of it.
      ...(scanPdf ? [{ filename: scanPdfFilename || 'Scan.pdf', content: scanPdf.toString('base64') }] : []),
      // The self-funding quote, where the case has one (api/usage/agent.js).
      ...(Array.isArray(extraAttachments) ? extraAttachments : [])
    ],
    // From the rep who scanned it, so a distributor replying reaches the person
    // who was in the theatre rather than a shared inbox. Reply-To is kept as
    // well: it costs nothing, and it still carries the rep in the one case
    // where the sender is somehow not on the verified domain.
    sender,
    replyTo: sender?.email
  })
}

// ─── BOOST TRACKING FORM ───────────────────────────────────
// Brent, 9 Nov 2026: the Boost team at boost@ gets the patient
// tracking form alone, said plainly to be for tracking only. The usage itself
// goes to Device's spine/ortho desk for resupply — two emails, two jobs, and
// nothing for either team to process twice.
export async function sendBoostTrackingEmail({ to, cc, subject, pdf, pdfFilename, test, sender, caseId }) {
  const body = 'Please find the Boost patient tracking form attached, for tracking only. '
    + 'This is not a usage: the usage has been sent separately to Device Technologies for resupply, '
    + 'so please do not process or resupply from this email.'
  const heading = `${test ? '[TEST] ' : ''}Boost tracking only – ${subject}`
  const wouldHaveGone = test ? `Would have gone to: ${test.wouldSendTo.join(', ')}` : ''
  const html = emailShell({
    label: 'Boost tracking only',
    banner: test ? { tone: 'warning', title: 'TEST — not sent to the Boost team', detail: wouldHaveGone } : null,
    body: [
      para('Hi Boost team,'),
      para('For tracking only — not a usage. Please do not resupply from this email.', { strong: true }),
      para(body),
      signoff({ closing: 'Thanks,', ...personSignoff(sender) })
    ].join('\n')
  })
  return send({
    to,
    cc,
    kind: 'usage',
    caseId,
    label: test ? 'Boost tracking form (test)' : 'Boost tracking form · tracking only',
    subject: heading,
    html,
    text: `${test ? `TEST — not sent to the Boost team. ${wouldHaveGone}\n\n` : ''}For tracking only — not a usage. ${body}\n\nWarm regards,\nTechnoMed`,
    attachments: [{ filename: pdfFilename || 'Boost_Tracking_Form.pdf', content: pdf.toString('base64') }],
    sender,
    replyTo: sender?.email
  })
}

/**
 * The DTBV allograft usage record on its own, when the usage itself named no
 * DTBV item (api/_dtbvPages.js; Brent, 26 Nov 2026). Usually it travels inside
 * the DTBV usage email instead.
 */
/** The stock-take copy of a Signus usage to Ben (api/_stocktakeCopy.js). From the portal. */
export async function sendStocktakeEmail(args) {
  return send(args)
}

export async function sendDtbvFormEmail({ to, cc, subject, pdf, pdfFilename, test, sender, caseId }) {
  const body = 'Please find the DTBV allograft usage record attached.'
  const heading = `${test ? '[TEST] ' : ''}DTBV allograft form – ${subject}`
  const wouldHaveGone = test ? `Would have gone to: ${test.wouldSendTo.join(', ')}` : ''
  const html = emailShell({
    label: 'DTBV allograft form',
    banner: test ? { tone: 'warning', title: 'TEST — not sent to DTBV', detail: wouldHaveGone } : null,
    body: [para('Hi DTBV team,'), para(body), signoff({ closing: 'Thanks,', ...personSignoff(sender) })].join('\n')
  })
  return send({
    to, cc, kind: 'usage', caseId,
    label: test ? 'DTBV allograft form (test)' : 'DTBV allograft form',
    subject: heading, html,
    text: `${test ? `TEST — not sent to DTBV. ${wouldHaveGone}\n\n` : ''}${body}\n\nWarm regards,\nTechnoMed`,
    attachments: [{ filename: pdfFilename || 'DTBV_Allograft_Form.pdf', content: pdf.toString('base64') }],
    sender, replyTo: sender?.email
  })
}

// ─── MEETING MINUTES / ACTION ITEMS ────────────────────────

const PRIORITY_COLORS = { urgent: '#c0392b', normal: '#1a7a6e', low: '#6b7a8d' }
const PRIORITY_LABELS = { urgent: 'Urgent', normal: 'Normal', low: 'Low' }

// Every interpolated value here is plain text by contract: the meeting title is
// typed by staff, and the summary / task / notes come back from the transcript
// analysis, which is prompted for prose and never markup.
function buildMeetingEmailHtml(staff, meeting, myItems) {
  // The portal's one letterhead (api/_emailLayout.js), labelled MEETING MINUTES.
  const items = myItems.map(it => [it.task,
    [PRIORITY_LABELS[it.priority] || it.priority, it.due_date ? `due ${formatDate(it.due_date)}` : '', it.notes || ''].filter(Boolean).join(' · ')])
  return emailShell({
    label: 'Meeting minutes',
    body: [
      para(`${meeting.title} — ${formatDate(meeting.date)}`, { strong: true }),
      para(meeting.summary || ''),
      para(`Hi ${staff.name.split(' ')[0]}, your action items:`, { strong: true }),
      items.length ? factsPanel(items) : aside('No action items assigned to you from this meeting.'),
      signoff()
    ].join('\n')
  })
}

/**
 * Meeting minutes, to one staff member.
 *
 * This used to build its own Resend request with `onboarding@resend.dev`
 * hard-coded as the sender, bypassing the shared sender entirely — so it was
 * refused for all nine staff but whoever owns the Resend account, whatever
 * EMAIL_FROM was set to, and it threw Resend's own JSON at the caller. One
 * sender for everything is the point: a second path is a second thing to find
 * out is broken.
 */
export async function sendMeetingSummaryEmail(staff, meeting, myItems) {
  return send({
    to: [staff.email],
    kind: 'meeting',
    subject: `Meeting minutes — ${meeting.title}`,
    html: buildMeetingEmailHtml(staff, meeting, myItems),
    text: `${meeting.title} (${meeting.date})\n\n${meeting.summary}\n\nYour action items:\n${myItems.length ? myItems.map(i => `- ${i.task} [${i.priority}]${i.due_date ? ' due ' + i.due_date : ''}`).join('\n') : 'None from this meeting.'}`
  })
}



// ─── When a service the portal depends on stops working ──────────────────────
// "On billing/auth errors send one alert email per day to brenton@ saying the
// voice feature is down and why."
//
// Nobody knew the Anthropic account had run out of credit until Ben hit it in a
// corridor at RHH. The whole point of this email is that the next time, the
// person who can fix it finds out before the person who cannot.
//
// Deliberately spare: what broke, which kind of failure, and the API's own
// words. No case, no patient, nothing from the request — the failure is about
// an account, not about whatever somebody happened to be doing at the time.

const FAULT_WORDS = {
  billing: 'the account is out of credit, or billing has failed',
  auth: 'the API key is missing, wrong, or not allowed to do this',
  busy: 'the service is overloaded',
  timeout: 'the service did not answer in time',
  unknown: 'an unexpected error'
}

const FEATURE_WORDS = {
  'voice-booking': 'Speaking a booking',
  'voice-command': 'The voice command button',
  'booking-email': 'Reading booking emails',
  'usage-scan': 'Scanning usage forms',
  'meeting-notes': 'Meeting action lists'
}

export async function sendServiceAlertEmail({ feature, fault, detail }) {
  const what = FEATURE_WORDS[feature] || feature
  const why = FAULT_WORDS[fault] || FAULT_WORDS.unknown
  const to = String(process.env.ALERT_EMAIL || 'brenton@technomed.com.au').trim()

  const action = (fault === 'billing' || fault === 'auth')
    ? 'This will keep failing for everyone until it is fixed. '
      + 'Check console.anthropic.com → Billing, and ANTHROPIC_API_KEY in Vercel.'
    : 'This may clear on its own. If it does not, check status.anthropic.com.'

  const line = `${what} is not working — ${why}.`

  return send({
    to: [to],
    kind: 'notification',
    label: `Alert: ${what.toLowerCase()} is down`,
    subject: `Portal: ${what.toLowerCase()} is down`,
    html: emailShell({
      label: 'Portal alert',
      banner: { tone: 'danger', title: line },
      body: [
        para(action),
        aside('Staff are being shown a message asking them to do it by hand instead, so nothing is lost — but the feature is off until this is sorted.'),
        detail ? `<div style="margin:0 0 12px;padding:10px 12px;background:#f6f8fa;border-radius:8px;font-family:ui-monospace,monospace;font-size:11.5px;color:#4b5b68;word-break:break-word">${escapeHtml(String(detail).slice(0, 300))}</div>` : '',
        aside('One of these is sent per feature per day, however many times it fails.'),
        signoff()
      ].join('\n')
    }),
    text: `${line}\n\n${action}\n\n${detail ? String(detail).slice(0, 300) + '\n\n' : ''}`
      + 'Staff are being asked to do it by hand instead. One alert per feature per day.'
  })
}

// Brute-force guard (api/_guard.js): an account locked, a PIN put behind the
// emailed code, or an internet address blocked. At most one of each an hour.
export async function sendSecurityAlertEmail({ kind, email, what, count }) {
  const to = String(process.env.ALERT_EMAIL || 'brenton@technomed.com.au').trim()
  const who = email ? (STAFF.find(s => s.email === email)?.name || email) : ''
  const line = kind === 'ip'
    ? `A connection was blocked after ${count || 'too many'} failed ${what || 'sign-in'} attempts in an hour.`
    : kind === 'stepup'
      ? `${who}'s PIN was wrong 10 times today — it now needs a code from their email as well.`
      : kind === 'codes'
        ? `${who} has been sent the day's limit of sign-in codes — no more go out until tomorrow.`
        : `${who}'s PIN was locked after 5 wrong tries.`
  const advice = kind === 'ip'
    ? 'The address is blocked for an hour; staff on other connections are not affected. If this repeats, someone is trying to break in.'
    : `If ${who || 'they'} did not do this, someone is guessing their PIN. Face ID and the emailed code still let them in, and an admin PIN reset ends every device signed in.`
  return send({
    to: [to],
    kind: 'notification',
    label: kind === 'ip' ? 'Alert: connection blocked' : `Alert: PIN guard · ${who}`,
    subject: kind === 'ip' ? 'Portal security: a connection was blocked' : `Portal security: ${who}'s PIN`,
    html: emailShell({
      label: 'Security alert',
      banner: { tone: 'danger', title: line },
      body: [para(advice), aside('At most one alert of each kind an hour.'), signoff()].join('\n')
    }),
    text: `${line}\n\n${advice}`
  })
}

/**
 * A booking notice to a supplier (Tasks 8/9). Sent as the person who
 * confirmed it, replies to them and to bookings@ — the inbox the suppliers
 * already write back to. Logged like every other send.
 */
// ─── Booking notices: signed, and copied to bookings@ ────────────────────────
// "Can I ensure that the bookings email is cc'd so that I can see how the
// email looks? Will it include our email signatures?" — Brent, 2 Nov 2026.
//
// These go out through Resend, not the sender's Gmail, so Gmail's signature is
// never added. The sign-off is built here instead, from the roster, so every
// supplier and hospital email ends the same way whoever sends it and whichever
// draft it came from — including one the sender edited before sending.
// bookings@ is copied on every one so there is a mailbox holding exactly what
// went out.

export const BOOKINGS_INBOX = 'bookings@technomed.com.au'
// Inline, by content id (api/_emailLogo.js). It was linked from the portal,
// and arrived as "a blue box with a question mark" — remote images from an
// unfamiliar sender are blocked or fail to load; an inline one is in the
// message itself.
const SIGNATURE_LOGO_CID = 'technomed-logo'
const signatureLogo = () => ({
  filename: 'technomed-logo.png', content: EMAIL_LOGO_PNG_BASE64,
  content_id: SIGNATURE_LOGO_CID, content_type: 'image/png'
})

/** Who signs: name, role and contact from the roster. */
export function personSignoff(sender) {
  const staff = STAFF.find(s => s.email.toLowerCase() === String(sender?.email || '').toLowerCase())
  return {
    name: staff?.name || String(sender?.name || '').trim() || 'TechnoMed',
    role: staff?.role || '',
    contact: [staff?.phone, staff?.email || sender?.email].filter(Boolean).join(' · ')
  }
}

export function bookingSignature(sender) {
  const staff = STAFF.find(s => s.email.toLowerCase() === String(sender?.email || '').toLowerCase())
  const name = staff?.name || String(sender?.name || '').trim()
  const lines = [name, staff?.role, 'TechnoMed Pty Ltd', 'Hobart, Tasmania',
    [staff?.phone, staff?.email || sender?.email].filter(Boolean).join(' · ')].filter(Boolean)
  const text = ['', 'Kind regards,', '', ...lines].join('\n')
  const html = signoff({ closing: 'Kind regards,', ...personSignoff(sender) })
  return { text, html }
}

/**
 * A resupply that did not all arrive, told to the supplier (Brent, 18 Dec
 * 2026): from the rep who scanned it (so the copy lands in their Gmail Sent),
 * replies to them, admin@ copied — the draft from api/_resupplyNotice.js,
 * as the rep left it.
 */
export async function sendResupplyNotice({ to, cc, subject, text, sender, caseId, label = 'Resupply not received' }) {
  const sig = bookingSignature(sender)
  return send({
    kind: 'notification',
    to, cc, subject, caseId, sender, label,
    replyTo: sender?.email || undefined,
    html: shellFromText({ label: 'Resupply not received', text, signature: sig.html }),
    text: `${text}\n${sig.text}`
  })
}

export async function sendBookingNotice({ to, cc, subject, html, text, sender, caseId, attachments = [], label = '', badge = '', headers }) {
  const sig = bookingSignature(sender)
  const lower = a => String(a).toLowerCase()
  const addressed = new Set((to || []).map(lower))
  const copies = [...new Set([...(cc || []), BOOKINGS_INBOX].filter(a => !addressed.has(lower(a))).map(String))]
  return send({
    kind: 'notification',
    to, cc: copies, subject, caseId, sender, label,
    // The portal's one letterhead, labelled for what this is (New booking,
    // Loan set request …). Plain text — an edited draft — becomes paragraphs.
    html: html
      ? emailShell({ label: badge || 'Notice', body: `${html}\n${sig.html}` })
      : shellFromText({ label: badge || 'Notice', text, signature: sig.html }),
    text: `${String(text || '').replace(/\s+$/, '')}\n${sig.text}`,
    attachments, headers,
    replyTo: [sender?.email, BOOKINGS_INBOX].filter(Boolean)
  })
}

/**
 * An event invitation or reminder (api/_events.js), sent as the organiser so a
 * reply reaches them. The label names the event, never a guest.
 */
export async function sendEventEmail({ to, subject, html, text, sender, label }) {
  return send({
    kind: 'event', to, subject, sender, label: label || subject,
    html, text, replyTo: sender?.email ? [sender.email] : undefined
  })
}

/**
 * What is in situ, a week before the case, to the team leader on shift
 * (Brent, 17 Nov 2026). Names the surgeon, operation, hospital and day — never
 * the patient, like the other staff reminders. See api/_inSitu.js.
 */
export async function sendInSituAlert({ to, case: c, answer }) {
  const hospital = c.hospital === 'CLV' ? 'Calvary' : (c.hospital || '')
  const day = new Date(`${c.date}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const caseLine = [c.surgeon, c.operation, hospital, day].filter(Boolean).join(' · ')
  const confirmed = answer?.confirmed
    ? `Confirmed by ${answer.confirmed.by}: ${({ same: 'same patient', 'not-this-patient': 'not this patient', 'none-confirmed': 'checked, nothing found' })[answer.confirmed.answer] || answer.confirmed.answer}.`
    : 'Not confirmed by a rep yet — please check it with the rep on this case.'
  const sentence = answer?.sentence || 'Could not be looked up.'
  const intro = 'A case in a week needs what is already in the patient known before the day:'
  const text = [intro, '', caseLine, `Why: ${c.inSitu}`, '', `In situ: ${sentence}`, confirmed, '',
    'Open the booking in the portal to see it or confirm it.', PORTAL_URL].join('\n')
  const html = emailShell({
    label: 'In situ check',
    body: [
      para(intro),
      factsPanel([['Case', caseLine], ['Why', c.inSitu], ['In situ', sentence], ['Confirmed', confirmed]]),
      button('Open the portal', PORTAL_URL),
      signoff()
    ].join('\n')
  })
  return send({
    kind: 'notification', to: [to],
    label: `In situ check · ${caseLine}`,
    subject: `In situ check, one week out — ${caseLine}`,
    html, text
  })
}

/** A self-funding case tomorrow, to the team leader (api/_selfFundingAlert.js).
 *  The patient's surname in the body (not the label or subject); the quote
 *  PDF, where the portal filed one, is attached. */
export async function sendSelfFundingAlert({ to, case: c, quoteNumber, quote }) {
  const hospital = c.hospital === 'CLV' ? 'Calvary' : (c.hospital || '')
  const day = new Date(`${c.date}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const caseLine = [c.surgeon, c.operation, hospital, day].filter(Boolean).join(' · ')
  const intro = 'A self-funding case is on tomorrow. The patient is paying for it, so make sure the rep on the case knows before the day.'
  const quoteText = quoteNumber
    ? `Quote ${quoteNumber} was sent to the patient${quote ? ' — attached' : ''}.`
    : 'Marked self funding on the booking.'
  // The patient's surname, as the usage email carries it (Brent, 9 Dec 2026:
  // "why doesn't the email … name the patient?") — internal, to the leader.
  // Never in the label, which the sent-email log keeps.
  const patient = String(c.patient || '').trim()
  const text = [intro, '', ...(patient ? [`Patient: ${patient}`] : []), caseLine, quoteText, '', 'Open the booking in the portal to see it.', PORTAL_URL].join('\n')
  const html = emailShell({
    label: 'Self funding',
    body: [
      para(intro),
      factsPanel([...(patient ? [['Patient', patient]] : []), ['Case', caseLine], ['Quote', quoteText]]),
      button('Open the portal', PORTAL_URL),
      signoff()
    ].join('\n')
  })
  return send({
    kind: 'notification', to: [to],
    label: `Self funding · ${caseLine}`,
    subject: `Self-funding case tomorrow — ${caseLine}`,
    html, text,
    attachments: quote ? [quote] : []
  })
}

/** "Usage not sent" (Task 11) — to a rep, or to the team leader the next morning. */
export async function sendUsageReminderEmail({ to, firstName, lines, escalation = false }) {
  const intro = escalation
    ? `These cases from yesterday still have no usage sent:`
    : `Hi ${firstName}, these cases of yours today have no usage sent yet:`
  const text = [intro, '', ...lines.map(l => `• ${l}`), '',
    'Send it from Scan in the portal, or open the booking and tap "No usage" if there was none.',
    PORTAL_URL].join('\n')
  const html = emailShell({
    label: 'Usage reminder',
    body: [
      para(intro),
      bullets(lines),
      para('Send it from Scan in the portal, or open the booking and tap "No usage" if there was none.'),
      button('Open the portal', PORTAL_URL),
      signoff()
    ].join('\n')
  })
  return send({
    kind: 'notification', to: [to],
    label: escalation ? 'Reminder: usage still not sent from yesterday' : 'Reminder: usage not sent yet today',
    subject: escalation ? 'Usage still not sent from yesterday' : 'Usage not sent yet today',
    html, text
  })
}

// ─── The draft pay run (Brent, 29 Nov 2026) ──────────────────────────────────
// One email to Brent when the portal has made the draft pay run, one if it
// could not, and one only if a banked TOIL balance does not match after he
// posts it. No pay amounts, no patients.
const PAY_RUN_TO = String(process.env.PAY_RUN_EMAIL || 'brenton@technomed.com.au').trim()

export async function sendPayRunEmail({ kind, start, end, missing = [], filled = {}, error, mismatches = [] }) {
  const range = end ? `${start} to ${end}` : `the fortnight from ${start}`
  let label, subject, title, tone, lines
  if (kind === 'ready') {
    label = 'Pay run ready'; tone = 'success'
    subject = `Draft pay run ready in Xero — ${range}`
    title = 'The draft pay run is in Xero, ready for you to approve and post.'
    lines = [
      ...(filled.done?.length ? [`Added to payslips: ${filled.done.join('; ')}`] : []),
      ...(filled.failed?.length ? [`Could not add yet (the portal keeps trying while the pay run is a draft): ${filled.failed.join('; ')}`] : []),
      ...(missing.length ? [`No timesheet from: ${missing.join(', ')} — salaried pay goes as normal; anything else for them is not in this pay run.`] : ['Every timesheet is in it.'])
    ]
  } else if (kind === 'error') {
    label = 'Pay run'; tone = 'danger'
    subject = `Draft pay run not made — ${range}`
    title = 'The portal could not make the draft pay run.'
    lines = [String(error || ''), 'Make it in Xero (Payroll → Pay runs → Add pay run); the portal will find it and add the TOIL and payslip items to it within the hour.']
  } else {
    label = 'Pay run'; tone = 'danger'
    subject = `TOIL balance to check — ${range}`
    title = 'After the pay run was posted, a TOIL balance does not match.'
    lines = mismatches
  }
  return send({
    to: [PAY_RUN_TO],
    kind: 'notification',
    label: subject,
    subject,
    html: emailShell({ label, banner: { tone, title }, body: [bullets(lines), signoff()].join('\n') }),
    text: `${title}\n\n${lines.map(l => `- ${l}`).join('\n')}`
  })
}

// ─── INCIDENT REPORT (Brent, 1 Dec 2026) ───────────────────
// Written from the reporter's taps and edited by them (src/incidents/model.js),
// sent as them so a reply reaches the person who was there. The subject
// carries the patient's surname, as a usage email's does, so the log keeps a
// label without it.
export async function sendIncidentEmail({ to, cc, subject, greeting, title, text, attachments, sender, incidentId, label }) {
  const html = emailShell({
    label: 'Incident report',
    body: [
      para(`Hi ${greeting || 'team'},`),
      para(title, { strong: true }),
      ...String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(b => b.trim()).filter(Boolean).map(b => para(b)),
      signoff({ closing: 'Kind regards,', ...personSignoff(sender) })
    ].join('\n')
  })
  const plain = [`Hi ${greeting || 'team'},`, '', title, '', String(text || ''), '', 'Kind regards,', personSignoff(sender).name].join('\n')
  return send({
    to, cc, kind: 'incident', caseId: incidentId,
    label: label || 'Incident report',
    subject, html, text: plain, attachments, sender, replyTo: sender?.email
  })
}

// ─── ON-CALL SWAPS ─────────────────────────────────────────
// A swap asked for, answered, or made (Brent, 5 Dec 2026). The body is built by
// api/_onCallSwaps.js on the letterhead; the subject names staff only, so it
// is the log label too.
export async function sendOnCallEmail({ to, cc, subject, html, text }) {
  return send({ kind: 'oncall', to, cc, subject, html, text, label: subject })
}
