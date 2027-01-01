import { isCranialCase, mentionsSpine } from './cranial.js'
import { normaliseSurgeon } from './parse.js'
import { findSystems } from './systems.js'

// ─── What the patient already has in ─────────────────────────────────────────
// A booking that says "removal of existing fusion" or "revision" is asking a
// question the team has to answer before the day: what is in there, who put it
// in, and when. Get it wrong and the right screwdriver is in another hospital.
//
// The answer is already filed. Every usage sheet the team has ever sent goes to
//   /ALL SURGEON USAGE/SPINE/{SURGEON}/{MONTH YEAR}/{FOLDER}
// and the folder is named to a convention the team has kept for years:
//
//   Millward 29.09.26 Ibbett Diplomat PSF CLV
//   Petrusma 28.09.26 Thani C1-2 CLV
//   Norman 28.09.26 Thani ALIF CLV
//
// Surname, date, surgeon, what went in, where. Years of it, searchable.
//
// ── What this cannot do, and must not pretend to ──
//
// The app holds surnames and nothing else, on purpose. So a match is a patient
// with the same surname — not necessarily this patient. Two Smiths is not
// far-fetched over a decade of operating in one city, and "this patient has a
// Diplomat in situ" stated confidently about the wrong Smith is worse than
// saying nothing. Everything here is phrased as what was found, never as what
// this patient has.

/** Words in a booking that mean somebody needs to know what is already in. */
const ASKS_ABOUT_EXISTING = new RegExp([
  'revision', 'removals?', 'remove', 'explant', 'existing',
  'in\\s*-?\\s*situ', 'insitu', 'previous', 'prior', 're-?do',
  'extend(?:ing|ed)?\\s+(?:the\\s+)?(?:fusion|construct)',
  'adjacent\\s+segment'
].map(w => `\\b${w}\\b`).join('|')
  // "R/O" is how the team writes removal of — Hudson's booking on 13 October
  // reads "R/O C5/6 ACDF plate" and nothing else in it says removal at all.
  + '|\\bR\\s*/\\s*O\\b', 'i')

