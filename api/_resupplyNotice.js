// ─── Telling a supplier what did not arrive (Brent, 18 Dec 2026) ────────────
// "Reps can write the words not received and then I want the portal to auto
// send the notification to the distributor that it was not received … The
// email should be drafted and then the rep should be able to adjust. It's
// from the rep who scanned it, they need to see it in their sent mail and
// admin must be cc'd"; "treat a wrong item as such but also ask in the email
// for the distributor to arrange a collection of the incorrect implant and
// ask them to send the correct one (always cc admin)".
//
// The draft is built here, from the saved resupply and its usage case. The
// recipients are the supplier's usage contacts (api/_distributors.js) and
// admin@ — never taken from the phone. Pure.

import { DISTRIBUTORS, distributorName } from './_distributors.js'
import { lineStatus } from './_resupply.js'

export const ADMIN_CC = 'admin@technomed.com.au'
export const NOTICE_LABEL = 'Resupply not received'
/** The not-received emails and the tracker's awaiting list start with 2027's cases. */
export const RESUPPLY_TRACK_FROM = '2027-01-01'

const str = v => (v == null ? '' : String(v)).trim()
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const longDate = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : ''
const HOSPITAL = { CLV: 'Calvary', RHH: 'Royal Hobart Hospital' }

/** Does this case take part? Only cases from RESUPPLY_TRACK_FROM. */
export const tracked = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') && date >= RESUPPLY_TRACK_FROM

/** The supplier's contacts: Device's Boost desk and implants desk are the same people. */
export function noticeRecipients(distributorKey) {
  const d = DISTRIBUTORS[distributorKey] || (distributorKey === 'device_boost' ? DISTRIBUTORS.device : null)
  return { to: [...(d?.to || [])], cc: [ADMIN_CC] }
}

const lineText = l => [str(l.referenceCode), str(l.description)].filter(Boolean).join(' — ') || 'an item'

/**
 * The draft: { to, cc, subject, text, missing, wrong } or null when nothing on
 * this paper needs telling. `record` is the usage case (surname, date,
 * surgeon, hospital); `entry` the saved resupply.
 */
export function resupplyNoticeDraft({ record, entry }) {
  const lines = entry?.lines || []
  const missing = lines.filter(l => lineStatus(l) === 'notReceived')
  const wrong = lines.filter(l => lineStatus(l) === 'wrong')
  if (!missing.length && !wrong.length) return null
  const key = entry.distributorKey
  const company = DISTRIBUTORS[key]?.name || distributorName(key) || entry.distributor || 'your team'
  const surname = str(record?.patientSurname) || 'the patient'
  const day = longDate(record?.date)
  const surgeon = str(record?.surgeonSurname)
  const hospital = HOSPITAL[str(record?.hospital)] || str(record?.hospital)
  const doc = [str(entry.documentNumber) && `document ${str(entry.documentNumber)}`, longDate(entry.documentDate) && `dated ${longDate(entry.documentDate)}`].filter(Boolean).join(', ')
  const what = [missing.length && 'not received', wrong.length && 'wrong item'].filter(Boolean).join(' / ')
  const subject = `Resupply ${what} – ${[surname, day, surgeon, str(record?.hospital)].filter(Boolean).join(' ')}`

  const out = [`Hi ${company} team,`, '']
  out.push(`We have checked in your resupply for the case below${doc ? ` (${doc})` : ''} and something is not right.`, '')
  out.push(`Patient: ${surname}`)
  if (day) out.push(`Surgery date: ${day}`)
  if (surgeon) out.push(`Surgeon: ${surgeon}`)
  if (hospital) out.push(`Hospital: ${hospital}`)
  if (missing.length) {
    out.push('', 'Marked as sent on your paperwork but not received:')
    for (const l of missing) out.push(`• ${lineText(l)} × ${Number(l.quantity) || 1}`)
    out.push('', 'Could you please check and send these through, or let us know when to expect them?')
  }
  if (wrong.length) {
    out.push('', 'Wrong item received:')
    for (const l of wrong) out.push(`• We received ${lineText(l)}${l.wrongFor ? `, but the item used was ${[str(l.wrongFor), str(l.wrongForName)].filter(Boolean).join(' — ')}` : ''}.`)
    out.push('', 'Could you please arrange collection of the incorrect implant and send the correct one?')
  }
  out.push('', 'Thank you.')
  const to = noticeRecipients(key)
  return { ...to, subject, text: out.join('\n'), missing: missing.length, wrong: wrong.length }
}
