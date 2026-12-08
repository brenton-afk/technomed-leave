// ─── What was changed in the portal, written onto the filed form ────────────
// Aimee, 7 Dec 2026: "any changes made in the 'resolve' area of usages should
// be updated on the saved dropbox form as well for billing". The filed scan is
// the photograph of the form, which cannot be edited — so a last page,
// "Corrections made in the portal", lists every difference between what was
// read off the form and what was filed and sent: a field changed, a code put
// right from the price list, a quantity entered in the portal because the
// form's was blank, a line left out. Billing reads the form and that page
// together.
//
// And the Boost / DTBV allograft form must be signed (Brent, 7 Dec 2026:
// "Don't let the usage be sent if the Boost allograft form, or the DTBV
// allograft form is not signed"): the reader says per page whether the
// signature space is filled in, and an unsigned form stops the usage.
//
// Pure, shared: api/usage/agent.js and the review screen.

const ITEM_FIELDS = [
  ['productName', 'name'],
  ['referenceCode', 'code'],
  ['size', 'size'],
  ['lotNumber', 'lot'],
  ['quantity', 'quantity']
]
const HEADER_FIELDS = [
  ['patientSurname', 'Patient'],
  ['surgeonSurname', 'Surgeon'],
  ['date', 'Date'],
  ['hospital', 'Hospital'],
  ['procedure', 'Procedure']
]

const s = v => String(v ?? '').trim()

/** What the form said, kept on the case when it is read. */
export function snapshotAsRead(caseRecord) {
  const asRead = {}
  for (const [key] of HEADER_FIELDS) asRead[key] = s(caseRecord[key])
  return {
    ...caseRecord,
    asRead,
    items: (caseRecord.items || []).map(it => ({
      ...it,
      asRead: Object.fromEntries([...ITEM_FIELDS.map(([k]) => [k, s(it[k])]), ['excluded', it.excluded === true]])
    }))
  }
}

const itemName = it => [s(it.productName) || s(it.description) || 'Item', s(it.size)].filter(Boolean).join(' ')
  + (s(it.referenceCode) ? ` (${s(it.referenceCode)})` : '')
const shown = v => (s(v) ? `"${s(v)}"` : 'blank')

/** One line per difference, in form order. Empty when nothing was changed. */
export function portalCorrections(record) {
  const lines = []
  const before = record?.asRead || {}
  for (const [key, label] of HEADER_FIELDS) {
    if (key in before && s(before[key]) !== s(record[key])) {
      lines.push(`${label}: ${shown(before[key])} on the form, filed as ${shown(record[key])}`)
    }
  }
  for (const it of record?.items || []) {
    const was = it.asRead
    if (!was) {
      if (!it.excluded) lines.push(`${itemName(it)}: added in the portal — not on the form as read`)
      continue
    }
    if (it.excluded && !was.excluded) {
      lines.push(`${itemName(it)}: left out — not billed`)
      continue
    }
    if (it.excluded) continue
    if (s(it.codeAsRead) && s(it.codeAsRead) !== s(was.referenceCode || it.referenceCode)) {
      // Put right from the price list before the rep saw it (src/usagePriceCheck.js).
      lines.push(`${itemName(it)}: code ${shown(it.codeAsRead)} on the form, put right from the price list`)
    }
    if (it.quantityEntered) {
      lines.push(`${itemName(it)}: quantity ${s(it.quantity)} entered in the portal — blank on the form`)
    }
    for (const [key, label] of ITEM_FIELDS) {
      if (key === 'quantity' && it.quantityEntered) continue
      if (s(was[key]) !== s(it[key])) {
        lines.push(`${itemName(it)}: ${label} changed from ${shown(was[key])} to ${shown(it[key])}`)
      }
    }
  }
  return lines
}

// ─── Signed allograft forms ──────────────────────────────────────────────────

const FORM_NAMES = { boost: 'Boost allograft tracking form', dtbv: 'DTBV allograft form' }

const unsigned = v => v === false || /^(false|no|unsigned)$/i.test(s(v))

/**
 * The allograft form pages whose signature space was read as empty.
 * readings: one extraction per page (in page order), or null for a whole read;
 * whole: the single extraction when the form was read at once.
 * Pages are 0-based in, 1-based out.
 */
export function unsignedForms({ readings = null, whole = null, boostPages = [], dtbvPages = [] } = {}) {
  const out = []
  const check = (pagesOf, form, wholeKey) => {
    for (const i of pagesOf) {
      const v = readings ? readings[i]?.formSigned : whole?.[wholeKey]
      if (unsigned(v)) out.push({ form, page: i + 1 })
    }
  }
  check(dtbvPages, 'dtbv', 'dtbvFormSigned')
  // The Boost tracking form does not need signing (Brent, 8 Dec 2026), so it
  // never stops a usage; `boostPages` is still taken so older callers work.
  return out
}

/** No allograft form has to be signed any more: the Boost tracking form
 *  from 8 Dec 2026, the DTBV form from 9 Dec 2026 (Brent: "No signing needed
 *  for DTBV. It just needs to be scanned"). Kept so records carrying
 *  `unsignedForms` from before are read as nothing to stop. */
export function mustSign() {
  return []
}

/** The sentence the rep is shown, and the server refuses with. */
export function unsignedMessage(forms) {
  const kinds = [...new Set((forms || []).map(f => f.form))].map(k => FORM_NAMES[k])
  if (!kinds.length) return ''
  const pages = forms.map(f => f.page).join(', ')
  return `The ${kinds.join(' and the ')} ${kinds.length > 1 ? 'are' : 'is'} not signed (page ${pages}). Get it signed, then scan it again — the usage cannot be sent until it is.`
}

// A Boost graft on the usage and no Boost tracking form in the scan (Brent,
// 8 Dec 2026: "stopped if a boost form wasn't scanned at all … to prevent the
// missed step of scanning the allograft tracking form. It doesn't need to be
// signed"). A form already sent for this case counts.
export function boostFormMissing(record) {
  const r = record || {}
  const hasBoost = (r.items || []).some(i => i?.distributorKey === 'device_boost' && !i.excluded)
  if (!hasBoost) return false
  if (Array.isArray(r.boostPages) && r.boostPages.length) return false
  const sent = r.emailsSent?.boost_tracking
  if (sent && (sent.ok || sent.sentAt)) return false
  return true
}

// The same for DTBV (Brent, 9 Dec 2026: "the usage should not go unless the
// DTBV allograft form is scanned as part of the usage"). A DTBV usage already
// sent (`emailsSent.dtbv`) carried the form, so it counts.
export function dtbvFormMissing(record) {
  const r = record || {}
  const hasDtbv = (r.items || []).some(i => i?.distributorKey === 'dtbv' && !i.excluded)
  if (!hasDtbv) return false
  if (Array.isArray(r.dtbvPages) && r.dtbvPages.length) return false
  const sent = r.emailsSent?.dtbv
  if (sent && (sent.ok || sent.sentAt)) return false
  return true
}

export const DTBV_FORM_MISSING = 'This usage has DTBV allograft on it but the DTBV allograft form was not in the scan. Scan the form with the usage before it can be sent.'

export const BOOST_FORM_MISSING = 'This usage has Boost on it but the Boost allograft tracking form was not in the scan. Scan the tracking form with the usage before it can be sent.'
