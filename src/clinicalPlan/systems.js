// ─── The implant systems TechnoMed carries ────────────────────────────────────
// One list, because the case plan has to recognise a system name wherever it is
// written — in a booking's title, in its notes, or both — and there is no way to
// do that by position alone.
//
// Position was the previous approach and it could not hold. A title is free text
// typed in a hurry: "Panthi SHORELINE - Gupta" with a note reading "C4/5 ACDF
// Shoreline", "Panthi C4/5 ACDF SHORELINE - Gupta" with "consignment" on the end,
// "Kit: Dakota (loan)" versus "DAKOTA loan kit". Guessing which words are the
// operation and which are the system from where they sit produced a different
// answer for each of those, so the plan read differently case to case and printed
// the system twice whenever the notes happened to repeat it.
//
// Knowing the names removes the guess. Whatever the layout, "Shoreline" is the
// system and what remains is the operation.
//
// Adding a system means adding one line here. Anything unrecognised still shows —
// it falls back to reading the title by position — so a new system appears on the
// plan on the day it is first booked, just without the tidying.

/**
 * Canonical name, and how it might be written. `name` is what the plan shows, so
 * it should read the way the team says it out loud.
 */
export const SYSTEMS = [
  // The Outrigger is its own tray and its own answer — it travels between the
  // Hobart sites where the Mariner is consigned at RHH — so it has to be read
  // before the bare word swallows it. Same rule as Dakota-2 below.
  { name: 'Mariner Outrigger', test: /\bmariners?\s*outrigger\b/i },
  { name: 'Mariner', test: /\bmariners?\b/i },
  { name: 'Shoreline', test: /\bshorelines?\b/i },
  // Dakota-2 is a distinct set, and the hyphen is part of the name.
  { name: 'Dakota-2', test: /\bdakota\s*-?\s*2\b/i },
  { name: 'Dakota', test: /\bdakota\b/i },
  // Reform on its own means the cervical set. E4 Reform Posterior Cervical
  // Lateral Mass Screws is its full name and nobody writes that — it is
  // "Reform", "Reform Cervical" or "E4 Reform" on a booking, and all three are
  // the one consignment kit at RHH.
  //
  // It used to detect as a system called "Reform", which the inventory has
  // never heard of — the inventory calls it Reform Cervical — so a booking
  // saying "Reform" came back "not a listed system" about a kit sitting on the
  // shelf. Same fault as E4 Global PLIF against Global BMD PLIF: two names for
  // one thing, and the detector using the one the inventory does not.
  //
  // Lumbar is tested first, because it is the one case where the bare word is
  // not the cervical set.
  { name: 'Reform Lumbar', test: /\breform\s+lumbar\b/i },
  { name: 'Reform Cervical', test: /\breform\b/i },
  { name: 'Ascot', test: /\bascot\b/i },
  { name: 'Athlet', test: /\bathlet\b/i },
  { name: 'Diplomat', test: /\bdiplomat\b/i },
  { name: 'Mobis', test: /\bmobis\b/i },
  // Named as the inventory names them. They were "E4 Global PLIF" here and
  // "Global BMD PLIF" there, so a booking that spelled the product out matched
  // nothing at all — no loan verdict, no clash check, on every PLIF that named
  // its cage properly. Two naming schemes for one product, and neither side
  // knew about the other.
  // Catenary is the cage's proper name and Nova writes it on his bookings. It
  // is the same cage as the E4 Global ALIF (Brent, 2 Nov 2026), so it is read
  // as that system — the booking keeps the word as typed.
  { name: 'Catenary ALIF', test: /\b(?:(?:e4\s*)?global\s*(?:bmd\s*)?alif|catenary)\b/i },
  { name: 'Global BMD PLIF', test: /\b(?:e4\s*)?global\s*(?:bmd\s*)?plif\b/i },
  { name: 'E4 Cages', test: /\be4\b(?:\s*global)?(?:\s*cages?)?/i },
  { name: 'Lonestar', test: /\blone\s*star\b/i },
  { name: 'Stryker CCI', test: /\bstryker\s*cci\b/i },
  { name: 'Stryker PSI', test: /\bstryker\s*psi\b/i },
  { name: 'Stryker', test: /\bstryker\b/i },
  { name: 'Orthofix Connectors', test: /\borthofix\s*connectors?\b/i },
  // Firebird is Orthofix's pedicle screw system and the inventory lists it
  // separately, so a booking naming it has to resolve to it and not to the
  // distributor. Before the bare "Orthofix", as the Connectors are.
  { name: 'Orthofix Firebird', test: /\b(?:orthofix\s*)?firebird\b/i },
  { name: 'Orthofix', test: /\borthofix\b/i },
  { name: 'Boost', test: /\bboost\b/i },
  { name: 'Signus', test: /\bsignus\b/i },

  // ── The five the inventory knew and this list did not ──
  //
  // "Nova's CYLOX bookings for tomorrow say something about ACDF — nothing
  // allocated for Thani... the kit IS named in the kit description."
  //
  // CYLOX has been in the inventory since it was written and was never in
  // here, so findSystems could not see a word that was on the booking. The
  // consequence had been quiet until something started asking the question out
  // loud; the same gap existed for four more. This is the third time the two
  // lists have disagreed — see Reform Cervical and Global BMD PLIF above — so
  // inventory.test.js now fails if a system exists in one and not the other.
  //
  // Named exactly as the inventory names them, which is what the earlier two
  // got wrong.
  { name: 'CYLOX', test: /\bcylox\b/i },
  { name: 'Forza XP', test: /\bforza(?:\s*xp)?\b/i },
  { name: 'Cascadia', test: /\bcascadia\b/i },
  // The distributors, who are also written on a kit line as though they were
  // the system — "Nuvasive loan" is a real booking shape.
  { name: 'Northstar', test: /\bnorth\s?star\b/i },
  { name: 'REline', test: /\bre-?line\b/i },
  // Brent, 30 Nov 2026. XCore Mini (cervical) is not X-Core 2.
  { name: 'X-Core Mini', test: /\bx[\s-]?core\s*mini\b/i },
  { name: 'Fortify', test: /\bfortify\b/i },
  { name: 'X-Core 2', test: /\bx[\s-]?core(?:\s*2)?\b(?!\s*mini)/i },
  { name: 'Citadel', test: /\bcitadel\b/i },
  { name: 'Nuvasive', test: /\bnuvasive\b/i },
  { name: 'Globus', test: /\bglobus\b(?!\s*(?:bmd\s*)?(?:plif|alif))/i }
]

