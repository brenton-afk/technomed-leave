import { inventoryFor, siteCode, askBeforeBorrowing, BORROW_QUESTION } from './inventory.js'
import { parseKitSupplies, formatKitSupplies } from './kitSupply.js'

// ─── RHH trauma kits on bookings already made (Brent, 10 Dec 2026) ───────────
// "The portal has auto booked the RHH Mariner kit for the second case … Ben is
// team leader so he now needs an option to unhook and rebook and you need to
// ask him the question so that he can rebook."
//
// A future, live Calvary booking whose kit has Mariner or Reform on "RHH Loan"
// and no line saying somebody confirmed it is not decided yet: the portal put
// it there before it knew to ask. The card says "RHH kit? Ask" and Edit
// booking asks the question, with Book a Distributor loan (the supply changes,
// so Save offers Device or E4 the loan request) or Keep the RHH kit (a notes
// line, "Mariner: RHH kit confirmed", and the question goes away). Pure.

export { BORROW_QUESTION }

const CONFIRMED = /^\s*(.+?)\s*[:\-–—]\s*RHH kit confirmed\b/i

/** The notes line that answers the question for one system. */
export function rhhKitConfirmedLine(system) {
  return `${inventoryFor(system)?.system || system}: RHH kit confirmed`
}

/** Whether the notes say the RHH kit was chosen on purpose for this system. */
export function rhhKitConfirmed(notes, system) {
  const item = inventoryFor(system)
  const lines = Array.isArray(notes) ? notes.map(n => (typeof n === 'string' ? n : n?.text || '')) : String(notes || '').split('\n')
  return lines.some(line => {
    const m = CONFIRMED.exec(String(line))
    return Boolean(m) && (item ? inventoryFor(m[1]) === item : m[1].toLowerCase() === String(system).toLowerCase())
  })
}

/** The notes with that line added (on) or taken out (off). */
export function notesWithRhhKitConfirmed(notes, system, on = true) {
  const item = inventoryFor(system)
  const lines = String(notes || '').split('\n').filter(line => {
    const m = CONFIRMED.exec(line)
    return !(m && (item ? inventoryFor(m[1]) === item : true))
  })
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (on) lines.push(rhhKitConfirmedLine(system))
  return lines.join('\n')
}

/**
 * The kit line with one system's supply set (never toggled). Every entry of
 * that system — "Mariner MIS" for Mariner — takes it.
 */
export function kitWithSupplyFor(kit, system, supply) {
  const item = inventoryFor(system)
  const entries = parseKitSupplies(kit)
  let hit = false
  const next = entries.map(e => {
    const same = item ? inventoryFor(e.system) === item : e.system.toLowerCase() === String(system).toLowerCase()
    if (!same || e.navigation) return e
    hit = true
    return { ...e, supply }
  })
  return hit ? formatKitSupplies(next) : String(kit || '')
}

/**
 * The systems on a booking still waiting for the question, as
 * [{ system (as written), name (the inventory's), question, choices }].
 *
 * Counts an entry on "RHH Loan" for a trauma kit at Calvary with no
 * confirmation line, and — where the week has worked it out (`ask` on an
 * entry, set by withDaySupplies) — one with no supply that has to ask.
 * Nothing for a cancelled booking or one before `today` (when both `date`
 * and `today` are given).
 */
export function rhhKitUndecided({ hospital, kit = '', supplies, notes = '', cancelled = false, date = '', today = '' } = {}) {
  if (cancelled) return []
  if (date && today && date < today) return []
  if (siteCode(hospital) !== 'CLV') return []
  const list = supplies?.length ? supplies : parseKitSupplies(kit)
  const out = []
  for (const e of list) {
    if (!e?.system || e.navigation) continue
    const item = inventoryFor(e.system)
    if (!item?.traumaKit?.RHH) continue
    const onRhh = e.supply === 'RHH Loan'
    const unanswered = !e.supply && e.ask
    if (!onRhh && !unanswered) continue
    if (onRhh && rhhKitConfirmed(notes, e.system)) continue
    if (out.some(o => o.name === item.system)) continue
    out.push({ system: e.system, name: item.system, question: BORROW_QUESTION,
      choices: ['Distributor Loan', 'RHH Loan'], unanswered })
  }
  return out
}

/**
 * For a booking being edited, with the day's other bookings: the systems to
 * ask about — those rhhKitUndecided finds, plus any with no supply where this
 * case is past the Calvary shelf that day (askBeforeBorrowing).
 * `sameDay` [{ hospital, kit, cancelled }], this booking left out.
 */
export function rhhKitQuestions({ hospital, kit = '', notes = '', cancelled = false, date = '', today = '', sameDay = [] } = {}) {
  if (cancelled || (date && today && date < today)) return []
  const site = siteCode(hospital)
  const entries = parseKitSupplies(kit).map(e => {
    if (e.supply || e.navigation) return e
    const item = inventoryFor(e.system)
    if (!item?.traumaKit) return e
    const onShelf = (sameDay || []).filter(c => !c.cancelled && siteCode(c.hospital) === site
      && parseKitSupplies(c.kit).some(x => inventoryFor(x.system) === item && !/loan/i.test(x.supply || ''))).length
    return askBeforeBorrowing(e.system, hospital, onShelf + 1) ? { ...e, ask: true } : e
  })
  return rhhKitUndecided({ hospital, supplies: entries, notes })
}
