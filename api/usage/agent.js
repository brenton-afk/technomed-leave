import { noteGoesTo } from '../../src/usageNote.js'
import { streamClaude } from '../_anthropic.js'
import { looksLikeBlankJpeg } from '../_blankPage.js'
import { requireSession, requireAdmin, requireOfficeAdmin } from '../_auth.js'
import { checkSalesReport } from '../_salesCheck.js'
import { markAttendance, findBookingFacts } from '../_googleCalendar.js'
import { STAFF, firstNameFor } from '../../src/staffConfig.js'
import {
  saveUsageRecord, getUsageRecord, getUsageHistory,
  setUsageReviewed, getUsageReviews,
  claimResupply, saveResupply, getResupply, getCaseResupplies, removeUsageRecord,
  claimUsageSend, releaseUsageSend, releaseResupply, getUsageRecordsBulk, getResupplyListData
} from '../_redis.js'
import { resupplyRows, filedPathOf } from '../../src/resupplyList.js'
import { mergeReread } from '../_usageReread.js'
import { readScrewCard } from '../_screwCard.js'
import { filesToDelete } from '../_usageRemoveFiles.js'
import {
  RESUPPLY_PROMPT, normaliseResupply, documentKindOf, documentKindOfPages, candidateCases, compareResupply, findCases,
  resupplyNaming, itemsFor, awaitingFrom, linesToReport, lineFlags, lineStatus
} from '../_resupply.js'
import { resupplyNoticeDraft, noticeRecipients, tracked, NOTICE_LABEL } from '../_resupplyNotice.js'
import { redis as rawRedis, redisSetBody } from '../_redis.js'
import { learnListOrder, scannedOnTheDay } from '../_listFromUsage.js'
import { siteCode } from '../../src/clinicalPlan/inventory.js'
import { loadPriceBook } from '../_priceStore.js'
import { priceCheckCase, priceCheckResupply, withListedCodes, splitNotOurs, codesToConfirm } from '../../src/usagePriceCheck.js'
import { normaliseCase, recomputeCase, normaliseItem, nameForDistributor, usageSubject, attendeesFor, looksSwapped, knownSurgeon, fillFromBooking } from '../_usageCase.js'
import { DISTRIBUTORS, BOOST_TRACKING, groupByDistributor, ccFor, distributorName } from '../_distributors.js'
import { buildUsageWorkbook } from '../_usageExcel.js'
import { stockAfterUsage, stockAfterResupply } from '../_stockHooks.js'
import { buildScanPdf, stampLines, markAmended } from '../_usagePdf.js'
import { loanStampFlags, stockConflicts, withStock } from '../../src/usageLoanCheck.js'
import { quantityGaps, quantityGapMessage } from '../../src/usageItemCheck.js'
import { splitBoostReadings, boostPagesFromWhole, cleanBoostPages, splitPages } from '../_boostPages.js'
import { splitDtbvReadings, dtbvPagesFromWhole, splitFormPages, DTBV_FORM_FILE } from '../_dtbvPages.js'
import { partsStopping, patternsFor, partsAdded } from '../../src/usageParts.js'
import { usagePatterns, cachedPatterns, partsFeedback, recordDismissed, recordConfirmed } from '../_usagePatterns.js'
import { snapshotAsRead, portalCorrections, unsignedForms, unsignedMessage, mustSign, boostFormMissing, BOOST_FORM_MISSING, dtbvFormMissing, DTBV_FORM_MISSING } from '../../src/usageCorrections.js'
import {
  caseFolderPath, saveUsageFiles, dropboxConfigured,
  listFolder, temporaryLink, resourcesRoot, usageRoot, patientHistory, uploadFile, caseFoldersOnDay, downloadFile, deletePath
} from '../_dropbox.js'
import { amendItems, changesByDistributor, amendGaps } from '../_usageAmend.js'
import { earlierSends } from '../_usageRepeat.js'
import { findDuplicate, freeFolderName, unsentDistributors } from '../_usageDuplicate.js'
import { sendUsageEmail, sendBoostTrackingEmail, sendDtbvFormEmail, sendResupplyNotice } from '../_email.js'
import { getNoticeSettings, usageGreetingsFrom, DEFAULT_CONTACTS } from '../_bookingNotices.js'
import { calvarySupplyDue, calvarySupplyItems, CALVARY_SUPPLY } from '../_calvarySupply.js'
import { listIncidents, getIncident, saveIncident, sendIncident, mayEdit } from '../_incidents.js'
import { sendStocktakeCopy, sweepStocktakeSoon, liveDeps, stocktakeLive } from '../_stocktakeCopy.js'

// Usage scanning lives in this one function, routed by ?action=, for the same
// reason as api/meetings/agent.js: Vercel's Hobby plan caps a deployment at 12
// serverless functions and the app is at that ceiling. The four actions below
// are the four endpoints from the spec — scan, save, email, list.
//
// Patient data passes through here. Two rules hold throughout: nothing
// extracted is ever written to a log, and no route runs without a session.

const VISION_MODEL = process.env.USAGE_VISION_MODEL || 'claude-opus-5'
const MAX_PAGES = 8
const ACCEPTED_MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

const EXTRACTION_PROMPT = `You are a surgical implant usage extraction specialist. Analyse this hospital usage document carefully. Extract every implant sticker and handwritten entry. For each item identify: distributor/manufacturer, product name, reference/catalogue code, lot number, size/dimensions, quantity used, rebate code only where the sticker or form gives a separate rebate (prostheses list) code — short, letters and digits like \"EY011\"; never copy the reference/catalogue code or lot number into it, and leave it empty if unsure. Also extract: patient surname, surgeon name, date, hospital (CLV or RHH), procedure description, rep name — every TechnoMed rep written on the form (usually at the bottom), all of them as written, joined with " and " (e.g. "Aimee and Ben"); never only the first. Do NOT extract the patient's first name, UR number, date of birth or any other identifier, even where they are legible on the label — the surname is the only patient identifier this system holds. A surname can be more than one word (\"Van der Berg\", \"Lloyd Jones\"): return all of it. EXCLUDE entirely — do not list them at all: Floseal, TachoSil, Gelfoam (gel foam), Surgicel, Spongistan, Horizon (Weck) ligating clips, Dermabond and other haemostatic/peripheral products that are not implants. Flag any handwritten items that cannot be clearly identified as MANUAL REVIEW REQUIRED. Return structured JSON. Also return \`boostTrackingPages\`: the page numbers (1 = the first image you were given) that are Device Technologies' Boost allograft / donor tissue patient tracking form — not the hospital's record of implantable or chargeable items — or [] if none is. Do not list a graft from the tracking form as an item when the same graft's sticker is on another page you were given. Also return \`dtbvAllograftPages\`: the page numbers that are the Donor Tissue Bank of Victoria (DTBV / VIFM) allograft usage record — the tissue recipient form for CBM or DBM bone allograft supplied through KT Medical — not the hospital's record of implantable or chargeable items and not Device's Boost form; or [] if none is. Do not list a graft from the DTBV form as an item when the same graft's sticker is on another page you were given. For each item also return \`stockMarking\`, read ONLY from TechnoMed's own rubber stamps: \"loan\" if the red LOAN stamp is on that item (or stamped across the whole form), \"consignment\" if the blue CONSIGNMENT stamp is on it (or across the whole form), otherwise \"\". The word LOAN (or CONSIGNMENT) written by hand right beside that item's sticker, or across the stickers of a group of items, counts the same as the stamp for those items. Ignore every other indicator — ticked boxes (such as the hospital's \"Loan instruments/implants\" box), printed headings and the form's own labels — they are not the stamp. If nothing marks it, return \"\".

The document is a "Record of Implantable/Rebatable Items Used" form from Calvary Health Care Tasmania (CLV) or Royal Hobart Hospital (RHH). It mixes printed implant stickers with handwritten quantities ("x1", "x3", "×4"), handwritten product names, a printed patient ID label, and a handwritten date, procedure and rep name.

Accuracy matters more than completeness of detail. Never invent a value: if a field is not legible, return an empty string for it. If you are not confident you have read an item correctly, set "confidence" to "low" and "manualReview" to true rather than guessing — a human will check every flagged row.

Also say what the document is, as "documentKind": "usage" if it is the hospital's record of implantable / rebatable / chargeable items used in an operation (stickers stuck on, filled in in theatre) or a Boost allograft patient tracking form; "resupply" if it is instead something a supplier sent with or about stock — a delivery docket, packing slip, consignment replenishment note, sales order or invoice; "other" for anything else. People sometimes scan a supplier's docket here by mistake, so say "resupply" whenever it is one.

Return ONLY a JSON object (no markdown fences, no preamble, no trailing commentary) of exactly this shape:
{
  "documentKind": "usage | resupply | other",
  "pageType": "usage | boost_tracking | dtbv_allograft | other — for a single page: what THIS page is (see below)",
  "boostTrackingPages": [],
  "dtbvAllograftPages": [],
  "formSigned": "for a single page that is a Boost tracking form or a DTBV allograft form: true if its signature space is signed, false if it is blank; null for any other page",
  "boostFormSigned": "true or false for the Boost tracking form's signature, null if there is none",
  "dtbvFormSigned": "true or false for the DTBV allograft form's signature, null if there is none",
  "patientSurname": "",
  "surgeonName": "",
  "date": "YYYY-MM-DD, or the raw text if you cannot resolve it",
  "hospital": "CLV or RHH or empty string",
  "procedure": "",
  "repName": "every rep name written on the form, all of them, e.g. \"Aimee and Ben\"",
  "items": [
    {
      "distributor": "manufacturer or distributor as printed, else empty",
      "productName": "",
      "referenceCode": "",
      "lotNumber": "",
      "size": "",
      "quantity": "exactly as written in the form's quantity space for this item, e.g. x1 — empty string if that space is blank; never assume 1 from a sticker",
      "quantityWritten": "true if a quantity is written or printed for this item on the form, false if its quantity space is blank",
      "rebateCode": "",
      "description": "",
      "notes": "anything ambiguous a human should check",
      "handwritten": true,
      "confidence": "high | medium | low",
      "manualReview": false
    }
  ]
}
If the document contains no implant items, return an empty items array.

How to tell the forms apart (fill "pageType", "boostTrackingPages" and "dtbvAllograftPages" every time — they decide who is emailed which page):
- "dtbv_allograft": the Donor Tissue Bank of Victoria allograft form — headed or branded Donor Tissue Bank of Victoria, DTBV, VIFM or Victorian Institute of Forensic Medicine, or an allograft / tissue usage or recipient record for CBM or DBM bone (cancellous or cortical bone matrix, demineralised bone), usually with tissue ID / lot numbers like CBM-######-##-##, the recipient's date of birth and sex, and a signature. List its page numbers in "dtbvAllograftPages".
- "boost_tracking": Device Technologies' / Australian Biotechnologies' Boost allograft patient tracking form. List its page numbers in "boostTrackingPages".
- "usage": the hospital's record of implantable / rebatable / chargeable items used (Calvary or Royal Hobart).
A Boost tracking form and a DTBV allograft form each have a signature space (the clinician's or nurse's signature). Say whether it is signed — a handwritten signature or initials in it — in "formSigned" (and "boostFormSigned" / "dtbvFormSigned"); false only when the space is visibly empty.
When in doubt between "usage" and "dtbv_allograft" for a page whose only content is allograft tissue details with recipient details, it is "dtbv_allograft".`

