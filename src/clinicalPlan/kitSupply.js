// ─── Where each system's kit is coming from ──────────────────────────────────
// "I need a Loan/Consignment button from within the booking editor so we can
// tap that instead of having to write what kit we are using for each case. The
// options should be RHH Loan, Distributor Loan and Consignment. It should be
// separated by system — we might use Consignment Ascot and RHH Loan Athlet for
// an Ascot/Athlet case at Calvary, because Ascot lives at Calvary but Athlet
// doesn't."
//
// Three answers, and the difference between them is who has to do something:
//
//   Consignment      it is already at the hospital. Nobody does anything.
//   TM Loan          one of ours, off the shelf at the office. Somebody puts
//                    it in a car — the Shoreline and the Dakota loan kits sit
//                    there, and a case covered by one needs no request at all.
//   RHH Loan         we move it ourselves, from RHH to the other hospital. A
//                    job for our team on a particular morning, and the thing
//                    most likely to be forgotten because it involves nobody
//                    outside.
//   Distributor Loan somebody has to request it and chase it. A lead time, and
//                    a phone call if it has not arrived.
//
// They used to be two — "Loan" covered the last two — which hid exactly the
// distinction that decides whether a tray turns up.
//
// Per system, because one case is often two systems with different answers,
// which is the whole reason the field could not just be a single choice.

/** The three, in the order they appear on the buttons. */
import { isNotAKit, saysLoanImplants, LOAN_IMPLANTS_SOURCE } from './systems.js'
import { inventoryFor, siteCode, suggestSupplyOnDay } from './inventory.js'

// Calvary Loan added 1 Nov 2026 at Brent's request: Calvary's consigned kit
// lent to a case at RHH, the mirror of RHH Loan. The same job — we move it.
export const SUPPLY_OPTIONS = [
  'Consignment', 'TM Loan', 'RHH Loan', 'Calvary Loan', 'Distributor Loan'
]

const SPLIT = /\s*[/,]\s*|\s+\+\s+/

// ─── Loan implants: an implant bank on top of the instruments ───────────────
// "Occasionally we require an implant bank of implants only (without
// instruments) … Some cases we might use consignment instruments and loan
// implants" (Brent, 18 Dec 2026). Not a sixth supply — the instruments still
// come from somewhere (usually the shelf) — but an add-on beside it, written in
// the same bracket: "Global BMD PLIF (Consignment + loan implants)". The
// distributor is asked for the implants only.
export const LOAN_IMPLANTS_WORDS = 'loan implants'
const LOAN_IMPLANTS = new RegExp(LOAN_IMPLANTS_SOURCE, 'i')
export { saysLoanImplants }

/**
 * Reads "Mariner (DT Loan) E4 Global PLIF (Consignment)" into its parts.
 *
 * Driven by the brackets rather than by a separator, because the separator is
 * often not there. The team writes these by hand and a real one reads
 *
 *   Mariner (DT LOAN) E4 Global PLIF (Consignment)
 *
 * with nothing at all between the two systems. Splitting on "/" or "+" made
 * that one entry — so the booking offered a single row of buttons and could
 * not say that the Mariner is a distributor loan while the E4 cages are
 * consignment, which is the whole point of having the buttons per system.
 *
 * A bracketed supply closes a system. Whatever follows starts the next one.
 */
export function parseKitSupplies(kit) {
  const text = String(kit || '').trim()
  if (!text) return []

  const out = []
  // <anything that is not a bracket> ( <anything that is not a bracket> )
  const GROUP = /([^()[\]{}]+)[([{]([^)\]}]*)[)\]}]/g
  let last = 0
  for (const match of text.matchAll(GROUP)) {
    const name = match[1]
    const inside = match[2]
    const supply = matchSupply(inside)
    const implants = saysLoanImplants(inside)
    if (supply || implants) {
      pushSystem(out, name)
      if (out.length) {
        out[out.length - 1].supply = supply
        if (implants) out[out.length - 1].loanImplants = true
      }
    } else if (!name.replace(/[\s,/+&-]+/g, '') && out.length) {
      // "Diplomat (Consignment) / (open screws)": a note with no system of its
      // own is about the system before it. It used to become a system called
      // "(open screws)", shown on the week card as needing a supply and in Edit
      // booking as something unrecognised (Toni, 4 Nov 2026).
      const prev = out[out.length - 1]
      prev.note = [prev.note, inside.trim()].filter(Boolean).join(', ')
    } else {
      // "(2 levels)", "(PM list)" — not a supply, so it belongs to the system
      // it is written against. The team put it there on purpose.
      pushSystem(out, `${name.trim()} (${inside})`)
    }
    last = match.index + match[0].length
  }

  // Anything after the final bracket, or the whole string when there were no
  // brackets at all: systems with no supply recorded yet.
  for (const name of text.slice(last).split(SPLIT)) pushSystem(out, name)
  // Brainlab written into the kit ("Spinal (Brainlab)", "BRAINLAB AIRO &
  // CURVE") is navigation, not an implant set: there is no supply to ask about.
  for (const e of out) if (NAVIGATION.test(e.system)) e.navigation = true
  return out
}