/**
 * TechnoMed's own loan sets. These are kit a rep has to physically bring, not the
 * implant system going into the patient, so they belong on the kit line and must
 * never be mistaken for the system.
 */
export const LOAN_SETS = [
  { name: 'TM Locking Distractor', test: /\b(?:tm\s*)?locking\s*distractor\b/i },
  // As the team writes it: "TM REMOVALS", "TM REMOVAL TRAY", "screw removal".
  // A bare "removal" is not enough — "removal of fixation" is an operation.
  { name: 'TM Screw Removal', test: /\btm\s*(?:screw\s*)?removals?(?:\s*(?:tray|kit|set))?\b|\bscrew\s*removals?\b/i },
  { name: 'TM Long Term Loan', test: /\b(?:tm\s*)?long\s*term\s*loan\b/i }
]

/**
 * Every system named in a piece of text, most specific first.
 *
 * Order matters: "Reform Cervical" is tested before "Reform" and "Dakota-2"
 * before "Dakota", so the more specific name wins and the looser one does not
 * also match the same words.
 */
export function findSystems(text) {
  const haystack = String(text || '')
  if (!haystack.trim()) return []

  const found = []
  let remaining = haystack
  for (const system of SYSTEMS) {
    const match = system.test.exec(remaining)
    if (!match) continue
    found.push({ name: system.name, matched: match[0], index: haystack.indexOf(match[0]) })
    // Blank out what matched so a looser pattern cannot claim the same words.
    remaining = remaining.replace(match[0], ' '.repeat(match[0].length))
  }
  return found.sort((a, b) => a.index - b.index)
}

/** Every TechnoMed loan set named in a piece of text. */
export function findLoanSets(text) {
  const haystack = String(text || '')
  return LOAN_SETS.filter(set => set.test.test(haystack)).map(set => set.name)
}

/**
 * The individual words belonging to the systems named in a text, so they can be
 * removed from an operation description without touching the clinical part of it.
 */
export function systemWords(text) {
  const words = new Set()
  for (const system of findSystems(text)) {
    for (const word of system.matched.toLowerCase().split(/[^a-z0-9]+/)) {
      if (word) words.add(word)
    }
  }
  return words
}

/**
 * Image guidance and navigation platforms.
 *
 * A case using one of these is a different kind of day: the platform has to be
 * booked, set up and calibrated, and whoever is covering needs to see that at a
 * glance rather than read for it. So these override the surgeon's colour — the
 * one thing on the plan that is allowed to.
 */
// "Curve" as a shape rather than a platform: preceded by a region or a
// descriptor, or followed by the thing you do to a deformity.
const CURVE_IS_ANATOMY =
  /\b(?:cervical|thoracic|thoracolumbar|lumbar|sagittal|coronal|scoliotic|kyphotic|lordotic|main|major|minor|primary|secondary|structural|fractional|compensatory)\s+curve\b|\bcurve\s+(?:correction|progression|magnitude)\b/i

