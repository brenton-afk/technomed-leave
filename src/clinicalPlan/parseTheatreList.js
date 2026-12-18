import {
  SURGEON_KEYS, normaliseSurgeon, stripIdentifiers, sanitisePatient, isBareParticle
} from './parse.js'
import { brainlabFromKit } from './attendance.js'
import { toDateStr } from './week.js'
import { systemsInKit, kitNamesOnly } from './systems.js'

/** A cell that is a UR number, a date of birth or a bare count — never a kit. */
function isIdentifierCell(cell) {
  return /^[\d\s\/.\-:]+$/.test(String(cell || '').trim())
}

/** Whether a cell names an implant system. */
function namesSystem(cell) {
  return systemsInKit(String(cell || '')).length > 0
}

// ─── Reading an RHH theatre list out of an email ─────────────────────────────
// One email, a whole week: seven cases across four days is a normal Monday
// morning. It arrives as a table pasted out of the hospital's theatre system,
// so the reliable structure is the HTML, not the text — flattening the table to
// lines interleaves the columns and puts one case's procedure above another
// case's patient, which is unparseable and, worse, parseable *wrongly*.
//
// The list carries patient first names and dates of birth. Those are stripped
// here, at the door, and never returned: the app stores surnames and nothing
// else, and an ingestion path is exactly where that rule would quietly lapse.
//
// Nothing here writes anywhere. It turns an email into candidate bookings for a
// person to confirm, which is the whole design — the table is messy enough that
// a wrong reading is likely, and a wrong booking is worse than a missing one.

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december']

