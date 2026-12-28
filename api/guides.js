import { createHash } from 'node:crypto'
import { loadPriceBook, refreshPriceBook, searchPriceBook, allLists, PRICE_FOLDER, confirmNotes, uploadPriceList, undoPriceUpload, canUndo } from './_priceStore.js'
import { readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { requireSession } from './_auth.js'
import {
  getPreferences, editCard, preferenceHistory, restoreVersion, canEditPreferences
} from './_preferences.js'
import { firstNameFor, STAFF } from '../src/staffConfig.js'
import {
  listKits, kitHistory, prepareMove, confirmMove, prepareTraysMove, confirmTraysMove, prepareOtherMove, confirmOtherMove, returnKit, loanSetGoneBack, checkKit, getKitOrder, saveKitOrder, logKitEvent,
  getCouriers, saveCouriers, logCourierCall, resetAllLocations, renameSystem, reassignCase,
  saveKitDef, removeKitDef, getKitSettings, saveKitSettings, getTrayList, saveTrayList, isTrayPhotoPath, editTrayList
} from './_kits.js'
import { policyCatalogue, openable, uploadPath as policyUploadPath } from './_policies.js'
import { temporaryLink, dropboxConnectUrl, finishDropboxConnect, dropboxStatus, uploadFile, thumbnail, uploadSessionStart, uploadSessionAppend, uploadSessionFinish } from './_dropbox.js'
import { gallery, photoById } from './_eventPhotos.js'
import { randomUUID } from 'node:crypto'
import { redis } from './_redis.js'
import { clientIp, ipBlockedFor, ipFailure, blockedAnswer, tooFast, slowDown } from './_guard.js'
import { labelStore } from './_labels.js'
import { handleLedger } from './_ledgerRoute.js'
import { handleBilling } from './_billingRoute.js'
import { stockStore } from './_stock.js'
import { mayUseDraft } from '../src/draftAccess.js'
import { codesForSystem, codeCounts } from './_resourcePrices.js'
import { resourceCatalogue, getPicks, setPick, resourcesBySystem, filesFor, openablePath, uploadPathFor, applyResourceAdditions } from './_resources.js'
import { sendBookingNotice, escapeHtml } from './_email.js'
import { repairEmail } from './_kitRepairs.js'
import { getNoticeSettings } from './_bookingNotices.js'
import { listKitDocs, docCounts, keepKitDoc, removeKitDoc, setKitDocKind, kitDocLink, DOC_KINDS,
  dropboxCatalogue, suggestFor, searchCatalogue, linkKitDoc, proposeAgreements } from './_kitDocs.js'

// ─── Theatre guides ──────────────────────────────────────────────────────────
// Eleven field references for the systems the team carries, plus Surgeon
// Preferences. Each is one self-contained HTML page — images, fonts, styles and
// scripts all embedded, and not a single request to anywhere else. That is what
// lets them work on a hospital network that blocks most of the internet.
//
// They are served from here rather than from public/ because public/ is a CDN
// with no notion of who is asking. Surgeon Preferences names individual
// surgeons and records how each of them likes theatre set up; the people who
// wrote these were explicit that it must not be publicly reachable, and Brent's
// decision was that none of them should be.
//
// The cost of that decision is real and worth writing down: these no longer
// come off the CDN, cannot be installed to a phone's home screen, and will not
// open in an airplane-mode dead spot. If a guide is ever wanted at the scrub
// sink without a login, this is the file that has to change.

/**
 * The guides, by the slug used in the URL.
 *
 * `maker` is who manufactures the system; `distributor` is who we order it
 * from, and they are rarely the same company. Shoreline and Mariner are
 * SeaSpine, bought through Device Technologies. Firebird and LONESTAR are
 * Orthofix, bought through KT Medical. Dakota and REFORM are Precision Spine,
 * bought through E4 Surgical.
 *
 * The team thinks in distributors — it is who gets rung when a tray is short
 * and who the usage sheet is emailed to — so that is what the list is grouped
 * by. The keys are the ones _distributors.js already routes usage by, rather
 * than a second set of names that could drift away from it.
 *
 * Listed rather than discovered from the directory. A typo in a folder name
 * should show up as a missing guide here, not as a page nobody can find, and an
 * unreviewed folder appearing on disk should not become a route.
 *
 * `restricted` marks the one that names surgeons. Everything is behind the
 * login, so today it changes nothing but the wording on screen — it is here so
 * that if the others are ever opened up, this one is not opened up with them by
 * accident.
 */
export const GUIDES = [
  { slug: 'truprofile', distributor: 'device', name: 'Shoreline TruProfile ACS', maker: 'SeaSpine', group: 'Spine', file: 'truprofile/index.html', revision: 'D0000975C' },
  { slug: 'dakota', distributor: 'e4', name: 'Dakota ACDF', maker: 'Precision Spine', group: 'Spine', file: 'dakota/index.html', revision: 'LBL-STG-047 Rev C' },
  { slug: 'lonestar', distributor: 'kt', name: 'LONESTAR CSA', maker: 'Orthofix', group: 'Spine', file: 'lonestar/index.html', revision: 'OP-83-9901-US Rev AA' },
  { slug: 'athlet-ascot', distributor: 'signus', name: 'ATHLET + ASCOT', maker: 'SIGNUS', group: 'Spine', file: 'athlet-ascot/index.html' },
  { slug: 'reform-poct', distributor: 'e4', name: 'REFORM POCT', maker: 'Precision Spine', group: 'Spine', file: 'reform-poct/index.html', revision: 'LBL-STG-033 Rev A' },
  { slug: 'diplomat', distributor: 'signus', name: 'DIPLOMAT', maker: 'SIGNUS', group: 'Spine', file: 'diplomat/index.html', revision: 'Rev. 2015-08' },
  { slug: 'mariner', distributor: 'device', name: 'MARINER MIS', maker: 'SeaSpine', group: 'Spine', file: 'mariner/index.html', revision: 'RA-15122022-GT' },
  { slug: 'firebird-forza', distributor: 'kt', name: 'Firebird NXG + Forza XP', maker: 'Orthofix', group: 'Spine', file: 'firebird-forza/index.html', revision: 'NX-1706 · FX-1704' },
  { slug: 'global-plif', distributor: 'e4', name: 'Global PLIF GW', maker: 'Global Biomedica', group: 'Spine', file: 'global-plif/index.html', revision: 'Rev. 2020-05-12 v1.1' },
  // New from Aimee, 12 October. Nuvasive, so it routes under the globus key —
  // _distributors.js calls that one "Nuvasive/Globus".
  //
  // No revision: the document does not state one, and the rule here is that a
  // blank is shown rather than a number invented, since this line is how
  // anybody tells whether a guide still matches the manufacturer's current
  // document. Its own title is "XCore Corpectomy Guide" while the team says
  // "XCore", so corpectomy is in the keywords instead — that is what somebody
  // will type when they are looking for it.
  {
    slug: 'xcore-vbr',
    distributor: 'globus',
    name: 'XCore VBR',
    maker: 'NuVasive',
    group: 'Spine',
    file: 'xcore-vbr/index.html',
    keywords: 'Corpectomy · vertebral body replacement · expandable'
  },
  // Citadel anterior lumbar plate (Brent, 30 Nov 2026: "used for Anterior
  // Lumbar plating particularly in the setting of Corpectomy … in conjunction
  // with the X-Core System"). Built from Globus's technique guide; Globus /
  // NuVasive supply it, so it sits under the globus key beside XCore.
  {
    slug: 'citadel',
    distributor: 'globus',
    name: 'CITADEL Anterior Lumbar Plate',
    maker: 'Globus Medical',
    group: 'Spine',
    file: 'citadel/index.html',
    revision: 'GMTGD160U 07.13 Rev A',
    keywords: 'ALP · anterior lumbar plate · corpectomy · X-Core 2 · XCore · ALIF · sacral plate · DTS guide · fixed angle · variable angle · set screw'
  },
  // The Mariner Outrigger (Brent, 20 Nov 2026). First filed under TechnoMed
  // on its own; then "needs to be with the other SeaSpine trays … not by
  // itself" — so it sits under Device with the Mariner guides.
  {
    slug: 'mariner-outrigger',
    distributor: 'device',
    name: 'MARINER Outrigger',
    maker: 'SeaSpine',
    group: 'Spine',
    file: 'mariner-outrigger/index.html',
    keywords: 'Revision · extension · connectors to an existing construct · DNO tray · L-connectors · axial · Z-rod · T-25 · T-30 · torque'
  },
  // The Fathom pedicle-based retractor (Brent, 21 Nov 2026: "needs to be
  // loaded into the portal under Seaspine with Mariner and Shoreline and
  // Mariner Outrigger"). From Brent's own step-by-step guide.
  {
    slug: 'fathom',
    distributor: 'device',
    name: 'FATHOM Retractor',
    maker: 'SeaSpine',
    group: 'Spine',
    file: 'fathom/index.html',
    keywords: 'Pedicle-based retractor · MIS · C/C blades · medial blade · medial extension arm · base rack · blade sizing · Mariner'
  },
  { slug: 'brainlab', name: 'Brainlab Navigation', maker: 'Brainlab', group: 'Navigation', file: 'brainlab/index.html' },
  { slug: 'clavicle-2.7', name: 'VA LCP Clavicle Plate 2.7', maker: 'DePuy Synthes', group: 'Orthopaedics', file: 'clavicle-2.7/index.html', revision: 'SE_825567 AF · 2025/07' },
  // Two plates in one guide — the lateral VA-LCP and the medial LCP — which
  // is why it carries two source revisions. `keywords` is not shown on the
  // card; it is there so the search finds the guide by what is inside it
  // rather than only by its name. See the search in TheatreGuides.jsx.
  {
    slug: 'prox-tib-3.5',
    name: 'Proximal Tibia Plates 3.5',
    maker: 'DePuy Synthes',
    group: 'Orthopaedics',
    file: 'prox-tib-3.5/index.html',
    revision: 'SE_858604 AA (lateral) · J5954-A (medial)',
    keywords: 'Lateral VA-LCP and medial LCP plates in one app. '
      + 'Plate selector · Technique · Screw/drill/torque · Trays · RHH small frag'
  },
  {
    slug: 'surgeon-preferences',
    name: 'Surgeon Preferences',
    maker: 'TechnoMed',
    group: 'Restricted',
    file: 'restricted/surgeon-preferences/index.html',
    restricted: true
  }
]

// Named in the hub but not yet built. Shown so the team can see what is coming
// rather than wondering whether a guide is missing or was never made.
//
// ATHLET + ASCOT and Brainlab carry no revision because their own guides do not
// state one — shown as blank rather than invented, since this line is how anyone
// tells whether a guide still matches the manufacturer's current document.
export const COMING = [
  { name: 'CYLOX ST', maker: 'SIGNUS', group: 'Spine', distributor: 'signus' }
]

import {
  mayUseEvents, mayOrganise, listEvents, getEvent, saveEvent, deleteEvent, addGuests, updateGuest,
  sendToGuests, saveInvite, guestView, guestReply, guestStop, guestInviteLink, guestCalendar,
  listContacts, saveContact, removeContact, importContacts, applyPhoneMobiles, venueCsv, hospitalityCsv
} from './_events.js'
import { clicksendConfigured } from './_clicksend.js'
import { summarise } from '../src/events/model.js'

const ROOT = join(process.cwd(), 'theatre-guides')

const bodyOf = req => (typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body) } catch { return {} } })() : (req.body || {}))
const sendError = (res, err) => res.status(err.status || 500).json({ error: err.status ? err.message : `Could not do that: ${err.message}` })