// ─── What means a case needs the AIRO ────────────────────────────────────────
// "Any reference to PLIF means the case requires AIRO. This can't be missed."
//
// So each signal is listed separately rather than crammed into one expression,
// because the ones that matter are easy to lose in a wall of alternation.
//
// A missed badge and a wrongly added one are not equally bad. A wrong badge
// books a scanner and a radiographer nobody needs, and somebody notices that
// morning. A missed one means the surgeon has no navigation for screws already
// in a patient. These lean towards catching it.
const AIRO_SIGNALS = [
  // The platform, named outright.
  /\bairo\b/,

  // What is being implanted. "Lateral mass" and "Reform Cervical" are the same
  // thing — Reform Cervical screws *are* lateral mass screws — and both are
  // listed because a booking may name the anatomy or the product.
  //
  // `pedicle` on its own, not `pedicle screws`. Cramond's booking on 28
  // September read "T10-L2 Pedicle Fixation for T12 Fracture" and carried no
  // badge, because the pattern insisted on the word "screws" and the surgeon
  // had no reason to write it. Nothing gets fixed to a pedicle without screws,
  // so the anatomy alone is the signal.
  /\bpedicle\b/,
  /\blateral\s+mass\b/,
  /\breform\s+cervical\b/,

  // Screws named by their type rather than their site. The same booking said
  // "Kit: Mariner (Monoaxial Screws)" — a second missed signal on one case.
  /\b(?:mono|poly)axial\s+screws?\b/,

  // The system, where the system *is* a pedicle screw system. A booking always
  // names its kit, even when the procedure line is a fracture level and nothing
  // else, so this is the signal most likely to still be there when the others
  // are not.
  /\bmariner\b/,
  /\bdiplomat\b/,
  /\bfirebird\b/,

  // The procedures that go in over pedicle screws, whether or not the booking
  // ever says "screws". One that reads "L4/5 PLIF" usually does not — the
  // screws are assumed by anyone reading it clinically.
  //
  // `[pt]lif` takes PLIF and TLIF and leaves ALIF and DLIF, which are
  // approached from the front and the side and are not instrumented from
  // behind. One letter apart, and the wrong call is an AIRO nobody needs.
  //
  // Deliberately NOT \b-anchored at either end. A trailing boundary loses
  // "PLIFs" and "TLIFS"; a leading one loses "L4/5PLIF", written without the
  // space. Instead the character before must not be a letter, which still
  // excludes a word like "uplift" that merely contains the letters.
  /(?:^|[^a-z])[pt]lif/,
  /\bpsf\b/,

  // The same three spelled out. A booking written in full words is still a
  // booking for screws, and the abbreviations are not guaranteed.
  /posterior\s+spinal\s+fusion/,
  /(?:posterior|transforaminal)\s+(?:lumbar\s+)?interbody/,

  // ── Two Brent named that were never here ──
  //
  // "C1/2 Fixations, Reform Lateral Mass cases, Max Fax Post Op Spins, etc
  // (all the previous rules)."
  //
  // The lateral mass cases were covered. These two were not, so they have been
  // going without a badge the whole time.
  //
  // The upper cervical spine. C1/2 is the one place in the spine where a screw
  // goes past the vertebral artery with no margin, which is the case most in
  // need of navigation and the one the app was silent about. Written every way
  // the rooms write it, including the named techniques.
  /\bc\s*1\s*[/-]\s*(?:c\s*)?2\b/i,
  /\batlanto[\s-]?axial\b/,
  /\bodontoid\b/,
  /\b(?:magerl|harms|goel)\b/,

  // Max fax. They book us for a post-operative CT once a facial fracture is
  // reduced and fixated — that spin IS the AIRO, and it is most of what this
  // service calls us for at all.
  /post[\s-]?op(?:erative)?[\s-]*(?:spin|ct|scan|image|imaging)/,
  /\bspin\b(?!\w)/,

  // Brent, 20 Nov 2026: "AIRO … labelled on all cases involving screws and
  // for max fax post op spins and the SIJ cases for orthopaedics, or where it
  // is otherwise written in the booking." The SI joint, by every name the
  // rooms use, and screws anywhere in the spine or pelvis — a level, the
  // sacrum, the ilium, the pelvis, the pars or a percutaneous approach named
  // beside them. Screws in a hand or an ankle are not this.
  /\bsij\b|\bsi[\s-]?joint\b|sacro[\s-]?iliac|\bifuse\b|\brialto\b/,
  /(?:\b[ctls]\d{1,2}\b|\bspin(?:al|e)\b|\bsacr\w*|\biliac\b|\bilio\w*|\bpelvi\w*|\bpars\b|\bpercutaneous\b)[^\n.]{0,60}\bscrews?\b|\bscrews?\b[^\n.]{0,60}(?:\b[ctls]\d{1,2}\b|\bsacr\w*|\biliac\b|\bilio\w*|\bpelvi\w*)/
]

// ─── Taking screws out does not need navigation ──────────────────────────────
// "AIRO is not required for a removal of pedicle screws. Please note this down
// as a rule."
//
// Navigation is for putting something in a place that cannot be seen. Screws
// already in a patient are visible on the image intensifier and the surgeon is
// following a track that exists — there is nothing to navigate to. Monday's
// case at Calvary is exactly this: L1-L3 pedicle screw removal, carrying an
// AIRO badge it did not need.
//
// It was badged twice over, which is why the rule has to sit above the signals
// rather than among them: "pedicle" is an AIRO signal and so is "diplomat",
// and that booking says both.

/** The operation is a removal. */
const IS_REMOVAL = /\b(?:removal|remove|removing|removed|explant(?:ation)?|r\s*\/\s*o)\b/i

/**
 * Something is also going in.
 *
 * A revision takes metal out and puts metal back, and the putting back is
 * navigated like any other construct. So is a removal with a refixation on the
 * end of it, and so is the common shape of taking one level out while fusing
 * the next. Any of these and the removal no longer speaks for the whole case.
 */
const ALSO_GOING_IN =
  /\b(?:insert(?:ion)?|re-?insert\w*|revision|revise|refixation|re-?fix\w*|fixation|fusion|instrumentation|extension|extend\w*|augmentation|replace\w*)\b|(?:^|[^a-z])(?:[pta]lif|acdf|accf|psf)/i

