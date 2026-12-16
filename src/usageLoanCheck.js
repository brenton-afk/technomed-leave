// ─── Loan stock must be marked LOAN on the usage (Brent, 13 Nov 2026) ────────
// "If a kit is booked as distributor loan in the portal, the portal should
// flag if the rep has forgotten to put loan stamps on the usage sheet, or if
// it says consignment on the usage the portal should flag with the rep that it
// should be marked as loan." The Munro case went to Device marked consignment
// when it came from Device's loan set, which reads as "restock our shelf".
//
// The booking's kit line says which systems are a Distributor Loan
// ("Mariner (Distributor Loan) / Shoreline (Consignment)"). The form reader
// says, per sticker, what is written or stamped against it (`stockMarking`:
// loan | consignment | ''). A line from a loan system that is not marked LOAN
// is flagged; the rep stamps the form and confirms before it can be sent.
// Shared by the review screen and the save. Pure.

import { parseKitSupplies } from './clinicalPlan/kitSupply.js'
import { inventoryFor } from './clinicalPlan/inventory.js'

const textOf = it => [it?.productName, it?.description].filter(Boolean).join(' ')

/** The systems the booking has as a distributor loan, and the rest. */
function bookedSupplies(kit) {
  const entries = parseKitSupplies(kit).filter(e => !e.navigation)
  const loans = []
  const others = []
  for (const e of entries) {
    const inv = inventoryFor(e.system)
    if (!inv) continue
    ;(e.supply === 'Distributor Loan' ? loans : others).push(inv)
  }
  return { loans, others }
}

/** What TechnoMed's stamp on a line says, as read: 'loan' (red LOAN), 'consignment' (blue CONSIGNMENT) or ''. */
export function markingOf(item) {
  const m = String(item?.stockMarking || '').toLowerCase()
  if (/loan/.test(m)) return 'loan'
  if (/consign|\bcons\b/.test(m)) return 'consignment'
  return ''
}

/**
 * Lines that came from a distributor's loan set but are not marked LOAN,
 * grouped by system and by what is wrong. Empty when the booking has no
 * distributor loan, or nothing is wrong.
 */
export function loanStampFlags(items = [], kit = '') {
  const { loans, others } = bookedSupplies(kit)
  if (!loans.length) return []
  const groups = new Map()
  for (const item of items) {
    if (!item || item.excluded || item.stockChosen || item.distributorKey === 'device_boost') continue
    const inv = inventoryFor(textOf(item))
    let loan = inv && loans.includes(inv) ? inv : null
    if (!inv) {
      // A line naming no system: the loan system of its distributor, when the
      // booking has only that one system from them.
      const same = loans.filter(l => l.distributor && l.distributor === item.distributorKey)
      if (same.length === 1 && !others.some(o => o.distributor === item.distributorKey)) loan = same[0]
    }
    if (!loan) continue
    const mark = markingOf(item)
    if (mark === 'loan') continue
    const problem = mark === 'consignment' ? 'consignment' : 'no-stamp'
    const key = `${loan.system}|${problem}`
    if (!groups.has(key)) groups.set(key, { system: loan.system, problem, itemIds: [] })
    groups.get(key).itemIds.push(item.id)
  }
  return [...groups.values()].map(g => ({
    ...g,
    count: g.itemIds.length,
    message: g.problem === 'consignment'
      ? `${g.system} was booked as a distributor loan, but the form says consignment for ${g.itemIds.length === 1 ? '1 item' : `${g.itemIds.length} items`}. Cross it out and mark ${g.itemIds.length === 1 ? 'it' : 'them'} LOAN.`
      : `${g.system} was booked as a distributor loan, but ${g.itemIds.length === 1 ? '1 item has' : `${g.itemIds.length} items have`} no LOAN stamp. Stamp ${g.itemIds.length === 1 ? 'it' : 'them'} LOAN on the form.`
  }))
}

// ─── LOAN read on the form, consignment on the booking (Toni, 19 Nov 2026) ───
// "The referral to loan in both the summary and the csv file, isn't that
// incorrect for this case? … Mariner RHH. Worried this will cause resupply
// issues." Mariner is consigned at RHH; the form was read as LOAN. When the
// booking has a system as consignment (Consignment, RHH Loan, Calvary Loan)
// and lines of it read LOAN, the rep says which it is before it is sent.

const CONSIGNED = new Set(['Consignment', 'RHH Loan', 'Calvary Loan'])