// ── Flagged for the team leader (Brent, 9 Nov 2026) ──
// "When you see the word extension or connection to existing construct in the
// booking you need to flag this so that the team leader searches for the
// previous booking in Dropbox and identifies what is in situ. This will be
// automated once the Dropbox files are fully redacted."
//
// Narrower than ASKS_ABOUT_EXISTING: that one also catches "previous" and
// "prior", which a booking's notes use about days and lists ("moved from the
// previous Tuesday"), and a flag that cries wolf on the week gets ignored.
// Widened (Brent, 18 Nov 2026: "extension, revision, connection, connecting
// existing constructs, removal cases. Any keyword that indicates the patient
// might have preexisting hardware"). Still never "previous"/"prior" on their
// own: they have to be about a fusion, construct or hardware.
const HARDWARE = '(?:construct|fusion|fixation|instrumentation|hardware|metalwork|implants?|screws?|rods?|plates?|cages?|cerclage|wires?)'
const FUSED_OP = '(?:fusion|ACDF|ALIF|PLIF|TLIF|XLIF|OLIF|LLIF|PSF|fixation|instrumentation|arthrodesis|disc\\s+replacement|arthroplasty|cervical\\s+plate)'
const IN_SITU = [
  ['extension', new RegExp(`\\bextension\\b|\\bextend(?:s|ing|ed)?\\s+(?:the\\s+)?(?:${HARDWARE}|up|down|cranially|caudally|proximally|distally)\\b`, 'i')],
  ['connection to existing construct', /\b(?:connect(?:ion|ing|s|ed)?|join(?:ing|s|ed)?|link(?:ing|s|ed)?)\s+(?:(?:in)?to\s+|onto\s+|with\s+)?(?:the\s+)?(?:existing|previous|old|prior|current)\b/i],
  ['existing construct', new RegExp(`\\b(?:existing|previous|old|prior|retained)\\s+(?:(?!to\\b)\\S+\\s+){0,2}?${HARDWARE}\\b|\\b(?:previous|prior|old)\\s+(?:(?!to\\b)\\S+\\s+)?${FUSED_OP}\\b|\\bpreviously\\s+(?:fused|instrumented|plated)\\b|\\b(?:post|s\\/p)\\s*-?\\s*${FUSED_OP}\\b`, 'i')],
  ['revision', /\brevision\b|\brevis(?:e|ed|ing)\b|\bre-?do\b|\bre-?operation\b|\bre-?explor(?:e|ation)\b|\breturn\s+to\s+theatre\b|\bRTT\b|\btake\s*-?\s*back\b|\b(?:rod|screw|cage|plate)\s+(?:exchange|replacement|revision)\b/i],
  ['removal', /\bremovals?\b|\bremov(?:e|ing)\b|\bexplant(?:ation)?\b|\bR\s*\/\s*O\b|\bROMW\b|\bretrieval\b|\bextraction\s+of\s+(?:the\s+)?(?:screws?|rods?|plates?|cages?|hardware|metalwork)/i],
  ['hardware failure', new RegExp(`\\b(?:broken|fractured|failed|failing|loose|loosened|loosening|migrated|migrating|backed[-\\s]?out|pulled[-\\s]?out|subsided|displaced)\\s+(?:\\w+\\s+)?${HARDWARE}\\b|\\b${HARDWARE}\\s+(?:failure|fracture|breakage|loosening|migration|pull-?out|back-?out|subsidence)\\b|\\bpseudo-?arthrosis\\b|\\bnon-?union\\b`, 'i')],
  ['adjacent segment', /\badjacent\s+(?:segment|level)|\bASD\b|\b(?:proximal|distal)\s+junctional\b|\bjunctional\s+(?:kyphosis|failure)\b|\b[PD]JK\b|\b[PD]JF\b/i],
  ['in situ', /\bin\s*-?\s*situ\b|\binsitu\b/i]
]

const NOT_SPINE = /\b(?:knees?|hips?|shoulders?|ankles?|wrists?|hands?|fingers?|thumbs?|carpal|elbows?|femo?r\w*|tibi\w*|fibula\w*|humer\w*|radius|ulna\w*|clavic\w*|scaphoid|patell\w*|acetabul\w*|mandib\w*|maxill\w*|orbit\w*|zygom\w*|tmj|sinus\w*|fess|septo\w*|nasal|tonsil\w*|ears?|mastoid\w*|carpal\s+tunnel)\b/i

/** Why this case needs what is in situ checked ("extension", "revision"…), or null. */
export function inSituReason(text) {
  const t = String(text || '')
  // Spine hardware only: a redo craniotomy is not a construct to look up
  // (Brent, 27 Nov 2026).
  if (isCranialCase(t)) return null
  // In situ is only for spine cases (Brent, 2 Jan 2027: "Redo needle
  // aspiration of cerebral abscess" got In situ?). An operation on a limb,
  // the face or the sinuses with nothing spinal in it is never asked.
  if (NOT_SPINE.test(t) && !mentionsSpine(t)) return null
  // Someone has said there is nothing in there (Edit booking, 3 Dec 2026).
  if (NOTHING_IN_SITU.test(t)) return null
  return IN_SITU.find(([, re]) => re.test(t))?.[0] || null
}