export default async function handler(req, res) {
  const action = req.query.action

  // A distributor's sales report checked against the portal (Brent, 9 Nov
  // 2026). Admins only: it reads every case in the window.
  if (action === 'sales-check') return handleSalesCheck(req, res)

  // Every action touches patient or case data — authenticate first, always.
  const session = await requireSession(req, res)
  if (!session) return

  try {
    if (action === 'scan') return await handleScan(req, res, session)
    if (action === 'save') return await handleSave(req, res, session)
    if (action === 'email') return await handleEmail(req, res, session)
    if (action === 'list') return await handleList(req, res)
    if (action === 'files') return await handleFiles(req, res)
    if (action === 'open') return await handleOpen(req, res)
    if (action === 'history') return await handleHistory(req, res)
    if (action === 'reviewed') return await handleReviewed(req, res, session)
    if (action === 'record') return await handleRecord(req, res)
    if (action === 'amend') return await handleAmend(req, res, session)
    if (action === 'amend-read') return await handleAmendRead(req, res, session)
    if (action === 'screw-card') return await handleScrewCard(req, res)
    if (action === 'boost-form') return await handleBoostForm(req, res, session)
    if (action === 'remove-duplicate') return await handleRemoveDuplicate(req, res, session)
    if (action === 'mark-sent') return await handleMarkSent(req, res, session)
    if (action === 'resupply-read') return await handleResupplyRead(req, res)
    if (action === 'resupply-compare') return await handleResupplyCompare(req, res)
    if (action === 'resupply-find') return await handleResupplyFind(req, res)
    if (action === 'parts-learned') return await handlePartsLearned(req, res)
    if (action === 'resupply-save') return await handleResupplySave(req, res, session)
    if (action === 'resupply-list') return await handleResupplyList(req, res)
    if (action === 'resupply-open') return await handleResupplyOpen(req, res)
    if (action === 'resupply-notify') return await handleResupplyNotify(req, res, session)
    // Incident reports (Brent, 1 Dec 2026): api/_incidents.js.
    if (action === 'incidents') return await handleIncidents(req, res, session)
    return res.status(400).json({ error: 'Unknown or missing action' })
  } catch (err) {
    // err.message here is ours or the provider's; extracted content is never
    // interpolated into an error, so this cannot leak patient data.
    console.error(`usage/${action} failed:`, err.message)
    return res.status(err.status || 500).json({ error: err.message })
  }
}

// A fault in what the client sent, not a server failure — surfaces as 4xx.
function badRequest(message) {
  const err = new Error(message)
  err.status = 400
  return err
}

// ─── Page validation ───────────────────────────────────────

function validatePages(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw badRequest('Add at least one page before processing')
  }
  if (pages.length > MAX_PAGES) {
    throw badRequest(`A maximum of ${MAX_PAGES} pages can be processed at once`)
  }
  return pages.map((page, i) => {
    const mediaType = String(page?.mediaType || '').toLowerCase()
    if (!ACCEPTED_MEDIA.includes(mediaType)) {
      throw badRequest(`Page ${i + 1} is not a supported format (JPEG, PNG, WebP or PDF)`)
    }
    if (typeof page.data !== 'string' || page.data.length < 32) {
      throw badRequest(`Page ${i + 1} is empty or unreadable`)
    }
    if (mediaType === 'image/jpeg' && looksLikeBlankJpeg(page.data)) {
      throw badRequest(`Page ${i + 1} came out blank on the phone — take that page again (closing other apps or tabs first helps).`)
    }
    return { mediaType, data: page.data }
  })
}

// ─── scan: vision extraction ───────────────────────────────

function contentBlocksFor(pages) {
  return pages.map(page => (
    page.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: page.data } }
      : { type: 'image', source: { type: 'base64', media_type: page.mediaType, data: page.data } }
  ))
}

// The model is asked for bare JSON. Tolerate a stray fence or surrounding prose
// rather than failing the whole scan on formatting.
function parseExtraction(text) {
  const cleaned = String(text || '').replace(/```json|```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw badRequest('The document could not be read. Try a clearer, better-lit photo.')
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    throw new Error('The extracted data was malformed. Please retry the scan.')
  }
}

// ─── Reading faster (Brent, 6 Nov 2026: "can we cut it to 15-20 seconds?") ──
// It took a minute or more because the whole form went in one request at the
// highest thinking effort. Now each page is read in its own request, all at
// the same time, at medium effort — the wait is the slowest page, not the sum —
// and a page whose answer cannot be used is read again at full effort.
// USAGE_FAST=off in Vercel puts back the single full-effort read;
// USAGE_VISION_EFFORT sets the first-pass effort.

const FAST = process.env.USAGE_FAST !== 'off'
const FIRST_EFFORT = process.env.USAGE_VISION_EFFORT || 'medium'
const HEADER_FIELDS = ['patientSurname', 'surgeonName', 'date', 'hospital', 'procedure', 'repName']

async function readOnce(pages, effort, note = '') {
  // Streaming so a long extraction cannot trip the HTTP request timeout.
  const message = await streamClaude({
    feature: 'usage-scan',
    whenUnavailable: 'The scan could not be read right now — the form can still '
      + 'be entered by hand, or try again shortly.',
    request: {
      model: VISION_MODEL,
      max_tokens: 16000,
      output_config: { effort },
      messages: [{
        role: 'user',
        content: [...contentBlocksFor(pages), { type: 'text', text: EXTRACTION_PROMPT + note }]
      }]
    }
  })
  if (message.stop_reason === 'refusal') {
    throw new Error('The document could not be processed. Please contact Brenton.')
  }
  const textBlock = message.content.find(b => b.type === 'text')
  if (!textBlock) throw new Error('No data was returned from the document')
  return { extracted: parseExtraction(textBlock.text), truncated: message.stop_reason === 'max_tokens' }
}

/**
 * One form from its pages' readings: the header from the first page that has
 * each field, the items from every page in page order.
 */
export function mergeExtractions(readings) {
  const merged = { items: [] }
  for (const field of HEADER_FIELDS) {
    merged[field] = readings.map(r => r?.[field]).find(v => String(v || '').trim()) || ''
  }
  for (const r of readings) merged.items.push(...(Array.isArray(r?.items) ? r.items : []))
  return merged
}

async function readForm(pages) {
  if (!FAST) {
    const whole = await readOnce(pages, 'high')
    const boostPages = boostPagesFromWhole(whole.extracted, pages.length)
    const dtbvPages = dtbvPagesFromWhole(whole.extracted, pages.length)
    return {
      ...whole,
      boostPages,
      dtbvPages,
      unsigned: unsignedForms({ whole: whole.extracted, boostPages, dtbvPages }),
      documentKind: documentKindOf(whole.extracted?.documentKind)
    }
  }
  const readPage = async (page, i) => {
    const note = pages.length > 1
      ? `\n\nThis image is page ${i + 1} of ${pages.length} of one form. Return the header fields only where they are visible on this page, and every item on this page.`
      : ''
    try {
      const first = await readOnce([page], FIRST_EFFORT, note)
      if (first.truncated) return readOnce([page], 'high', note)
      return first
    } catch (err) {
      // An answer that could not be used is read again, properly. A refusal or
      // an unavailable service is not retried — it would only fail twice.
      if (err.name === 'AiUnavailable' || /could not be processed/.test(err.message)) throw err
      return readOnce([page], 'high', note)
    }
  }
  const readings = await Promise.all(pages.map(readPage))
  // The Boost tracking form is told apart page by page (api/_boostPages.js).
  const split = splitBoostReadings(readings.map(r => r.extracted))
  // And the DTBV allograft form (api/_dtbvPages.js), the same way.
  const dtbv = splitDtbvReadings(split.readings)
  return {
    extracted: mergeExtractions(dtbv.readings),
    truncated: readings.some(r => r.truncated),
    boostPages: split.boostPages,
    dtbvPages: dtbv.dtbvPages,
    // An allograft form left unsigned stops the usage (Brent, 7 Dec 2026).
    unsigned: unsignedForms({ readings: readings.map(r => r.extracted), boostPages: split.boostPages, dtbvPages: dtbv.dtbvPages }),
    documentKind: documentKindOfPages(readings.map(r => r.extracted?.documentKind))
  }
}

/**
 * The name this person is known by, from the roster.
 *
 * Taken from staffConfig rather than split off the full name: Brenton is Brent and
 * Matthew is Mat, and the calendar has to match what the team already writes there
 * by hand.
 */
async function handleScan(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!process.env.ANTHROPIC_API_KEY) {
    throw badRequest(
      'Scanning is not switched on yet: ANTHROPIC_API_KEY is missing from this '
      + 'deployment. An admin needs to add it in Vercel (Settings → Environment '
      + 'Variables → Production) and then redeploy. Admins can confirm what is '
      + 'configured at /api/xero/info?action=env'
    )
  }

  const pages = validatePages(req.body?.pages)

  const { extracted, truncated, boostPages = [], dtbvPages = [], unsigned = [], documentKind = '' } = await readForm(pages)
  let caseRecord = normaliseCase(extracted, {
    // The device's own date. The server has none to offer: Vercel runs in UTC, so
    // through a Hobart evening its "today" is already tomorrow here, and a case
    // scanned at 8pm would be filed under the wrong day.
    scanDate: req.body?.scanDate,
    repName: session.name,
    repEmail: session.email
  })

  // The booking's kit, so a distributor loan not stamped LOAN on the form is
  // flagged on review (src/usageLoanCheck.js). Read-only; never fatal.
  try {
    const booking = await findBookingFacts({ date: caseRecord.date, patientSurname: caseRecord.patientSurname })
    if (booking) Object.assign(caseRecord, fillFromBooking(caseRecord, booking))
    caseRecord.bookingKit = booking?.supplyKit || ''
    caseRecord.selfFundingQuote = booking?.selfFundingQuote || ''
  } catch {
    caseRecord.bookingKit = ''
  }
  caseRecord.loanFlags = loanStampFlags(caseRecord.items, caseRecord.bookingKit)

  // What earlier usages of these systems held (Brent, 8 Dec 2026): the review
  // flags a part nearly all of them had and this one has not. Never fatal.
  try {
    const live = !(process.env.VITEST && process.env.USAGE_PATTERNS !== 'on')
    const [patterns, feedback] = live ? await Promise.all([usagePatterns(), partsFeedback()]) : [{}, {}]
    caseRecord.partPatterns = patternsFor(caseRecord.items, patterns)
    caseRecord.partFeedback = feedback
  } catch (err) {
    console.error('usage patterns failed:', err.message)
    caseRecord.partPatterns = {}
    caseRecord.partFeedback = {}
  }

  // Each line against its distributor's price list (Brent, 18 Nov 2026): on
  // the list (rebate code filled where blank), on another distributor's list
  // (to review), or not on it (said). Never a price. Never fatal.
  try {
    const book = await loadPriceBook()
    if (book) {
      // Not ours (Brent, 15 Dec 2026): a line whose code is on none of our
      // price lists and whose words name nothing of ours is left off.
      const { items, notOurs } = splitNotOurs(caseRecord.items, book, { hospital: caseRecord.hospital })
      caseRecord.items = priceCheckCase(items, book, { hospital: caseRecord.hospital })
      if (notOurs.length) caseRecord.notOurs = notOurs
    }
  } catch (err) {
    console.error('price list check failed:', err.message)
  }

  // Which pages are the Boost tracking form: kept on the case, so the send
  // leaves them out of every distributor's scan and sends them to boost@ alone.
  caseRecord.boostPages = boostPages
  // And the DTBV allograft form's: they go with the DTBV email alone.
  caseRecord.dtbvPages = dtbvPages
  // A Boost / DTBV allograft form read as unsigned: the review stops on it.
  caseRecord.unsignedForms = unsigned
  // What the form said, so whatever the rep changes is listed on the filed
  // form (src/usageCorrections.js).
  caseRecord = snapshotAsRead(caseRecord)

  return res.status(200).json({
    case: caseRecord,
    pageCount: pages.length,
    truncated,
    // 'resupply' when the pages are a supplier's docket: the screen asks
    // before going on (Brent, 18 Nov 2026).
    documentKind
  })
}

// ─── save: Dropbox + Redis ─────────────────────────────────

