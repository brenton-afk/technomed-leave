// ─── Deducing the kit from a booking that did not name one ───────────────────
// "We have to build the knowledge in the app back end so it can deduce better
// from non-descript information in the booking."
//
// Three things are now known separately and have never been put together:
//
//   · what the operation implies    procedureImplants.js — a PLIF is a cage
//                                   and screws, whoever is operating
//   · which system this surgeon      surgeonPreferences.js — dictated, never
//     uses for it                    inferred
//   · what the booking actually      systems.js / kitSupply.js — what the team
//     named                          wrote on the kit line
//
// This asks the one question that falls out of all three: the operation needs
// implants, and nothing on this booking says which.
//
// ── It asks. It does not answer. ──
//
// Nothing here writes to a booking. The deduction becomes a question on the
// card that somebody taps to confirm, in the same way an inferred supply is
// shown with a "?" rather than quietly recorded. The reason is the cost of
// being wrong in each direction: an unanswered question is a conversation at
// half past seven, and a wrong answer written in as fact is a tray arriving
// from Melbourne that nobody can use, discovered in the theatre.
//
// Deducing is also the thing this app has been wrong about most often. Every
// one of those — La Pietra, the dropped "removal", the Mariner nobody needed
// — was the app being confident instead of being useful.

import { isCranialCase } from './cranial.js'
import { systemsInKit, isNotAKit } from './systems.js'
import { systemsToSupply } from './kitSupply.js'
import { findImplantProcedures } from './procedureImplants.js'
import { preferenceFor, hasRecordedPreferences } from './surgeonPreferences.js'
import { inventoryFor, siteCode, suggestSupply, suggestSupplyOnDay, consignedAt, askBeforeBorrowing } from './inventory.js'
import { suggestSystems, SYSTEM_GROUPS } from './systemSuggestions.js'

/**
 * The implant question a booking raises, or null when it raises none.
 *
 * Null in three quite different situations, all of which are fine:
 *   · the operation carries no implants — a laminectomy, a washout
 *   · the operation is not one this app has knowledge of
 *   · the booking already names a system, so there is nothing to ask
 *
 * @param {object} surgicalCase as the plan holds it
 * @returns {null | {
 *   acronyms: string[],     what was recognised — ['PLIF']
 *   needs: string,          'lumbar interbody cage and pedicle screws'
 *   suggestion: string|null the system, where a preference is recorded
 *   backup: string|null     what they take when the first is not to be had
 *   surgeon: string|null    whose preference it is
 *   note: string|null       anything written alongside that preference
 *   asked: string           the question, in words, for the card
 * }}
 */
export function implantQuestion(surgicalCase) {
  if (!surgicalCase) return null
  // A case that is off, or one somebody has said we are not needed on, is not
  // a case anybody is packing for.
  if (surgicalCase.cancelled || surgicalCase.notRequired) return null

  // What the booking already says.
  //
  // "Nova's CYLOX bookings for tomorrow say something about ACDF — nothing
  // allocated for Thani. The app should not say ACDF-no kit named since the
  // kit IS named in the kit description. The app needs to be able to check the
  // information within a booking and work it out."
  //
  // This asked findSystems, which only recognises kit the app has been told
  // about — and CYLOX was in the inventory but not in that list, so Thani's
  // two cases said "no kit named" with CYLOX written on both of them.
  //
  // The test is now whether the team named anything, not whether this app
  // happens to recognise the word. Failing to know a kit is a gap here, and a
  // gap here is no grounds for telling somebody they left a field blank when
  // they did not. systemsToSupply is the same reading the supply buttons use,
  // so the two screens cannot disagree about whether a booking names a kit —
  // and it already drops navigation, which is not a kit anybody supplies.
  if (systemsToSupply(surgicalCase).length) return null

  const operation = [surgicalCase.operation, surgicalCase.kit]
    .filter(Boolean).join(' ')
  const found = findImplantProcedures(operation).filter(e => e.needs)
  if (!found.length) return null

  const acronyms = found.map(e => e.acronym)
  const needs = [...new Set(found.map(e => e.needs))].join(', ')

  // The surgeon's own answer, where somebody has recorded one. Only where a
  // single operation was recognised: "ACDF and PLIF" on one booking is two
  // preferences and two systems, and running them together would propose one
  // kit for an operation that needs two.
  const preference = found.length === 1
    ? preferenceFor(surgicalCase.surgeon, found[0].acronym, surgicalCase.hospital)
    : null

  return {
    acronyms,
    needs,
    suggestion: preference?.system || null,
    backup: preference?.backup || null,
    surgeon: preference ? surgicalCase.surgeon : null,
    note: preference?.note || null,
    asked: questionFor(acronyms, needs, preference, surgicalCase.surgeon)
  }
}

/**
 * The question as somebody reads it on a card.
 *
 * Three shapes, because there are three states of knowledge and flattening
 * them into one sentence would make the strongest and the weakest look alike:
 *
 *   PLIF — Mariner?                 we know whose case it is and what they use
 *   PLIF — no kit named             we know the operation, not their preference
 *   PLIF — no kit named (nothing    we know the operation, and nobody has ever
 *   recorded for Gupta)             written down what this surgeon uses
 *
 * The third is the one worth saying out loud. It is not a gap in the booking,
 * it is a gap in what the office has recorded, and it will not close by itself.
 */
