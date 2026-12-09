// ─── Distributor routing for surgeon usage ────────────────────────────────────
// Which distributor a line item belongs to, who gets emailed about it, and what
// never belongs on a usage sheet at all. This is the module to edit when a
// distributor changes contacts or TechnoMed picks up a new system.

import { STAFF } from '../src/staffConfig.js'

export const DISTRIBUTORS = {
  signus: {
    name: 'Signus',
    to: ['J.Hanson@signus.com.au', 'A.Polites@signus.com.au']
  },
  device: {
    name: 'Device Technologies',
    to: ['dl_spine_marketing@device.com.au', 'ortho@device.com.au']
  },
  // The Boost usage goes to Device's spine/ortho desk for resupply, labelled
  // Boost. The Boost team at boost@ gets only the patient tracking form, on its
  // own (BOOST_TRACKING below) — sending them the usage too is how a Boost case's
  // graft came to be processed twice (Brent, 9 Nov 2026).
  device_boost: {
    name: 'Device Technologies Boost Allograft',
    to: ['dl_spine_marketing@device.com.au', 'ortho@device.com.au']
  },
  e4: {
    name: 'E4 Surgical',
    to: ['admin@e4surgical.com', 'eland@e4surgical.com']
  },
  kt: {
    name: 'KT Medical',
    to: ['kt@ktmedical.com.au', 'ben@ktmedical.com.au']
  },
  globus: {
    name: 'Nuvasive/Globus',
    to: ['customeraccounts@globusmedical.com', 'jlagoon@globusmedical.com', 'cmckenzie@globusmedical.com']
  },
  // With the DTBV allograft form (api/_dtbvPages.js): "to Ben Reynolds,
  // allograft@ and DTBV utilisation@ plus technomed admin … Just to those email
  // addresses please" (Brent, 26 Nov 2026). `cc` replaces the clinical team copy.
  dtbv: {
    name: 'Donor Tissue Bank of Victoria',
    to: ['dtbv.utilization@vifm.org', 'allograft@ktmedical.com.au', 'ben@ktmedical.com.au'],
    cc: ['admin@technomed.com.au']
  }
}

// Not a distributor send: the Boost patient tracking form, alone, to the Boost
// team, copied to admin@ — "tracking only", never a usage to resupply from.
export const BOOST_TRACKING = {
  key: 'boost_tracking',
  name: 'Boost tracking form',
  to: ['boost@device.com.au'],
  cc: ['admin@technomed.com.au']
}

// ─── Booking notifications ────────────────────────────────────────────────────
// Telling a distributor a case is booked is NOT asking them for a loan set, and
// the two must not be run together. Device said as much directly: a stream of
// booking notices would be read as a stream of loan requests and they could not
// keep up with either.
//
// So this is a separate list from the usage one above, with separate addresses —
// which is not tidiness. The addresses genuinely differ: Device's usage mail goes
// to dl_spine_marketing and ortho, while anything about a booking goes to the
// product managers. Wiring bookings to the usage list would have emailed the
// wrong people at every distributor.
//
// `notifyOnBooking: false` means exactly that — they are told nothing when a
// booking lands, and hear from us only about usage, or when a person decides a
// loan set is actually needed.
export const BOOKING_NOTIFY = {
  signus: {
    name: 'Signus',
    notifyOnBooking: true,
    to: ['J.Hanson@signus.com.au', 'A.Polites@signus.com.au']
  },
  e4: {
    name: 'E4 Surgical',
    notifyOnBooking: true,
    to: ['e4@e4surgical.com', 'bookings@e4surgical.com', 'eland@e4surgical.com']
  },
  atec: {
    name: 'ATEC Spine',
    notifyOnBooking: true,
    to: ['mcharlston@atecspine.com', 'Jpark@atecspine.com']
  },
  // Told about usage, never about a booking — by their own request.
  device: { name: 'Device Technologies', notifyOnBooking: false },
  // No booking notifications: tissue is ordered against a case, not stocked for
  // one, so a booking notice would be noise.
  dtbv: { name: 'Donor Tissue Bank of Victoria', notifyOnBooking: false },
  device_boost: { name: 'Device Technologies Boost Allograft', notifyOnBooking: false },
  globus: { name: 'Nuvasive/Globus', notifyOnBooking: false },
  kt: { name: 'KT Medical', notifyOnBooking: false }
}