async function handleSave(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const pages = validatePages(req.body?.pages)
  const incoming = req.body?.case
  if (!incoming) throw badRequest('No case data supplied')

  // Recompute rather than trusting the client: the rep may have corrected the
  // surname, surgeon or distributor on the review screen.
  const caseRecord = recomputeCase({ ...incoming, repName: session.name, repEmail: session.email })

  // Saving again over a case already on file (a test send, then the real one)
  // keeps what the server knows about it: which distributors have had it,
  // who scanned it first, when, and its corrections. These came from the
  // client before, and a phone holding an older copy wiped the record of a
  // send — after which the next Send went to everybody again.
  const stored = incoming.id ? await getUsageRecord(incoming.id) : null
  if (stored?.removed) {
    return res.status(410).json({ error: 'This scan was removed as a duplicate, so it cannot be saved again. Start a new scan if it is a different case.' })
  }
  const realSends = (stored?.emailsSent || []).filter(e => e && e.ok && !e.test && !e.testOnly)
  // Once a distributor has had it, the case name is what their email was
  // titled; renaming the folder now would file it apart from what they hold.
  if (realSends.length && stored.folderName) caseRecord.folderName = stored.folderName

  const blocking = []
  if (!caseRecord.patientSurname) blocking.push('patient surname')
  if (!caseRecord.date) blocking.push('date')
  if (!caseRecord.surgeonSurname) blocking.push('surgeon')
  if (!caseRecord.hospital) blocking.push('hospital (CLV or RHH)')
  // The surgeon must be one the portal knows (Brent, 9 Nov 2026): anybody else
  // would be filed under a new surgeon folder — which is how a patient came to
  // have one. A surgeon who is genuinely new is confirmed on the review screen.
  if (looksSwapped(caseRecord.patientSurname, caseRecord.surgeonSurname)) {
    blocking.push(`the patient and surgeon the right way round — ${caseRecord.patientSurname} is one of our surgeons`)
  } else if (caseRecord.surgeonSurname && !knownSurgeon(caseRecord.surgeonSurname) && !req.body?.newSurgeonConfirmed) {
    blocking.push(`a surgeon the portal knows — "${caseRecord.surgeonSurname}" is not one of ours (pick from the list, or confirm they are new)`)
  }
  // Loan stock not marked LOAN (Brent, 13 Nov 2026): the rep stamps the form
  // and confirms, or it is not filed or sent.
  const loanFlags = loanStampFlags(caseRecord.items, incoming.bookingKit || '')
  if (loanFlags.length && !req.body?.loanConfirmed) {
    blocking.push(`LOAN marked on the form — ${loanFlags.map(f => f.message).join(' ')}`)
  }
  // The form reads LOAN for a system the booking has as consignment (Toni,
  // 19 Nov 2026: a Mariner case at RHH went to Device as loan). The rep says
  // which it is: consignment changes the lines, loan is confirmed.
  const conflicts = stockConflicts(caseRecord.items, incoming.bookingKit || '')
  if (conflicts.length && !req.body?.stockConfirmed) {
    blocking.push(`loan or consignment — ${conflicts.map(c => c.message).join(' ')}`)
  }
  // No quantity on the form (Brent, 7 Dec 2026): never filed or sent. Its own
  // sentence — this is the form to fix, not a field to fill in here.
  const noQuantity = quantityGaps(caseRecord.items)
  if (noQuantity.length) {
    return res.status(400).json({ error: quantityGapMessage(noQuantity), quantityMissing: true })
  }
  // An unsigned DTBV allograft form (Brent, 7 Dec 2026): never filed or sent —
  // the form is signed and scanned again. The Boost form need not be signed
  // (Brent, 8 Dec 2026).
  const unsignedNow = mustSign(incoming.unsignedForms)
  if (unsignedNow.length) {
    return res.status(400).json({ error: unsignedMessage(unsignedNow), unsignedForm: true })
  }
  // A Boost graft with no tracking form scanned (Brent, 8 Dec 2026).
  if (boostFormMissing(incoming)) {
    return res.status(400).json({ error: BOOST_FORM_MISSING, boostFormMissing: true })
  }
  if (dtbvFormMissing(incoming)) {
    return res.status(400).json({ error: DTBV_FORM_MISSING, dtbvFormMissing: true })
  }
  // Parts missing from the usage (Brent, 8 Dec 2026): screws with no set
  // screws, or a part nearly every earlier usage of the system had. Scanned
  // again, or the rep says the form is right.
  // What it says is judged against the surgeon and operation, and against
  // what staff have told it before (src/usageParts.js).
  const liveParts = !(process.env.VITEST && process.env.USAGE_PATTERNS !== 'on')
  const [partPatterns, partFeedback] = liveParts
    ? await Promise.all([cachedPatterns().then(p => p || incoming.partPatterns || {}), partsFeedback()])
    : [incoming.partPatterns || {}, incoming.partFeedback || {}]
  const partsMissing = partsStopping(caseRecord.items, partPatterns, { surgeon: caseRecord.surgeonSurname, procedure: caseRecord.procedure, feedback: partFeedback })
  if (partsMissing.length && !req.body?.partsChecked) {
    return res.status(400).json({ error: `Check the form before it goes: ${partsMissing.map(f => f.message).join(' ')}`, partsMissing })
  }
  // Codes the price list put right, or ours but not on the list (Brent,
  // 15 Dec 2026): the rep says each is right before anything is filed or sent.
  const unchecked = codesToConfirm(caseRecord.items)
  if (unchecked.length) {
    return res.status(400).json({ error: `Check the codes before it goes: ${unchecked.map(c => (c.kind === 'corrected' ? `${c.from} was put right to ${c.to}` : `${c.code} is not on ${c.distributor || 'the'} price list`)).join('; ')}.`, codesUnchecked: unchecked })
  }
  if (blocking.length) {
    return res.status(400).json({ error: `Complete these before saving: ${blocking.join(', ')}` })
  }
  // Each line's stock — Loan or Consignment — for the sheets.
  caseRecord.items = withStock(caseRecord.items, incoming.bookingKit || '', Boolean(req.body?.loanConfirmed))

  const included = caseRecord.items.filter(i => !i.excluded)
  if (included.length === 0) throw badRequest('There are no items to save')

  // Already filed? (api/_usageDuplicate.js — the Matthews double-up.) The
  // portal's own records and the Dropbox case folders for this patient and
  // day, before anything is written. A duplicate is not filed and not sent;
  // the rep sees what was filed and decides. Only "this is a different case"
  // files it — under a name that cannot be an existing folder.
  const records = await getUsageHistory(300)
  let folders = []
  if (dropboxConfigured()) {
    try { folders = await caseFoldersOnDay(caseRecord) } catch { /* the records still answer */ }
  }
  // A case folder a self-funding quote made before the case (Brent, 8 Dec
  // 2026: "everything for that patient lives in one place") is this case's
  // folder, not an earlier case: the usage is filed into it.
  if (folders.length) {
    const { quoteMadeFolders } = await import('../_quoteAuto.js')
    const quoteOnly = await quoteMadeFolders(folders).catch(() => [])
    if (quoteOnly.length) {
      folders = folders.filter(f => !quoteOnly.includes(f))
      if (!realSends.length) caseRecord.folderName = quoteOnly[0]
    }
  }
  const duplicate = findDuplicate({ ...caseRecord, id: incoming.id }, records, folders)
  if (duplicate && !req.body?.confirmSeparate) {
    return res.status(409).json({ error: 'duplicate', duplicate })
  }
  if (duplicate) {
    const taken = [...folders, ...records
      .filter(r => String(r.patientSurname || '').toLowerCase() === String(caseRecord.patientSurname).toLowerCase()
        && r.date === caseRecord.date)
      .map(r => r.folderName)]
    caseRecord.folderName = freeFolderName(caseRecord.folderName, taken)
  }

  const folderPath = caseFolderPath(caseRecord)
  // The Boost tracking form is filed on its own, never inside the usage scan
  // (Brent, 14 Nov 2026: "split the boost form off … store in Dropbox
  // separately"). Its pages were told apart on the scan (api/_boostPages.js).
  const boostPages = cleanBoostPages(incoming.boostPages, pages.length)
  // The DTBV allograft form likewise (api/_dtbvPages.js, Brent 26 Nov 2026).
  const dtbvPages = cleanBoostPages(incoming.dtbvPages, pages.length)
  const { usagePages, trackingPages, dtbvPages: dtbvFormPages } = splitFormPages(pages, { boostPages, dtbvPages })
  // What was changed in the portal, as a last page of the filed form (Aimee).
  const corrections = { lines: portalCorrections(caseRecord), by: session.name }
  caseRecord.corrections = corrections.lines
  const [scanPdf, usageSheet, trackingPdf, dtbvPdf] = await Promise.all([
    buildScanPdf(usagePages.length ? usagePages : pages, { corrections }),
    // The Dropbox copy: every distributor's items together, and the only place
    // that records who scanned it and which rows never left the building.
    buildUsageWorkbook(caseRecord, included, { internal: true }),
    trackingPages.length && usagePages.length ? buildScanPdf(trackingPages) : null,
    dtbvFormPages.length && usagePages.length ? buildScanPdf(dtbvFormPages) : null
  ])

  // Dropbox is optional. Where it is configured it goes first, so a filing
  // failure leaves nothing recorded and nothing emailed and the rep can simply
  // retry. Where it is not configured the case still records and still emails —
  // the distributor's sheet travels as the email attachment either way.
  let saved = []
  let dropboxSkipped = false
  if (dropboxConfigured()) {
    ;({ saved } = await saveUsageFiles({
      folderPath,
      folderName: caseRecord.folderName,
      scanPdf,
      usageSheet
    }))
    if (trackingPdf) {
      const name = `${caseRecord.folderName}_Boost_Tracking_Form.pdf`
      try {
        await uploadFile(`${folderPath}/${name}`, trackingPdf, { keep: true })
        saved = [...saved, name]
      } catch (err) {
        console.error('Boost tracking form not filed:', err.message)
      }
    }
    if (dtbvPdf) {
      const name = DTBV_FORM_FILE(caseRecord.folderName)
      try {
        await uploadFile(`${folderPath}/${name}`, dtbvPdf, { keep: true })
        saved = [...saved, name]
      } catch (err) {
        console.error('DTBV allograft form not filed:', err.message)
      }
    }
  } else {
    dropboxSkipped = true
  }

  const record = {
    ...caseRecord,
    id: incoming.id || `${Date.now()}-${(caseRecord.patientSurname || 'case').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    dropboxPath: dropboxSkipped ? '' : folderPath,
    dropboxSkipped,
    filesSaved: saved,
    boostPages,
    dtbvPages,
    emailsSent: stored?.emailsSent || [],
    ...(stored?.amendments ? { amendments: stored.amendments } : {}),
    createdByEmail: stored?.createdByEmail || session.email,
    createdAt: stored?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    // The warnings the rep said were right, counted once per case.
    ...(partsMissing.length || stored?.partsDismissed ? { partsDismissed: stored?.partsDismissed || partsMissing.map(f => ({ system: f.system, part: f.part, kind: f.kind })) } : {})
  }
  delete record.partFeedback
  await saveUsageRecord(record)
  await bumpScans()
  // Each "it's right" teaches the check (Brent, 8 Dec 2026) — once per case.
  if (partsMissing.length && !stored?.partsDismissed) await recordDismissed(partsMissing)

  const groups = groupByDistributor(record.items)
  const heldBack = record.items.filter(i => !i.excluded && (i.manualReview || !i.distributorKey))

  // Stock on hand: the items come off that hospital's stock, once (never on a
  // test send). Never throws — see api/_stockHooks.js.
  await stockAfterUsage(record, session, { testOnly: Boolean(req.body?.send?.testOnly) })

  // Records on the bookings calendar that this rep was at the case. In its own
  // try/catch and reported rather than thrown, exactly like the leave side
  // effects: the usage is filed and the sheet is going out either way, and a
  // calendar that would not accept a title change must not cost the scan.
  let attendance = { updated: false, reason: 'not attempted' }
  try {
    // Everyone written on the form; the scanner only when no name is written
    // (Brent, 9 Dec 2026).
    const attendees = attendeesFor(record.repNameOnForm, firstNameFor(session.email))
    attendance = await markAttendance({
      date: record.date,
      patientSurname: record.patientSurname,
      firstName: attendees[0],
      firstNames: attendees
    })
  } catch (err) {
    attendance = { updated: false, reason: err.message }
  }

  // The running order follows the scans (Brent, 21 Dec 2026): a usage scanned
  // on the case day puts the day's list in the order the usages came in.
  // Never fatal, and nothing to do for a usage scanned on a later day.
  let listOrder = null
  if (scannedOnTheDay([record], { date: record.date, site: siteCode(record.hospital) }).length) {
    listOrder = await learnListOrder({ date: record.date, hospital: record.hospital })
  }

  // Save and send in one step (Brent, 30 Nov 2026: weak hospital wifi). With
  // `send`, the emails go from here, with the pages this request already
  // carried — exactly what the phone's second request used to do — so once
  // the upload has arrived, a phone that then loses signal still gets the
  // case filed AND sent. The phone reads the result when it can.
  let emailed = null
  const send = req.body?.send
  if (send && typeof send === 'object') {
    emailed = await emailInline({
      usageId: record.id,
      testOnly: Boolean(send.testOnly),
      note: send.note,
      noteFor: send.noteFor,
      pages: req.body?.pages
    }, session)
  }

  return res.status(200).json({
    record,
    ...(emailed ? { emailed: emailed.body, emailStatus: emailed.status } : {}),
    dropboxPath: dropboxSkipped ? '' : folderPath,
    dropboxSkipped,
    filesSaved: saved,
    attendance,
    ...(listOrder?.moved?.length ? { listOrder: listOrder.moved.length } : {}),
    readyToEmail: [...groups.keys()].map(key => ({
      key,
      name: DISTRIBUTORS[key].name,
      itemCount: groups.get(key).length
    })),
    heldBackCount: heldBack.length
  })
}

// ─── email: one per distributor ────────────────────────────

/** handleEmail run from inside another action; its answer, never thrown. */
async function emailInline(body, session) {
  let status = 200
  let out = null
  const res = { status (code) { status = code; return this }, json (payload) { out = payload; return this } }
  try {
    await handleEmail({ method: 'POST', body }, res, session)
  } catch (err) {
    status = err.status || 500
    out = { error: err.status ? err.message : 'The usage emails could not be sent — try again from Past scans.' }
    if (!err.status) console.error('usage send after save failed:', String(err.message || '').slice(0, 200))
  }
  return { status, body: out || {} }
}

async function handleEmail(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const { usageId, only, testOnly, pages, confirmRepeat, note, noteFor } = req.body || {}
  if (!usageId) throw badRequest('No usage record specified')

  const record = await getUsageRecord(usageId)
  if (!record) return res.status(404).json({ error: 'Usage record not found' })
  if (record.removed) return res.status(410).json({ error: 'This scan was removed as a duplicate — nothing was sent.' })
  // A saved case is the precondition, not a Dropbox path — Dropbox may be
  // deliberately switched off.
  if (!record.submittedAt && !record.createdAt) {
    return res.status(409).json({ error: 'Save the case before sending usage emails' })
  }

  const groups = groupByDistributor(record.items)
  if (groups.size === 0) {
    return res.status(400).json({ error: 'No items are ready to send — resolve the flagged rows first' })
  }

  // `only` lets the rep retry a single distributor that failed earlier.
  const targets = only?.length ? [...groups.keys()].filter(k => only.includes(k)) : [...groups.keys()]

  // A test send goes to whoever is signed in, and to nobody else.
  //
  // The address is taken from the session and never from the request, which is
  // the whole point: this attaches a workbook of patient identifiers, so an
  // endpoint that emailed it to an address supplied by the caller would be a way
  // to walk that data out of the building with one valid staff login. There is no
  // way to name a recipient here — only to say "me".
  const test = Boolean(testOnly)
  const cc = test ? [] : ccFor(session.email)
  const greetings = await usageGreetings()

  // The scanned form, merged into one PDF, built here from the pages sent with
  // this request.
  //
  // They come with the request rather than out of storage because nothing stores
  // them: the record holds the transcription, not the photographs, and the PDF
  // built during save goes to Dropbox and is discarded. Sending them again is a
  // second upload of a payload the app has already sized for, and it means the
  // scan reaches the distributor whether or not Dropbox is connected — which was
  // the point of asking.
  //
  // Absent, the sheet still goes out on its own. A retry after the app has been
  // reloaded has no pages to send, and a usage sheet with no scan is worth more
  // than no email at all — but the result says which was sent, so nobody assumes
  // the form went when it did not.
  //
  // The Boost tracking form's pages are not in it (Brent, 13 Nov 2026): they
  // go to the Boost team alone, below, and never to Device's restocking desk.
  let scanPdf = null
  let scanError = ''
  let trackingPages = []
  // The DTBV allograft form's pages go only in the DTBV email (with the
  // usage pages), never in anybody else's (api/_dtbvPages.js).
  let dtbvScanPdf = null
  let dtbvFormOnly = null
  if (Array.isArray(pages) && pages.length) {
    try {
      const valid = validatePages(pages)
      const split = splitFormPages(valid, {
        boostPages: cleanBoostPages(record.boostPages, valid.length),
        dtbvPages: cleanBoostPages(record.dtbvPages, valid.length)
      })
      trackingPages = split.trackingPages
      // The corrections page goes with the form here too, as filed.
      const corrections = { lines: Array.isArray(record.corrections) ? record.corrections : portalCorrections(record), by: record.repName || session.name }
      if (split.dtbvPages.length) {
        dtbvScanPdf = await buildScanPdf([...split.usagePages, ...split.dtbvPages], { corrections })
        dtbvFormOnly = await buildScanPdf(split.dtbvPages)
      }
      if (split.usagePages.length) scanPdf = await buildScanPdf(split.usagePages, { corrections })
      else scanError = split.trackingPages.length
        ? 'only the Boost tracking form was scanned — the chargeable items form was not'
        : 'only the DTBV allograft form was scanned — the chargeable items form was not'
    } catch (err) {
      scanError = err.message
    }
  }

  // The self-funding quote goes with the usage (Brent, 9 Dec 2026: "an
  // automatic attachment of the original quote when the usage is sent"): the
  // PDF the portal filed when the quote was sent, found by its number on the
  // booking. Never fatal — the usage goes without it if it cannot be read.
  let quotePdf = null
  const quoteNumber = String(record.selfFundingQuote || '').toUpperCase()
  if (quoteNumber && dropboxConfigured()) {
    try {
      const { quotePdfForUsage } = await import('../_quoteAuto.js')
      const content = await quotePdfForUsage(quoteNumber)
      if (content) quotePdf = { filename: `Self funding quote ${quoteNumber}.pdf`, content }
    } catch (err) {
      console.error('self-funding quote not attached:', err.message)
    }
  }

  // No pages with the request — sent later from Past scans, after the phone
  // lost signal between filing and sending (Aimee, 30 Nov 2026). The scan the
  // portal filed for this case is attached instead: it is the usage pages
  // only, as a distributor's scan is.
  if (!scanPdf && !(Array.isArray(pages) && pages.length) && record.dropboxPath && dropboxConfigured()) {
    const name = `${record.folderName}_Usage_Scan.pdf`
    if ((record.filesSaved || []).includes(name)) {
      try {
        scanPdf = await downloadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${name}`, { portalFiled: true })
        scanError = ''
      } catch (err) {
        scanError = `the filed scan could not be read from Dropbox (${err.message})`
      }
    }
  }

  // Sent again to DTBV from Past scans (Brent, 15 Dec 2026: "Resend to…"):
  // the allograft form the portal filed beside the usage goes with it.
  let dtbvFiledForm = null
  if (!(Array.isArray(pages) && pages.length) && !dtbvScanPdf && targets.includes('dtbv') && record.dropboxPath && dropboxConfigured()) {
    const name = DTBV_FORM_FILE(record.folderName)
    if ((record.filesSaved || []).includes(name)) {
      try {
        dtbvFiledForm = { filename: name, content: (await downloadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${name}`, { portalFiled: true })).toString('base64') }
      } catch (err) {
        console.error('filed DTBV form not attached:', err.message)
      }
    }
  }

  const results = []
  let trackingFiled = ''

  // The Boost tracking form, by itself, to boost@ and admin@ only — once.
  // A retry of one distributor (`only`) leaves it alone unless it is named.
  if (trackingPages.length && (!only?.length || only.includes(BOOST_TRACKING.key))) {
    const done = (record.emailsSent || []).some(e => e && e.key === BOOST_TRACKING.key && e.ok && !e.test)
    if (!done || test) {
      const sent = await sendTrackingForm({ record, pdf: await buildScanPdf(trackingPages), test, session })
      if (sent.result) results.push(sent.result)
      trackingFiled = sent.filed
    }
  }

  // The DTBV allograft form with no DTBV item read off the usage: it still
  // goes, alone, to the DTBV addresses — once (Brent, 26 Nov 2026).
  if (dtbvFormOnly && !groups.has('dtbv') && (!only?.length || only.includes('dtbv'))) {
    const d = DISTRIBUTORS.dtbv
    const done = (record.emailsSent || []).some(e => e && e.key === 'dtbv' && e.ok && !e.test)
    if (!done || test) {
      const to = test ? [session.email] : d.to
      if (test || await claimUsageSend(record.id, 'dtbv')) {
        try {
          await sendDtbvFormEmail({
            to, cc: test ? [] : d.cc, subject: usageSubject(record.folderName, { distributor: 'dtbv' }), pdf: dtbvFormOnly,
            pdfFilename: DTBV_FORM_FILE(record.folderName), caseId: record.id,
            test: test ? { wouldSendTo: d.to } : undefined,
            sender: { name: session.name, email: session.email }
          })
          results.push({ key: 'dtbv', name: d.name, to, itemCount: 0, ok: true, test, dtbvForm: true, sentAt: new Date().toISOString() })
        } catch (err) {
          results.push({ key: 'dtbv', name: d.name, to, itemCount: 0, ok: false, test, error: err.message })
        } finally {
          if (!test) await releaseUsageSend(record.id, 'dtbv')
        }
      }
    }
  }

  // The same patient's usage on the same day, already sent to a distributor
  // from another case (see api/_usageRepeat.js), is held back unless the rep
  // has said to send it anyway. A test always goes — it goes only to them.
  const repeats = test || confirmRepeat
    ? new Map()
    : earlierSends(record, targets, await getUsageHistory(200))

  // Distributors this very case has already gone to. Sending again is the
  // double-up Device cannot tell from a second usage, so it is held like a
  // repeat from another case, and released the same way.
  const alreadySent = new Map(test || confirmRepeat ? [] : (record.emailsSent || [])
    .filter(e => e && e.ok && !e.test && !e.testOnly)
    .map(e => [e.key, e]))

  for (const key of targets) {
    const distributor = DISTRIBUTORS[key]
    const done = alreadySent.get(key)
    if (done) {
      results.push({
        key, name: distributor.name, to: [], itemCount: groups.get(key).length, ok: false, held: true,
        earlier: { sentAt: done.sentAt, sameCase: true },
        error: `Not sent: ${distributor.name} already had this usage`
          + `${done.sentAt ? ` (sent ${new Date(done.sentAt).toLocaleTimeString('en-AU', { timeZone: 'Australia/Hobart', hour: 'numeric', minute: '2-digit' })})` : ''}.`
          + ' If something changed, use Amend to send a correction.'
      })
      continue
    }
    if (!test && !(await claimUsageSend(record.id, key))) {
      results.push({
        key, name: distributor.name, to: [], itemCount: groups.get(key).length, ok: false, held: true,
        error: `Not sent: ${distributor.name} is already being sent from another tap or phone. Check Past scans in a minute.`
      })
      continue
    }
    const earlier = repeats.get(key)
    if (earlier) {
      if (!test) await releaseUsageSend(record.id, key)
      results.push({
        key, name: distributor.name, to: [], itemCount: groups.get(key).length, ok: false, held: true,
        earlier,
        error: `Not sent: ${distributor.name} already had this patient's usage for this day`
          + `${earlier.sentAt ? ` (sent ${new Date(earlier.sentAt).toLocaleTimeString('en-AU', { timeZone: 'Australia/Hobart', hour: 'numeric', minute: '2-digit' })})` : ''}.`
          + ' If something was missed, use Amend on the earlier scan instead.'
      })
      continue
    }
    const items = groups.get(key)
    const to = test ? [session.email] : distributor.to
    // A distributor with its own copy list (DTBV: admin@ only) gets that, not
    // the clinical team (Brent, 26 Nov 2026: "Just to those email addresses").
    const theirCc = test ? [] : (distributor.cc || cc)
    // The DTBV email carries the DTBV allograft form too; nobody else does.
    const theirScan = key === 'dtbv' && dtbvScanPdf ? dtbvScanPdf : scanPdf
    // Named for what is in this distributor's sheet, not the whole form.
    const theirName = nameForDistributor(record.folderName, record.procedure, items)
    try {
      const xlsx = await buildUsageWorkbook(record, items)
      const sent = await sendUsageEmail({
        to,
        cc: theirCc,
        // The date spelled out, and DTBV always named (Toni, 9 Dec 2026).
        subject: usageSubject(theirName, { distributor: key, items }),
        // Personal from both ends (Brent, 17 Nov 2026): their greeting, the
        // case facts for their items, the rep's note and signature.
        greeting: greetings[key],
        record,
        items,
        // Only to the distributors the rep ticked — never a note about
        // implants on the Boost or DTBV email (Brent, 11 Dec 2026).
        note: noteGoesTo(key, noteFor) ? note : '',
        caseId: record.id,
        distributorLabel: distributor.name,
        xlsx,
        xlsxFilename: `${theirName}_Usage_Sheet.xlsx`,
        scanPdf: theirScan,
        scanPdfFilename: `${theirName}_Scan.pdf`,
        // Not to the tissue bank — the quote is the implants' prices.
        extraAttachments: key === 'dtbv' ? (dtbvFiledForm ? [dtbvFiledForm] : []) : (quotePdf ? [quotePdf] : []),
        selfFunding: key !== 'dtbv' ? quoteNumber : '',
        selfFundingAttached: Boolean(quotePdf),
        test: test ? { wouldSendTo: distributor.to } : undefined,
        // Sent as the rep, and replies come back to them.
        sender: { name: session.name, email: session.email }
      })
      results.push({
        key, name: distributor.name, to, itemCount: items.length, ok: true, test,
        from: sent?.from || session.email,
        scanAttached: Boolean(theirScan),
        ...(key === 'dtbv' && dtbvScanPdf ? { dtbvForm: true } : {}),
        sentAt: new Date().toISOString()
      })
    } catch (err) {
      results.push({ key, name: distributor.name, to, itemCount: items.length, ok: false, test, error: err.message })
    }
    if (!test) await releaseUsageSend(record.id, key)
  }

  // Calvary Supply's heads-up on a self-funding case at Calvary (Brent,
  // 16 Dec 2026; api/_calvarySupply.js): the usage, the form and the quote,
  // once per case, for their information. A test goes to the rep only.
  if (calvarySupplyDue(record, results, { test }) && (test || await claimUsageSend(record.id, CALVARY_SUPPLY))) {
    let contact = DEFAULT_CONTACTS.find(c => c.id === CALVARY_SUPPLY)
    try { contact = (await getNoticeSettings()).contacts?.find(c => c.id === CALVARY_SUPPLY) || contact } catch { /* the default stands */ }
    const supplyTo = (contact?.to || []).filter(Boolean)
    if (supplyTo.length) {
      const to = test ? [session.email] : supplyTo
      try {
        const items = calvarySupplyItems(groups)
        await sendUsageEmail({
          to,
          cc: test ? [] : (contact.cc || []),
          subject: usageSubject(record.folderName, { items }),
          greeting: contact.greeting || 'Calvary Supply',
          record,
          items,
          caseId: record.id,
          distributorLabel: 'Calvary Supply',
          xlsx: await buildUsageWorkbook(record, items),
          xlsxFilename: `${record.folderName}_Usage_Sheet.xlsx`,
          scanPdf,
          scanPdfFilename: `${record.folderName}_Scan.pdf`,
          extraAttachments: quotePdf ? [quotePdf] : [],
          selfFunding: quoteNumber,
          selfFundingAttached: Boolean(quotePdf),
          forInformation: true,
          test: test ? { wouldSendTo: supplyTo } : undefined,
          sender: { name: session.name, email: session.email }
        })
        results.push({ key: CALVARY_SUPPLY, name: 'Calvary Supply', to, itemCount: 0, ok: true, test, notice: true, sentAt: new Date().toISOString() })
      } catch (err) {
        results.push({ key: CALVARY_SUPPLY, name: 'Calvary Supply', to, itemCount: 0, ok: false, test, notice: true, error: err.message })
      } finally {
        if (!test) await releaseUsageSend(record.id, CALVARY_SUPPLY)
      }
    }
  }

  // A test is not recorded against the case. Otherwise it would show as sent, and
  // the distributor would never get the real one — a test that quietly satisfies
  // the thing it was testing is worse than no test.
  // Merged onto the record as it is now, not as it was when the sends began:
  // an Amend or another send finished meanwhile is kept, not overwritten.
  // A held result never replaces a send that went.
  const fresh = test ? record : (await getUsageRecord(record.id)) || record
  const updated = test
    ? record
    : (() => {
      const recorded = results.filter(r => !(r.held && (fresh.emailsSent || []).some(e => e.key === r.key && e.ok)))
      // Keep the latest outcome per distributor so a retry replaces the failure.
      const merged = [...(fresh.emailsSent || [])].filter(e => !recorded.some(r => r.key === e.key))
      return {
        ...fresh,
        emailsSent: [...merged, ...recorded],
        ...(trackingFiled ? { filesSaved: [...(fresh.filesSaved || []), trackingFiled] } : {}),
        updatedAt: new Date().toISOString()
      }
    })()
  if (!test) { await saveUsageRecord(updated); await bumpScans() }

  // Ben's stock-take copy of a Signus usage, until 7pm Fri 4 Dec 2026
  // (api/_stocktakeCopy.js). Its own email; never stops this one.
  if (!test && stocktakeLive() && results.some(r => r.key === 'signus' && r.ok && !r.test)) {
    try { await sendStocktakeCopy(updated, await liveDeps()) } catch (err) { console.error('stock take copy:', err.message) }
  }

  const failed = results.filter(r => !r.ok)
  return res.status(failed.length && failed.length === results.length ? 502 : 200).json({
    results,
    test,
    scanAttached: Boolean(scanPdf),
    // Said out loud when the form could not be attached, rather than leaving its
    // absence to be noticed by the distributor.
    scanError: scanError || (scanPdf ? '' : 'the scanned pages were not sent with this request'),
    // Said back explicitly, so the app can show where it actually went rather
    // than assume.
    sentTo: test ? session.email : undefined,
    allSent: failed.length === 0,
    record: updated
  })
}

