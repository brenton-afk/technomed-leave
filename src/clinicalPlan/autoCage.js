// ─── A PLIF or TLIF always has its cage (Brent, 2 Dec 2026) ─────────────────
// "It must add the cage if a PLIF or TLIF is booked." An email said only
// "Diplomat" for a Gupta L3/4 PLIF extension, so the booking carried the screws
// and no cage — nothing checked that an interbody fusion has both halves.
//
// Added to the kit line by writeBooking (Add booking, Inbox Accept, a pasted
// message) and by Edit booking whenever hospital, operation or kit change —
// beside the Outrigger (outrigger.js). The supply is then set by the day like
// any other system (kitWithDaySupplies). The cage is the surgeon's from
// SURGEON_SYSTEMS (Gupta: Global BMD PLIF; JPW: Forza XP), else Global BMD
// PLIF, the PLIF cage we hold at both hospitals. A kit line that already names
// a cage is never changed; "No cage" in the notes leaves it off; never on a
// cranial case.
import { isCranialCase } from './cranial.js'
import { SURGEON_SYSTEMS } from './systemSuggestions.js'

const INTERBODY = /\b(?:p\s*\/\s*tlif|plif|tlif|posterior\s+lumbar\s+interbody|transforaminal(?:\s+lumbar)?\s+interbody)\b/i
// A cage already on the kit line, by system or by word.
const HAS_CAGE = /\b(?:global\s*(?:bmd)?|bmd|e4\s*bmd|forza|mobis|catenary|cages?|interbody|tritanium|peek|spacer|capstone|crescent|sovereign)\b/i
const OPTED_OUT = /\bno\s+(?:plif\s+|tlif\s+)?cages?\b|\bcages?\s+(?:is\s+|are\s+)?not\s+(?:required|needed|req'?d)\b/i

export const CAGE_SYSTEMS = ['Global BMD PLIF', 'Forza XP', 'MOBIS']
export const DEFAULT_CAGE = 'Global BMD PLIF'

/** The cage a surgeon uses for a PLIF / TLIF. Pure. */
export function cageFor(surgeon, hospital) {
  const who = String(surgeon || '').trim().toLowerCase()
  const site = String(hospital || '').trim().toUpperCase()
  const rows = SURGEON_SYSTEMS.filter(r => r.surgeon.toLowerCase() === who && r.group === 'plif')
  const row = rows.find(r => r.hospital && site.includes(r.hospital)) || rows.find(r => !r.hospital)
  const named = [...(row?.pick || []), ...(row?.first || [])]
  return named.find(s => CAGE_SYSTEMS.includes(s)) || DEFAULT_CAGE
}

/** Whether the booking is a PLIF / TLIF whose kit has no cage. Pure. */
export function needsCage({ procedure, kit, notes } = {}) {
  const op = String(procedure || '')
  if (!INTERBODY.test(op)) return false
  if (OPTED_OUT.test(`${op}\n${notes || ''}`)) return false
  if (isCranialCase(op)) return false
  return !HAS_CAGE.test(String(kit || ''))
}

/** The kit line with the surgeon's cage added, where the rule says so. Pure. */
export function kitWithAutoCage({ procedure, kit, notes, surgeon, hospital } = {}) {
  if (!needsCage({ procedure, kit, notes })) return String(kit || '')
  const line = String(kit || '').trim()
  const cage = cageFor(surgeon, hospital)
  return line ? `${line} / ${cage}` : cage
}