// ── Already written on the booking (Brent, 9 Nov 2026) ──
// "If a booking already has something listed for what's in situ then there's
// no need for the reminder at the top of the page." A booking whose notes read
// "Removal/Extending Existing System - Diplomat as per Sharon" or "Stryker
// Tritanium cages in situ as per Hana" has had its answer found already. One
// line has to say both things: that it is already in (in situ, existing, old,
// previous …) and what it is (a system, or a maker's name). A line like
// "extension of L5/S1 fixation" says neither, and the kit line is what we are
// bringing, not what is in there.
const ALREADY_IN = /\bin\s*-?\s*situ\b|\binsitu\b|\bexisting\b|\balready\s+in\b|\b(?:previous|prior|old)\s+(?:construct|fusion|instrumentation|hardware|system|screws?|rods?|plate|cages?|metalwork)\b/i
const MAKERS = /\b(?:medtronic|synthes|depuy|zimmer|biomet|tritanium|solera|cd\s*horizon|xia|everest|expedium|viper|mesa|k2m|seaspine|alphatec|spineart|aesculap|ulrich|baui|medacta|ldr|mobi-?c|prestige|sintea|kls|signus|globus|nuvasive|stryker|orthofix|device)\b/i
const OUR_KIT = /^(?:TM\b|Brainlab|AIRO|Curve)/i

// ── Set by hand in Edit booking (Brent, 3 Dec 2026: "Need to be able to
// adjust Insitu in the booking somewhere") ──
// Two lines of the notes, one at a time: "In situ: Diplomat" (whatever is
// typed after the colon is the card's flag, "Diplomat in situ") or "Nothing
// in situ", which takes the In situ? tag off a case the words made look like
// a revision or extension.
const IN_SITU_SET = /^\s*in\s*-?\s*situ\s*:\s*(.*?)\s*$/i
const NOTHING_IN_SITU = /\bnothing\s+(?:is\s+)?in\s*-?\s*situ\b|\bno\s+(?:hardware|implants?|metalwork)\s+in\s*-?\s*situ\b/i
export const NOTHING_IN_SITU_LINE = 'Nothing in situ'
const splitLines = lines => (Array.isArray(lines) ? lines : [lines])
  .flatMap(l => String(l || '').split('\n'))

/** What the notes say was set by hand: `{ what, nothing }`. Pure. */
export function inSituSet(notes) {
  let what = ''
  let nothing = false
  for (const line of splitLines(notes)) {
    const m = line.match(IN_SITU_SET)
    if (m && m[1]) what = m[1].slice(0, 60)
    else if (NOTHING_IN_SITU.test(line)) nothing = true
  }
  return { what, nothing: nothing && !what }
}