// A guest link is the whole of the access, so a run of links that do not
// exist from one address counts against it like a wrong PIN (api/_guard.js).
async function handleRsvp(req, res) {
  const ip = clientIp(req)
  if (tooFast(ip)) return slowDown(res)
  const blocked = await ipBlockedFor(ip)
  if (blocked) return blockedAnswer(res, blocked)
  const status = res.status.bind(res)
  res.status = code => {
    if (code === 404) ipFailure(ip, 'guest link').catch(() => {})
    return status(code)
  }
  return rsvpRoute(req, res)
}

async function rsvpRoute(req, res) {
  const what = String(req.query.rsvp)
  const token = String(req.query.t || '')
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (what === 'view' && req.method === 'GET') {
      const view = await guestView(token)
      return view ? res.status(200).json(view) : res.status(404).json({ error: 'This invitation link is not valid any more.' })
    }
    if (what === 'reply' && req.method === 'POST') {
      const view = await guestReply(token, bodyOf(req))
      return view ? res.status(200).json(view) : res.status(404).json({ error: 'This invitation link is not valid any more.' })
    }
    if (what === 'stop' && req.method === 'POST') {
      const done = await guestStop(token)
      return done ? res.status(200).json(done) : res.status(404).json({ error: 'This invitation link is not valid any more.' })
    }
    if (what === 'invite' && req.method === 'GET') {
      const url = await guestInviteLink(token)
      if (!url) return res.status(404).end()
      res.setHeader('Location', url)
      return res.status(302).end()
    }
    if (what === 'ics' && req.method === 'GET') {
      const ics = await guestCalendar(token)
      if (!ics) return res.status(404).end()
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
      return res.status(200).send(ics)
    }
    return res.status(404).json({ error: 'Not found' })
  } catch (err) { return sendError(res, err) }
}

