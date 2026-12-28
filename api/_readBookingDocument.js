import { askClaude } from './_anthropic.js'
import { stripIdentifiers, normaliseSurgeon, surnameFromField } from '../src/clinicalPlan/parse.js'
import { systemsInKit, resolveKit, kitNamesOnly, onlyAboutNavigation } from '../src/clinicalPlan/systems.js'
import { withoutPreOpNoise } from '../src/clinicalPlan/preOpNoise.js'
import { sniffMediaType } from './_gmail.js'
import { brainlabFromKit } from '../src/clinicalPlan/attendance.js'

// ─── Reading a booking out of whatever arrived ───────────────────────────────
// Bookings turn up as a pasted theatre-list table, a PDF from the spine service,
// a photograph of a printed list, a few labelled lines typed by hand, or a
// sentence in the middle of an email. Writing a parser per format is a losing
// race: the next one is always a shape nobody anticipated.
//
// So anything that is not the one high-volume machine-readable format goes to
// the model instead. This is the same pipeline the usage scanner already uses —
// Anthropic SDK, PDFs and images as document/image blocks, structured JSON back
// — pointed at bookings rather than implant stickers.
//
// The deterministic RHH parser stays. It handles the weekly table exactly and
// for nothing, and there is no sense paying a model to read a well-formed table.
// See src/clinicalPlan/parseTheatreList.js.
//
// ── Patient identifiers ──
//
// Theatre lists carry given names and dates of birth. The app holds surnames and
// nothing else, so the prompt does not ask for them AND the code strips them on
// the way out. Belt and braces deliberately: a model told not to return
// something will usually comply, and "usually" is not a basis for handling
// health information.

const MODEL = process.env.BOOKING_VISION_MODEL || 'claude-opus-5'
// The types the model accepts. Matched against the sniffed type rather than the
// one the email declared — see sniffMediaType in api/_gmail.js.
export const ACCEPTED_MEDIA = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'
]

const PROMPT = `You are reading a surgical booking sent to a spinal implant distributor in Hobart, Tasmania. It may be a theatre list, a single booking, a scanned or photographed page, or a few lines in an email.

Extract every distinct surgical case you can find.

For each case return:
  surname     the patient's SURNAME ONLY, in normal case
  surgeon     the surgeon's surname as written
  date        the date of surgery as YYYY-MM-DD
  procedure   what is being done, e.g. "L5/S1 PLIF", "C4/5, C5/6 ACDF"
  kit         the implant system or systems named, and nothing else — never a
              patient's name, a UR number, an operation or a request; anything
              else said about the kit goes in note
  hospital    RHH for Royal Hobart, CLV for Calvary Lenah Valley, else ""
  theatre     theatre number if stated, else ""
  note        anything else that matters: a second surgeon, urgency, a request
  cancelled   true if the email says this case is CANCELLED, called off,
              postponed without a new date, not proceeding, or taken off the
              list; otherwise false. A cancelled case is still returned, with
              the date it was booked for, so it can be found and taken off.
              If the email moves the case to a new date, it is not cancelled —
              return the new date.

Ignore the pre-operative workup entirely, and the hospital's own arrangements:
admission ("admission day of surgery"), positioning, microscope, MBS item codes. ECG, blood tests, fasting, consent,
anaesthetic review and clinic letters say nothing about the implants and are not
wanted in any field — least of all the note, where they crowd out the one line
somebody needed to read.

Things the surgeons write that mean something specific:
  · "Implanet" on a pedicle screw case means Diplomat. Return "Diplomat".
  · "Tasmin" is an obsolete PLIF cage nobody uses; it means Global BMD PLIF. Return "Global BMD PLIF".
  · "BLabs", "Brainlab", "Spinal Brainlab", AIRO or navigation are not kit and
    not wanted in any field, the note included — leave them out. Keep any "no
    F2F required" in kit, which means nobody from the distributor is needed in
    theatre. Varioguide is the one exception: keep it in kit.
  · A loan bank of implants only ("loan implants", "implant bank", "loan bank
    of cages") is written after its system in kit as "(loan implants)" —
    "Global BMD PLIF (loan implants)".
  · "Catenary" is the E4 Catenary ALIF cage. Keep it in kit as written.
  · "E4 cages" on a PLIF means the E4 Global BMD PLIF cage. Return that in full.
    On any other procedure, "E4" alone is ambiguous — return it as written and
    let a person decide.

NEVER return a patient's given name, initials, date of birth, UR number, MRN or
any other identifier. If the document shows "SMITH John 12/3/1958", return only
"Smith". A surname can be more than one word — "VAN DER BERG Johanna" is
"Van der Berg", "LLOYD JONES Mary" is "Lloyd Jones" — and must be returned whole. This is a firm rule: the surname is the only patient detail permitted.

Do not guess. If a field is not stated, return "" for it. If you cannot tell
whether something is a case at all, leave it out — a person reviews everything
you return, and a plausible invention is far more damaging than an omission.

Dates: the year may be implied. These are Australian dates, so 9/10/26 is the
9th of October 2026, not the 10th of September.

Return ONLY JSON, no prose, of this shape:
{"cases":[{"surname":"","surgeon":"","date":"","procedure":"","kit":"","hospital":"","theatre":"","note":"","cancelled":false}]}`