const ANTERIOR_ONLY = /\b(?:acdf|accf|alif|olif|xlif|llif|anterior|corpectomy|disc\s*replacement|arthroplasty|dakota|lonestar|shoreline|cylox|catenary)\b/i
const POSTERIOR_TOO = /\b(?:pedicle|posterior|lateral\s+mass|psf|s2ai|percutaneous|sij|sacro[\s-]?iliac|mariner|diplomat|firebird|reform\s+cervical)\b|(?:^|[^a-z])[pt]lif/i

export const NAVIGATION = [
  {
    name: 'AIRO',
    test: new RegExp(AIRO_SIGNALS.map(r => r.source).join('|'), 'i'),
    // A missed badge is the worse error everywhere else in this file, and this
    // is the one place that is not true: a scanner and a radiographer booked
    // for an operation that cannot use them costs a theatre an hour.
    notWhen: text => (IS_REMOVAL.test(text) && !ALSO_GOING_IN.test(text))
      // A plate on the front of the neck has screws too, and is not navigated:
      // an anterior-only case is labelled only when AIRO is written on it.
      || (ANTERIOR_ONLY.test(text) && !POSTERIOR_TOO.test(text) && !/\bairo\b/i.test(text))
  },
  {
    name: 'Curve',
    // The Varioguide needle biopsies and the cranial registrations. Varioguide
    // is a Curve application, so it earns the Curve badge rather than one of its
    // own — the badge is meant to say which platform has to be set up.
    test: /\bcurve\b|vario\s*guide/i,
    // "Curve" is also ordinary spinal language. A scoliosis correction is a
    // deformity, not a navigation platform, and painting it blueberry would say
    // a platform needs booking when it does not. Varioguide is exempt: it names
    // the platform outright.
    notWhen: text => CURVE_IS_ANATOMY.test(text) && !/vario\s*guide/i.test(text)
  },
  {
    name: 'Brainlab',
    // The vendor rather than a platform. Only shown when the booking has not
    // said which one, so a case does not carry both "AIRO" and "Brainlab".
    test: /brain\s*lab/i,
    onlyIfNothingElse: true
  }
]

// ─── Navigation is not a kit we supply ───────────────────────────────────────
// "The spinal Brainlab AIRO is only relevant to us in the sense that we need
// the little AIRO badge applied to the booking, but instrument kits are not
// required, so that kind of information when included in the booking can be
// omitted from the instrument requirements — it will not require consignment
// or loan kits so shouldn't be included moving forward."
//
// Oakley's booking from Hana at Calvary carried "Spinal Brainlab" and "AIRO" on
// the kit line, and the portal offered a row of consignment/loan buttons
// against each of them. Nothing can be answered there: the hospital owns the
// scanner, nobody requests one from a distributor and nobody drives one over
// from RHH. The badge is the entire job, and the badge already works.
//
// Deliberately narrow. An entry has to be navigation and nothing else before
// it is dropped — "Mariner + AIRO" is a kit line with a real system on it, and
// AIRO_SIGNALS matches Mariner on purpose, so testing for navigation alone
// would throw the system away with it.

/**
 * A service booked for the case, not a kit (Brent, 25 Nov 2026: "Neurophysiologist
 * is not a system/kit. It is a service that is booked for some cases. No need for
 * it to be on booking tabs"). Nobody supplies it from a shelf or a loan, so it
 * never gets a chip or supply buttons.
 */
const SERVICE_ONLY =
  /^\s*(?:neuro\s*phys(?:iolog(?:y|ist|ical)?)?|neuro\s*monitoring|ionm|intra-?op(?:erative)?\s+(?:neuro\s*)?monitoring|ssep|meps?|neurophys(?:iology)?\s+monitoring)(?:\s*(?:required|req|booked|needed|monitoring|service|\(.*\)))*\s*\??\s*$/i

export function isServiceOnly(name) {
  return SERVICE_ONLY.test(String(name || '').replace(/\(supply\?\)/i, ''))
}

/** Navigation or a booked service: on the booking, but not a kit anybody supplies. */
export function isNotAKit(name) {
  return isNavigationOnly(name) || isServiceOnly(name)
}

/** Words that name a navigation platform rather than something implanted. */
const NAV_WRITTEN =
  /\b(?:airo|brain\s*lab|curve|vario\s*guide|navigation|nav|stealth|o-?arm)\b/gi

const LEFTOVER_ONLY = /^(?:(?:spinal|spine|cranial)\s*)+$/i

/** Words that describe navigation without naming anything of ours. A version
 * number ("Varioguide 2.0") and the biopsy arm are part of the platform's name
 * (Brent, 22 Nov 2026: a Calvary biopsy was offered supply buttons for it). */
const NAVIGATION_FILLER =
  /\b(?:spinal|spine|cranial|cervical|lumbar|system|platform|scanner|support|required|req|and|with|the|for|only|case|spins?|scans?|ct|post|intra|op|operative|image|imaging|biopsy|arm|needle|v?\d+(?:\.\d+)*)\b/gi

/**
 * Whether a kit-line entry is a navigation platform and nothing more.
 *
 * True for "AIRO", "Spinal Brainlab", "Brainlab AIRO", "Curve navigation".
 * False for "Mariner", "Mariner + AIRO", "Reform Cervical" — anything that
 * also names a system, because that is a kit somebody has to produce.
 */