async function handleEvents(req, res, session) {
  const what = String(req.query.events)
  const body = req.method === 'POST' ? bodyOf(req) : {}
  const id = String(req.query.id || body.id || '')
  try {
    if (!(await mayUseEvents(session))) return res.status(404).json({ error: 'Not found' })
    if (what === 'access') return res.status(200).json({ ok: true })
    if (what === 'list') return res.status(200).json({ events: await listEvents(session), smsReady: clicksendConfigured(), gallery: gallery() })
    if (what === 'photo') {
      // Only the hand-picked photos (api/_eventPhotos.js), as Dropbox thumbnails.
      const photo = photoById(req.query.id)
      if (!photo) return res.status(404).json({ error: 'Not found' })
      const big = req.query.size === 'large'
      const jpeg = await thumbnail(photo.path, { size: big ? 'w2048h1536' : 'w1024h768' })
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Cache-Control', 'private, no-cache')
      return res.status(200).send(jpeg)
    }
    if (what === 'get') {
      const event = await getEvent(id)
      if (!event || event.deleted || !mayOrganise(session, event)) return res.status(404).json({ error: 'That event is gone' })
      return res.status(200).json({ event, summary: summarise(event), smsReady: clicksendConfigured() })
    }
    if (what === 'venue.csv' || what === 'record.csv') {
      const event = await getEvent(id)
      if (!event || !mayOrganise(session, event)) return res.status(404).end()
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      return res.status(200).send(what === 'venue.csv' ? venueCsv(event) : hospitalityCsv(event))
    }
    if (what === 'invite-link') {
      const event = await getEvent(id)
      if (!event?.invite?.path || !mayOrganise(session, event)) return res.status(404).json({ error: 'No invite uploaded' })
      return res.status(200).json({ url: (await temporaryLink(event.invite.path)).url, kind: event.invite.kind })
    }
    if (what === 'contacts') return res.status(200).json({ contacts: await listContacts() })
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
    if (what === 'save') return res.status(200).json({ event: await saveEvent(body, session) })
    if (what === 'delete') return res.status(200).json(await deleteEvent(id, session))
    if (what === 'guests-add') {
      const out = await addGuests(id, body, session)
      return res.status(200).json({ added: out.added, event: out.event })
    }
    if (what === 'guest') return res.status(200).json({ event: await updateGuest(id, String(body.token || ''), body.change || {}, session) })
    if (what === 'send') {
      const via = (Array.isArray(body.via) ? body.via : ['email']).filter(v => v === 'email' || v === 'sms')
      return res.status(200).json(await sendToGuests(id, { via, who: body.who || 'unsent', reminder: Boolean(body.reminder) }, session))
    }
    if (what === 'invite') return res.status(200).json({ event: await saveInvite(id, body, session) })
    if (what === 'contact-save') return res.status(200).json({ contact: await saveContact(body.contact || {}, session) })
    if (what === 'contact-remove') return res.status(200).json(await removeContact(String(body.contactId || '')))
    if (what === 'contacts-import') return res.status(200).json(await importContacts(body.contacts, String(body.source || 'import').slice(0, 30)))
    if (what === 'contacts-phone') return res.status(200).json(await applyPhoneMobiles(body.updates))
    return res.status(404).json({ error: 'Not found' })
  } catch (err) { return sendError(res, err) }
}

// A Resources upload piece: 2 MB of file, 2.7 MB as base64, under Vercel's 4.5 MB.
const PART_MAX = 2 * 1024 * 1024

/** An uploaded reference file, chosen for its slot so it shows at once however the portal would rank it. */
async function settleUpload({ system, slot, distributor, saved }) {
  const catalogue = await resourceCatalogue({ fresh: true, distributor })
  if (openablePath(saved, catalogue)) await setPick(system, slot, saved, catalogue)
  return { ok: true, path: saved }
}

export default async function handler(req, res) {
  // Dropbox sends the browser back here with no session header of ours, so
  // this one is answered before the session check — and trusts nothing but a
  // `state` this portal issued to an admin in the last ten minutes.
  if (req.query.dropbox === 'callback') return handleDropboxCallback(req, res)
  // A guest's own invitation link (Events, 25 Nov 2026): no session — the
  // unguessable token in the link is the whole of the access.
  if (req.query.rsvp) return handleRsvp(req, res)

  const session = await requireSession(req, res)
  if (!session) return
  if (req.query.dropbox) return handleDropbox(req, res, session)
  // Events, contacts and RSVPs, for organisers.
  if (req.query.events) return handleEvents(req, res, session)

  // The editable surgeon preference cards (Task 18), here rather than in a
  // function of their own: the plan allows twelve and the app is at twelve.
  if (req.query.prefs) return handlePreferences(req, res, session)
  // The kit room, here for the same reason.
  if (req.query.kits) return handleKits(req, res, session)
  // Resources: each system's ARTG, surgical technique, rebate codes and tray list.
  if (req.query.resources) return handleResources(req, res, session)
  // Policies and procedures (Brent, 1 Dec 2026): api/_policies.js.
  if (req.query.policies) return handlePolicies(req, res, session)
  // The distributor price lists the portal keeps (api/_priceStore.js). Admins only.
  if (req.query.prices) return handlePrices(req, res, session)
  // Label Studio: implant product labels, made and printed here (api/_labels.js). Admins only.
  if (req.query.labels) return handleLabels(req, res, session)
  // Case tracker: Toni's booking spreadsheet, live (api/_ledgerRoute.js). Draft users only.
  if (req.query.ledger) return handleLedger(req, res, session)
  // Case billing, every usage line priced from the price lists (api/_billingRoute.js). Brent only.
  if (req.query.billing) return handleBilling(req, res, session)
  // Kit → Stock on hand (api/_stock.js). A draft until 14 Dec 2026: 404 for anyone else.
  if (req.query.stock) return handleStock(req, res, session)

  const slug = String(req.query.guide || '').trim()

  // No slug: the list, so the app can draw its own index rather than shipping
  // the hub page and navigating between folders inside an iframe.
  if (!slug) {
    // Not cached.
    //
    // It was five minutes, which is nothing on a page somebody opens twice a
    // week and everything on the afternoon a guide is added: the guide is
    // deployed, the card does not appear, and the app looks broken to the one
    // person who knows it should be there. That happened with the proximal
    // tibia guide and would have happened with every guide after it.
    //
    // There is nothing to buy back. It is a list of eleven names — under two
    // kilobytes — fetched once when the screen opens. The megabyte is the
    // guide itself, which is revalidated below rather than held for an hour.
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({
      guides: GUIDES.map(({ file, ...rest }) => rest),
      coming: COMING
    })
  }

  // Matched against the list, never joined from the request. A slug is a key
  // here, not a path — which is what stops `../../` from being one.
  const guide = GUIDES.find(g => g.slug === slug)
  if (!guide) return res.status(404).json({ error: 'No such guide' })

  try {
    const path = normalize(join(ROOT, guide.file))
    if (!path.startsWith(ROOT)) return res.status(400).json({ error: 'Bad path' })
    const html = await readFile(path, 'utf8')

    // ── Cached, but checked ──
    //
    // This was `max-age=3600` on the reasoning that "a slug's content never
    // changes". That was true for about a fortnight. Aimee rebuilt eight of
    // these in October — same slug, new file — and anybody who had opened one
    // in the previous hour kept the old one, with nothing on screen to say so.
    // Reported as "are you sure they updated?", which is the right question
    // to ask of a guide that still says what it said yesterday.
    //
    // An ETag keeps what the hour was buying and drops what it cost. The
    // browser still holds the megabyte; it just asks first, and the asking is
    // a 304 with no body. A rebuilt guide arrives on the next open rather
    // than within the hour.
    const etag = `"${createHash('sha1').update(html).digest('base64url')}"`
    res.setHeader('ETag', etag)
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate')

    if (req.headers['if-none-match'] === etag) return res.status(304).end()

    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.status(200).send(html)
  } catch {
    return res.status(404).json({ error: 'That guide could not be read' })
  }
}


