// ─── Usage case normalisation ─────────────────────────────────────────────────
import { STAFF } from '../src/staffConfig.js'
import { itemGaps } from '../src/usageItemCheck.js'
import { surnameFromField, normaliseSurgeon } from '../src/clinicalPlan/parse.js'
import { findSystems } from '../src/clinicalPlan/systems.js'
import { procedureLabel, PROCEDURE_KEYWORDS } from '../src/usageProcedure.js'
// Turns whatever the vision extraction returned into a normalised case record:
// distributors resolved by our own rules, peripherals dropped, uncertain rows
// flagged, and the Dropbox folder name derived. Deliberately does not trust the
// model's own distributor guess — DISTRIBUTOR_RULES is the authority.
import { detectDistributor, distributorName, isExcludedProduct } from './_distributors.js'

const HOSPITALS = { CLV: 'CLV', RHH: 'RHH' }

function str(v) {
  return typeof v === 'string' ? v.trim() : (v == null ? '' : String(v).trim())
}

// "Smith", "Dr Andrew Thani", "THANI A" → the surname, for folder paths.
export function surnameOf(fullName) {
  const cleaned = str(fullName)
    .replace(/\b(dr|mr|mrs|ms|miss|prof|professor|a\/prof|assoc)\b\.?/gi, '')
    .replace(/[^A-Za-z\s'-]/g, ' ')
    .trim()
  if (!cleaned) return ''
  const parts = cleaned.split(/\s+/)
  // "SURNAME, First" is common on printed labels.
  if (str(fullName).includes(',')) return titleCase(parts[0])
  return titleCase(parts[parts.length - 1])
}

function titleCase(word) {
  if (!word) return ''
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

// YYYY-MM-DD → DDMMYYYY for the folder name.
export function ddmmyyyy(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(isoDate))
  if (!m) return ''
  return `${m[3]}${m[2]}${m[1]}`
}

export function monthFolder(isoDate) {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(str(isoDate))
  if (!m) return ''
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']
  const monthName = months[parseInt(m[2], 10) - 1]
  return monthName ? `${monthName} ${m[1]}` : ''
}

// Dropbox and Windows both choke on these, and the folder name doubles as the
// email subject, so keep it to a safe, predictable character set.
function safeSegment(value) {
  return str(value)
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ /g, '-')
}

// The procedure label lives in src/usageProcedure.js, shared with the review
// screen's folder preview (Brent, 8 Dec 2026: the preview showed the whole
// operation while the server filed ACDF+Fixation).
export { procedureLabel }

const BOOST_ITEM = /\bboost\b|ultrafib|ABT-AB/i

/**
 * The case's name as one distributor should see it (Toni, 9 Nov 2026: the
 * Shoreline usage went to Device titled "…_Boost-UF_RHH" — Boost was on the
 * form but not in Device's sheet). The folder name stays the case's identity
 * in Dropbox; the email subject and attachment names say what is in *this*
 * distributor's sheet: the operation, Boost UF only if their items are Boost,
 * and the systems their items name — "Boyd_09112026_Fowler_ACDF+Shoreline_RHH".
 */
export function nameForDistributor(folderName, procedure, items = []) {
  const name = str(folderName)
  const parts = name.split('_')
  const at = parts.findIndex(p => /^\d{8}$/.test(p))
  if (at < 1 || parts.length < at + 3) return name
  // A "_2" on the end (a second case that day) stays on the end.
  const suffix = /^\d{1,2}$/.test(parts[parts.length - 1]) ? [parts.pop()] : []
  if (parts.length < at + 4) return name
  const surgeon = parts[at + 1]
  const hospital = parts[parts.length - 1]

  const used = items.map(i => `${i?.productName || ''} ${i?.referenceCode || ''}`).join(' ')
  const boost = BOOST_ITEM.test(used)
  const ops = PROCEDURE_KEYWORDS
    .filter(([label, re]) => label !== 'Boost UF' && re.test(str(procedure)))
    .map(([label]) => label)
  const systems = findSystems(items.map(i => i?.productName || '').join(' | '))
    .map(s => s.name)
    .filter(s => !(boost && /boost/i.test(s)))
  const label = [...new Set([...ops, ...(boost ? ['Boost UF'] : []), ...systems])].join('+')
  if (!label) return name
  return [...parts.slice(0, at + 2), safeSegment(label), hospital, ...suffix].join('_')
}

// {Patient Surname}_{DDMMYYYY}_{Surgeon Surname}_{Procedure}_{Hospital}
export function buildFolderName({ patientSurname, date, surgeonSurname, procedure, hospital, items }) {
  return [
    safeSegment(patientSurname) || 'UnknownPatient',
    ddmmyyyy(date) || 'UnknownDate',
    safeSegment(surgeonSurname) || 'UnknownSurgeon',
    safeSegment(procedureLabel(procedure, items)) || 'Procedure',
    safeSegment(hospital) || 'Hospital'
  ].join('_')
}

/**
 * A case folder name, read back into its parts.
 *
 * The inverse of buildFolderName, for showing a patient's history as cases
 * rather than as a column of underscores. The folder name is the only record
 * of what a filed case *was* — Dropbox holds no metadata of ours — so this is
 * how the app knows that a 2024 folder was Thani doing an ACDF at the RHH.
 *
 * Deliberately forgiving. These folders go back years; some were filed by
 * hand before the app existed, some have a procedure with an underscore in it,
 * and a strict parser would simply hide them. Anything unrecognisable comes
 * back with `recognised: false` and its raw name, because a case the app
 * cannot parse still has to be findable — that is the whole point of a
 * patient history.
 */
export function parseFolderName(name) {
  const raw = str(name)
  const bare = raw.replace(/_(?:Usage[_-]?Sheet|Scan)\.\w+$/i, '')
  const parts = bare.split('_')
  const unknown = {
    recognised: false, raw, patientSurname: '', date: '',
    surgeonSurname: '', procedure: '', hospital: ''
  }
  if (parts.length < 2) return unknown

  // The date is the anchor: it is the one field with a fixed shape, so it is
  // found rather than counted to. A procedure containing an underscore then
  // cannot shift every field after it along by one, which is what counting
  // would do.
  const at = parts.findIndex(p => /^\d{8}$/.test(p))
  if (at < 1) return { ...unknown, patientSurname: parts[0] || '' }

  const d = parts[at]
  const iso = `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}`
  // A folder named with a date that is not a date — 31022026, 99999999 — is
  // not a case we can place in time, and saying "31 Feb" would be worse than
  // saying nothing. Built from the parts and checked for coming back out the
  // same, because Date rolls 31 February over into 3 March rather than
  // refusing it, and a case would file itself under the wrong month.
  const [yy, mm, dd] = iso.split('-').map(Number)
  const made = new Date(Date.UTC(yy, mm - 1, dd))
  const real = mm >= 1 && mm <= 12
    && made.getUTCFullYear() === yy
    && made.getUTCMonth() === mm - 1
    && made.getUTCDate() === dd

  const rest = parts.slice(at + 1)
  return {
    recognised: true,
    raw,
    patientSurname: parts.slice(0, at).join(' '),
    date: real ? iso : '',
    surgeonSurname: rest[0] ? rest[0].replace(/-/g, ' ') : '',
    // Everything between the surgeon and the hospital is the procedure, so an
    // underscore in it survives instead of eating the hospital.
    //
    // Dashes are left alone here, unlike the surgeon and the hospital. At
    // filing time safeSegment turns both spaces and slashes into dashes, so
    // "C5/6 ACDF" is already "C5-6-ACDF" on disk and the difference is gone.
    // Turning them back into spaces would render it "C5 6 ACDF", which reads
    // as a different operation — the same class of mistake as dropping the
    // "+/-" from Pt Quintrell's. Faithful to the folder name beats tidy.
    procedure: rest.slice(1, -1).join(' '),
    hospital: rest.length > 1 ? rest[rest.length - 1].replace(/-/g, ' ') : ''
  }
}

function parseQuantity(raw) {
  const s = str(raw)
  if (!s) return { quantity: 1, uncertain: true }
  // Handles "x1", "×3", "3", "Qty 2", "1 (one)".
  const m = /(\d+)/.exec(s.replace(/[×✕✖]/g, 'x'))
  if (!m) return { quantity: 1, uncertain: true }
  const n = parseInt(m[1], 10)
  if (!Number.isFinite(n) || n < 1 || n > 99) return { quantity: 1, uncertain: true }
  return { quantity: n, uncertain: false }
}

function normaliseHospital(raw) {
  const s = str(raw).toUpperCase()
  if (HOSPITALS[s]) return s
  if (/CALVARY|LENAH/.test(s)) return 'CLV'
  if (/ROYAL|HOBART|\bRHH\b/.test(s)) return 'RHH'
  return ''
}

function normaliseDate(raw) {
  const s = str(raw)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  // DD/MM/YYYY or DD-MM-YY — Australian order, which is what the forms use.
  const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/.exec(s)
  if (m) {
    const day = m[1].padStart(2, '0')
    const month = m[2].padStart(2, '0')
    const year = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${year}-${month}-${day}`
  }
  return ''
}

// One extracted row → one normalised line item.
// ─── Rebate codes (Brent, 26 Nov 2026) ──────────────────────────────────────
// "The rebate code is being filled with the reference code … Rebate codes
// generally have letters and numbers and are short. They aren't usually longer
// numbers with hyphens." Calvary's form heads its left-hand column "rebate
// code", so the reader copied the reference into both boxes. A rebate code is
// kept only when it is short, letters and digits together, and is not the
// item's own reference or lot. The price list fills a blank one where it knows
// it (src/usagePriceCheck.js).
const plain = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export function cleanRebate(rebate, code = '', lot = '') {
  const r = str(rebate)
  if (!r) return ''
  if (/[^A-Za-z0-9]/.test(r)) return ''
  if (r.length > 10 || r.length < 3) return ''
  if (!/[A-Za-z]/.test(r) || !/[0-9]/.test(r)) return ''
  if (plain(r) === plain(code) || plain(r) === plain(lot)) return ''
  return r
}

// ─── One graft, read twice (Brent, 26 Nov 2026) ──────────────────────────────
// "It is doubling up on the CBM DTBV extraction": the sticker on the hospital
// form and the DTBV allograft form gave the same graft as two lines — one with
// the lot read as its reference. Two lines are the same item when one's
// reference is the other's lot, or (grafts, where every lot is one graft) the
// lots agree. The cleaner line is kept — fewer things to review, then more
// filled in — and lends the other its size or lot where it has none.
// Implants are not merged on a shared lot: different sizes share lots.
const GRAFT = /\bcbm\b|\bdbm\b|allograft|donor\s*tissue|\bdtbv\b|\bboost\b|bone\s*matrix|fibres|fibers/i
const isGraft = it => it.distributorKey === 'dtbv' || it.distributorKey === 'device_boost'
  || GRAFT.test([it.productName, it.description].join(' '))
const filled = it => ['productName', 'referenceCode', 'lotNumber', 'description', 'size', 'rebateCode'].filter(k => it[k]).length
function sameItem(a, b) {
  if (a.distributorKey && b.distributorKey && a.distributorKey !== b.distributorKey) return false
  const long = v => plain(v).length >= 6
  if (long(a.referenceCode) && plain(a.referenceCode) === plain(b.lotNumber)) return true
  if (long(b.referenceCode) && plain(b.referenceCode) === plain(a.lotNumber)) return true
  return isGraft(a) && isGraft(b) && long(a.lotNumber) && plain(a.lotNumber) === plain(b.lotNumber)
}
export function mergeDuplicateItems(items) {
  const out = []
  for (const it of items) {
    const j = out.findIndex(o => sameItem(o, it))
    if (j < 0) { out.push(it); continue }
    const o = out[j]
    const better = (it.reviewReasons.length < o.reviewReasons.length)
      || (it.reviewReasons.length === o.reviewReasons.length && filled(it) > filled(o))
    const [keep, other] = better ? [it, o] : [o, it]
    out[j] = { ...keep, size: keep.size || other.size, lotNumber: keep.lotNumber || other.lotNumber }
  }
  return out
}

export function normaliseItem(raw, index) {
  const productName = str(raw.productName || raw.product || raw.systemName)
  const referenceCode = str(raw.referenceCode || raw.ref || raw.catalogueCode)
  const lotNumber = str(raw.lotNumber || raw.lot)
  const description = str(raw.description)
  const size = str(raw.size || raw.dimensions)
  const rebateCode = cleanRebate(raw.rebateCode, raw.referenceCode || raw.ref || raw.catalogueCode, raw.lotNumber || raw.lot)
  const modelDistributor = str(raw.distributor || raw.manufacturer)
  const notes = str(raw.notes)

  const searchText = [productName, referenceCode, description, modelDistributor].join(' ')
  const excluded = isExcludedProduct(productName, description, modelDistributor)
  const distributorKey = detectDistributor(searchText)
  const { quantity, uncertain: quantityUncertain } = parseQuantity(raw.quantity)
  // Nothing written in the form's quantity space (Brent, 7 Dec 2026): stops
  // the usage until the form is filled in and scanned again — see
  // quantityGaps in src/usageItemCheck.js.
  const quantityMissing = !excluded && (raw.quantityWritten === false || /^false$/i.test(str(raw.quantityWritten)) || !str(raw.quantity))

  // Anything the model was unsure of, anything we could not route, and anything
  // missing a product name goes to review. The rep confirms before it is sent.
  const reasons = []
  if (raw.manualReview === true || raw.needsReview === true) reasons.push('flagged by extraction')
  if (str(raw.confidence).toLowerCase() === 'low') reasons.push('low confidence')
  if (!productName) reasons.push('no product name read')
  if (!distributorKey && !excluded) reasons.push('distributor not identified')
  if (quantityMissing) reasons.push('no quantity written on the form')
  else if (quantityUncertain) reasons.push('quantity unclear')
  // A line a distributor cannot resupply from (Brent, 9 Nov 2026): no product
  // code, or a rod or screw with no size. See src/usageItemCheck.js.
  if (!excluded) reasons.push(...itemGaps({ productName, description, size, referenceCode }))

  return {
    id: `item-${index}`,
    distributorKey: distributorKey || null,
    distributor: distributorKey ? distributorName(distributorKey) : '',
    productName,
    referenceCode,
    lotNumber,
    description,
    size,
    quantity,
    quantityMissing,
    rebateCode,
    notes,
    // Which of TechnoMed's stamps is on the sticker — red LOAN or blue CONSIGNMENT —
    // for the loan check (src/usageLoanCheck.js).
    stockMarking: str(raw.stockMarking || raw.stock || ''),
    handwritten: raw.handwritten === true,
    excluded,
    manualReview: !excluded && reasons.length > 0,
    reviewReasons: reasons
  }
}

/**
 * A date typed by the device, trusted only as far as it is plausible.
 *
 * The client sends its own local date because the server has none: Vercel runs in
 * UTC, and for most of a Hobart evening "today" there is already tomorrow here.
 * It arrives from the request, though, so it is checked rather than believed — it
 * ends up in the folder name and on the emailed sheet, and a garbage value would
 * file a case somewhere nobody would find it again.
 */
function plausibleScanDate(raw) {
  const date = normaliseDate(raw)
  if (!date) return ''
  const asTime = Date.parse(`${date}T00:00:00Z`)
  if (Number.isNaN(asTime)) return ''
  const now = Date.now()
  // A day either side for timezones, and no further: this is meant to be today.
  if (asTime > now + 36 * 3600e3) return ''
  if (asTime < now - 36 * 3600e3) return ''
  return date
}

// ─── Who the surgeon is, from what the portal knows (Brent, 9 Nov 2026) ──────
// "The portal needs to know that [the patient] is not a surgeon and should be able
// to tell that Thani is a surgeon because he's known to the portal." A case
// was read with our surgeon as the patient and the patient as the surgeon,
// and filed under a new surgeon folder named after the patient. The portal
// already knows every surgeon we work with — SURGEON_KEYS and their other
// spellings in parse.js ("Nova" is Thani, "Peters-Willke" is JPW), the same
// list the bookings are read with — so a usage is checked against it too.
//
// The usage tree's folder for each surgeon, where it is not the portal's key.
const SURGEON_FOLDER = { JPW: 'Peters-Willke' }

/** The surgeon as the usage tree files them, or null when not one of ours. */
export function knownSurgeon(name, { near = true } = {}) {
  const key = normaliseSurgeon(String(name || ''), { near })
  return key ? (SURGEON_FOLDER[key] || key) : null
}
export const isKnownSurgeon = name => Boolean(knownSurgeon(name, { near: false }))

/** One of ours in the patient box, and a name we do not know in the surgeon box. */
export function looksSwapped(patientSurname, surgeonSurname) {
  return isKnownSurgeon(patientSurname) && Boolean(String(surgeonSurname || '').trim()) && !knownSurgeon(surgeonSurname)
}

/**
 * Builds the full case from the extraction payload plus the signed-in rep.
 *
 * `scanDate` is the date on the device doing the scanning, and it is what the
 * surgery date becomes. A form is scanned in theatre or straight after, so today
 * is a better assumption than a handwritten date read off a photograph — those
 * come back misread often enough that the folder name, which is derived from the
 * date, was the thing most often wrong.
 *
 * What the form says is kept as `dateOnForm` rather than thrown away. Where the
 * two disagree the rep is told, because a genuine mismatch means either the scan
 * is late or the date was misread, and only they can say which.
 */
export function normaliseCase(extracted, { repName, repEmail, scanDate }) {
  // The whole surname. surnameOf keeps the *last* word, which is right for a
  // surgeon written "Dr Andrew Thani" and wrong for a patient: "Van der Berg"
  // was filed in Dropbox as "Berg". See surnameFromField.
  let patientSurname = surnameFromField(extracted.patientSurname) ||
    str(extracted.patientSurname)
  let surgeonName = str(extracted.surgeonName)
  let surgeonSurname = surnameOf(surgeonName)
  // The surgeon is whoever the portal knows them as: "Dr Nova Thani", "Thanni"
  // and "Nova" are all Thani, and the case files under his folder.
  const surgeonKnown = knownSurgeon(surgeonName) || knownSurgeon(surgeonSurname)
  const patientIsSurgeon = !surgeonKnown && knownSurgeon(patientSurname, { near: false })
  const namesSwapped = Boolean(patientIsSurgeon && surgeonSurname)
  if (namesSwapped) {
    // Put back the right way round, and said on the review screen.
    patientSurname = surnameFromField(surgeonName) || surgeonSurname
    surgeonSurname = patientIsSurgeon
    surgeonName = patientIsSurgeon
  } else if (surgeonKnown) {
    surgeonSurname = surgeonKnown
  }
  // Not one of ours at all: the review asks, and saving waits for an answer,
  // because filing it would make a new surgeon folder in Dropbox.
  const surgeonUnknown = Boolean(surgeonSurname) && !knownSurgeon(surgeonSurname)
  const dateOnForm = normaliseDate(extracted.date)
  const scanned = plausibleScanDate(scanDate)
  const date = scanned || dateOnForm
  const hospital = normaliseHospital(extracted.hospital)
  const procedure = str(extracted.procedure || extracted.procedureDescription)

  const readItems = (Array.isArray(extracted.items) ? extracted.items : [])
    .map(normaliseItem)
    .filter(it => it.productName || it.referenceCode || it.lotNumber)
    // Not TechnoMed's (Floseal, TachoSil, Gelfoam, other haemostats): left off
    // the scan entirely rather than listed as excluded for the rep to scroll past.
    .filter(it => !isExcludedProduct(it.productName, it.description, it.referenceCode))
  const items = mergeDuplicateItems(readItems)

  const caseDetails = {
    patientSurname,
    // Surname only, deliberately. The first name and the UR number used to be
    // read off the label and kept here, which put a hospital MRN into Redis,
    // onto the review screen and into the workbook emailed to distributors.
    // The app needs a surname — for the folder name, the email subject and the
    // review screen — and nothing else identifies a patient to us.
    surgeonName,
    surgeonSurname,
    namesSwapped,
    surgeonUnknown,
    date,
    // Where the date came from, and what the form said, so the review screen can
    // point out a disagreement rather than quietly overwriting one.
    dateSource: scanned ? 'scan' : (dateOnForm ? 'form' : 'none'),
    dateOnForm,
    // What was filled in without being asked, so a later edit is distinguishable
    // from the original assumption.
    dateSuggested: date,
    hospital,
    procedure,
    // The signed-in user is the authority on who scanned it; what the form says
    // is kept only as a cross-check for the rep.
    repName: str(repName) || str(extracted.repName),
    repNameOnForm: str(extracted.repName),
    repEmail: str(repEmail)
  }

  const missing = []
  if (!patientSurname) missing.push('patient surname')
  if (!date) missing.push('date')
  if (!surgeonSurname) missing.push('surgeon')
  if (!hospital) missing.push('hospital')
  if (!procedure) missing.push('procedure')

  return {
    ...caseDetails,
    folderName: buildFolderName({ patientSurname, date, surgeonSurname, procedure, hospital, items }),
    monthFolder: monthFolder(date),
    items,
    missingFields: missing,
    needsReview: missing.length > 0 || items.some(i => i.manualReview)
  }
}

/**
 * Fills what the form left out from the case's booking (Brent, 2 Dec 2026: a
 * usage filed as "…_UnknownSurgeon_Procedure_RHH" for a case the calendar has
 * under Dubey). The surgeon is taken from the booking when the form gives none
 * or one the portal does not know; a surgeon of ours on the form is kept. The
 * procedure and hospital only when blank. `fromBooking` lists what was filled,
 * for the review screen.
 */
export function fillFromBooking(caseRecord, booking) {
  if (!caseRecord || !booking) return caseRecord
  const filled = []
  const next = { ...caseRecord }
  const bookedSurgeon = knownSurgeon(booking.surgeon, { near: false })
  const formSurgeon = str(caseRecord.surgeonSurname) && knownSurgeon(caseRecord.surgeonSurname)
  if (bookedSurgeon && !formSurgeon) {
    next.surgeonSurname = bookedSurgeon
    next.surgeonName = bookedSurgeon
    next.surgeonUnknown = false
    filled.push('surgeon')
  }
  if (!str(caseRecord.procedure) && str(booking.procedure)) {
    next.procedure = str(booking.procedure)
    filled.push('procedure')
  }
  const bookedHospital = normaliseHospital(booking.hospital)
  if (!normaliseHospital(caseRecord.hospital) && bookedHospital) {
    next.hospital = bookedHospital
    filled.push('hospital')
  }
  if (!filled.length) return caseRecord
  const out = recomputeCase(next)
  const missing = (caseRecord.missingFields || []).filter(f => !filled.includes(f))
  return {
    ...out,
    fromBooking: filled,
    missingFields: missing,
    needsReview: missing.length > 0 || out.items.some(i => i.manualReview)
  }
}

// Re-derives folder name and distributor labels after the rep edits the review
// screen, so a corrected surname or product flows through to Dropbox and email.
export function recomputeCase(caseRecord) {
  const patientSurname = str(caseRecord.patientSurname)
  const typedSurgeon = str(caseRecord.surgeonSurname) || surnameOf(caseRecord.surgeonName)
  // Spelled as the portal knows them, so the case files under their folder.
  const surgeonSurname = knownSurgeon(typedSurgeon) || typedSurgeon
  const date = normaliseDate(caseRecord.date)
  const hospital = normaliseHospital(caseRecord.hospital)
  const procedure = str(caseRecord.procedure)

  const items = (caseRecord.items || []).map((it, i) => {
    const key = it.distributorKey && it.distributorKey !== 'null' ? it.distributorKey : null
    return {
      ...it,
      id: it.id || `item-${i}`,
      distributorKey: key,
      distributor: key ? distributorName(key) : '',
      quantity: parseQuantity(it.quantity).quantity,
      excluded: it.excluded === true,
      manualReview: it.manualReview === true
    }
  })

  return {
    ...caseRecord,
    patientSurname,
    surgeonSurname,
    date,
    // Carried through rather than recomputed. Once the rep has edited the date
    // this is a record of where it started, and re-deriving it here would claim
    // the device set a value the rep typed.
    dateSource: caseRecord.date && caseRecord.date !== caseRecord.dateSuggested ? 'edited' : caseRecord.dateSource,
    dateOnForm: caseRecord.dateOnForm || '',
    hospital,
    procedure,
    items,
    folderName: buildFolderName({ patientSurname, date, surgeonSurname, procedure, hospital, items }),
    monthFolder: monthFolder(date)
  }
}

// ─── The usage email's subject (Toni, 9 Dec 2026) ───────────────────────────
// "26th November 2026 rather than 26112026, due to filter/searching by month
// in email … some of the usage emails for DTBV have 'DTBV' or 'CBM/DBM' in the
// email title, and some just have procedure ie ACDF. Consistency here also
// would be helpful." The folder name stays as it is in Dropbox (the duplicate
// checks read `{Surname}_{DDMMYYYY}_`); only the subject is written out:
// "Sainsbury 26 November 2026 Peters-Willke ACDF DTBV CBM DBM CLV".
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function spelledDate(d) {
  const dd = Number(d.slice(0, 2)), mm = Number(d.slice(2, 4)), yy = Number(d.slice(4, 8))
  const made = new Date(Date.UTC(yy, mm - 1, dd))
  if (!(mm >= 1 && mm <= 12) || made.getUTCDate() !== dd || made.getUTCMonth() !== mm - 1) return d
  return `${dd} ${MONTHS[mm - 1]} ${yy}`
}

/** What a DTBV email always says: DTBV, and the grafts on it (CBM, DBM). */
export function dtbvWords(items = []) {
  const used = items.map(i => `${i?.productName || ''} ${i?.referenceCode || ''}`).join(' ')
  return ['DTBV',
    ...(/\bcbm\b|cancellous\s*bone\s*matrix/i.test(used) ? ['CBM'] : []),
    ...(/\bdbm\b|demineral/i.test(used) ? ['DBM'] : [])]
}

export function usageSubject(name, { distributor = '', items = [] } = {}) {
  const parts = str(name).split('_').filter(Boolean)
  const at = parts.findIndex(p => /^\d{8}$/.test(p))
  if (at >= 0) parts[at] = spelledDate(parts[at])
  const suffix = parts.length > 3 && /^\d{1,2}$/.test(parts[parts.length - 1]) ? `(${parts.pop()})` : ''
  if (distributor === 'dtbv' && parts.length) {
    const have = new Set(parts.flatMap(p => p.split(/[+\s-]/)).map(w => w.toUpperCase()))
    const add = dtbvWords(items).filter(w => !have.has(w))
    if (add.length) parts.splice(parts.length - 1, 0, ...add)
  }
  return [...parts, suffix].filter(Boolean).join(' ')
}


// ─── Who attended, as written on the form (Brent, 9 Dec 2026) ───────────────
// "Aimee had written Aimee and Ben on the bottom of the usage … it needs to
// recognise accurately who attended and include all names." Every staff first
// name (or the name it is written as) found in the rep line, in roster spelling.
export function staffOnForm(written) {
  const text = str(written)
  if (!text) return []
  const found = []
  for (const person of STAFF) {
    if (!person.firstName) continue
    const forms = [person.firstName, String(person.name || '').trim().split(/\s+/)[0], ...(person.aka || [])].filter(Boolean)
    const at = Math.min(...forms.map(f => {
      const m = new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').exec(text)
      return m ? m.index : Infinity
    }))
    if (at !== Infinity && !found.some(f => f.name === person.firstName)) found.push({ name: person.firstName, at })
  }
  return found.sort((a, b) => a.at - b.at).map(f => f.name)
}

// Who attended: the staff written on the form; only when nobody is written
// (the rep forgot), the person who scanned it (Brent, 9 Dec 2026).
export function attendeesFor(written, scannerFirstName) {
  const onForm = staffOnForm(written)
  if (onForm.length) return onForm
  return scannerFirstName ? [scannerFirstName] : []
}