/** Anything that is not a surname, removed on the way out regardless of the prompt. */
function cleanCase(raw) {
  // The whole surname, however many words — see surnameFromField. The first
  // word only, as this used to take, turned Van der Berg into "Van".
  const surname = surnameFromField(String(raw?.surname || ''))
  // Aliases applied here as well as asked for in the prompt. A model told to
  // substitute a name usually does; "usually" is not a basis for which tray
  // arrives in a theatre.
  // "BLabs no F2F required" → kit BRAINLAB and No F2F, the same reading as the
  // RHH list parser. See brainlabFromKit.
  const brainlab = brainlabFromKit(stripIdentifiers(String(raw?.kit || '')))
  // Only system names are the kit (Brent, 18 Dec 2026); the rest is a note.
  const named = kitNamesOnly(brainlab.kit)
  const kit = resolveKit(named.kit, String(raw?.procedure || ''))

  return {
    // Through the same cleaner the calendar uses, rather than a private
    // version of it. This one lower-cased everything after the first letter,
    // so "La Pietra" came out of an email as "La pietra" — a third spelling,
    // beside the title's and the description's, for one person.
    patient: surname,
    surgeon: normaliseSurgeon(raw?.surgeon) || stripIdentifiers(String(raw?.surgeon || '')).trim(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.date || '')) ? raw.date : null,
    procedure: stripIdentifiers(String(raw?.procedure || '')),
    kit,
    systems: systemsInKit(kit),
    hospital: /rhh|royal/i.test(String(raw?.hospital || '')) ? 'RHH'
      : /clv|calvary|lenah/i.test(String(raw?.hospital || '')) ? 'CLV' : '',
    theatre: String(raw?.theatre || '').replace(/\D/g, '') || null,
    // The pre-operative workup, out of the note as well as out of the prompt.
    // Asking the model not to return it is not the same as not showing it, and
    // the note is exactly where it ends up when the model is being helpful.
    note: [withoutPreOpNoise(
      stripIdentifiers(String(raw?.note || '')).split(/\n|;\s*|(?<=\.)\s+(?=[A-Z])/)
        // Brainlab is not written on a booking (Brent, 18 Dec 2026).
        .filter(line => !onlyAboutNavigation(line))
    ).join(' ').trim(), named.note ? `Kit as written: ${named.note}` : '',
    brainlab.attendance ? 'No F2F required' : ''].filter(Boolean).join('\n'),
    ...(brainlab.attendance ? { attendance: brainlab.attendance } : {}),
    // The email calls the case off (Brent, 9 Nov 2026: "pt Nichols on 17/11/26
    // has been cancelled but the portal can't see it").
    ...(raw?.cancelled === true || /^(true|yes)$/i.test(String(raw?.cancelled || '')) ? { cancelled: true } : {})
  }
}

/**
 * Candidate bookings from an email and its attachments.
 *
 * @param {{text?: string, subject?: string, attachments?: Array<{mediaType, data}>}} email
 *        `data` is base64. PDFs and images both go to the model as-is.
 * @returns {Promise<Array>} candidates, each `confident` only when the three
 *          things a booking cannot do without are present.
 */
export async function readBookingDocument(email = {}) {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('Reading booking attachments needs ANTHROPIC_API_KEY')
  }

  // Typed from the bytes here as well as at the door. Anthropic rejects a
  // media type that disagrees with the data and fails the whole request, so the
  // one place that has to be right is the one that builds it — whoever assembled
  // the email, and whatever the sender's mail client claimed.
  const attachments = (email.attachments || [])
    .map(a => {
      const data = String(a.data || '').replace(/\s+/g, '')
      return { ...a, data, mediaType: sniffMediaType(data, a.mediaType) }
    })
    .filter(a => a.data && ACCEPTED_MEDIA.includes(a.mediaType))
    // Signature logos. Every RHH email carries one, and sending it to be read
    // as a booking costs time and reads nothing. A real form or photographed
    // list is far larger than 20KB; a PDF is always kept.
    .filter(a => a.mediaType === 'application/pdf' || a.data.length * 0.75 > 20_000)

  const content = attachments.map(a => (a.mediaType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data } }
    : { type: 'image', source: { type: 'base64', media_type: a.mediaType, data: a.data } }))

  const written = [email.subject, email.text].filter(Boolean).join('\n\n').trim()
  if (written) content.push({ type: 'text', text: `The email itself:\n\n${written}` })
  if (!content.length) return []

  content.push({ type: 'text', text: PROMPT })

  const reply = await askClaude({
    feature: 'booking-email',
    whenUnavailable: 'The attachment could not be read automatically — open it '
      + 'and enter the booking by hand.',
    request: {
      model: MODEL,
      max_tokens: 4000,
      thinking: { type: 'adaptive' },
      messages: [{ role: 'user', content }]
    }
  })

  const text = reply.content.filter(b => b.type === 'text').map(b => b.text).join('')
  const json = /\{[\s\S]*\}/.exec(text)
  if (!json) return []

  let parsed
  try {
    parsed = JSON.parse(json[0])
  } catch {
    // A reply that is not JSON is a reply that cannot be trusted to be complete,
    // and half a theatre list is worse than none.
    return []
  }

  return (parsed.cases || []).map(cleanCase).map(booking => ({
    ...booking,
    source: 'document',
    // Everything comes back for a person to look at. `confident` only says
    // whether it is worth pre-filling — nothing is ever accepted unseen.
    confident: Boolean(booking.patient && booking.surgeon && booking.date)
  })).filter(b => b.patient || b.surgeon)
}