async function handlePreferences(req, res, session) {
  res.setHeader('Cache-Control', 'no-store')
  const by = firstNameFor(session.email) || session.name || session.email
  const canEdit = canEditPreferences(session.email)
  try {
    if (req.method === 'GET') {
      if (req.query.prefs === 'history') {
        return res.status(200).json({ history: await preferenceHistory() })
      }
      return res.status(200).json({ ...(await getPreferences()), canEdit })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    if (!canEdit) return res.status(403).json({ error: 'Only the clinical team can change preference cards' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const saved = body.restore !== undefined
      ? await restoreVersion(body.restore, by)
      : await editCard({
        baseVersion: body.baseVersion, surgeonId: body.surgeonId,
        index: body.index === null || body.index === undefined ? null : Number(body.index),
        card: body.card === null ? null : body.card
      }, by)
    return res.status(200).json({ ...saved, canEdit })
  } catch (err) {
    if (err.code === 'stale') return res.status(409).json({ error: err.message, code: 'stale' })
    return res.status(400).json({ error: err.message })
  }
}


// ─── Kit room ────────────────────────────────────────────────────────────────
// See api/_kits.js. Anyone signed in can see kits and move them — the team
// moving kits is the whole point. Editing the list of kits and their trays is
// for admins and the clinical team; switching hospital emails on is admin only.

function hobartToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date())
}

// ─── Policies and procedures (Brent, 1 Dec 2026) — see api/_policies.js ─────
async function handlePolicies(req, res, session) {
  const what = String(req.query.policies)
  const isAdmin = Boolean(STAFF.find(x => x.email === session?.email)?.isAdmin)
  try {
    if (what === 'list' && req.method === 'GET') {
      const cat = await policyCatalogue({ fresh: req.query.fresh === '1' })
      return res.status(200).json({ ...cat, canUpload: isAdmin })
    }
    if (what === 'open' && req.method === 'GET') {
      const path = String(req.query.path || '')
      const { sections } = await policyCatalogue()
      if (!openable(path, sections)) return res.status(404).json({ error: 'That document is not in Policies and procedures' })
      return res.status(200).json({ ...(await temporaryLink(path)), path })
    }
    if ((what === 'upload' || what === 'upload-part') && req.method === 'POST') {
      // Admins add documents (Brent: "Admins only"); everyone else reads.
      if (!isAdmin) return res.status(403).json({ error: 'Only an admin can add a document' })
      const body = req.body || {}
      const piece = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : null
      if (!piece || piece.length > (what === 'upload' ? 3 * 1024 * 1024 : PART_MAX)) return res.status(400).json({ error: 'Upload the file again' })
      if (what === 'upload-part' && !body.last) {
        const offset = Number(body.offset) || 0
        const sess = String(body.session || '')
        if (sess && !/^[A-Za-z0-9_\-:.]{6,200}$/.test(sess)) return res.status(400).json({ error: 'Upload the file again' })
        if (!sess) return res.status(200).json({ session: await uploadSessionStart(piece), offset: piece.length })
        await uploadSessionAppend(sess, offset, piece)
        return res.status(200).json({ session: sess, offset: offset + piece.length })
      }
      const path = policyUploadPath({ section: body.section, filename: body.filename })
      const sess = String(body.session || '')
      if (sess && !/^[A-Za-z0-9_\-:.]{6,200}$/.test(sess)) return res.status(400).json({ error: 'Upload the file again' })
      const up = sess
        ? await uploadSessionFinish(sess, Number(body.offset) || 0, piece, path, { keep: true })
        : await uploadFile(path, piece, { keep: true })
      const cat = await policyCatalogue({ fresh: true })
      return res.status(200).json({ ...cat, saved: up?.path_display || path, canUpload: true })
    }
    return res.status(400).json({ error: 'Unknown policies action' })
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'Could not load the policies' })
  }
}