// Not a distributor — a neurophysiology service booked alongside certain cases.
// Kept here because the booking flow has to reach them the same way.
export const NEUROPHYS = {
  name: 'Neurophys',
  to: ['info@neurophys.com.au']
}

/**
 * Which systems belong to which distributor.
 *
 * Replaces guessing from a product-name pattern, which was written for usage
 * line items — where the text is whatever is printed on an implant sticker — and
 * is too loose for routing a booking. "KT Lonestar" matched nothing at all, and
 * "Diplomat + E4" matched Signus and silently dropped the E4 request.
 *
 * Confirmed by Brent, 23 September. Deliberately not exhaustive: a system that
 * is not here produces "no distributor recognised", which is a question in the
 * review queue rather than a wrong email.
 */
export const SYSTEM_DISTRIBUTOR = [
  { key: 'signus', pattern: /\b(?:athlet|ascot|diplomat|mobis|cylox)\b/i },
  { key: 'device', pattern: /\b(?:mariner|shoreline)\b/i },
  // A bare "E4" counts: the RHH lists write "Diplomat + E4", meaning Diplomat
  // from Signus alongside E4 cages. Without it that booking routes to Signus
  // alone and the E4 half is silently lost.
  { key: 'e4', pattern: /\b(?:global\s*bmd\s*(?:plif|alif)|catenary|dakota(?:\s*acdf)?|reform(?:\s*cervical)?|e4)\b/i }
]

/**
 * Every distributor a booking's kit line names — not just the first.
 *
 * "Diplomat + E4" is two systems from two companies, and returning one of them
 * loses a request nobody knows is missing. Each gets its own notification naming
 * only its own kit.
 */
export function distributorsForKit(...fields) {
  const haystack = fields.filter(Boolean).join(' ')
  if (!haystack.trim()) return []
  return SYSTEM_DISTRIBUTOR.filter(rule => rule.pattern.test(haystack)).map(rule => rule.key)
}

/** TechnoMed's own stock — a real answer, not a failure to match. */
export function isOwnStock(...fields) {
  return /\btechno\s*med\b/i.test(fields.filter(Boolean).join(' '))
}

// Not a staff member — a shared mailbox, so it has no roster entry to carry.
const ADMIN_MAILBOX = 'admin@technomed.com.au'

// CC'd on every usage email. The sender is removed at send time so nobody is
// CC'd on their own message.
//
// Read off the roster rather than written out again here. It was a hardcoded list
// of five addresses, which is one of two places a clinical rep's email was
// written down — so correcting someone's address in staffConfig.js would have
// left them silently off every usage email, with nothing failing anywhere.
export const CLINICAL_TEAM_CC = [
  ...STAFF.filter(s => s.isClinicalTeam).map(s => s.email),
  ADMIN_MAILBOX
]