// How each distributor's usage email opens (Admin → Supplier notices). The
// defaults stand in if the settings cannot be read: a greeting never stops a send.
async function usageGreetings() {
  try { return (await getNoticeSettings()).usageGreetings || usageGreetingsFrom() } catch { return usageGreetingsFrom() }
}

// ─── boost-form: the Boost tracking form, scanned on its own ──
// Brent, 9 Nov 2026: "We will scan the boost form separately … That form can
// then go to Boost email. And the standard usage goes to device just for boost
// resupply." The usage itself goes the normal way (device_boost → Device's
// spine/ortho desk). This sends only the tracking form's pages, to boost@,
// copied to admin@, marked tracking only; files it in the case's Dropbox
// folder; and records it on the case as sent once.
async function handleBoostForm(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { usageId, pages, testOnly, confirmRepeat } = req.body || {}
  const record = await getUsageRecord(String(usageId || ''))
  if (!record) return res.status(404).json({ error: 'Usage record not found' })
  if (record.removed) return res.status(410).json({ error: 'This scan was removed as a duplicate — nothing was sent.' })
  const pdf = await buildScanPdf(validatePages(pages))
  const test = Boolean(testOnly)
  const base = { key: BOOST_TRACKING.key, name: BOOST_TRACKING.name }
  const done = (record.emailsSent || []).find(e => e && e.key === BOOST_TRACKING.key && e.ok && !e.test)
  if (done && !test && !confirmRepeat) {
    return res.status(409).json({ ...base, ok: false, held: true, error: 'The Boost team already has the tracking form for this case.' })
  }
  const { result, filed } = await sendTrackingForm({ record, pdf, test, session })
  if (result.held) return res.status(409).json(result)
  if (test) return res.status(result.ok ? 200 : 502).json(result)
  const fresh = (await getUsageRecord(record.id)) || record
  await saveUsageRecord({
    ...fresh,
    emailsSent: [...(fresh.emailsSent || []).filter(e => e.key !== BOOST_TRACKING.key), result],
    filesSaved: filed ? [...(fresh.filesSaved || []), filed] : fresh.filesSaved,
    updatedAt: new Date().toISOString()
  })
  return res.status(result.ok ? 200 : 502).json({ ...result, filed })
}