// ─── Resources (Brent, 12 Nov 2026) — see api/_resources.js ─────────────────
async function handleResources(req, res, session) {
  const what = String(req.query.resources)
  try {
    if (what === 'list' && req.method === 'GET') {
      const fresh = req.query.fresh === '1'
      // Certificates sent by Brent, filed and chosen once (23 Nov 2026).
      await applyResourceAdditions().catch(() => [])
      const [catalogue, picks, kits] = await Promise.all([resourceCatalogue({ fresh }), getPicks(), listKits().catch(() => [])])
      const lists = kits.length ? await redis('mget', ...kits.map(k => `kits:list:${k.id}`)).catch(() => []) : []
      const withTrays = kits.map((k, i) => {
        let n = 0
        try { n = (JSON.parse(lists?.[i] || 'null')?.trays || []).length } catch { n = 0 }
        return { id: k.id, name: k.name, system: k.system, trayCount: n }
      })
      const systems = resourcesBySystem({ catalogue, picks, kits: withTrays })
      // Rebate codes from Toni's price list, counted per system (21 Nov 2026).
      const counts = codeCounts(await loadPriceBook().catch(() => null), systems.map(x => x.system))
      return res.status(200).json({ systems: systems.map(x => ({ ...x, codes: counts[x.system] || 0 })), canEdit: Boolean(session?.email) })
    }
    if (what === 'codes' && req.method === 'GET') {
      // Codes and rebate codes for everyone; the price only for an admin.
      const staff = STAFF.find(x => x.email === session?.email)
      const withPrices = Boolean(staff?.isAdmin)
      const book = await loadPriceBook()
      if (!book) return res.status(404).json({ error: 'The price list has not been read into the portal yet' })
      return res.status(200).json({ ...codesForSystem(book, String(req.query.system || ''), { withPrices }), withPrices })
    }
    if (what === 'files' && req.method === 'GET') {
      // Fresh: someone choosing a file has often just put it in Dropbox.
      const distributor = String(req.query.distributor || '')
      const catalogue = await resourceCatalogue({ fresh: true, distributor })
      return res.status(200).json({ files: filesFor(catalogue, distributor, String(req.query.slot || '')) })
    }
    if (what === 'open' && req.method === 'GET') {
      const path = String(req.query.path || '')
      if (!openablePath(path, await resourceCatalogue())) return res.status(404).json({ error: 'That file is not in the reference folders' })
      return res.status(200).json({ ...(await temporaryLink(path)), path })
    }
    if (what === 'pick' && req.method === 'POST') {
      const { system, slot, path } = req.body || {}
      await setPick(String(system || ''), String(slot || ''), path ? String(path) : null, await resourceCatalogue())
      return res.status(200).json({ ok: true })
    }
    if (what === 'upload-part' && req.method === 'POST') {
      // A big file in pieces straight to Dropbox (Aimee, 30 Nov 2026: Blob hung).
      // The phone sends each piece with the offset it starts at; the last one
      // carries the system and slot, and the path is worked out here, never sent.
      const body = req.body || {}
      const piece = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : null
      const offset = Number(body.offset) || 0
      const session = String(body.session || '')
      if (!piece || piece.length > PART_MAX) return res.status(400).json({ error: 'Upload the file again' })
      if (session && !/^[A-Za-z0-9_\-:.]{6,200}$/.test(session)) return res.status(400).json({ error: 'Upload the file again' })
      if (!body.last) {
        if (!session) return res.status(200).json({ session: await uploadSessionStart(piece), offset: piece.length })
        await uploadSessionAppend(session, offset, piece)
        return res.status(200).json({ session, offset: offset + piece.length })
      }
      const system = String(body.system || '')
      const slot = String(body.slot || '')
      const { path, distributor } = uploadPathFor({ system, slot, filename: body.filename, catalogue: await resourceCatalogue() })
      const up = session
        ? await uploadSessionFinish(session, offset, piece, path, { keep: true })
        : await uploadFile(path, piece, { keep: true })
      return res.status(200).json(await settleUpload({ system, slot, distributor, saved: up?.path_display || path }))
    }
    if (what === 'upload' && req.method === 'POST') {
      // A file from the phone or computer, into the distributor's Dropbox
      // folder, chosen for the slot (Aimee, 17 Nov 2026).
      const body = req.body || {}
      const system = String(body.system || '')
      const slot = String(body.slot || '')
      const { path, distributor } = uploadPathFor({ system, slot, filename: body.filename, catalogue: await resourceCatalogue() })
      const viaBlob = /^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/kitdocs\//i.test(String(body.url || ''))
      let buffer
      if (typeof body.data === 'string' && body.data) buffer = Buffer.from(body.data, 'base64')
      else if (viaBlob) {
        const got = await fetch(body.url)
        if (!got.ok) return res.status(502).json({ error: 'The upload could not be fetched — try again' })
        buffer = Buffer.from(await got.arrayBuffer())
        if (process.env.BLOB_READ_WRITE_TOKEN) {
          fetch('https://blob.vercel-storage.com/delete', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`, 'Content-Type': 'application/json', 'x-api-version': '7' },
            body: JSON.stringify({ urls: [body.url] })
          }).catch(() => {})
        }
      } else return res.status(400).json({ error: 'Upload the file again' })
      if (!buffer.length) return res.status(400).json({ error: 'That file is empty' })
      const up = await uploadFile(path, buffer, { keep: true })
      return res.status(200).json(await settleUpload({ system, slot, distributor, saved: up?.path_display || path }))
    }
    return res.status(400).json({ error: 'Unknown resources action' })
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'Could not load the resources' })
  }
}

async function handleKits(req, res, session) {
  const staff = STAFF.find(s => s.email === session.email) || {}
  const sender = { name: staff.name || session.name || '', email: staff.email || session.email, firstName: staff.firstName }
  // Brent, 11 Nov 2026: "They don't want to rely on me to fix things for them
  // or make things available." Every member of staff can add and change kits,
  // tray lists and documents; every change is logged with who made it. Only
  // taking a kit off the list altogether, and the hospital-email switch, stay
  // with admins and the clinical team.
  const canEdit = Boolean(staff.email)
  const canRemove = Boolean(staff.isAdmin || staff.isClinicalTeam)
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  const what = String(req.query.kits)
  const who = sender.firstName || sender.email
  const kitById = async id => (await listKits()).find(k => k.id === String(id || ''))
  try {
    if (what === 'list') {
      const [kits, settings, order, couriers] = await Promise.all([listKits(), getKitSettings(), getKitOrder(), getCouriers()])
      const counts = await docCounts(kits.map(k => k.id))
      return res.status(200).json({
        kits: kits.map(k => ({ ...k, docs: counts[k.id] || { docs: 0, consignment: 0 } })),
        order, settings, couriers, canEdit, canRemove, isAdmin: Boolean(staff.isAdmin), today: hobartToday()
      })
    }
    if (what === 'docs' && req.method === 'GET') {
      return res.status(200).json({ docs: await listKitDocs(String(req.query.id || '')) })
    }
    if (what === 'doc-link' && req.method === 'GET') {
      return res.status(200).json(await kitDocLink(String(req.query.id || ''), String(req.query.doc || '')))
    }
    // Add from Dropbox: what looks like this kit's, or a search.
    if (what === 'dbx-suggest' && req.method === 'GET') {
      const kit = await kitById(req.query.id)
      if (!kit) return res.status(404).json({ error: 'No such kit' })
      const kind = ['consignment', 'traylist', 'other'].includes(String(req.query.kind)) ? String(req.query.kind) : 'consignment'
      const taken = (await listKitDocs(kit.id)).map(d => d.path)
      const catalogue = await dropboxCatalogue({ fresh: req.query.fresh === '1' })
      return res.status(200).json({ suggested: suggestFor(kit, catalogue, { kind, taken }) })
    }
    if (what === 'dbx-search' && req.method === 'GET') {
      return res.status(200).json({ files: searchCatalogue(await dropboxCatalogue(), String(req.query.q || '')) })
    }
    // Every kit at once, for an admin or the clinical team: a dry run first
    // (what it would attach, what it is unsure of), then only what was ticked.
    if (what === 'dbx-autolink' && req.method === 'GET') {
      if (!canRemove) return res.status(403).json({ error: 'Admins and the clinical team only' })
      const kits = await listKits()
      const lists = await Promise.all(kits.map(k => listKitDocs(k.id)))
      const docsByKit = Object.fromEntries(kits.map((k, i) => [k.id, lists[i]]))
      return res.status(200).json(proposeAgreements(kits, await dropboxCatalogue({ fresh: true }), docsByKit))
    }
    // The original document a tray list was read from — only a path the
    // kit's own list holds.
    if (what === 'tray-file' && req.method === 'GET') {
      const list = await getTrayList(String(req.query.id || ''))
      const paths = [...new Set((list?.trays || []).map(t => t.dropboxPath).filter(Boolean))]
      const path = paths.includes(String(req.query.path || '')) ? String(req.query.path) : paths[0]
      if (!path) return res.status(404).json({ error: 'The original of this tray list was not kept — upload it again to share it' })
      return res.status(200).json({ ...(await temporaryLink(path)), path, paths })
    }
    if (what === 'history') return res.status(200).json({ history: await kitHistory(150) })
    if (what === 'photo' && req.method === 'GET') {
      // Fetched per view and never stored, like every other Dropbox link here.
      const path = String(req.query.path || '')
      if (!isTrayPhotoPath(path)) return res.status(400).json({ error: 'Not a tray photo' })
      return res.status(200).json({ url: (await temporaryLink(path)).url })
    }
    // A tray's item pictures, all in one go when it is opened — a check sheet
    // has one beside every item, and forty requests for forty thumbnails is
    // a slow tray on hospital wifi.
    if (what === 'photos' && req.method === 'POST') {
      const paths = [...new Set((Array.isArray(body?.paths) ? body.paths : []).map(String).filter(isTrayPhotoPath))].slice(0, 400)
      const urls = {}
      for (let i = 0; i < paths.length; i += 8) {
        await Promise.all(paths.slice(i, i + 8).map(async p => {
          try { urls[p] = (await temporaryLink(p)).url } catch { /* that one shows no picture */ }
        }))
      }
      return res.status(200).json({ urls })
    }
    if (what === 'traylist' && req.method === 'GET') {
      return res.status(200).json({ list: await getTrayList(String(req.query.id || '')) })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

    if (what === 'move') return res.status(200).json(await prepareMove({ ...body, today: hobartToday() }, sender))
    if (what === 'confirm') {
      return res.status(200).json(await confirmMove(body, sender, (email, from) => sendBookingNotice({
        to: email.to, cc: email.cc, subject: email.subject, text: email.text,
        sender: { name: from.name, email: from.email },
        label: 'Kit move', badge: 'Kit move'
      })))
    }
    // Any trays from any sets of a system, in one move (Brent, 21 Dec 2026).
    if (what === 'move-trays') return res.status(200).json(await prepareTraysMove({ ...body, today: hobartToday() }, sender))
    if (what === 'confirm-trays') {
      return res.status(200).json(await confirmTraysMove(body, sender, (email, from) => sendBookingNotice({
        to: email.to, cc: email.cc, subject: email.subject, text: email.text,
        sender: { name: from.name, email: from.email },
        label: 'Kit move', badge: 'Kit move'
      })))
    }
    // Something that is not one of our kits (Brent, 23 Nov 2026).
    if (what === 'move-other') return res.status(200).json(await prepareOtherMove({ ...body, today: hobartToday() }, sender))
    if (what === 'confirm-other') {
      return res.status(200).json(await confirmOtherMove(body, sender, (email, from) => sendBookingNotice({
        to: email.to, cc: email.cc, subject: email.subject, text: email.text,
        sender: { name: from.name, email: from.email },
        label: 'Transfer', badge: 'Transfer'
      })))
    }
    if (what === 'return') { await returnKit(body.kitId, sender); return res.status(200).json({ ok: true }) }
    if (what === 'check') { await checkKit(body.kitId, body.at, sender.firstName || sender.email); return res.status(200).json({ ok: true }) }

    // An instrument off a kit for repair, and back (Brent, 20 Nov 2026). With
    // `preview` the email is drafted and shown; without it, it is sent to the
    // hospital's repair contacts and only then is the line marked away — a
    // send that fails marks nothing, so it can be tried again.
    if (what === 'repair') {
      if (!canEdit) return res.status(403).json({ error: 'Sign in to send an instrument for repair' })
      const kit = await kitById(body.kitId)
      if (!kit) return res.status(404).json({ error: 'That kit is no longer listed' })
      const hospital = body.hospital === 'RHH' ? 'RHH' : body.hospital === 'CLV' ? 'CLV' : ''
      if (!hospital) return res.status(400).json({ error: 'Which hospital is the kit at — RHH or Calvary?' })
      if (!String(body.fault || '').trim()) return res.status(400).json({ error: 'Say what is wrong with it' })
      const list = await getTrayList(kit.id)
      const tray = (list?.trays || []).find(t => t.name === String(body.tray || ''))
      const line = tray?.lines?.[Number(body.index)]
      if (!line || line.code !== String(body.expect?.code ?? '') || line.description !== String(body.expect?.description ?? '')) {
        return res.status(409).json({ error: 'That tray has just changed — it has been reloaded, try again', list })
      }
      const { contacts } = await getNoticeSettings()
      const email = repairEmail({ hospital, kitName: kit.name, tray: tray.name, line, fault: body.fault, by: sender.name || who }, contacts, sender)
      if (!email.to.length) return res.status(400).json({ error: 'No repair contacts are set for that hospital — add them in Admin → Supplier notices' })
      if (body.preview) return res.status(200).json({ email })
      await sendBookingNotice({
        to: email.to, cc: email.cc, subject: email.subject, text: email.text,
        sender: { name: sender.name, email: sender.email },
        label: `Instrument repair · ${kit.name} · ${hospital}`, badge: 'Instrument repair'
      })
      const next = await editTrayList(kit.id, { op: 'repair', tray: tray.name, index: Number(body.index), expect: body.expect,
        repair: { hospital, fault: body.fault } }, who)
      return res.status(200).json({ list: next, sent: { to: email.to, cc: email.cc } })
    }

    // Anyone signed in may keep a tray list up to date — "the staff have
    // freedom to make changes as the kits change". Every change is logged
    // with who made it.
    if (what === 'editlist') {
      try {
        return res.status(200).json({ list: await editTrayList(String(body.kitId || ''), body, sender.firstName || sender.email) })
      } catch (err) {
        if (err.code === 'conflict') {
          return res.status(409).json({ error: err.message, list: await getTrayList(String(body.kitId || '')) })
        }
        throw err
      }
    }
    if (what === 'doc-keep') {
      const kit = await kitById(body.kitId)
      if (!kit) return res.status(404).json({ error: 'No such kit' })
      const ours = /^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/kitdocs\//i.test(String(body.url || ''))
      let buffer
      if (typeof body.data === 'string' && body.data) buffer = Buffer.from(body.data, 'base64')
      else if (ours) {
        const got = await fetch(body.url)
        if (!got.ok) return res.status(502).json({ error: 'The upload could not be fetched — try again' })
        buffer = Buffer.from(await got.arrayBuffer())
        // The temporary copy in the upload store, deleted once it is in
        // Dropbox — by the store's own API, so this function carries no
        // package the bundler cannot trace.
        if (process.env.BLOB_READ_WRITE_TOKEN) {
          fetch('https://blob.vercel-storage.com/delete', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`, 'Content-Type': 'application/json', 'x-api-version': '7' },
            body: JSON.stringify({ urls: [body.url] })
          }).catch(() => {})
        }
      } else return res.status(400).json({ error: 'Upload the file again' })
      const doc = await keepKitDoc(kit, { buffer, filename: body.filename, kind: body.kind }, who)
      await logKitEvent({ kind: 'doc', kitId: kit.id, kitName: kit.name, by: who, text: `${DOC_KINDS[doc.kind].label} added: ${doc.name}` })
      return res.status(200).json({ doc })
    }
    if (what === 'doc-dbx') {
      const picks = Array.isArray(body.picks) ? body.picks.slice(0, 80) : [{ kitId: body.kitId, path: body.path, kind: body.kind }]
      if (picks.length > 1 && !canRemove) return res.status(403).json({ error: 'Admins and the clinical team only' })
      const kits = await listKits()
      const linked = []
      const failed = []
      for (const pick of picks) {
        const kit = kits.find(k => k.id === String(pick.kitId || ''))
        if (!kit) { failed.push({ ...pick, error: 'No such kit' }); continue }
        try {
          const doc = await linkKitDoc(kit, { path: String(pick.path || ''), kind: pick.kind }, who)
          await logKitEvent({ kind: 'doc', kitId: kit.id, kitName: kit.name, by: who, text: `${DOC_KINDS[doc.kind]?.label || 'Document'} attached from Dropbox: ${doc.name}` })
          linked.push({ kitId: kit.id, doc })
        } catch (err) { failed.push({ kitId: pick.kitId, path: pick.path, error: err.message }) }
      }
      if (picks.length === 1 && failed.length) return res.status(400).json({ error: failed[0].error })
      return res.status(200).json({ linked, failed, doc: linked[0]?.doc })
    }
    if (what === 'doc-remove') {
      const kit = await kitById(body.kitId)
      if (!kit) return res.status(404).json({ error: 'No such kit' })
      const doc = await removeKitDoc(kit.id, String(body.docId || ''))
      await logKitEvent({ kind: 'doc', kitId: kit.id, kitName: kit.name, by: who, text: `${DOC_KINDS[doc.kind]?.label || 'Document'} taken off: ${doc.name} (still in Dropbox)` })
      return res.status(200).json({ ok: true })
    }
    if (what === 'doc-kind') {
      const doc = await setKitDocKind(String(body.kitId || ''), String(body.docId || ''), String(body.kind || ''))
      return res.status(200).json({ doc })
    }
    if (what === 'order') {
      return res.status(200).json({ order: await saveKitOrder(body.ids, who) })
    }
    if (what === 'savelist') {
      if (!canEdit) return res.status(403).json({ error: 'Sign in to change tray lists' })
      return res.status(200).json({ list: await saveTrayList(String(body.kitId || ''), body, sender.firstName) })
    }
    if (what === 'save' || what === 'remove') {
      if (!canEdit) return res.status(403).json({ error: 'Sign in to change the kit list' })
      if (what === 'remove' && !canRemove) return res.status(403).json({ error: 'Only admins and the clinical team can take a kit off the list' })
      if (what === 'save') return res.status(200).json({ kit: await saveKitDef(body.kit, sender.firstName, body.renames) })
      await removeKitDef(body.kitId, sender.firstName)
      return res.status(200).json({ ok: true })
    }
    // Couriers (Brent, 20 Nov 2026): the list is changed by admins and the
    // clinical team; a call from the move sheet is logged by anyone.
    if (what === 'couriers') {
      if (!canRemove) return res.status(403).json({ error: 'Only admins and the clinical team can change courier numbers' })
      return res.status(200).json({ couriers: await saveCouriers(body.couriers, who) })
    }
    if (what === 'rename-system') {
      if (!canEdit) return res.status(403).json({ error: 'Sign in to rename a system' })
      return res.status(200).json(await renameSystem(body.from, body.to, who))
    }
    // Trays, photos and agreements from the consignment agreements (Brent,
    // 21 Nov 2026) — one agreement per request; without `doc`, the list.
    if (what === 'agreements') {
      if (!canRemove) return res.status(403).json({ error: 'Admins and the clinical team only' })
      const { agreementStatus, fillFromAgreement, addMissingPhotos } = await import('./_kitAgreements.js')
      if (!body.doc) return res.status(200).json({ agreements: await agreementStatus() })
      if (body.photos) return res.status(200).json(await addMissingPhotos(String(body.doc), who))
      return res.status(200).json(await fillFromAgreement(String(body.doc), who))
    }
    // A loan set that has gone back, taken off from ⚙ (Brent, 13 Dec 2026).
    if (what === 'loan-gone' && req.method === 'POST') {
      if (!canRemove) return res.status(403).json({ error: 'Admins and the clinical team only' })
      return res.status(200).json(await loanSetGoneBack(String(body.kitId || ''), sender))
    }
    if (what === 'reset-all') {
      if (!canRemove) return res.status(403).json({ error: 'Only admins and the clinical team can reset every tray' })
      return res.status(200).json(await resetAllLocations(who))
    }
    // Say a move (Brent, 21 Nov 2026): the recording to words, primed with
    // every system and tray name. The phone reads the words against the kits
    // and opens the move sheet; nothing moves from here.
    if (what === 'hear' && req.method === 'POST') {
      const audio = String(body.audio || '')
      if (!audio || audio.length > 4_000_000) return res.status(400).json({ error: 'Nothing was recorded — try again.' })
      const { transcribe } = await import('./_readDictatedBooking.js')
      const { kitVocabulary } = await import('../src/kit/moveRequest.js')
      const text = await transcribe(audio, String(body.contentType || 'audio/webm'), kitVocabulary(await listKits()))
      return res.status(200).json({ text })
    }
    if (what === 'keep-for-case') {
      return res.status(200).json(await reassignCase({
        kitId: String(body.kitId || ''), caseDate: String(body.caseDate || ''),
        surname: String(body.surname || ''), surgeon: String(body.surgeon || ''),
        preview: body.preview === true, send: body.send === true, text: String(body.text || ''),
        today: hobartToday()
      }, sender, (email, from) => sendBookingNotice({
        to: email.to, cc: email.cc, subject: email.subject, text: email.text,
        sender: { name: from.name, email: from.email },
        label: 'Kit kept for a case', badge: 'Kit move'
      })))
    }
    if (what === 'courier-called') {
      await logCourierCall({ kitId: String(body.kitId || ''), courierId: String(body.courierId || ''), itemName: String(body.itemName || '') }, who)
      return res.status(200).json({ ok: true })
    }
    if (what === 'settings') {
      if (!staff.isAdmin) return res.status(403).json({ error: 'Admins only' })
      return res.status(200).json(await saveKitSettings(body, sender.firstName))
    }
    return res.status(400).json({ error: 'Unknown kit action' })
  } catch (err) {
    // Every message thrown in _kits.js is a sentence for a person; nothing in
    // it carries patient detail.
    return res.status(400).json({ error: err.message || 'That did not work' })
  }
}