function questionFor(acronyms, needs, preference, surgeon) {
  const what = acronyms.join(' + ')
  if (preference) {
    // The backup is on the card rather than a tap away, because the moment it
    // is wanted is the moment somebody has just been told the first choice is
    // not to be had — and that is a phone call, in a corridor, at speed.
    return preference.backup
      ? `${what} — ${preference.system}? (or ${preference.backup})`
      : `${what} — ${preference.system}?`
  }
  if (surgeon && !hasRecordedPreferences(surgeon)) {
    return `${what} — no kit named (nothing recorded for ${surgeon})`
  }
  return `${what} — no kit named, needs ${needs}`
}

// ─── Filling the kit in when a booking arrives without one ───────────────────
// "Please update so the portal knows the kit that is required when the cases
// are booked." — Brent, 2 November 2026, of JPW's ACDFs (Lonestar).
//
// The exception to "it asks, it does not answer" above, and a narrow one: only
// where a surgeon's preference for that exact operation has been dictated, and
// only on a booking that names no kit at all. It fills the kit line on the
// inbox card, marked as assumed and saying why, where the person accepting it
// sees it and can change it with one tap before anything is written.

/**
 * The kit to assume for a booking that names none, or null.
 *
 * @returns {null | { kit: string, system: string, supply: string|null, why: string }}
 */
export function assumedKit({ surgeon, procedure, hospital, kit, note = '', fromRules = true, nth = 1 } = {}) {
  if (systemsToSupply({ kit }).length) return null
  // Never a spinal kit on a cranial booking (Brent, 27 Nov 2026).
  if (isCranialCase(procedure)) return null
  const found = findImplantProcedures(String(procedure || '')).filter(e => e.needs)
  // One operation, one preference. "ACDF and PLIF" is two kits and asks.
  const site = siteCode(hospital)
  // A system written in the booking beats the surgeon's usual one (Brent,
  // 18 Dec 2026: "Trauma ACDF Shoreline" for JPW was booked as Lonestar —
  // "override the preferences if it is clearly written as a different
  // system"). Only when the words name exactly one system.
  const written = writtenSystems(`${procedure || ''}\n${note || ''}`)
  let preference = written.length === 1 ? { system: written[0], written: true }
    : found.length === 1 ? preferenceFor(surgeon, found[0].acronym, hospital) : null
  let what = preference && found.length ? found[0].acronym : preference?.written ? 'case' : ''
  // Otherwise the surgeon rules in systemSuggestions.js (Brent, 6 Nov 2026:
  // "when Mat asks the portal to book cases make sure these preferences are
  // stored") — but only one operation and one system, so a booking that
  // needs two kits still asks.
  if (!preference) {
    if (!fromRules) return null
    const s = suggestSystems({ operation: procedure, surgeon, hospital: site })
    if (s.groups.length !== 1 || s.picks.length !== 1) return null
    preference = { system: s.picks[0] }
    what = SYSTEM_GROUPS[s.groups[0]].label.replace(/^([A-Z])(?=[a-z])/, c => c.toLowerCase())
  }

  const because = preference.written
    ? 'written in the booking, so it is used instead of the surgeon\'s usual kit.'
    : `${surgeon ? `${surgeon}'s kit` : 'the kit'} for ${/^[AEIOUaeiou]/.test(what) ? 'an' : 'a'} ${what}.`
  const held = site ? consignedAt(inventoryFor(preference.system), site, preference.system) : 0
  // Booked to us, so it is a case we are covering: a set on the shelf there is
  // the answer even for a distributor's kit we do not usually attend with.
  // nth: this is the nth case using the kit at this hospital that day. Past
  // the sets on the shelf it is borrowed (Brent, 6 Nov 2026: the second
  // Lonestar at RHH is a Calvary Loan, transferred the day before).
  const daySupply = nth > 1 ? suggestSupplyOnDay(preference.system, hospital, nth) : null
  if (daySupply && daySupply !== 'Consignment') {
    return {
      system: preference.system,
      supply: daySupply,
      kit: `${preference.system} (${daySupply})`,
      why: `${preference.system} — ${because} Case ${nth} with it at ${site === 'CLV' ? 'Calvary' : site} that day, so ${daySupply === 'TM Loan' ? 'the TM loan kit' : `the ${daySupply.replace(' Loan', '')} kit, moved the day before`}.`
    }
  }
  // Past the shelf with only another hospital's trauma kit within reach: no
  // supply — the person accepting the card is asked (Brent, 10 Dec 2026).
  const ask = askBeforeBorrowing(preference.system, hospital, nth)
  if (ask) {
    return {
      system: preference.system,
      supply: null,
      ask,
      kit: preference.system,
      why: `${preference.system} — ${because} ${ask.reason} ${ask.question}`
    }
  }
  const supply = held > 0 ? 'Consignment' : suggestSupply(preference.system, hospital)
  const where = held > 0
    ? ` ${held === 1 ? 'One' : held === 2 ? 'Two' : held} consignment ${held === 1 ? 'kit' : 'kits'} at ${site === 'CLV' ? 'Calvary' : site} — no loan set needed.`
    : ''
  return {
    system: preference.system,
    supply: supply || null,
    kit: supply ? `${preference.system} (${supply})` : preference.system,
    why: `${preference.system} — ${because}${where}`
  }
}

/** The implant systems named in free text — navigation and booked services left out. */
export function writtenSystems(text) {
  // What is already in the patient is not what we bring: "Everest insitu",
  // "existing Diplomat", "removal of Mariner" are left out.
  const bring = String(text || '').split(/\n|[;,.]\s+|\s+-\s+/)
    .filter(part => !/\b(?:in\s*-?\s*situ|existing|previous|prior|old|removal|remove|r\/o)\b/i.test(part))
    .join('\n')
  return [...new Set(systemsInKit(bring).filter(name => !isNotAKit(name)))]
}