/** "21st September 2026" → "2026-09-21". */
export function parseListDate(text) {
  const m = /(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/.exec(String(text || ''))
  if (!m) return null
  const month = MONTHS.findIndex(name => name.startsWith(m[2].toLowerCase().slice(0, 3)))
  if (month < 0) return null
  return toDateStr({ year: Number(m[3]), month: month + 1, day: Number(m[1]) })
}

/**
 * A patient cell: an upper-case surname, usually followed by a given name.
 *
 * The surname is the only part kept. The given name and any date of birth in
 * the same cell are dropped here rather than downstream, so nothing that
 * reaches the rest of the app has ever held them.
 */
// Operation words and acronyms written in capitals are not surnames (Brent,
// 18 Dec 2026: "ACDF C4/5" was read as a patient called Acdf, and "VNS
// generator replacement" as one called Vns).
const NOT_A_SURNAME = /^(?:ACDF|ACCF|ALIF|PLIF|TLIF|XLIF|OLIF|LLIF|PSF|PCF|ORIF|MIS|VNS|DBS|EVD|VP|VPS|FESS|ETV|ASD|PJK|ROMW|SIJ|CSF|EVAC|DNO|LP|TBA|TBC|NIL|NAV|AIRO|DTBV|CBM|DBM)$/
const OPERATION_WORDS = /\b(?:replacement|fixation|fixtion|fusion|laminectomy|decompression|discectomy|generator|removal|revision|extension|biopsy|craniotomy|insertion|exchange|washout|screws?)\b/i
const SPINAL_LEVEL = /\b[CTLS]\d{1,2}\s*[/-]\s*[CTLS]?\d/i

export function readPatientCell(text) {
  // A UR number written before the name (Toby, 18 Dec 2026: "<UR> SURNAME,
  // Given") is not part of it — the name after it still is the patient.
  const raw = String(text || '').trim().replace(/^[\d\s/.:-]+(?=[A-Za-z])/, '')
  if (!raw) return null
  if (SPINAL_LEVEL.test(raw) || OPERATION_WORDS.test(raw)) return null
  // "Surname, Given": a surname in ordinary case, a comma, then a given name.
  const comma = /^([A-Z][a-z'’]+(?:[ -](?:[A-Z][a-z'’]+|[a-z]{1,3}))*),\s*[A-Z][a-z]+/.exec(raw)
  if (comma && !systemsInKit(comma[1]).length) return sanitisePatient(comma[1], { known: comma[1] })
  // Three or more upper-case letters. Two was not enough: "KT Lonestar" is a
  // kit, and it was being read as a patient called Kt — which then took the real
  // patient's place on the case and pushed the surname into the procedure. A
  // genuine two-letter surname would now be missed, and that is the better
  // failure: it shows up in the review queue as a case with no patient rather
  // than as a case with a confidently wrong one.
  //
  // Apostrophes and hyphens are part of a surname: O'BRIEN, PETERS-WILLKE.
  //
  // Every capitalised word, not only the first: the given name follows in
  // ordinary case, so "VAN DER BERG Johanna" is the surname Van der Berg and
  // "LLOYD JONES Mary" is Lloyd Jones. A leading two-letter word is allowed
  // only when it is a particle — "DE SILVA" — which keeps "KT Lonestar" out.
  // A comma may follow the surname — "PHILLIPS, Michelle" — and that row was
  // being missed altogether.
  const m = /^((?:[A-Z][A-Z'’\-]+\s+)*[A-Z][A-Z'’\-]+)(?=[\s,]|$)/.exec(raw)
  if (!m) return null
  const words = m[1].split(/\s+/)
  if (words[0].length < 3 && !isBareParticle(words[0])) return null
  if (words.some(w => NOT_A_SURNAME.test(w.replace(/[’']/g, '')))) return null
  // A cell that is only a heading word is not a patient.
  if (['THEATRE', 'LIST', 'NEUROSURGERY', 'ORTHOPAEDICS', 'KIT', 'DOB'].includes(words[0])) return null
  // Never more than four words; past that it is not a name in this column.
  const surname = words.slice(0, 4).join(' ')
  return sanitisePatient(surname, { known: surname })
}

/** Whether a cell names one of the surgeons, in any of the ways they are written. */
function readSurgeonCell(text) {
  const raw = String(text || '').trim()
  if (!raw || raw.length > 40) return null
  // Must look like a name rather than a sentence.
  if (/\d/.test(raw) || raw.split(/\s+/).length > 3) return null
  return normaliseSurgeon(raw)
}

const NOISE = /theatre\s*number|list\s*duration|anaesthetic|all\s*day\s*list|^\s*(am|pm)\s*list|neurosurgery|orthopaedics|^\s*$/i

/** Cells of one table row, tags stripped. */
function rowsFromHtml(html) {
  const rows = []
  for (const row of String(html || '').match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = (row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(cell =>
      cell.replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/\s{2,}/g, ' ').trim())
    if (cells.some(Boolean)) rows.push(cells)
  }
  return rows
}

/**
 * The pipe-delimited form, which is what a quoted reply and some text-only
 * clients produce. Same shape, one cell per column.
 */
function rowsFromPipes(text) {
  return String(text || '').split('\n')
    .filter(line => line.includes('|'))
    .map(line => line.replace(/^\||\|$/g, '').split('|').map(c => c.trim()))
    .filter(cells => cells.some(Boolean))
}

/**
 * Candidate bookings from a theatre-list email.
 *
 * @param {{html?: string, text?: string}} email
 * @returns {Array} one entry per case, each with `confident` false where the
 *          reading needs a person. Nothing is ever dropped silently: a row that
 *          names a patient always produces a candidate, even if the surgeon or
 *          the kit could not be read.
 */
export function parseTheatreList({ html, text } = {}) {
  let rows = rowsFromHtml(html)
  if (rows.length < 2) rows = rowsFromPipes(text || html)
  if (!rows.length) return []

  const cases = []
  let date = null
  let surgeon = null
  let theatre = null

  for (const cells of rows) {
    const joined = cells.join(' ')

    const onThisRow = parseListDate(joined)
    if (onThisRow && WEEKDAYS.some(d => joined.toLowerCase().includes(d))) {
      date = onThisRow
      // A new day starts a new list; the surgeon is stated again beneath it.
      surgeon = null
      theatre = null
      continue
    }

    // A surgeon heading: their name plus the theatre and the list hours.
    if (/theatre\s*number/i.test(joined)) {
      const named = cells.map(readSurgeonCell).find(Boolean)
      if (named) surgeon = named
      theatre = (/theatre\s*number\s*(\d+)/i.exec(joined) || [])[1] || null
      continue
    }

    // A case row is one that names a patient.
    const patientIndex = cells.findIndex(cell => readPatientCell(cell))
    if (patientIndex < 0) continue
    const patient = readPatientCell(cells[patientIndex])

    // The kit sits to the left of the patient and the procedure to the right,
    // which is the column order every one of these lists uses.
    // A cell that names a system wins; a UR number or a date of birth is never
    // the kit (Brent, 18 Dec 2026: Toby put the UR between "Trauma ACDF
    // Shoreline" and the patient, the UR was read as the kit, and the case was
    // booked on JPW's usual Lonestar). Failing the left, a system written
    // anywhere else on the row — the procedure included — is the kit.
    const left = cells.slice(0, patientIndex).reverse()
      .filter(cell => cell && !NOISE.test(cell) && !readSurgeonCell(cell) && !isIdentifierCell(cell))
    const rest = cells.slice(patientIndex + 1).filter(cell => cell && !NOISE.test(cell))
    const kitCell = left.find(namesSystem) || rest.find(namesSystem) || left[0] || ''
    const after = cells.slice(patientIndex + 1)
      .map(cell => stripIdentifiers(cell))
      .filter(cell => cell && !NOISE.test(cell) && !/^\d+$/.test(cell))
    const procedure = after.sort((a, b) => b.length - a.length)[0] || ''

    // "BLabs no F2F required": Brainlab, and nobody needed. See attendance.js.
    const read = brainlabFromKit(stripIdentifiers(kitCell))
    // Only the systems named are the kit; the cell as written is the note.
    const named = kitNamesOnly(read.kit)
    const note = [named.note, read.attendance ? 'No F2F required' : ''].filter(Boolean).join('\n')
    cases.push({
      date,
      patient,
      surgeon,
      kit: named.kit,
      ...(read.attendance ? { attendance: read.attendance } : {}),
      ...(note ? { note } : {}),
      procedure,
      theatre,
      hospital: 'RHH',
      source: 'rhh',
      // What a person has to look at. A case with no date or no surgeon is still
      // offered — dropping it would lose a real booking silently, which is the
      // failure this whole path exists to avoid.
      confident: Boolean(date && surgeon && patient)
    })
  }

  return cases
}