// ─── Connecting Dropbox (Admin → System) ─────────────────────────────────────
// See api/_dropbox.js. Same shape as Xero: an admin starts it, approves it on
// Dropbox, and comes back to the portal connected.

function dropboxRedirectUri(req) {
  if (process.env.DROPBOX_REDIRECT_URI) return process.env.DROPBOX_REDIRECT_URI
  const host = req.headers['x-forwarded-host'] || req.headers.host
  return `https://${host}/api/dropbox/callback`
}

/**
 * Admin → Labels (Brent, 25 Nov 2026). list | save | create | delete | logo | restore
 * (save with `tidy: true` keeps the label as it was, for restore).
 * Everyone on the staff list (Brent, 10 Dec 2026: "add the labels studio to
 * everyone's admin page"); deleting a label and Tidy all stay with admins.
 * Anyone not on the staff list gets the same 404 as a missing route.
 */
async function handleLabels(req, res, session) {
  const staff = STAFF.find(s => s.email === session.email)
  if (!staff) return res.status(404).json({ error: 'Not found' })
  const store = labelStore()
  const what = String(req.query.labels)
  const by = staff.firstName || staff.name
  try {
    if (what === 'list') return res.status(200).json(await store.listLabels())
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    if (what === 'create') return res.status(200).json({ label: await store.createLabel(body.label, by) })
    if (what === 'save') {
      if (body.tidy === true && !staff.isAdmin) return res.status(403).json({ error: 'Only an admin can tidy all the labels' })
      const out = await store.saveLabel(String(body.id || ''), body.label, body.version, by, { tidy: body.tidy === true })
      if (out.missing) return res.status(404).json({ error: 'That label has been deleted' })
      if (out.conflict) return res.status(409).json({ error: `${out.current.updatedBy || 'Someone'} saved this label while you had it open`, current: out.current })
      return res.status(200).json(out)
    }
    if (what === 'restore') {
      const out = await store.restoreLabel(String(body.id || ''), by)
      if (out.missing) return res.status(404).json({ error: 'That label has been deleted' })
      if (out.nothing) return res.status(409).json({ error: 'There is no earlier version to put back' })
      return res.status(200).json(out)
    }
    if (what === 'delete') {
      if (!staff.isAdmin) return res.status(403).json({ error: 'Only an admin can delete a label' })
      const out = await store.deleteLabel(String(body.id || ''), by)
      if (out.missing) return res.status(404).json({ error: 'That label has already been deleted' })
      return res.status(200).json(out)
    }
    if (what === 'logo') {
      const out = await store.addLogo(body, by)
      if (out.error) return res.status(400).json(out)
      return res.status(200).json(out)
    }
    return res.status(400).json({ error: 'Unknown label action' })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}

/**
 * Admin → Price lists. status: what the portal holds and from which file;
 * search: lines by code, description, range or rebate code; refresh: read the
 * workbook from Dropbox again. Prices are commercially confidential — admins only.
 */
async function handlePrices(req, res, session) {
  const staff = STAFF.find(s => s.email === session.email)
  if (!staff?.isAdmin) return res.status(404).json({ error: 'Not found' })
  try {
    if (req.query.prices === 'refresh') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
      const out = await refreshPriceBook({ force: true, by: staff.firstName || staff.name })
      if (out.skipped) return res.status(409).json({ error: out.skipped })
      return res.status(200).json({ meta: out.meta })
    }
    const by = staff.firstName || staff.name
    // A distributor's own price file (13 Dec 2026): checked first, then saved.
    if (req.query.prices === 'upload') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
      const b = req.body || {}
      const { status, ...out } = await uploadPriceList({ list: b.list, newList: b.newList, lines: b.lines, replace: b.replace === true, file: b.file, preview: b.preview !== false, version: b.version, by })
      return res.status(status).json(out)
    }
    if (req.query.prices === 'undo') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
      const { status, ...out } = await undoPriceUpload({ list: String(req.body?.list || ''), by })
      return res.status(status).json(out)
    }
    const book = await loadPriceBook({ fresh: req.query.prices === 'status' })
    if (req.query.prices === 'status') {
      const meta = book?.meta ? { ...book.meta, notes: confirmNotes(book.meta.notes) } : null
      const defs = allLists(book?.meta)
      const undo = await canUndo(defs.map(l => l.key))
      return res.status(200).json({
        meta, folder: PRICE_FOLDER,
        lists: defs.map(l => ({
          key: l.key, label: l.label, count: book?.lists?.[l.key]?.length || 0,
          version: book?.meta?.versions?.[l.key] || 0, portal: book?.meta?.portalLists?.[l.key] || null, undo: Boolean(undo[l.key])
        }))
      })
    }
    // Every list, for "Download as spreadsheet" — the same columns as Toni's workbook.
    if (req.query.prices === 'book') {
      return res.status(200).json({ lists: allLists(book?.meta).map(l => ({ key: l.key, label: l.label, lines: book?.lists?.[l.key] || [] })) })
    }
    if (req.query.prices === 'search') return res.status(200).json({ results: searchPriceBook(book, req.query.q) })
    return res.status(400).json({ error: 'Unknown price list action' })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}

