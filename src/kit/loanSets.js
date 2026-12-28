// ─── Loan sets in the kit room and the "after this case" question ───────────
// Brent, 13 Dec 2026: E4's Reform loan set sat on the Calvary shelf in the
// kit room long after it went back. The usage's kit question read only the
// booking, and its "back to E4" answer never touched the kit room. These
// rules tie the two together. Pure — the store is in api/_kits.js.

import { inventoryFor } from '../clinicalPlan/inventory.js'

const sysOf = s => (inventoryFor(s)?.system || String(s || '')).toLowerCase().replace(/\s+/g, ' ').trim()
const surnameKey = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '')

/** A set that is on loan where it is: a distributor's loan set, or one of ours away from home. */
export function isOnLoan(kit) {
  if (!kit) return false
  if (kit.kind === 'loan') return true
  return kit.kind === 'floating' && Boolean(kit.at) && kit.at !== kit.home
}

/** Where the set is now. */
export const placeOf = kit => kit?.at || kit?.home || ''

/** The case the kit room has the set down for (and the one after). */
function heldSurnames(kit) {
  const out = []
  let held = kit?.away?.surname ? kit.away : kit?.heldFor
  while (held) { if (held.surname) out.push(surnameKey(held.surname)); held = held.then }
  return out
}

/**
 * The loan set the kit room has for this case's system: one held for this
 * patient first, else the only loan set of that system at the case's hospital.
 */
export function loanSetFor(kits = [], { site, system, surname }) {
  const want = sysOf(system)
  const sets = kits.filter(k => isOnLoan(k) && sysOf(k.system) === want)
  const me = surnameKey(surname)
  const mine = me ? sets.find(k => heldSurnames(k).includes(me)) : null
  if (mine) return mine
  const here = sets.filter(k => placeOf(k) === site)
  return here.length === 1 ? here[0] : null
}

/**
 * The case's supplies with the kit room's loan sets added: a system booked
 * with no supply at a hospital where the kit room has a loan set of it is on
 * that set; a loan set held for this patient whose system is not on the
 * booking is added. A supply a person wrote is never changed.
 */
export function suppliesWithLoanSets(theCase, kits = [], site) {
  const supplies = [...(theCase?.supplies || [])]
  const supplyOf = k => (k.kind === 'loan' ? 'Distributor Loan' : 'TM Loan')
  const out = supplies.map(s => {
    if (s.supply) return s
    const set = loanSetFor(kits, { site, system: s.system, surname: theCase.patient })
    return set ? { ...s, supply: supplyOf(set) } : s
  })
  const me = surnameKey(theCase?.patient)
  for (const k of kits.filter(isOnLoan)) {
    if (!me || !heldSurnames(k).includes(me)) continue
    if (out.some(s => sysOf(s.system) === sysOf(k.system))) continue
    out.push({ system: k.system, supply: supplyOf(k) })
  }
  return out
}

/** A loan set still out whose case (and the one after) has passed. */
export function looseLoanSets(kits = [], today) {
  return kits.filter(isOnLoan).map(k => {
    let held = k.away?.caseDate ? k.away : k.heldFor
    let last = ''
    while (held) { if (held.caseDate && held.caseDate > last) last = held.caseDate; held = held.then }
    const since = String(k.away?.since || '').slice(0, 10)
    return { id: k.id, name: k.name, system: k.system, kind: k.kind, at: placeOf(k), lastCase: last, since,
      stale: last ? last < today : true }
  })
}

/**
 * Trays away from their own set (Brent, 21 Dec 2026: "the kit room should then
 * flag that there are trays at RHH and that they need to be returned"). One
 * entry per set and place, with the case they went for; `stale` once that case
 * has passed, or when they went for no case.
 */
export function traysAway(kits = [], today) {
  const out = []
  for (const k of kits) {
    const groups = new Map()
    for (const [tray, p] of Object.entries(k.trayAt || {})) {
      if (!p?.at || p.at === placeOf(k)) continue
      const key = `${p.at}|${p.caseDate || ''}|${p.surname || ''}`
      if (!groups.has(key)) groups.set(key, { kitId: k.id, kitName: k.kitLabel || k.name, system: k.system, home: k.home, setAt: placeOf(k),
        at: p.at, trays: [], caseDate: p.caseDate || '', surname: p.surname || '', since: String(p.since || '').slice(0, 10) })
      groups.get(key).trays.push(tray)
    }
    for (const g of groups.values()) out.push({ ...g, stale: g.caseDate ? g.caseDate < today : true })
  }
  return out
}
