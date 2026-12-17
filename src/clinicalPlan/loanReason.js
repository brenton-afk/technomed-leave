// ─── Why a case is on a loan set, and when the shelf set comes free ─────────
// Toni, 17 Dec 2026: two Mariner cases at Calvary on one day — the second was
// put on a distributor loan because the first had the consignment set. "Does
// the portal also know to prompt a cancellation of the distributor loan set if
// the earlier Consignment booking gets cancelled? … include details about WHY
// a loan set has been booked."
//
// Two rules, both pure:
//   loanReasonLines — when a booking newly has a system on a loan supply,
//     a line saying why: "Why a loan: Mariner — Calvary's consignment set is
//     in use for pt Tucker". Written into the booking's notes.
//   freedShelfOffers — after a case leaves a day (cancelled, deleted, moved,
//     or its kit changed), every live case left at that hospital on a loan of
//     a system whose shelf set is now free. Offered to a person as a question;
//     nothing moves until they say so.

import { parseKitSupplies, setSupply } from './kitSupply.js'
import { inventoryFor, consignedAt, siteCode } from './inventory.js'

export const LOAN_REASON_PREFIX = 'Why a loan:'
const SITE_NAMES = { CLV: 'Calvary', RHH: 'RHH' }
const isLoan = supply => /loan/i.test(String(supply || ''))

function sameItem(entry, item) {
  return entry?.system && !entry.navigation && inventoryFor(entry.system) === item
}

/** The day's live cases at a site drawing on the shelf set of this system. */
function shelfHolders(sameDay, site, item) {
  return (sameDay || []).filter(c => !c.cancelled && siteCode(c.hospital) === site
    && (c.supplies || parseKitSupplies(c.kit)).some(x => sameItem(x, item) && !isLoan(x.supply)))
}

const names = list => {
  const pts = list.map(c => `pt ${c.patient}`).filter(n => n !== 'pt undefined' && n !== 'pt ')
  if (!pts.length) return 'another case'
  return pts.length === 1 ? pts[0] : `${pts.slice(0, -1).join(', ')} and ${pts[pts.length - 1]}`
}

/**
 * A line per system the portal moved from no supply to a loan.
 * @param before the kit line as typed; after, as the portal supplied it.
 * @param sameDay the day's other bookings ({ patient, hospital, cancelled, supplies }).
 */
export function loanReasonLines({ before, after, hospital, sameDay = [] } = {}) {
  const site = siteCode(hospital)
  if (!site) return []
  const was = parseKitSupplies(before)
  const lines = []
  for (const e of parseKitSupplies(after)) {
    if (!isLoan(e.supply) || e.navigation) continue
    // New on this booking — set by the portal or chosen by a person (the
    // "distributor loan or borrow the RHH kit?" question). One already there
    // keeps the reason it was given.
    const prior = was.find(w => w.system.toLowerCase() === e.system.toLowerCase())
    if (prior && String(prior.supply || '').toLowerCase() === String(e.supply).toLowerCase()) continue
    const item = inventoryFor(e.system)
    if (!item) continue
    const place = SITE_NAMES[site] || site
    const held = consignedAt(item, site, e.system)
    const holders = shelfHolders(sameDay, site, item)
    let why
    if (held > 0 && holders.length >= held) {
      why = `${place}'s consignment set${held > 1 ? 's are' : ' is'} in use for ${names(holders)} that day`
    } else if (held === 0) {
      why = `${place} has no ${e.system} set of its own`
    } else continue
    lines.push(`${LOAN_REASON_PREFIX} ${e.system} — ${why}`)
  }
  return lines
}

/** The reason lines a booking's notes carry, by system. */
export function loanReasonsIn(notes) {
  const out = {}
  for (const line of String(notes || '').split('\n')) {
    const m = line.trim().match(/^Why a loan:\s*(.+?)\s+—\s+(.+)$/i)
    if (m) out[m[1].toLowerCase()] = m[2]
  }
  return out
}

/** Notes with these reason lines put in, replacing any for the same system. */
export function notesWithLoanReasons(notes, lines = []) {
  if (!lines.length) return String(notes || '')
  const systems = new Set(lines.map(l => (l.match(/^Why a loan:\s*(.+?)\s+—/i)?.[1] || '').toLowerCase()))
  const kept = String(notes || '').split('\n')
    .filter(l => !systems.has((l.trim().match(/^Why a loan:\s*(.+?)\s+—/i)?.[1] || '#').toLowerCase()))
  return [...kept.filter((l, i) => l.trim() || i < kept.length - 1), ...lines].join('\n').replace(/^\n+/, '')
}

/** Notes without the reason line for this system. */
export function notesWithoutLoanReason(notes, system) {
  const key = String(system || '').toLowerCase()
  return String(notes || '').split('\n')
    .filter(l => (l.trim().match(/^Why a loan:\s*(.+?)\s+—/i)?.[1] || '#').toLowerCase() !== key)
    .join('\n')
}

/**
 * Live cases at this site on a loan of a system whose shelf set is now free.
 * @param bookings the day's bookings as bookingsOnCalendar gives them, each
 *   with { id, patient, surgeon, hospital, cancelled, supplies, notes? }.
 * @returns [{ eventId, patient, surgeon, system, supply, place, reason }]
 */
export function freedShelfOffers(bookings = [], hospital) {
  const site = siteCode(hospital)
  if (!site) return []
  const live = bookings.filter(c => !c.cancelled && siteCode(c.hospital) === site)
  const offers = []
  const taken = new Map()
  for (const c of live) {
    for (const e of c.supplies || []) {
      if (!isLoan(e.supply) || e.navigation) continue
      const item = inventoryFor(e.system)
      if (!item) continue
      const held = consignedAt(item, site, e.system)
      if (!(held > 0)) continue
      const key = item.system
      const used = (taken.get(key) || 0) + shelfHolders(live, site, item).length
      if (used >= held) continue
      taken.set(key, (taken.get(key) || 0) + 1)
      offers.push({
        eventId: c.id, patient: c.patient || '', surgeon: c.surgeon || '',
        system: e.system, supply: e.supply, place: SITE_NAMES[site] || site,
        reason: loanReasonsIn(c.notes)[e.system.toLowerCase()] || ''
      })
    }
  }
  return offers
}

/** The kit line with this system on the shelf set. */
export function kitOnShelf(kit, system) {
  return setSupply(kit, system, 'Consignment')
}