/** The notes with the hand-set line replaced: `{ what }`, `{ nothing: true }`, or `{}` to clear. Pure. */
export function notesWithInSitu(notes, { what = '', nothing = false } = {}) {
  const lines = String(notes || '').split('\n')
    .filter(l => !IN_SITU_SET.test(l) && !NOTHING_IN_SITU.test(l))
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  const w = String(what || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (w) lines.push(`In situ: ${w}`)
  else if (nothing) lines.push(NOTHING_IN_SITU_LINE)
  return lines.join('\n')
}

/** Whether the booking already says what is in situ, so nobody needs reminding to find it. */
export function inSituNoted(lines) {
  const set = inSituSet(lines)
  if (set.what || set.nothing) return true
  return (Array.isArray(lines) ? lines : [lines]).some(line => {
    const t = String(line || '')
    if (!ALREADY_IN.test(t)) return false
    return MAKERS.test(t) || findSystems(t).some(s => !OUR_KIT.test(s.name))
  })
}

const MAKER_NAMES = { cd: 'CD Horizon', 'cd horizon': 'CD Horizon', xia: 'Xia', kls: 'KLS', ldr: 'LDR', mobic: 'Mobi-C', 'mobi-c': 'Mobi-C', k2m: 'K2M' }
const titled = w => MAKER_NAMES[w.toLowerCase()] || w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()

/**
 * What the booking says is in situ, as a short flag for the case card
 * (Brent, 18 Nov 2026: "pull the note out onto the case tab and put a comment
 * 'diplomat in situ' or similar as a flag for clinical staff"). From the line
 * inSituNoted accepted: the systems it names, else the makers — "Diplomat in
 * situ", "Stryker in situ". Null when no line says what is in there.
 */
export function inSituNote(lines) {
  const set = inSituSet(lines)
  if (set.what) return /\bin\s*-?\s*situ\b/i.test(set.what) ? set.what : `${set.what} in situ`
  if (set.nothing) return null
  for (const line of (Array.isArray(lines) ? lines : [lines])) {
    const t = String(line || '')
    if (!ALREADY_IN.test(t) || NOTHING_IN_SITU.test(t)) continue
    const systems = [...new Set(findSystems(t).filter(x => !OUR_KIT.test(x.name)).map(x => x.name))]
    if (systems.length) return `${systems.join(' + ')} in situ`
    const makers = [...new Set((t.match(new RegExp(MAKERS.source, 'gi')) || []).map(titled))]
    if (makers.length) return `${makers.join(' + ')} in situ`
  }
  return null
}

// ── A removal says what is in there (Brent, 4 Dec 2026: "How can the portal
// ask what's in situ, when the case is booked as removal of Mariner and the
// system is booked as Mariner") ──
// A case that is only a removal takes out what is in situ, and the kit booked
// for it is that system's set. So the kit answers the question: "Mariner in
// situ", no In situ? tag. Not when anything new goes in (extension, revision,
// fusion …) — then the kit is what we are bringing. Our own kits, navigation
// and the Outrigger / screw removal set never count.
const REMOVAL_WORDS = /\bremovals?\b|\bremov(?:e|ing)\b|\bexplant(?:ation)?\b|\bR\s*\/\s*O\b|\bROMW\b|\bretrieval\b|\bextraction\b/i
const SOMETHING_NEW = /\bextend\w*|\bextension\b|\brevis\w*|\bredo\b|\bfus(?:e|ion|ed)\b|\b[PTAXOL]{1,2}LIF\b|\bACDF\b|\bPSF\b|\bre-?instrument\w*|\breplace\w*|\bexchange\b|\binsert\w*|\bconnect\w*|\bcage\b|\bcorpectomy\b|\barthroplasty\b/i
const NOT_IN_THERE = /outrigger|screw\s+removal/i

/** "Mariner in situ" when the booking is only a removal and its kit names the system; else null. Pure. */
export function removalInSitu(operation, kit) {
  const op = String(operation || '')
  if (!REMOVAL_WORDS.test(op) || SOMETHING_NEW.test(op)) return null
  const names = [...new Set(findSystems(`${op}\n${kit || ''}`)
    .map(x => x.name).filter(n => !OUR_KIT.test(n) && !NOT_IN_THERE.test(n)))]
  return names.length ? `${names.join(' + ')} in situ` : null
}

/**
 * The in-situ facts for a booking, as the card shows them: `inSitu` (why
 * someone must find out, or null) and `note` ("Diplomat in situ", or null).
 * Hand-set lines win, then what the notes say, then a removal's own kit.
 */
export function inSituFor({ title = '', operation = '', notes = [], kit = '' } = {}) {
  const lines = [operation, ...(notes || [])]
  const set = inSituSet(lines)
  const written = inSituNote(lines)
  const note = written || (set.nothing ? null : removalInSitu(`${title}\n${operation}`.trim(), kit))
  const known = inSituNoted(lines) || Boolean(note)
  return {
    inSitu: known ? null : inSituReason([title, operation, ...(notes || [])].join(' \n ')),
    note
  }
}

/** Whether this booking needs the history looked up at all. */
export function needsPriorImplants(text) {
  return ASKS_ABOUT_EXISTING.test(String(text || ''))
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * The date out of a folder name: 29.09.26, 29/9/26, 29-09-2026.
 *
 * Two-digit years are 2000s. The business did not operate in 1926 and will not
 * be reading these in 2126.
 */
function dateFrom(text) {
  const numeric = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/.exec(text)
  if (numeric) {
    const [, d, m, y] = numeric
    const year = y.length === 4 ? Number(y) : 2000 + Number(y)
    const month = Number(m)
    const day = Number(d)
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
  }
  const named = /\b(\d{1,2})\s*([A-Za-z]{3,})\s*(\d{2,4})\b/.exec(text)
  if (named) {
    const month = MONTHS.indexOf(named[2].slice(0, 3).toLowerCase())
    if (month >= 0) {
      const year = named[3].length === 4 ? Number(named[3]) : 2000 + Number(named[3])
      return `${year}-${String(month + 1).padStart(2, '0')}-${String(named[1]).padStart(2, '0')}`
    }
  }
  return null
}

const HOSPITAL = /\b(RHH|CLV|CALVARY|LENAH)\b/i

/**
 * One filed case, read out of its folder name.
 *
 * @param {string} name  e.g. "Millward 29.09.26 Ibbett Diplomat PSF CLV"
 * @param {string} [path] where it was found, which is how the surgeon is known
 *        when the name itself does not say
 */
export function readFiledCase(name, path = '') {
  const text = String(name || '').trim()
  if (!text) return null

  // The surname leads, by convention, and is the only patient detail kept.
  const surname = (/^([A-Za-z][A-Za-z'’-]+)/.exec(text) || [])[1] || null
  if (!surname) return null

  const date = dateFrom(text)

  // The surgeon is in the name on most of them, and always in the path — the
  // tree is filed by surgeon, which is what makes the folder above it the
  // reliable answer.
  const fromPath = /ALL SURGEON USAGE\/SPINE\/([^/]+)/i.exec(String(path))
  const surgeon = normaliseSurgeon(fromPath?.[1] || '')
    || text.split(/\s+/).map(normaliseSurgeon).find(Boolean)
    || null

  const systems = findSystems(text).map(s => s.name)
  const hospital = (HOSPITAL.exec(text) || [])[1]?.toUpperCase() || null

  return {
    patient: surname.charAt(0).toUpperCase() + surname.slice(1).toLowerCase(),
    date,
    surgeon,
    systems,
    hospital: hospital === 'CALVARY' || hospital === 'LENAH' ? 'CLV' : hospital,
    // Kept whole, because the convention is not universal and the words nobody
    // parsed are sometimes the ones that matter.
    filedAs: text
  }
}

/**
 * Filed cases that might be this patient, most recent first.
 *
 * @param {Array} filed        every case read out of the tree
 * @param {string} patient     the surname on the booking
 * @param {string} [surgeon]   the surgeon on the booking
 */
export function priorImplantsFor(filed, patient, surgeon) {
  const surname = String(patient || '').trim().toLowerCase()
  if (!surname) return []

  const theirs = normaliseSurgeon(surgeon) || null

  return (filed || [])
    .filter(Boolean)
    .filter(c => c.patient?.toLowerCase() === surname)
    .map(c => ({
      ...c,
      // A case found under another surgeon is worth showing and worth marking.
      // Most patients come back to the same one; the ones who do not are
      // exactly the ones somebody would otherwise miss.
      sameSurgeon: Boolean(theirs && c.surgeon === theirs)
    }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
}

/**
 * What to say about what was found.
 *
 * Deliberately hedged. These are matched on a surname alone, because a surname
 * is all this app keeps — so the honest claim is about the record, not about
 * the patient in front of anybody.
 */
export function describePrior(matches, surgeon) {
  if (!matches?.length) return null
  const theirs = normaliseSurgeon(surgeon)
  const elsewhere = matches.filter(m => !m.sameSurgeon)

  if (matches.length === 1) {
    const one = matches[0]
    const who = one.sameSurgeon ? '' : ` under ${one.surgeon || 'another surgeon'}`
    return `One earlier case filed under this surname${who}. Check it is the same patient.`
  }
  const note = elsewhere.length && theirs
    ? ` ${elsewhere.length} of them under another surgeon.`
    : ''
  return `${matches.length} earlier cases filed under this surname.${note} Check they are the same patient.`
}