const NAVIGATION = /\b(?:brain\s*lab|airo|curve|vario\s*guide|navigation|stealth)\b/i

/** Adds a system, trimming the separators it may be wearing. */
function pushSystem(list, raw) {
  const name = String(raw || '').replace(/^[\s,/+&-]+|[\s,/+&-]+$/g, '').trim()
  if (!name) return
  // A separator in the middle means two systems sharing one supply bracket —
  // "Diplomat / Cascadia (Consignment)". Each gets its own row.
  const parts = name.split(SPLIT).map(p => p.trim()).filter(Boolean)
  for (const part of parts) list.push({ system: part, supply: null })
}

/** Writes the parts back out in the app's own convention. */
export function formatKitSupplies(entries) {
  return (entries || [])
    .filter(e => e && e.system)
    .map(e => {
      const bracket = e.supply && e.loanImplants ? `${e.supply} + ${LOAN_IMPLANTS_WORDS}`
        : e.supply || (e.loanImplants ? 'Loan implants' : '')
      return `${e.system}${bracket ? ` (${bracket})` : ''}${e.note ? ` (${e.note})` : ''}`
    })
    .join(' / ')
}

/**
 * The supply named in a fragment, as one of the three, or null.
 *
 * Most specific first: "RHH Loan" contains "loan", so the general case has to
 * come last or it swallows both of the specific ones.
 */
export function matchSupply(text) {
  // "Consignment + loan implants" is the instruments' supply plus the add-on;
  // the add-on is read by saysLoanImplants, never as a bare "Loan".
  const said = String(text || '').replace(new RegExp(LOAN_IMPLANTS.source, 'gi'), ' ')
    .replace(/^[\s+,&/-]+|[\s+,&/-]+$/g, '').trim()
  if (!said) return null
  if (/consign|^\s*cons\s*$/i.test(said)) return 'Consignment'
  if (/\brhh\b[\s-]*loan|loan[\s-]*(?:from[\s-]*)?\brhh\b/i.test(said)) return 'RHH Loan'
  if (/\b(?:calvary|clv|lvh)\b[\s-]*loan|loan[\s-]*(?:from[\s-]*)?\b(?:calvary|clv|lvh)\b/i.test(said)) {
    return 'Calvary Loan'
  }
  // Ours, from the office. Checked before the distributors below and before
  // the bare "loan" at the bottom, both of which contain the same word.
  if (/\b(?:tm|technomed)\b[\s-]*loan|loan[\s-]*(?:from[\s-]*)?\b(?:tm|technomed)\b/i.test(said)) {
    return 'TM Loan'
  }
  // Named distributors count as distributor loans. The team writes "DT LOAN"
  // for Device Technologies and "SIGNUS LOAN" for Signus, and both mean the
  // same job: a request to send, and a delivery to chase. Reading them as a
  // bare "Loan" lost that.
  if (/distributor[\s-]*loan|loan[\s-]*(?:from[\s-]*)?distributor|\bdist\b/i.test(said)
    || /\b(?:dt|kt|e4|device|signus|seaspine|orthofix|globus|nuvasive)\b[\s-]*loan/i.test(said)
    || /loan[\s-]*(?:from[\s-]*)?\b(?:dt|kt|e4|device|signus|seaspine|orthofix|globus|nuvasive)\b/i.test(said)) {
    return 'Distributor Loan'
  }
  // A bare "Loan" from before there were three. Left as it is rather than
  // guessed into one of the two: a wrong answer here sends somebody to move a
  // tray that was never at RHH, or waits on a distributor who was never asked.
  if (/\bloan/i.test(said)) return 'Loan'
  return null
}

/**
 * Sets the supply for one system, leaving the others alone.
 *
 * Tapping the same answer twice clears it. There is no fourth button for "I do
 * not know", and somebody who taps the wrong one needs a way back that is not
 * retyping the field.
 */
export function setSupply(kit, system, supply) {
  const entries = parseKitSupplies(kit)
  const at = entries.findIndex(e =>
    e.system.toLowerCase() === String(system || '').toLowerCase())

  if (at < 0) {
    return formatKitSupplies([...entries, { system, supply }])
  }
  const next = entries.slice()
  next[at] = {
    ...next[at],
    supply: next[at].supply === supply ? null : supply
  }
  return formatKitSupplies(next)
}