// Haemostatic agents and other peripherals are recorded by the hospital on the
// same form but are never TechnoMed implants — they must not reach a sheet.
// Floseal, TachoSil and Gelfoam are dropped from a scan altogether (Brent,
// 5 Nov 2026: "not TechnoMed related and do not need to be included").
const EXCLUDED_PRODUCT_PATTERNS = [
  /flo[\s-]*seal/i,
  /tacho[\s-]*sil/i,
  /surgicel/i,
  /spongistan/i,
  /gel[\s-]*foam/i,
  /tisseel/i,
  /arista/i,
  /bone\s*wax/i,
  /haemostat|hemostat/i,
  // Brent, 25 Nov 2026: "Floseal, Gel foam, Spongistan etc etc can be omitted
  // from all scans of resupply and usage" — the rest of the family too.
  /surgi[\s-]*flo/i,
  /avitene/i,
  /evicel/i,
  /gelita/i,
  /hemopatch|haemopatch/i,
  /veriset/i,
  // Brent, 26 Nov 2026: "Horizon weck clips and dermabond never need to be
  // included".
  /\bhorizon\b/i,
  /\bweck\b/i,
  /derma[\s-]*bond/i,
  // Brent, 9 Dec 2026: "ignore 'Patient bone graft used' on ANY usage it
  // means the surgeon has used autologous bone" — the patient's own bone is
  // nobody's product. Never an allograft, Boost or DBM line.
  /\bpatient'?s?\s+(own\s+)?bone(\s+graft)?\b/i,
  /\bautolog(ous|ue)\b/i,
  /\bauto[\s-]?graft/i
]

// Ordered most-specific-first: BOOST must beat the generic Device match, and
// the allograft rules must beat a bare "global" hit.
const DISTRIBUTOR_RULES = [
  { key: 'device_boost', pattern: /\bboost\b/i },
  { key: 'dtbv', pattern: /\bcbm\b|cancellous\s*bone\s*matrix|donor\s*tissue|\bdtbv\b|allograft/i },
  { key: 'signus', pattern: /signus|diplomat|athlet|ascot|mobis/i },
  { key: 'device', pattern: /mariner|shoreline|device\s*tech/i },
  // Global Biomedica (BMD) makes Catenary and the BMD cages; E4 distributes
  // them in Australia, so every one is E4's (Brent, 25 Nov 2026).
  { key: 'e4', pattern: /dakota|reform|catenary|e4\s*global|\be4\b|\bbmd\b|\bgbm\b|global\s*-?\s*bmd|global\s*-?\s*bio\s*-?\s*medica/i },
  // Orthofix is KT Medical's (Brent, 26 Nov 2026: "Orthofix implants go to KT
  // medical as per Firebird and Forza") — a line reading only "Orthofix" had
  // no distributor and was held for review.
  { key: 'kt', pattern: /kt\s*medical|\bktm\b|orthofix|firebird|forza|lone\s*star/i },
  { key: 'globus', pattern: /nuvasive|globus|x[\s-]?core|citadel|fortify|\bre-?line\b/i }
]

export function isExcludedProduct(...fields) {
  const haystack = fields.filter(Boolean).join(' ')
  return EXCLUDED_PRODUCT_PATTERNS.some(p => p.test(haystack))
}

// Resolves a line item to a distributor key from its product text. Returns null
// when nothing matches, which sends the item to manual review rather than
// guessing a distributor and emailing the wrong company.
export function detectDistributor(...fields) {
  const haystack = fields.filter(Boolean).join(' ')
  if (!haystack.trim()) return null
  for (const rule of DISTRIBUTOR_RULES) {
    if (rule.pattern.test(haystack)) return rule.key
  }
  return null
}

export function distributorName(key) {
  return DISTRIBUTORS[key]?.name || 'Unidentified'
}

// CC list for one sender: the clinical team minus the sender themselves.
export function ccFor(senderEmail) {
  const sender = (senderEmail || '').toLowerCase().trim()
  return CLINICAL_TEAM_CC.filter(e => e.toLowerCase() !== sender)
}

// Groups items by distributor so one email goes to each company with only
// their own products. Items that are excluded, unresolved, or still awaiting
// manual review are held back — they must never be emailed out.
export function groupByDistributor(items) {
  const groups = new Map()
  for (const item of items) {
    if (item.excluded) continue
    if (item.manualReview) continue
    if (!item.distributorKey || !DISTRIBUTORS[item.distributorKey]) continue
    if (!groups.has(item.distributorKey)) groups.set(item.distributorKey, [])
    groups.get(item.distributorKey).push(item)
  }
  return groups
}