async function handleDropbox(req, res, session) {
  const staff = STAFF.find(s => s.email === session.email)
  if (!staff?.isAdmin) return res.status(403).json({ error: 'Admins only' })
  try {
    if (req.query.dropbox === 'status') return res.status(200).json(await dropboxStatus())
    if (req.query.dropbox === 'connect') {
      const state = randomUUID()
      await redis('set', `dropbox_state:${state}`, session.email, 'EX', '600')
      return res.status(200).json({ url: dropboxConnectUrl(state, dropboxRedirectUri(req)), redirectUri: dropboxRedirectUri(req) })
    }
    return res.status(400).json({ error: 'Unknown Dropbox action' })
  } catch (err) {
    return res.status(400).json({ error: err.message })
  }
}

async function handleDropboxCallback(req, res) {
  const { code, state, error } = req.query
  if (error) return res.redirect(302, '/?dropbox=declined')
  const who = state ? await redis('get', `dropbox_state:${state}`).catch(() => null) : null
  if (!who || !code) return res.redirect(302, '/?dropbox=expired')
  await redis('del', `dropbox_state:${state}`).catch(() => {})
  try {
    const done = await finishDropboxConnect(String(code), dropboxRedirectUri(req))
    return res.redirect(302, `/?dropbox=${done.root ? 'connected' : 'connected-no-team-folder'}`)
  } catch (err) {
    console.error('Dropbox connect failed:', err.message)
    return res.redirect(302, '/?dropbox=failed')
  }
}