export function isNavigationOnly(name) {
  const text = String(name || '').trim()
  if (!text) return false

  // "Spinal" or "Cranial" left on its own — what is left of "Spinal Brainlab"
  // once the navigation has become the AIRO / Curve button. It is not a
  // system (Brent, 11 Nov 2026: Edit booking offered supply buttons for it).
  if (LEFTOVER_ONLY.test(text)) return true

  NAV_WRITTEN.lastIndex = 0
  if (!NAV_WRITTEN.test(text)) return false
  // Something implanted is named here too, so the entry stands.
  if (findSystems(text).length) return false

  const rest = text
    .replace(NAV_WRITTEN, ' ')
    .replace(NAVIGATION_FILLER, ' ')
  // Anything left with a letter or a digit in it is a word this does not
  // recognise, and an unrecognised word on a kit line is not something to
  // quietly drop.
  return !/[a-z0-9]/i.test(rest)
}

/** The navigation platforms named in a piece of text. */
// ─── Navigation booked but not used (Brent, 30 Nov 2026) ────────────────────
// "When we don't use AIRO or Nav. Even when it was booked, we need the ability
// to say not used. It's rare but today it was booked and then not utilised."
// A line in the notes says so; the platform the booking implies is still shown,
// marked not used, and the Brainlab rules bill nothing for it.
// ─── No implants used (Brent, 1 Dec 2026) ──────────────────────────────────
// "When you click No usage; it should appear on the case tab in the cases page
// instead of still listing the system." A line of its own in the notes, which
// the card reads; the booked kit stays on the booking. Navigation is separate:
// an AIRO spin with no implants is still an AIRO case.
export const NO_IMPLANTS_LINE = 'No implants used'
const NO_IMPLANTS = /^\s*(?:notes?\s*:\s*)?no\s+(?:implants?\s+used|usage)\s*\.?\s*$/im

/** Whether the notes say no implants were used. Pure. */
export function noImplantsUsed(text) {
  return NO_IMPLANTS.test(String(text || ''))
}

/** The notes with the line added (on) or every such line taken out (off). Pure. */
export function notesWithNoImplants(notes, on) {
  const lines = String(notes || '').split('\n').filter(l => !NO_IMPLANTS.test(l))
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (on) lines.push(NO_IMPLANTS_LINE)
  return lines.join('\n')
}

export const NAVIGATION_NOT_USED_LINE = 'Navigation not used'
const NAV_NOT_USED = /\b(?:navigation|nav|airo|curve|brainlab)(?:\s*(?:\+|and|&)\s*curve)?\s*[:\-–—]?\s*(?:was\s+)?not\s+(?:used|utili[sz]ed)\b/i

/** Whether the text says the navigation was not used on the day. Pure. */
export function navigationNotUsed(text) {
  return NAV_NOT_USED.test(String(text || ''))
}

/** The notes with the "not used" line added (on) or every such line taken out (off). Pure. */
export function notesWithNavigationNotUsed(notes, on) {
  const lines = String(notes || '').split('\n').filter(l => !NAV_NOT_USED.test(l))
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (on) lines.push(NAVIGATION_NOT_USED_LINE)
  return lines.join('\n')
}