/**
 * Sends the Boost tracking form, by itself, to the Boost team (cc admin@) —
 * or to the signed-in person only on a test — and files it beside the usage.
 * Shared by the manual Boost form and the automatic split in `email`.
 * Saves nothing: the caller records `result` and `filed` on the case.
 */
async function sendTrackingForm({ record, pdf, test, session }) {
  const base = { key: BOOST_TRACKING.key, name: BOOST_TRACKING.name }
  if (!test && !(await claimUsageSend(record.id, BOOST_TRACKING.key))) {
    return { result: { ...base, to: [], ok: false, held: true, error: 'The tracking form is already being sent from another tap or phone.' }, filed: '' }
  }
  const to = test ? [session.email] : BOOST_TRACKING.to
  let result
  try {
    await sendBoostTrackingEmail({
      to,
      cc: test ? [] : BOOST_TRACKING.cc,
      subject: usageSubject(record.folderName),
      pdf,
      pdfFilename: `${record.folderName}_Boost_Tracking_Form.pdf`,
      caseId: record.id,
      test: test ? { wouldSendTo: BOOST_TRACKING.to } : undefined,
      sender: { name: session.name, email: session.email }
    })
    result = { ...base, to, ok: true, test, sentAt: new Date().toISOString() }
  } catch (err) {
    result = { ...base, to, ok: false, test, error: err.message }
  } finally {
    if (!test) await releaseUsageSend(record.id, BOOST_TRACKING.key)
  }
  // Filed beside the usage, never over anything (Dropbox adds " (1)").
  let filed = ''
  const already = (record.filesSaved || []).includes(`${record.folderName}_Boost_Tracking_Form.pdf`)
  if (!test && result.ok && !already && dropboxConfigured() && record.dropboxPath) {
    try {
      const name = `${record.folderName}_Boost_Tracking_Form.pdf`
      await uploadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${name}`, pdf, { keep: true })
      filed = name
    } catch (err) {
      console.error('Boost tracking form not filed:', err.message)
    }
  }
  return { result, filed }
}

// ─── record / amend: correcting a usage after it has gone ────
// See api/_usageAmend.js. `record` returns one saved usage for the amend screen
// (and the distributors a new item can be routed to). `amend` with
// `preview: true` only says what would change; without it, it saves the
// corrected record, files the corrected sheet beside the original in Dropbox,
// and sends a correction to each distributor whose items changed — no one
// else. A test send goes to the signed-in person only and saves nothing.

async function handleRecord(req, res) {
  const record = await getUsageRecord(String(req.query.id || ''))
  if (!record) return res.status(404).json({ error: 'Usage record not found' })
  return res.status(200).json({
    record,
    distributors: Object.entries(DISTRIBUTORS).map(([key, d]) => ({ key, name: d.name }))
  })
}

// The corrected form read like a scan (Brent, 15 Dec 2026), its lines laid
// over the usage as it went (api/_usageReread.js). Nothing is saved or sent:
// Amend shows the changes and the rep sends the correction. The Boost and
// DTBV form pages are named so the screen leaves them out of the correction.
// ─── screw-card: read the card of screws by level (Brent, 15 Dec 2026) ──────
// One photo in, levels out. Nothing is stored or logged — the photo is read
// and dropped (api/_screwCard.js).
async function handleScrewCard(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const [page] = validatePages([req.body?.page].filter(Boolean))
  if (page.mediaType === 'application/pdf') throw badRequest('Take a photo of the card')
  const card = await readScrewCard(page)
  return res.status(200).json({ card })
}

async function handleAmendRead(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!process.env.ANTHROPIC_API_KEY) throw badRequest('Scanning is not switched on for this deployment.')
  const record = await getUsageRecord(String(req.body?.usageId || ''))
  if (!record) return res.status(404).json({ error: 'Usage record not found' })
  const pages = validatePages(req.body?.pages)
  const { extracted, boostPages = [], dtbvPages = [] } = await readForm(pages)
  const read = normaliseCase(extracted, { scanDate: req.body?.scanDate, repName: session.name, repEmail: session.email })
  let readItems = read.items || []
  let notOurs = []
  try {
    const book = await loadPriceBook()
    if (book) {
      const split = splitNotOurs(readItems, book, { hospital: record.hospital })
      readItems = priceCheckCase(split.items, book, { hospital: record.hospital })
      notOurs = split.notOurs
    }
  } catch (err) {
    console.error('price list check failed:', err.message)
  }
  const { items, changed } = mergeReread(record.items || [], readItems)
  const formPages = [...new Set([...boostPages, ...dtbvPages])].sort((a, b) => a - b)
  return res.status(200).json({ items, changed, formPages, notOurs: notOurs.length })
}

async function handleAmend(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { usageId, items, preview, testOnly, confirmGaps } = req.body || {}
  // The corrected form, scanned again in Amend (Brent, 2 Dec 2026: "Mat needs
  // to be able to rescan the new form in amend"). Optional; checked like any scan.
  const newPages = Array.isArray(req.body?.pages) && req.body.pages.length && !preview ? validatePages(req.body.pages) : null
  const record = await getUsageRecord(String(usageId || ''))
  if (!record) return res.status(404).json({ error: 'Usage record not found' })
  if (!Array.isArray(items)) throw badRequest('No items supplied')

  const amended = recomputeCase({ ...record, items: amendItems(record.items || [], items, normaliseItem) })
  // The case keeps its name: adding Boost would otherwise relabel the
  // procedure, and the correction would arrive under a different subject from
  // the usage it corrects, in a different folder.
  if (record.folderName) amended.folderName = record.folderName
  let changes = changesByDistributor(record.items || [], amended.items)
  // A rescan with no item changed (Mat, 2 Dec 2026: "allows for rescanning
  // of chargeable form however won't let me save once I have scanned") is
  // still a correction: the new form goes to every distributor who had the
  // usage and still has items on it.
  const rescanning = preview ? Boolean(req.body?.rescan) : Boolean(newPages)
  if (rescanning && !changes.length) {
    const had = new Set((record.emailsSent || []).filter(e => e && e.ok && !e.test && !e.testOnly).map(e => e.key))
    // Only the distributors the last real correction went to, when there was
    // one (Brent, 2 Dec 2026: a Mariner quantity is Device's, not E4's) —
    // else everyone who had the usage.
    const lastFix = [...(record.amendments || [])].reverse().find(a => (a.results || []).some(r => r.ok && !r.test))
    const lastKeys = new Set((lastFix?.results || []).filter(r => r.ok && !r.test).map(r => r.key))
    // DTBV is not sent the new chargeable form when nothing of theirs changed
    // (Brent, 15 Dec 2026: "doesn't resend … a form that isn't being
    // amended"), unless the last correction was theirs.
    const graft = k => k === 'dtbv' && !lastKeys.has(k)
    changes = [...groupByDistributor(amended.items).keys()].filter(k => had.has(k) && DISTRIBUTORS[k] && !graft(k) && (!lastKeys.size || lastKeys.has(k)))
      .map(k => ({ key: k, name: DISTRIBUTORS[k].name, lines: ['No change to the items — a new scan of the form'], formOnly: true }))
  }
  // A line added or changed here that a distributor could not resupply from —
  // no code, or a rod or screw with no size (Brent, 9 Nov 2026: a case's
  // rods went as "Diplomat curved rods · 105"). Said on the preview, and a
  // send is held until the rep fixes it or says to send anyway.
  const gaps = amendGaps(record.items || [], amended.items)
  if (preview) return res.status(200).json({ changes, gaps })
  if (!changes.length) throw badRequest(rescanning ? 'Nobody has had this usage yet — send it from the case first' : 'Nothing has changed for any distributor')
  if (gaps.length && !confirmGaps) {
    return res.status(409).json({ error: 'Some lines are missing a product code or size', code: 'gaps', gaps, changes })
  }

  const test = Boolean(testOnly)
  const now = new Date().toISOString()
  const n = (record.amendments || []).length + 1
  const groups = groupByDistributor(amended.items)

  // The corrected internal sheet, beside the original — never over it.
  let filed = ''
  if (!test && dropboxConfigured() && record.dropboxPath) {
    try {
      const name = `${amended.folderName}_Usage_Sheet_amended_${n}.xlsx`
      const sheet = await buildUsageWorkbook(amended, amended.items.filter(i => !i.excluded), { internal: true })
      await uploadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${name}`, sheet)
      filed = name
    } catch (err) {
      filed = ''
      console.error('Amended sheet not filed:', err.message)
    }
  }

  // The rescanned form replaces the case's scan in Dropbox (Brent, 2 Dec
  // 2026: "The rescanning process should also overwrite the incorrect file in
  // the Dropbox folder") — the same name, so the folder holds one scan and
  // Send now / Past scans open the corrected one; Dropbox keeps the old
  // version in its history. Attached to every correction.
  let scanPdf = null
  let scanFiled = ''
  const amendLines = changes.flatMap(c => (c.lines || []).map(l => `${c.name}: ${l}`))
  if (newPages) {
    scanPdf = await buildScanPdf(newPages)
    if (!test && dropboxConfigured() && record.dropboxPath) {
      try {
        const name = `${record.folderName || amended.folderName}_Usage_Scan.pdf`
        // Marked AMENDED on the filed copy (Brent, 15 Dec 2026).
        let filedPdf = scanPdf
        try { filedPdf = await markAmended(scanPdf, { lines: amendLines, by: session.name, n }) } catch (err) { console.error('Amended mark failed:', err.message) }
        await uploadFile(`${record.dropboxPath.replace(/\/+$/, '')}/${name}`, filedPdf)
        scanFiled = name
      } catch (err) {
        console.error('Amended scan not filed:', err.message)
      }
    }
  }

  const sentOn = String(record.createdAt || record.submittedAt || '').slice(0, 10)
  // A correction only makes sense to a distributor who had the usage. One
  // who never did (their rows were held back, or the item is new to them)
  // gets the usage itself, by Send on the case — not a "CORRECTION" of an
  // email they never received.
  const hadIt = new Set((record.emailsSent || []).filter(e => e && e.ok && !e.test && !e.testOnly).map(e => e.key))
  const results = []
  for (const change of changes) {
    const distributor = DISTRIBUTORS[change.key]
    if (!distributor) continue
    if (!test && !hadIt.has(change.key)) {
      results.push({
        key: change.key, name: distributor.name, ok: false, needsFirstSend: true, lines: change.lines,
        error: `Not sent: ${distributor.name} has not had this usage yet. Send it to them from the case — it will include this change.`
      })
      continue
    }
    const theirs = groups.get(change.key) || []
    const to = test ? [session.email] : distributor.to
    try {
      const xlsx = theirs.length ? await buildUsageWorkbook(amended, theirs) : null
      const theirName = theirs.length ? nameForDistributor(amended.folderName, amended.procedure, theirs) : amended.folderName
      await sendUsageEmail({
        to, cc: test ? [] : ccFor(session.email),
        subject: usageSubject(theirName, { distributor: change.key, items: theirs }), caseId: record.id,
        greeting: (await usageGreetings())[change.key],
        record: amended, items: theirs,
        distributorLabel: distributor.name,
        xlsx, xlsxFilename: `${theirName}_Usage_Sheet_corrected.xlsx`,
        ...(scanPdf ? { scanPdf, scanPdfFilename: `${theirName}_Usage_Scan_corrected.pdf` } : {}),
        test: test ? { wouldSendTo: distributor.to } : undefined,
        correction: { sentOn, lines: change.lines },
        sender: { name: session.name, email: session.email }
      })
      results.push({ key: change.key, name: distributor.name, ok: true, test, lines: change.lines, sentAt: now })
    } catch (err) {
      results.push({ key: change.key, name: distributor.name, ok: false, test, error: err.message })
    }
  }

  // No rescan: the form already filed is marked AMENDED, with a last page
  // saying what the correction changed (Brent, 15 Dec 2026: "it needs an
  // amended mark on the scanned form in Dropbox"). Only once a correction
  // has really gone; never fatal. Dropbox keeps the unmarked version.
  let scanMarked = Boolean(scanFiled)
  if (!test && !newPages && dropboxConfigured() && record.dropboxPath && results.some(r => r.ok)) {
    const name = `${record.folderName || amended.folderName}_Usage_Scan.pdf`
    if ((record.filesSaved || []).includes(name)) {
      try {
        const path = `${record.dropboxPath.replace(/\/+$/, '')}/${name}`
        const went = new Set(results.filter(r => r.ok).map(r => r.key))
        const lines = changes.filter(c => went.has(c.key)).flatMap(c => (c.lines || []).map(l => `${c.name}: ${l}`))
        const marked = await markAmended(await downloadFile(path, { portalFiled: true }), { lines, by: session.name, n })
        await uploadFile(path, marked)
        scanMarked = true
      } catch (err) {
        console.error('Filed scan not marked amended:', err.message)
      }
    }
  }

  let saved = record
  if (!test) {
    // Onto the record as it is now: a send that finished while this amend
    // was going out is kept, not overwritten.
    const fresh = (await getUsageRecord(record.id)) || record
    saved = {
      ...amended,
      emailsSent: fresh.emailsSent || [],
      filesSaved: (filed || scanFiled) ? [...new Set([...(fresh.filesSaved || []), ...[filed, scanFiled].filter(Boolean)])] : fresh.filesSaved,
      amendments: [...(fresh.amendments || []), { at: now, by: session.name, changes, results, ...(newPages ? { rescanned: newPages.length } : {}) }],
      updatedAt: now
    }
    await saveUsageRecord(saved)
    // A part the amendment had to add is a miss the check should catch —
    // it grows firmer about it (Brent, 8 Dec 2026).
    await recordConfirmed(partsAdded(record.items || [], amended.items || []))
  }
  const failed = results.filter(r => !r.ok)
  return res.status(failed.length && failed.length === results.length ? 502 : 200)
    .json({ changes, results, test, filed, scanFiled, scanMarked, scanAttached: Boolean(scanPdf), record: saved })
}