/** Lines read as LOAN whose system the booking has as consignment, by system. */
export function stockConflicts(items = [], kit = '') {
  const consigned = parseKitSupplies(kit).filter(e => !e.navigation && CONSIGNED.has(e.supply))
    .map(e => inventoryFor(e.system)).filter(Boolean)
  if (!consigned.length) return []
  const groups = new Map()
  for (const item of items) {
    if (!item || item.excluded || item.stockChosen || item.distributorKey === 'device_boost' || markingOf(item) !== 'loan') continue
    const inv = inventoryFor(textOf(item))
    let hit = inv && consigned.includes(inv) ? inv : null
    if (!inv) {
      const same = consigned.filter(c => c.distributor && c.distributor === item.distributorKey)
      if (same.length === 1) hit = same[0]
    }
    if (!hit) continue
    if (!groups.has(hit.system)) groups.set(hit.system, { system: hit.system, itemIds: [] })
    groups.get(hit.system).itemIds.push(item.id)
  }
  return [...groups.values()].map(g => ({
    ...g,
    count: g.itemIds.length,
    message: `The form reads LOAN for ${g.itemIds.length === 1 ? '1 item' : `${g.itemIds.length} items`} of ${g.system}, but the booking has ${g.system} as consignment.`
  }))
}

/** The items with those lines set to consignment ("It's consignment"). */
export function asConsignment(items = [], conflicts = []) {
  const ids = new Set(conflicts.flatMap(c => c.itemIds))
  return items.map(it => (ids.has(it.id) ? { ...it, stockMarking: 'consignment' } : it))
}

// ─── Loan or consignment, on the usage sheet (Brent, 13 Nov 2026) ────────────
// "If it's marked as consignment that should be included in the usage
// templates (as well as Loan being mentioned)." Each line's stock: what the
// form says against it; else what the booking has its system as; else
// nothing. A line flagged above and confirmed by the rep is Loan.

const SUPPLY_STOCK = { 'Distributor Loan': 'Loan', Consignment: 'Consignment', 'RHH Loan': 'Consignment', 'Calvary Loan': 'Consignment' }

/** 'Loan', 'Consignment' or '' for one line. */
export function stockFor(item, kit = '') {
  const mark = markingOf(item)
  if (mark) return mark === 'loan' ? 'Loan' : 'Consignment'
  if (!item) return ''
  // Boost is consigned to TechnoMed (Brent, 13 Nov 2026) — never a loan set.
  if (item.distributorKey === 'device_boost') return 'Consignment'
  const entries = parseKitSupplies(kit).filter(e => !e.navigation && e.supply)
    .map(e => ({ inv: inventoryFor(e.system), supply: e.supply })).filter(e => e.inv)
  const inv = inventoryFor(textOf(item))
  let hit = inv ? entries.find(e => e.inv === inv) : null
  if (!inv) {
    const same = entries.filter(e => e.inv.distributor && e.inv.distributor === item.distributorKey)
    if (same.length === 1) hit = same[0]
  }
  return (hit && SUPPLY_STOCK[hit.supply]) || ''
}

/** The items with `stock` set, for filing and the sheets. */
export function withStock(items = [], kit = '', loanConfirmed = false) {
  const flagged = new Set(loanConfirmed ? loanStampFlags(items, kit).flatMap(f => f.itemIds) : [])
  return items.map(it => ({ ...it, stock: flagged.has(it.id) ? 'Loan' : stockFor(it, kit) }))
}

// ─── The rep says Loan or Consignment, system by system (Brent, 16 Dec 2026) ──
// "We used consignment instruments and loan implants" — Freshney's Global BMD
// cages came from a loan bank E4 sent alongside the consigned instrument kit;
// the usage said consignment because the booking did. The usage follows what
// is on the stickers, and the rep can always say which it is. A choice made
// here (`stockChosen`) is the answer: the stamp checks above leave it alone.

/** Each system (else distributor) on the usage, with the stock it will be sent as. */
export function stockGroups(items = [], kit = '') {
  const groups = new Map()
  for (const item of items) {
    if (!item || item.excluded || item.distributorKey === 'device_boost' || item.distributorKey === 'dtbv') continue
    const inv = inventoryFor(textOf(item))
    const label = inv?.system || item.distributor || ''
    if (!label) continue
    if (!groups.has(label)) groups.set(label, { label, itemIds: [], stocks: new Set() })
    const g = groups.get(label)
    g.itemIds.push(item.id)
    g.stocks.add(item.stockChosen ? (markingOf(item) === 'loan' ? 'Loan' : 'Consignment') : stockFor(item, kit))
  }
  return [...groups.values()].map(g => {
    const stocks = [...g.stocks]
    return { label: g.label, itemIds: g.itemIds, count: g.itemIds.length,
      stock: stocks.length === 1 ? stocks[0] : stocks.filter(Boolean).length > 1 ? 'mixed' : (stocks.find(Boolean) || '') }
  })
}

/** Those lines set to 'loan' or 'consignment' by the rep. */
export function withStockChoice(items = [], itemIds = [], choice = 'loan') {
  const ids = new Set(itemIds)
  return items.map(it => (ids.has(it.id) ? { ...it, stockMarking: choice === 'loan' ? 'loan' : 'consignment', stockChosen: true } : it))
}