// The list line describes other people's operations, not this one (Brent,
// 13 Dec 2026: Berwick's anterior corpectomy was labelled AIRO + Curve because
// its List line said "following after Ankush's list … 2. PLIF"). A line that
// is the List label, or tells another surgeon's list, is never read for navigation.
const OTHER_CASES_LINE = /^\s*list\s*:|\b(?:after|following|behind)\b[^\n]*\blist\b|\b\w+['’]s\s+list\b/i
export const withoutListLines = text => String(text || '').split('\n').filter(l => !OTHER_CASES_LINE.test(l)).join('\n')

export function findNavigation(text) {
  const haystack = withoutListLines(text)
  const excluded = n => {
    if (!n.notWhen) return false
    return typeof n.notWhen === 'function' ? n.notWhen(haystack) : n.notWhen.test(haystack)
  }
  const found = NAVIGATION.filter(n => n.test.test(haystack) && !excluded(n))
  const named = found.filter(n => !n.onlyIfNothingElse)
  const names = (named.length ? named : found).map(n => n.name)
  // "If AIRO is used, so is Curve." The Curve is the navigation cart the AIRO
  // scan is used through, so an AIRO case is always AIRO + Curve. The Curve
  // can be used without the AIRO, so it is never the other way round.
  if (names.includes('AIRO') && !names.includes('Curve')) names.splice(names.indexOf('AIRO') + 1, 0, 'Curve')
  return names
}


/**
 * Which E4 product a bare "E4" on a kit line means.
 *
 * The RHH lists write "Diplomat + E4" and "Mariner + E4", which names a
 * distributor but not a product — E4 supply Global BMD PLIF, Catenary ALIF,
 * Dakota and Reform Cervical, and a loan request has to say which.
 *
 * Alongside Diplomat or Mariner it is a PLIF, so the cages are Global BMD PLIF.
 * Both of those are posterior lumbar constructs; the E4 part is the interbody
 * that goes with them. Confirmed by Brent, 23 September.
 *
 * Only where the line does not already name an E4 product, and only where one of
 * those two systems is present. A bare "E4" on its own stays ambiguous and
 * reaches the review queue as a question, which is the right outcome: guessing a
 * product here means a tray arriving that nobody can use.
 */
// An E4 product named outright. Nothing to resolve, and resolving anyway would
// turn a Dakota into a PLIF cage.
const NAMES_AN_E4_PRODUCT = /global\s*(?:bmd\s*)?(?:plif|alif)|global\s*bmd|dakota|reform|catenary/i
// Pedicle screws either side of it, or the procedure saying so outright. Thani
// writes "E4 cages" and means the Global BMD PLIF cage; on a PLIF there is no
// other E4 product it could be.
const IMPLIES_PLIF = /\b(?:diplomat|mariner|plif)\b/i

/**
 * @param {string} kit
 * @param {string} [context]  the procedure, where the kit line does not say
 *
 * "E4 cages" on its own is still ambiguous and still returns nothing — E4 make
 * four products and picking the wrong one means a tray arriving that nobody can
 * use. But "E4 cages" against "L4/5 PLIF" is not ambiguous at all, and that is
 * how most of these bookings are written.
 */
const PERC = 'mis|minimally\\s+invasive|percutaneous|percutaenous|percutanous|perc\\.?|percs?'

/**
 * Systems written under another name.
 *
 * Thani writes "Implanet" on a pedicle screw fixation and means Diplomat.
 * Implanet is not a pedicle screw system and we do not carry it, so a booking
 * naming it is a booking naming a product nobody can bring.
 */
// Brent, 28 Dec 2026: "Tasmin" is an obsolete Signus PLIF cage that is no
// longer used. Dubey still writes it on bookings ("Mariner + Tasmin") when he
// means E4's Global BMD PLIF cages — so it is read as that, everywhere a kit
// line is read. Nobody books Tasmin, so it is not limited to Dubey.
export const TASMIN = /\btasmin\b(?:\s+(?:plif\s+)?(?:cages?|interbod(?:y|ies)|spacers?))?/gi
/** The kit line with Dubey's obsolete "Tasmin" read as Global BMD PLIF. Pure. */
export const withoutTasmin = text => String(text || '').replace(TASMIN, 'Global BMD PLIF')

const SYSTEM_ALIASES = [
  { written: TASMIN, means: 'Global BMD PLIF' },
  { written: /\bimplanet\b/gi, means: 'Diplomat' },
  // Brent, 4 Nov 2026: "MIS and percutaneous screw system are the same thing —
  // if the portal sees percutaneous screw system, or MIS, or perc screws or
  // anything similar, it can assume Mariner MIS." A booking for Ankush read
  // as "Mariner percutaneous screw system" AND "Mariner MIS": two sets for one.
  { written: new RegExp(`\\bmariners?\\s*[-–(]?\\s*(?:${PERC})(?:\\s+(?:pedicle\\s+)?screws?)?(?:\\s+(?:system|set|kit))?(?:\\s*\\))?`, 'gi'), means: 'Mariner MIS' },
  { written: new RegExp(`(?<!mariners?\\s*)\\b(?:${PERC})\\s+(?:pedicle\\s+)?screws?(?:\\s+(?:system|set|kit))?\\b`, 'gi'), means: 'Mariner MIS' },
  // "MIS" as a kit entry of its own: the only MIS screw set we bring.
  { written: /(^|[/+,&;]\s*|\band\s+)MIS(?=\s*(?:$|[/+,&;(]|\band\b))/g, means: '$1Mariner MIS' },
  // Brent, 6 Nov 2026: "KT is not a system." KT Medical is the distributor
  // (Lonestar, Firebird, Forza), so the word is dropped: "KT Lonestar" is
  // Lonestar, and a kit of only "KT" is no kit — which lets the surgeon's
  // usual fill it (JPW's ACDF is Lonestar).
  { written: /\bKT(?:[\s-]+medical)?\b(?:'s)?/gi, means: '' },
  // Brent, 2 Dec 2026: "Get rid of the inconsistency of CYLOX and CYLOX ST.
  // Drop the ST from all bookings" — one name, in capitals, however written.
  { written: /\bcylox(?:[\s-]*st\b)?/gi, means: 'CYLOX' }
]

/**
 * The kit line, resolved: aliases applied and a bare E4 named where the
 * procedure settles which product it is.
 *
 * In one place because it has to run everywhere the kit is shown or written —
 * reading an email, drawing the queue card, accepting onto the calendar, and
 * reading a booking back off it. Doing it only where the email is read fixes
 * the next booking and leaves the one on screen wrong, which is exactly what
 * happened.
 *
 * @param {string} kit
 * @param {string} [context]  the procedure, where the kit line does not say
 */
export function resolveKit(kit, context = '') {
  let text = String(kit || '')
  if (!text.trim()) return text

  for (const { written, means } of SYSTEM_ALIASES) text = text.replace(written, means)

  const e4 = resolveE4Product(text, context)
  if (e4) text = text.replace(/\bE4(?:\s+(?:global\s+)?cages?)?\b/i, e4)

  text = text.replace(/\s{2,}/g, ' ').trim()
    // Whatever an alias emptied leaves no stray separator behind.
    .replace(/^(?:\s*(?:[/+,&;]|\band\b)\s*)+/i, '').replace(/(?:\s*(?:[/+,&;]|\band\b)\s*)+$/i, '')
    .replace(/\s*([/+,&;])(?:\s*[/+,&;])+\s*/g, ' $1 ').replace(/\s*\(\s*\)/g, '').trim()
  return onceEach(text, 'Mariner MIS')
}

/** "Mariner MIS and Mariner MIS" → "Mariner MIS": one set, however often it was named. */
function onceEach(text, name) {
  const all = new RegExp(`\\b${name}\\b`, 'gi')
  if ((text.match(all) || []).length < 2) return text
  // The first mention stays where it was; a supply written on a later one
  // ("… and Mariner MIS (Distributor Loan)") is carried onto it, not lost.
  const pattern = new RegExp(`(\\s*(?:[/+,&;]|\\band\\b)\\s*)?\\b${name}\\b((?:\\s*\\([^)]*\\))*)`, 'gi')
  const supplies = [...text.matchAll(pattern)].map(m => m[2] || '')
  const supply = supplies.find(Boolean) || ''
  let seen = false
  return text
    .replace(pattern, (m, sep = '') => {
      if (seen) return ''
      seen = true
      return `${sep}${name}${supply}`
    })
    .replace(/^\s*(?:[/+,&;]|and\b)\s*/i, '').replace(/\s{2,}/g, ' ').trim()
}

export function resolveE4Product(kit, context = '') {
  const text = String(kit || '')
  if (!/\be4\b/i.test(text)) return null
  if (NAMES_AN_E4_PRODUCT.test(text)) return null
  return IMPLIES_PLIF.test(`${text} ${context}`) ? 'Global BMD PLIF' : null
}

/**
 * The systems a kit line names, with a bare "E4" resolved where it can be.
 *
 * Used when turning an ingested booking into something orderable: the line as
 * written is kept for display, and this is what the loan logic and the
 * distributor routing work from.
 */
export function systemsInKit(kit) {
  const text = String(kit || '')
  // Through findSystems, which already knows every system's spellings and stops
  // a looser pattern claiming words a more specific one matched.
  let found = findSystems(text).map(s => s.name)

  // "E4 Reform" named two systems: the product, and "E4 Cages" from the bare
  // E4 in front of it. So a kit line that said exactly which E4 product it was
  // still asked which E4 product it was — and did it alongside the real
  // answer. Where the line names one outright, the generic match is noise.
  if (found.length > 1 && NAMES_AN_E4_PRODUCT.test(text)) {
    found = found.filter(name => name !== 'E4 Cages')
  }

  const e4 = resolveE4Product(text)
  if (!e4) return found
  // "E4 Cages" is what a bare "E4" matches; alongside Diplomat or Mariner the
  // product is known, so name it.
  return found.map(name => (name === 'E4 Cages' ? e4 : name))
}

// ─── Only kit names on the kit line (Brent, 18 Dec 2026) ─────────────────────
// "Only actual kit names should be included as kit. The portal should not
// confuse patient names or other details as kits." A free-text kit cell from a
// theatre list ("Diplomat open Everest insitu - removal tray coming over …",
// "Trauma ACDF Shoreline") becomes the systems it names; the cell as written
// goes to the note, so nothing said is lost. A cell that names no system and
// no navigation is no kit at all — it is all note.
const KIT_FILLER = /\b(?:open|mis|loan|consignment|distributor|kits?|sets?|cages?|and|plus|with|the|tm|kt|lhc|dno)\b|[+/&,;()\-]/gi
// Navigation is never put on a booking from an email (Brent, 18 Dec 2026: "stop
// including spinal Brainlab in bookings … It's not needed when adding
// bookings. The only purpose of it is to inform the billing") — the billing
// rules read the operation (brainlabBilling.js). Varioguide stays: it is listed
// like a system (Brent, 23 Nov 2026).
const NAV_WORDS_ON_KIT = /\b(?:airo(?:\s*\+\s*curve)?|brain\s*-?\s*labs?|blabs|curve|stealth|o-?arm|navigation|nav)\b/gi
const NAV_FILLER_WORDS = /\b(?:spinal|cranial|ent|intra\s*-?\s*op(?:erative)?|ct|scan|spin|requested|request|ticked|booked|by|rooms?|with|and|for|use|used|required|please)\b/gi
const VARIOGUIDE_WORD = /\bvario\s*guide(?:\s*[12](?:\.0)?)?\b/i

/** Text with the navigation words taken out and the separators left tidy. */
export function withoutNavigationWords(text) {
  const said = String(text || '')
  const loneCategory = /(?:^|[;/,]|\s\+)\s*(?:spinal|cranial)\s*(?:$|[;/,]|\+\s)/i.test(said)
  if (!said.match(NAV_WORDS_ON_KIT) && !loneCategory) return said.replace(/\s{2,}/g, ' ').trim()
  const joiner = /\s\/\s|\s*;\s*/.test(said) || !/\s\+\s/.test(said) ? ' / ' : ' + '
  return said.replace(NAV_WORDS_ON_KIT, ' ')
    .replace(/\b(?:spinal|cranial)\b/gi, ' ')
    .split(/\s*(?:[/;,]|\s\+\s|^\+|\+$)\s*/)
    .map(p => p.replace(/\s{2,}/g, ' ').replace(/^[\s&+-]+|[\s&+-]+$/g, '').trim())
    .filter(p => p && p.replace(/\([^)]*\)/g, '').replace(NAV_FILLER_WORDS, '').replace(/[\s()&+-]/g, ''))
    .join(joiner)
}

/** Whether a sentence is only about navigation ("Spinal Brainlab navigation ticked"). */
export function onlyAboutNavigation(text) {
  const said = String(text || '')
  if (!said.match(NAV_WORDS_ON_KIT) || VARIOGUIDE_WORD.test(said)) return false
  return !said.replace(NAV_WORDS_ON_KIT, ' ').replace(NAV_FILLER_WORDS, ' ')
    .replace(/[^a-z0-9]+/gi, '')
}

// Loan implants, the implant bank add-on (Brent, 18 Dec 2026) — read here and
// in kitSupply.js, which imports these.
export const LOAN_IMPLANTS_SOURCE = String.raw`\b(?:loan\s+implants?|implants?\s+(?:on\s+)?loan|(?:loan\s+)?implant\s+bank|loan\s+bank|implants?\s+only)\b`
export function saysLoanImplants(text) {
  return new RegExp(LOAN_IMPLANTS_SOURCE, 'i').test(String(text || ''))
}

export function kitNamesOnly(text) {
  const written = withoutNavigationWords(withoutTasmin(text).replace(/\s{2,}/g, ' ').trim())
  if (!written) return { kit: '', note: '' }
  const found = findSystems(written)
  const systems = found.map((s, i) => {
    // "Mariner open", "Mariner MIS": the variant said after the name is part of it.
    const after = written.slice(s.index + s.matched.length).match(/^\s+(open|mis)\b/i)
    const name = after ? written.slice(s.index, s.index + s.matched.length + after[0].length) : s.matched
    // "Global BMD loan implants" — the implant bank add-on (Brent, 18 Dec 2026).
    const segment = written.slice(s.index + s.matched.length, found[i + 1]?.index ?? written.length)
    return { name, loanImplants: saysLoanImplants(segment) }
  })
  const vario = written.match(VARIOGUIDE_WORD) || []
  if (!systems.length) {
    return vario.length ? { kit: written, note: '' } : { kit: '', note: written }
  }
  const implants = systems.some(s => s.loanImplants)
  let rest = written.replace(new RegExp(LOAN_IMPLANTS_SOURCE, 'gi'), ' ')
  for (const s of [...systems.map(x => x.name), ...vario]) rest = rest.replace(s, ' ')
  rest = rest.replace(KIT_FILLER, ' ').replace(/\s+/g, ' ').trim()
  const named = [...systems.map(s => s.loanImplants ? `${s.name.trim()} (Loan implants)` : s.name.trim()), ...vario]
  if (!rest && !implants) return { kit: written, note: '' }
  return { kit: named.join(' + '), note: rest ? written : '' }
}

// ─── The pedicle screw system first (Brent, 18 Dec 2026) ────────────────────
// "I don't like that diplomat is not being listed first on bookings like Hardy
// for next week. The pedicle screw system should always be listed first." A
// PLIF booked from the buttons wrote "Global BMD PLIF + Diplomat", and the
// title takes the first system, so it read "Hardy GLOBAL BMD PLIF - Dubey".
// Screw-and-rod systems first, everything else after in the order written.
const SCREW_SYSTEM = /\b(?:diplomat|mariner(?!\s*outrigger)|firebird|northstar|re\s*line|reform)\b/i

/** Whether a kit entry's name is a pedicle screw (screw-and-rod) system. Pure. */
export function isScrewSystem(name) {
  return SCREW_SYSTEM.test(String(name || '').replace(/[([{].*$/, ''))
}

/** Entries (anything with `.system`) with the screw systems moved first. Pure. */
export function screwSystemsFirst(entries) {
  const list = Array.isArray(entries) ? entries : []
  const screws = list.filter(e => isScrewSystem(e?.system))
  if (!screws.length || screws.length === list.length) return list
  return [...screws, ...list.filter(e => !isScrewSystem(e?.system))]
}

/**
 * A kit line with its screw systems moved to the front. Split only at the
 * separators outside brackets (" + ", " / ", " & ", ", "), each part kept
 * exactly as written, the line's own first separator used to join. A line
 * with nothing to move comes back unchanged. Pure.
 */
export function kitScrewSystemFirst(kit) {
  const text = String(kit || '')
  const parts = []
  const seps = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      const m = /^(\s+[+/&]\s+|,\s+)/.exec(text.slice(i))
      if (m) {
        parts.push(text.slice(start, i))
        seps.push(m[0])
        i += m[0].length - 1
        start = i + 1
      }
    }
  }
  parts.push(text.slice(start))
  if (parts.length < 2) return text
  const firstScrew = parts.findIndex(p => isScrewSystem(p))
  if (firstScrew <= 0) return text
  if (!parts.slice(0, firstScrew).some(p => p.trim() && !isScrewSystem(p))) return text
  const ordered = [...parts.filter(p => isScrewSystem(p)), ...parts.filter(p => !isScrewSystem(p))]
  const joiner = seps[0]
  return ordered.map(p => p.trim()).filter(Boolean).join(joiner)
}