// ─── files / open: browsing what was filed ─────────────────
// Read-only browsing of the Dropbox tree, so a saved usage sheet and the shared
// resources folder are both reachable from the phone. Paths are constrained to
// the two known roots — an unconstrained path parameter would let any signed-in
// staff member read the whole Dropbox account.

function assertAllowedPath(path) {
  const roots = [usageRoot().toLowerCase(), resourcesRoot().toLowerCase()]
  const lower = String(path || '').toLowerCase()
  if (!roots.some(root => lower === root || lower.startsWith(root + '/'))) {
    throw badRequest('That folder is outside the usage and resources folders')
  }
  if (lower.includes('..')) throw badRequest('Invalid path')
}

// ─── Filed usage, from the portal's own record ───────────────────────────────
// "In the filed usage page, we need to be able to tap those filed usages and
// see them from the portal view via the dropbox link. The file layout in the
// portal should mimic how it looks in dropbox." — Brent, 4 Nov 2026, who chose
// to show only what the portal files itself: the older usage folders are still
// unredacted, and stay unread until he says otherwise.
//
// So the tree is not read from Dropbox at all. It is built from the usage
// records the portal kept when it filed each case — the case's Dropbox folder
// and the files it saved there — laid out exactly as the folders are:
// Surgeon / Month Year / Case / files. A file opens only if it is one of those.

const lowerPath = p => String(p || '').replace(/\/+$/, '').toLowerCase()

async function portalFiled() {
  const records = await getUsageHistory(500)
  return records
    .filter(r => r.dropboxPath && (r.filesSaved || []).length)
    .map(r => ({ path: r.dropboxPath.replace(/\/+$/, ''), files: r.filesSaved, at: r.createdAt }))
}

/** The entries directly under `path`, from what the portal filed. */
export function filedEntries(filed, path) {
  const here = lowerPath(path)
  const folders = new Map()
  const files = []
  for (const c of filed) {
    const casePath = lowerPath(c.path)
    if (casePath === here) {
      for (const name of c.files) files.push({ kind: 'file', name, path: `${c.path}/${name}`, modified: c.at })
      continue
    }
    if (!casePath.startsWith(here + '/')) continue
    const next = c.path.slice(here.length + 1).split('/')[0]
    const key = next.toLowerCase()
    const entry = folders.get(key) || { kind: 'folder', name: next, path: `${c.path.slice(0, here.length)}/${next}`, modified: c.at }
    if (String(c.at) > String(entry.modified)) entry.modified = c.at
    folders.set(key, entry)
  }
  return [
    ...[...folders.values()].sort((a, b) => a.name.localeCompare(b.name)),
    ...files.sort((a, b) => a.name.localeCompare(b.name))
  ]
}

/** Whether a file path is one the portal itself filed. */
export function isPortalFiled(filed, path) {
  const target = lowerPath(path)
  return filed.some(c => c.files.some(name => lowerPath(`${c.path}/${name}`) === target))
}

async function handleFiles(req, res) {
  if (!dropboxConfigured()) {
    return res.status(200).json({ configured: false, entries: [] })
  }
  const root = req.query.root === 'resources' ? resourcesRoot() : usageRoot()
  const path = req.query.path || root
  assertAllowedPath(path)

  if (root === usageRoot()) {
    const entries = filedEntries(await portalFiled(), path)
    return res.status(200).json({ configured: true, path, root, missing: false, portalFiledOnly: true, entries })
  }

  const { entries, missing } = await listFolder(path)
  return res.status(200).json({
    configured: true, path, root, missing,
    // Never send the account-absolute path any further than needed.
    entries: entries.map(e => ({ ...e, displayPath: undefined }))
  })
}

/**
 * Everything filed under a surname, as cases rather than folders.
 *
 * The tree is filed by surgeon and then by month, so a patient who saw Thani
 * in 2024 and Garg in 2026 sits in two places years apart. This is the
 * question the admin team actually asks, and the tree cannot answer it.
 */