/** Turns the loan implants add-on on or off for one system. */
export function setLoanImplants(kit, system, on) {
  const entries = parseKitSupplies(kit)
  const at = entries.findIndex(e =>
    e.system.toLowerCase() === String(system || '').toLowerCase())
  if (at < 0) return formatKitSupplies([...entries, { system, supply: null, loanImplants: Boolean(on) }])
  const next = entries.slice()
  const { loanImplants, ...rest } = next[at]
  next[at] = on ? { ...rest, loanImplants: true } : rest
  return formatKitSupplies(next)
}

/**
 * The systems on a booking that a supply can be set for.
 *
 * Taken from the kit field where there is one, because that is what the team
 * wrote, and from the system otherwise. Deduplicated case-insensitively: a
 * booking naming ASCOT in the title and Ascot in the kit is one system and
 * should get one row of buttons.
 *
 * Navigation is left out. "Spinal Brainlab" and "AIRO" turn up on a kit line
 * often — they were on Oakley's booking from Hana — and there is no answer to
 * give about them: the hospital owns the scanner, nobody requests one and
 * nobody drives one over. The kit text keeps them, because the AIRO badge is
 * read out of it; only the question goes away.
 */
export function systemsToSupply({ kit, system } = {}) {
  const fromKit = parseKitSupplies(kit).map(e => e.system)
  const fromSystem = fromKit.length ? [] : String(system || '').split(SPLIT)

  const seen = new Set()
  return [...fromKit, ...fromSystem]
    .map(s => String(s || '').trim())
    // Both sources, not just the kit field. A labelled booking puts the whole
    // kit line in `system` — Oakley's read "Mariner / Spinal Brainlab / AIRO"
    // there and nowhere else — so filtering one branch left the other asking
    // which distributor the scanner was coming from.
    .filter(s => !isNotAKit(s))
    .filter(s => {
      const key = s.toLowerCase()
      if (!s || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/**
 * Whether a case draws on the kit the hospital keeps on its shelf.
 *
 * "The app is still suggesting we borrow an RHH Mariner kit, even though we
 * have distributor loan kits booked for both cases on Friday."
 *
 * The shortfall check counted every case on the day that named a system and
 * compared the total against what is consigned at that hospital. Two Mariner
 * cases at Calvary, nothing consigned at Calvary, so: borrow one from RHH.
 * True of the stock, and wrong about the day — both cases had their own
 * distributor sets already requested and confirmed. The advice was to go and
 * fetch a tray that nobody needed.
 *
 * A case on loan brings its own kit. It does not touch the shelf, so it is not
 * competing for what is on it.
 *
 * A supply nobody has recorded yet counts as drawing on the shelf. That is the
 * safe direction: an unanswered case is one somebody still has to think about,
 * and a warning that stays up until it is answered is the point of the
 * warning. Silence would be the app quietly assuming a kit had been arranged.
 */
export function drawsOnLocalStock(kit, system) {
  const want = String(system || '').trim().toLowerCase()
  if (!want) return true

  const entry = parseKitSupplies(kit).find(e => {
    const named = e.system.toLowerCase()
    return named === want || named.includes(want) || want.includes(named)
  })
  if (!entry?.supply) return true

  // Every kind of loan arrives for the case: a distributor sends one, or we
  // bring one over ourselves. Either way it is not the hospital's.
  return !/loan/i.test(entry.supply)
}

/**
 * Every system on a new booking with no supply gets one (Brent, 16 Nov 2026:
 * "I want the portal to choose the system and confirm it in the booking when
 * added, rather than having consignment? in the field and that then needing to
 * be confirmed by the rep. You know what systems exist at each hospital").
 *
 * The day decides it, as on the week: the first cases at a hospital take its
 * consigned sets, the next takes the office's loan kit, then a set from the
 * other Hobart hospital, then a distributor's (suggestSupplyOnDay). A case
 * already booked that day on loan brings its own kit and takes no shelf set.
 * A supply somebody wrote is never changed; a system the inventory does not
 * know, or navigation, is left as it is. Pure.
 *
 * @param sameDay [{ hospital, cancelled, supplies: [{system, supply}] } | { kit }]
 */
export function kitWithDaySupplies({ kit, hospital, sameDay = [] } = {}) {
  const text = String(kit || '')
  const site = siteCode(hospital)
  const entries = parseKitSupplies(text)
  if (!site || !entries.some(e => !e.supply && !e.navigation)) return text
  let changed = false
  const next = entries.map(e => {
    if (e.supply || e.navigation || isNotAKit(e.system)) return e
    const item = inventoryFor(e.system)
    if (!item) return e
    const onShelf = (sameDay || []).filter(c => !c.cancelled && siteCode(c.hospital) === site
      && (c.supplies || parseKitSupplies(c.kit)).some(x => x?.system && !x.navigation
        && inventoryFor(x.system) === item && !/loan/i.test(x.supply || ''))).length
    const supply = suggestSupplyOnDay(e.system, hospital, onShelf + 1)
    if (!supply) return e
    changed = true
    return { ...e, supply }
  })
  return changed ? formatKitSupplies(next) : text
}