/**
 * Kit → Stock on hand (Brent, 10 Dec 2026). access | overview | log (GET);
 * set | add | take | unmatched | places (POST). Draft users only
 * (src/draftAccess.js); everyone else the same 404 as a missing route.
 * Adding a place is for admins. No prices anywhere.
 */
async function handleStock(req, res, session) {
  if (!mayUseDraft(session.email)) return res.status(404).json({ error: 'Not found' })
  const staff = STAFF.find(s => s.email === session.email)
  const by = staff?.firstName || session.name || session.email
  const what = String(req.query.stock)
  const store = stockStore()
  try {
    if (what === 'access') return res.status(200).json({ ok: true, isAdmin: !!staff?.isAdmin })
    if (what === 'overview') return res.status(200).json({ ...(await store.overview()), isAdmin: !!staff?.isAdmin })
    if (what === 'log') {
      return res.status(200).json({ entries: await store.movements({ system: String(req.query.system || ''), loc: String(req.query.loc || '') }) })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    if (what === 'set') {
      const out = await store.setQty({ loc: String(body.loc || ''), key: body.key, qty: body.qty, v: body.v, why: body.why }, by)
      if (out.missing) return res.status(404).json({ error: 'That place is no longer in the stock' })
      if (out.conflict) return res.status(409).json({ error: `${out.current.by || 'Someone'} changed this while you had it open — it is now ${out.current.qty}`, current: out.current })
      return res.status(200).json(out)
    }
    if (what === 'add') {
      const out = await store.addStock({ loc: String(body.loc || ''), code: body.code, description: body.description, system: body.system, size: body.size, qty: body.qty }, by)
      if (out.invalid) return res.status(400).json({ error: 'A product code and a quantity are needed' })
      if (out.missing) return res.status(404).json({ error: 'That place is no longer in the stock' })
      return res.status(200).json(out)
    }
    if (what === 'take') {
      const out = await store.stocktake({ loc: String(body.loc || ''), counts: Array.isArray(body.counts) ? body.counts : [], note: body.note }, by)
      if (out.missing) return res.status(404).json({ error: 'That place is no longer in the stock' })
      return res.status(200).json(out)
    }
    if (what === 'unmatched') {
      const out = await store.resolveUnmatched({ id: String(body.id || ''), op: body.op === 'place' ? 'place' : 'ignore', loc: String(body.loc || '') }, by)
      if (out.missing) return res.status(404).json({ error: 'That has already been dealt with' })
      return res.status(200).json(out)
    }
    if (what === 'places') {
      if (!staff?.isAdmin) return res.status(403).json({ error: 'Only an admin can add a place' })
      const out = await store.addPlace({ name: body.name, hospital: body.hospital, kind: body.kind }, by)
      if (out.invalid) return res.status(400).json({ error: 'A name, a hospital and a kind of place are needed' })
      return res.status(200).json(out)
    }
    return res.status(400).json({ error: 'Unknown stock action' })
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.status ? err.message : 'Stock could not be read or saved — try again' })
  }
}