async function handleHistory(req, res) {
  if (!dropboxConfigured()) {
    return res.status(200).json({ configured: false, cases: [] })
  }
  const surname = String(req.query.surname || '').trim()
  // Two characters, or a single letter returns a sizeable share of the
  // practice and nobody meant to ask for that.
  if (surname.length < 2) throw badRequest('Give at least two letters of a surname')

  const { cases } = await patientHistory(surname)
  const reviews = await getUsageReviews(cases.map(c => c.path))
  return res.status(200).json({
    configured: true,
    cases: cases.map(c => ({
      ...c,
      reviewed: reviews[c.path] || null,
      files: c.files.map(file => ({ ...file, displayPath: undefined }))
    }))
  })
}

/** Ticks a filed case off as checked, or clears the tick. */
async function handleReviewed(req, res, session) {
  if (req.method !== 'POST') throw badRequest('POST required')
  const { path, reviewed } = req.body || {}
  if (!path) throw badRequest('path is required')
  assertAllowedPath(path)

  // Whoever is signed in, not whoever the client says — the whole value of
  // the tick is that it names a person who can be asked about it.
  const entry = await setUsageReviewed(path, reviewed === false ? null : session.email)
  return res.status(200).json({ ok: true, reviewed: entry })
}

async function handleOpen(req, res) {
  if (!dropboxConfigured()) throw badRequest('Dropbox is not connected')
  const path = req.query.path
  if (!path) throw badRequest('path is required')
  assertAllowedPath(path)

  const usage = lowerPath(path).startsWith(lowerPath(usageRoot()) + '/')
  if (usage && !isPortalFiled(await portalFiled(), path)) {
    throw badRequest('Only usage filed by the portal can be opened here for now')
  }
  const link = await temporaryLink(path, { portalFiled: usage })
  // Short-lived by design: the link is fetched per tap and never persisted.
  return res.status(200).json({ url: link.url, name: link.name, expiresInHours: 4 })
}

// ─── parts-learned: what the usage check has learned (admins) ───────────────
// Brent, 8 Dec 2026: "so you can see why it flags what it flags". Counts only —
// no patient, case or lot.
async function handlePartsLearned(req, res) {
  const session = await requireAdmin(req, res)
  if (!session) return
  const [patterns, feedback] = await Promise.all([usagePatterns(), partsFeedback()])
  return res.status(200).json({ patterns, feedback })
}

// ─── list: history ─────────────────────────────────────────

async function handleSalesCheck(req, res) {
  const session = await requireOfficeAdmin(req, res)
  if (!session) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST the report' })
  const file = String(req.body?.file || '')
  if (!file) return res.status(400).json({ error: 'Choose the sales report (.xlsx) first' })
  try {
    const result = await checkSalesReport(Buffer.from(file, 'base64'))
    return res.status(200).json(result)
  } catch (err) {
    // Never the report's own contents in the message: it carries surnames.
    console.error('sales-check failed', err.status || '', String(err.message || '').slice(0, 200))
    return res.status(err.status || 500).json({ error: err.status ? err.message : 'The report could not be checked — please try again.' })
  }
}

async function handleList(req, res) {
  const limit = Math.min(parseInt(req.query.limit || '50', 10) || 50, 100)
  // Any Signus usage of the week still owed Ben's stock-take copy goes now
  // (throttled to once every ten minutes; nothing after 7pm Fri 4 Dec).
  if (stocktakeLive()) await sweepStocktakeSoon().catch(err => console.error('stock take sweep:', err.message))
  const history = await getUsageHistory(limit)
  return res.status(200).json({
    records: history.map(r => ({
      id: r.id,
      folderName: r.folderName,
      date: r.date,
      hospital: r.hospital,
      patientSurname: r.patientSurname,
      surgeonSurname: r.surgeonSurname,
      procedure: r.procedure,
      repName: r.repName,
      itemCount: (r.items || []).filter(i => !i.excluded).length,
      dropboxPath: r.dropboxPath,
      filesSaved: r.filesSaved || [],
      emailsSent: r.emailsSent || [],
      // Filed, but the email never reached these distributors.
      unsent: r.removed ? [] : unsentDistributors(r),
      amendments: (r.amendments || []).length,
      // A Boost case, and whether its tracking form has gone (scan/BoostForm.jsx).
      hasBoost: (r.items || []).some(i => i.distributorKey === 'device_boost' && !i.excluded),
      boostFormSentAt: ((r.emailsSent || []).find(e => e && e.key === 'boost_tracking' && e.ok && !e.test) || {}).sentAt || null,
      createdByEmail: r.createdByEmail || '',
      createdAt: r.createdAt
    }))
  })
}

// ─── Resupply (see api/_resupply.js) ───────────────────────

// How far back a resupply looks for its case. Distributors resupply within
// days, occasionally weeks for a back-order.
const RESUPPLY_LOOKBACK = 150

/** A case as the resupply screens show it: what is needed to recognise it. */
// ─── Past resupplies (Brent, 16 Dec 2026) ────────────────────────────────────
// Every resupply scanned into the portal, newest first, with the case it was
// matched to — and its filed document opened by the resupply's id, so the path
// never comes from the request.
async function handleResupplyList(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  // One case's resupplies, every distributor (Brent, 20 Dec 2026: the case
  // tracker's Resupply button): ?usage=id1,id2 reads resupply:case:{id} for
  // each usage behind the case, oldest first.
  const usage = String(req.query.usage || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 10)
  if (usage.length) {
    const entries = []
    const records = {}
    await Promise.all(usage.map(async id => {
      const [list, record] = await Promise.all([getCaseResupplies(id), getUsageRecord(id)])
      if (record) records[id] = record
      entries.push(...list)
    }))
    entries.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')))
    return res.status(200).json({ rows: resupplyRows(entries, records) })
  }
  const { entries, records } = await getResupplyListData(300)
  return res.status(200).json({ rows: resupplyRows(entries, records) })
}

async function handleResupplyOpen(req, res) {
  if (!dropboxConfigured()) throw badRequest('Dropbox is not connected')
  const id = String(req.query.id || '')
  if (!id) throw badRequest('id is required')
  const entry = await getResupply(id)
  if (!entry) return res.status(404).json({ error: 'That resupply could not be found' })
  const record = entry.usageId ? await getUsageRecord(entry.usageId) : null
  const path = filedPathOf(entry, record)
  if (!path) return res.status(404).json({ error: 'This resupply was not filed in Dropbox' })
  const link = await temporaryLink(path, { portalFiled: true })
  return res.status(200).json({ url: link.url, name: link.name || entry.filed, expiresInHours: 4 })
}

function caseSummary(record) {
  return {
    id: record.id,
    folderName: record.folderName,
    patientSurname: record.patientSurname,
    surgeonSurname: record.surgeonSurname,
    hospital: record.hospital,
    date: record.date,
    filed: Boolean(record.dropboxPath)
  }
}

/**
 * The paper's lines against the price lists (Brent, 19 Nov 2026: "the
 * resupply scanner must use the list also"). Never fatal: a price book that
 * cannot be read leaves the paper as it was read.
 */
async function checkResupplyCodes(resupply, { hospital = '', infer = false } = {}) {
  try {
    const book = await loadPriceBook()
    return priceCheckResupply(resupply, book, { hospital: hospital || resupply.hospital, infer, nameOf: distributorName })
  } catch (err) {
    console.error('Resupply price check failed:', err.message)
    return resupply
  }
}

async function comparisonFor(usageId, resupply) {
  let record = await getUsageRecord(usageId)
  if (!record) return null
  // Codes as the price list has them on both sides (Brent, 27 Nov 2026): a
  // usage saved with a misread code (AB0805-00-150 for AB0855-00150) still
  // matches its resupply. Only the comparison sees it; the record is unchanged.
  try { record = withListedCodes(record, await loadPriceBook()) } catch { /* compare as saved */ }
  const all = await getCaseResupplies(usageId)
  // The name is the portal's, never typed (Brent, 20 Nov 2026): Device or
  // Boost from the paper and the usage, partial / remaining from what is
  // still owed. The supplier it settles on is the one recorded.
  const naming = resupplyNaming({ record, resupply, earlierAll: all })
  const key = naming.distributorKey || resupply.distributorKey
  const earlier = all.filter(e => !key || e.distributorKey === key)
  return { record, earlier, naming, comparison: compareResupply(record, key, resupply.lines, earlier) }
}

async function handleResupplyRead(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!process.env.ANTHROPIC_API_KEY) throw badRequest('Scanning is not switched on yet (ANTHROPIC_API_KEY is missing).')
  const pages = validatePages(req.body?.pages)

  const message = await streamClaude({
    feature: 'resupply-scan',
    whenUnavailable: 'The resupply could not be read right now — try again shortly.',
    request: {
      model: VISION_MODEL,
      max_tokens: 8000,
      output_config: { effort: 'high' },
      messages: [{ role: 'user', content: [...contentBlocksFor(pages), { type: 'text', text: RESUPPLY_PROMPT }] }]
    }
  })
  if (message.stop_reason === 'refusal') throw new Error('The document could not be processed. Please contact Brenton.')
  const textBlock = message.content.find(b => b.type === 'text')
  if (!textBlock) throw new Error('No data was returned from the document')

  // Checked before matching: a docket whose supplier was not recognised
  // takes the distributor its codes are listed under, which matching uses.
  const resupply = await checkResupplyCodes(normaliseResupply(parseExtraction(textBlock.text)), { infer: true })
  const records = await getUsageHistory(RESUPPLY_LOOKBACK)
  const candidates = candidateCases(resupply, records)
  const best = candidates[0]
  // Matched outright only when the document named the case — by reference or
  // surname — and nothing else comes close. Otherwise the person picks.
  const sure = best && (best.why.includes('reference') || best.why.includes('surname'))
    && (!candidates[1] || best.score - candidates[1].score >= 4)
  const matched = sure ? await comparisonFor(best.record.id, resupply) : null

  return res.status(200).json({
    resupply,
    candidates: candidates.map(c => ({ ...caseSummary(c.record), why: c.why })),
    matchedId: matched ? best.record.id : null,
    comparison: matched?.comparison || null,
    naming: matched?.naming || null,
    earlierCount: matched?.earlier.length || 0
  })
}

/**
 * Any scanned usage case, found by surname, surgeon or folder name (Erin,
 * 10 Nov 2026: the right case was never offered and there was no way to pick
 * it). Names only, as the candidates show them.
 */
async function handleResupplyFind(req, res) {
  const q = String(req.query.q || req.body?.q || '').trim()
  if (q.length < 2) return res.status(200).json({ cases: [] })
  const records = await getUsageHistory(RESUPPLY_FIND_LIMIT)
  return res.status(200).json({ cases: findCases(q, records).map(caseSummary) })
}
const RESUPPLY_FIND_LIMIT = 600

/** The comparison against a case the person chose (or a corrected document). */
async function handleResupplyCompare(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { usageId } = req.body || {}
  const given = req.body?.resupply || {}
  const read = normaliseResupply(given)
  const resupply = { ...read, distributorKey: given.distributorKey === undefined ? read.distributorKey : (given.distributorKey || null) }
  if (given.distributorKey) resupply.distributor = distributorName(given.distributorKey)
  // No case: only the codes are checked again (a code corrected, or the
  // distributor changed, on a paper not matched to a usage).
  if (!usageId) return res.status(200).json({ resupply: await checkResupplyCodes(resupply) })
  const found = await comparisonFor(usageId, resupply)
  if (!found) return res.status(404).json({ error: 'That usage case could not be found' })
  const checked = await checkResupplyCodes(resupply, { hospital: found.record.hospital })
  return res.status(200).json({ comparison: found.comparison, earlierCount: found.earlier.length, case: caseSummary(found.record), resupply: checked, naming: found.naming })
}

async function handleResupplySave(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { id, usageId } = req.body || {}
  if (!/^[a-z0-9-]{8,64}$/i.test(String(id || ''))) throw badRequest('Missing resupply id')
  const given = req.body?.resupply || {}
  const read = normaliseResupply(given)
  const resupply = await checkResupplyCodes({ ...read, distributorKey: given.distributorKey || read.distributorKey }, { hospital: given.hospital })
  if (!resupply.lines.length) throw badRequest('There are no lines to record')

  // Saved once, whatever happens to the connection: a retry of the same scan
  // answers with what was saved the first time.
  if (!(await claimResupply(id))) {
    const existing = await getResupply(id)
    if (existing) return res.status(200).json({ entry: existing, alreadySaved: true })
    // Claimed but not saved: another tap still in progress.
    return res.status(409).json({ error: 'This resupply is already being saved — check Still owed in a moment.' })
  }
  try {
    return await saveClaimedResupply(req, res, session, { id, usageId, resupply })
  } catch (err) {
    // Nothing was recorded, so the same scan must be able to try again.
    await releaseResupply(id)
    throw err
  }
}

async function saveClaimedResupply(req, res, session, { id, usageId, resupply: given }) {
  let resupply = given

  let record = null
  let comparison = null
  let earlier = []
  let naming = null
  if (usageId) {
    const found = await comparisonFor(usageId, resupply)
    if (!found) {
      await releaseResupply(id)
      return res.status(404).json({ error: 'That usage case could not be found' })
    }
    ;({ record, comparison, earlier } = found)
    naming = found.naming
    if (naming.distributorKey && naming.distributorKey !== resupply.distributorKey) {
      resupply = { ...resupply, distributorKey: naming.distributorKey, distributor: distributorName(naming.distributorKey) }
    }
  }

  // Filed beside the usage, named the way the team names them. Dropbox first,
  // so a failed filing records nothing and can simply be retried.
  let filed = ''
  let fileError = ''
  if (record?.dropboxPath && dropboxConfigured() && Array.isArray(req.body?.pages) && req.body.pages.length) {
    try {
      const report = linesToReport(resupply.lines)
      const pdf = await buildScanPdf(validatePages(req.body.pages), { stamp: stampLines({
        name: session.name, checked: Boolean(record),
        notReceived: report.filter(l => lineStatus(l) === 'notReceived').length,
        wrong: report.filter(l => lineStatus(l) === 'wrong').length
      }) })
      const name = naming.fileName
      // Kept, never overwritten: a second document of the same name (a
      // partial resupply scanned twice, or a count that missed one) is added
      // beside it as "… (1).pdf" rather than replacing the first.
      const up = await uploadFile(`${record.dropboxPath}/${name}`, pdf, { keep: true })
      filed = String(up?.path_display || up?.name || name).split('/').pop()
    } catch (err) {
      fileError = err.message
    }
  }

  const entry = {
    id,
    usageId: usageId || null,
    distributorKey: resupply.distributorKey,
    distributor: resupply.distributor,
    documentNumber: resupply.documentNumber,
    documentDate: resupply.documentDate,
    // The price-list verdict per line is kept (status and rebate code, never
    // a price) for the stock processes to come.
    lines: resupply.lines.map(({ referenceCode, description, lotNumber, quantity, backordered, priceCheck, ...rest }) =>
      ({ referenceCode, description, lotNumber, quantity, backordered, ...lineFlags(rest),
        ...(priceCheck ? { listed: priceCheck.status, ...(priceCheck.rebate ? { rebate: priceCheck.rebate } : {}) } : {}) })),
    owingAfter: comparison ? comparison.totals.owing : null,
    // Item by item, what is still to come from this supplier after this paper
    // (Brent, 18 Dec 2026) — the case tracker reads it.
    ...(comparison ? { awaiting: awaitingFrom(comparison) } : {}),
    ...(naming ? { stage: naming.stage } : {}),
    filed,
    ...(filed && record?.dropboxPath ? { filedPath: `${String(record.dropboxPath).replace(/\/+$/, '')}/${filed}` } : {}),
    scannedBy: session.name,
    scannedByEmail: session.email,
    at: new Date().toISOString()
  }
  // What did not arrive is drafted for the supplier, to send from the done
  // screen (cases from RESUPPLY_TRACK_FROM). Recipients are the server's.
  const draft = record && tracked(record.date) ? resupplyNoticeDraft({ record, entry }) : null
  if (draft) entry.notice = { status: 'draft', to: draft.to, cc: draft.cc, missing: draft.missing, wrong: draft.wrong }
  await saveResupply(entry)
  await bumpScans()
  // Stock on hand: back into that hospital's trays below par, then its restock box.
  await stockAfterResupply(entry, record?.hospital || req.body?.resupply?.hospital, session)
  return res.status(200).json({ entry, comparison, fileError, naming, case: record ? caseSummary(record) : null,
    ...(draft ? { notice: { to: draft.to, cc: draft.cc, subject: draft.subject, text: draft.text } } : {}) })
}

/** The case tracker reads the scans again at once (api/_ledger.js checks this key). */
async function bumpScans() {
  try { await rawRedis('incr', 'ledger:scans:v') } catch { /* the tracker catches up within two minutes */ }
}

// ─── Telling the supplier (Brent, 18 Dec 2026) ───────────────────────────────
// The draft from the save, as the rep left it: sent from them, admin@
// copied, to the supplier's usage contacts — worked out again here, never
// taken from the phone. Once (resupply:notified:{id}); a test goes to the
// rep alone and is not recorded.
async function handleResupplyNotify(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { id, subject, text, testOnly } = req.body || {}
  const entry = id ? await getResupply(String(id)) : null
  if (!entry) return res.status(404).json({ error: 'That resupply could not be found' })
  const record = entry.usageId ? await getUsageRecord(entry.usageId) : null
  const draft = record && tracked(record.date) ? resupplyNoticeDraft({ record, entry }) : null
  if (!draft) return res.status(400).json({ error: 'Nothing on this resupply was marked not received or wrong' })
  const body = String(text || '').trim().slice(0, 8000) || draft.text
  const title = String(subject || '').replace(/\s+/g, ' ').trim().slice(0, 200) || draft.subject
  const sender = { name: session.name, email: session.email }
  if (testOnly) {
    await sendResupplyNotice({ to: [session.email], cc: [], subject: `[TEST] ${title}`,
      text: `TEST — this would go to ${draft.to.join(', ')}, copied to ${draft.cc.join(', ')}.\n\n${body}`, sender, caseId: entry.usageId, label: `${NOTICE_LABEL} (test)` })
    return res.status(200).json({ ok: true, test: true })
  }
  if (entry.notice?.status === 'sent') return res.status(409).json({ error: 'The supplier has already been told about this resupply', notice: entry.notice })
  const claimed = await rawRedis('set', `resupply:notified:${entry.id}`, '1', 'NX', 'EX', '2592000')
  if (claimed !== 'OK') return res.status(409).json({ error: 'This email is already being sent — check Sent in a moment' })
  try {
    const recipients = noticeRecipients(entry.distributorKey)
    await sendResupplyNotice({ ...recipients, subject: title, text: body, sender, caseId: entry.usageId,
      label: `${NOTICE_LABEL} · ${distributorName(entry.distributorKey) || entry.distributor || ''}`.trim() })
    const notice = { ...(entry.notice || {}), ...recipients, status: 'sent', sentAt: new Date().toISOString(), sentBy: session.name }
    await saveResupplyOnly({ ...entry, notice })
    await bumpScans()
    return res.status(200).json({ ok: true, notice })
  } catch (err) {
    await rawRedis('del', `resupply:notified:${entry.id}`).catch(() => {})
    return res.status(502).json({ error: err.message || 'The email could not be sent' })
  }
}

/** Rewrites one resupply's own key (its lists are untouched). */
async function saveResupplyOnly(entry) {
  await redisSetBody(`resupply:${entry.id}`, JSON.stringify(entry))
}

// ─── Removing a duplicate case (Brent, 6 Nov 2026) ─────────────────────────
// The Matthews double-up left a second case on record; without this it would
// sit in history and on Still owed asking for a second Boost resupply. An
// admin, or whoever scanned it, can take it off — kept, marked removed, never
// erased. Dropbox and the email log are left as they are.
// ─── Sent by hand (Aimee, 30 Nov 2026) ───────────────────────────────────────
// The usage was filed but the portal's email never went, and the rep emailed
// it themselves. Recorded so the portal stops offering to send it (which would
// reach the distributor twice) and so what follows a send — Ben's stock-take
// copy — still happens. Nothing is emailed to a distributor from here.
async function handleMarkSent(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { usageId } = req.body || {}
  if (!usageId) throw badRequest('No usage case chosen')
  const record = await getUsageRecord(usageId)
  if (!record || record.removed) return res.status(404).json({ error: 'That usage case could not be found' })
  const admin = STAFF.some(s => s.email === session.email && s.isAdmin)
  if (!admin && record.createdByEmail !== session.email) {
    return res.status(403).json({ error: 'Only an admin, or whoever scanned it, can mark it as sent' })
  }
  const keys = unsentDistributors(record)
  if (!keys.length) return res.status(200).json({ marked: [], record })
  const at = new Date().toISOString()
  const marked = keys.map(key => ({
    key, name: DISTRIBUTORS[key]?.name || key, to: [], itemCount: (groupByDistributor(record.items).get(key) || []).length,
    ok: true, manual: true, sentAt: at, markedBy: session.name, markedByEmail: session.email
  }))
  const fresh = (await getUsageRecord(record.id)) || record
  const updated = {
    ...fresh,
    emailsSent: [...(fresh.emailsSent || []).filter(e => !keys.includes(e.key)), ...marked],
    updatedAt: at
  }
  await saveUsageRecord(updated)
  if (stocktakeLive() && keys.includes('signus')) {
    try { await sendStocktakeCopy(updated, await liveDeps()) } catch (err) { console.error('stock take copy:', err.message) }
  }
  return res.status(200).json({ marked: marked.map(m => m.name), record: updated })
}

async function handleRemoveDuplicate(req, res, session) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { usageId, reason } = req.body || {}
  if (!usageId) throw badRequest('No usage case chosen')
  const record = await getUsageRecord(usageId)
  if (!record) return res.status(404).json({ error: 'That usage case could not be found' })
  const admin = STAFF.some(s => s.email === session.email && s.isAdmin)
  if (!admin && record.createdByEmail !== session.email) {
    return res.status(403).json({ error: 'Only an admin, or whoever scanned it, can remove a case' })
  }
  const removed = await removeUsageRecord(usageId, {
    by: session.name, byEmail: session.email, at: new Date().toISOString(),
    reason: String(reason || 'duplicate').slice(0, 200)
  })
  // Its files go too (Brent, 15 Dec 2026): only those the portal filed for it,
  // never one another case lists. Dropbox keeps them in its deleted files.
  let filesDeleted = []
  let filesError = ''
  if (removed && dropboxConfigured()) {
    try {
      const others = await getUsageRecordsBulk(600)
      for (const path of filesToDelete(record, others)) {
        await deletePath(path)
        filesDeleted.push(path.split('/').pop())
      }
    } catch (err) {
      console.error('Removed duplicate files not deleted:', err.message)
      filesError = 'The case was removed, but its files could not all be deleted from Dropbox.'
    }
  }
  return res.status(200).json({ removed: Boolean(removed), filesDeleted, ...(filesError ? { filesError } : {}) })
}

// ─── Incident reports (api/_incidents.js) ──────────────────

async function handleIncidents(req, res, session) {
  const op = String(req.query.op || 'list')
  try {
    if (op === 'list') return res.status(200).json({ incidents: await listIncidents() })
    if (op === 'get') {
      const incident = await getIncident(String(req.query.id || ''))
      if (!incident) return res.status(404).json({ error: 'That report was not found' })
      return res.status(200).json({ incident, mayEdit: mayEdit(incident, session) })
    }
    if (op === 'case') {
      // The usage of the case chosen on step one: what was implanted.
      const record = await getUsageRecord(String(req.query.id || ''))
      if (!record) return res.status(404).json({ error: 'That case was not found' })
      return res.status(200).json({
        case: caseSummary(record),
        items: (record.items || []).filter(i => !i.excluded).map(i => ({
          description: i.description || i.productName, referenceCode: i.referenceCode, size: i.size, lotNumber: i.lotNumber,
          quantity: i.quantity, distributorKey: i.distributorKey, distributor: i.distributor
        })),
        scanFiled: Boolean(record.dropboxPath && (record.filesSaved || []).includes(`${record.folderName}_Usage_Scan.pdf`))
      })
    }
    if (req.method !== 'POST') throw badRequest('POST required')
    if (op === 'save') return res.status(200).json({ incident: await saveIncident(req.body || {}, session) })
    if (op === 'send') {
      return res.status(200).json({ incident: await sendIncident(String(req.body?.id || ''), session, { again: req.body?.again === true }) })
    }
    throw badRequest('Unknown incident action')
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, sent: err.sent })
    throw err
  }
}
