import React, { useState, useEffect, useRef, useCallback } from 'react'
import { looksBlank, release } from '../scanner/blankCheck.js'
import { reorder } from './scan/pageList.js'
import RegistrarText from './scan/RegistrarText.jsx'
import AmendUsage from './scan/AmendUsage.jsx'
import CaseFiles from './scan/CaseFiles.jsx'
import WrongKind from './scan/WrongKind.jsx'
import { priceCheckLine, codesToConfirm } from '../usagePriceCheck.js'
import CameraSheet from './scan/CameraSheet.jsx'
import ScanPages, { NewScanButton } from './scan/ScanPages.jsx'
import { releaseCamera } from '../scanner/cameraStream.js'
import { partitionItems } from '../usageReview.js'
import { useIsDesktop } from '../design/viewport.js'
import { Header as ShellHeader } from '../design/Shell.jsx'
import { itemGaps, suggestedCode, quantityGaps, quantityGapMessage } from '../usageItemCheck.js'
import { unsignedMessage, mustSign, boostFormMissing, BOOST_FORM_MISSING, dtbvFormMissing, DTBV_FORM_MISSING } from '../usageCorrections.js'
import { procedureLabel } from '../usageProcedure.js'
import { defaultNoteFor } from '../usageNote.js'
import { partFlags } from '../usageParts.js'
import { loanStampFlags, stockConflicts, asConsignment, stockFor } from '../usageLoanCheck.js'
import KitAfterCase from './cases/KitAfterCase.jsx'
import { SURGEON_KEYS, normaliseSurgeon } from '../clinicalPlan/parse.js'
import { colour } from '../design/tokens.js'

// Every surgeon the portal knows, the same list the bookings are read with
// (Brent, 9 Nov 2026: "the portal … should be able to tell that Thani is a
// surgeon because he's known to the portal").
const SURGEON_KNOWN = name => Boolean(normaliseSurgeon(String(name || '')))

// Claude downsamples anything larger, and Vercel caps a function request body
// at 4.5MB — a 3-page form at this size lands comfortably inside both.
const MAX_IMAGE_DIM = 1568
const JPEG_QUALITY = 0.85
// The filed copy: see CameraSheet's FILE_IMAGE_DIM. Kept in step with it.
const FILE_IMAGE_DIM = 2400
const FILE_JPEG_QUALITY = 0.92
const MAX_PAYLOAD_BYTES = 4_000_000

const NAVY = '#042746'
const TEAL = '#189a85'
const BLUE = '#2899d4'
const AMBER = '#fff3cd'
const AMBER_TEXT = '#856404'
// A resolved row keeps its place in the review list and turns this colour, so
// ticking one off changes something you can see.
const DONE = '#e8f6f3'
const DONE_LINE = 'rgba(24,154,133,0.32)'
const MUTED = '#6b7a8d'
const BORDER = 'rgba(26,43,74,0.12)'

const DISTRIBUTOR_OPTIONS = [
  { key: '', label: 'Not identified' },
  { key: 'signus', label: 'Signus' },
  { key: 'device', label: 'Device Technologies' },
  { key: 'device_boost', label: 'Device Technologies Boost Allograft' },
  { key: 'e4', label: 'E4 Surgical' },
  { key: 'kt', label: 'KT Medical' },
  { key: 'globus', label: 'Nuvasive/Globus' },
  { key: 'dtbv', label: 'Donor Tissue Bank of Victoria' }
]

// ─── Image handling ──────────────────────────────────────────

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file) } catch { /* fall through */ }
  }
  // Older iOS Safari: decode through an <img> instead.
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not read that image'))
      el.src = url
    })
    return { width: img.naturalWidth, height: img.naturalHeight, source: img }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(new Error('Could not read that file'))
    reader.readAsDataURL(file)
  })
}

export async function fileToPage(file) {
  if (file.type === 'application/pdf') {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      mediaType: 'application/pdf',
      data: await readAsBase64(file),
      preview: null,
      name: file.name || 'document.pdf'
    }
  }

  const bitmap = await loadBitmap(file)
  const drawn = maxDimension => {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap.source || bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  }
  const reading = drawn(MAX_IMAGE_DIM)
  if (looksBlank(reading)) {
    release(reading)
    throw new Error('That picture came out blank on this phone — close other apps or tabs and try it again.')
  }
  const dataUrl = reading.toDataURL('image/jpeg', JPEG_QUALITY)
  release(reading)
  // The copy that is filed and sent to the distributor, as sharp as the photo
  // allows: a photo from the phone's own camera is 12 megapixels, and this
  // shrank it to the 1568-pixel reading size like everything else, which is
  // about 130 dpi on an A4 form — too soft for a sticker's lot number.
  // A sharp copy that came out blank (an iPhone short of memory) is dropped:
  // the reading copy is filed instead, never a black page.
  let full = null
  if (Math.max(bitmap.width, bitmap.height) > MAX_IMAGE_DIM) {
    const sharp = drawn(FILE_IMAGE_DIM)
    if (!looksBlank(sharp)) full = sharp.toDataURL('image/jpeg', FILE_JPEG_QUALITY).split(',')[1]
    release(sharp)
  }
  if (typeof bitmap.close === 'function') bitmap.close()

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mediaType: 'image/jpeg',
    data: dataUrl.split(',')[1],
    full,
    preview: dataUrl,
    name: file.name || 'photo.jpg'
  }
}

/** Today, on this device, as YYYY-MM-DD. */
function deviceToday() {
  const now = new Date()
  // Built from the local parts rather than toISOString(), which converts to UTC
  // and would hand back tomorrow for most of a Hobart evening.
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-')
}

export function payloadBytes(pages) {
  // base64 inflates by ~4/3.
  return pages.reduce((sum, p) => sum + Math.ceil(p.data.length * 0.75), 0)
}

// ─── The sharper copy, where it fits ──────────────────────────────────────────
// Filing and the distributor's PDF get the 2400-pixel page the scanner keeps
// (see CameraSheet, FILE_IMAGE_DIM); reading gets the 1568 one. Vercel refuses
// a request over 4.5MB — with a plain-text page, which an iPhone reports as
// "The string did not match the expected pattern." (Brent, 26 Nov 2026: a
// usage, chargeable form, Boost and DTBV forms in one scan). So the WHOLE
// request is kept under BODY_BUDGET: every page starts as its reading copy,
// pages are swapped for the sharper copy in order while it still fits, and
// only if the reading copies alone are too much are they made smaller
// (fitPages). It used to cap only the sharper copies, so a long scan's
// reading copies on top went over.
export const BODY_BUDGET = 3_800_000

const totalLength = pages => pages.reduce((s, p) => s + String(p.data || '').length, 0)

export function filingPages(pages) {
  let used = totalLength(pages)
  return pages.map(p => {
    const sharp = p.full && used - p.data.length + p.full.length <= BODY_BUDGET
    if (sharp) used += p.full.length - p.data.length
    return { mediaType: p.mediaType, data: sharp ? p.full : p.data }
  })
}

async function shrinkBase64(data, maxDim, quality) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Could not shrink a page'))
    el.src = `data:image/jpeg;base64,${data}`
  })
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  const out = canvas.toDataURL('image/jpeg', quality).split(',')[1] || data
  canvas.width = canvas.height = 0
  return out.length < data.length ? out : data
}

/** filingPages, made smaller still when even the reading copies are too much. */
export async function fitPages(pages, shrink = shrinkBase64) {
  let out = filingPages(pages)
  for (const [dim, q] of [[1400, 0.8], [1200, 0.72], [1000, 0.65]]) {
    if (totalLength(out) <= BODY_BUDGET) break
    out = await Promise.all(out.map(async p => (p.mediaType === 'image/jpeg'
      ? { ...p, data: await shrink(p.data, dim, q).catch(() => p.data) }
      : p)))
  }
  return out
}

/**
 * A response's JSON, or a sentence when the server sent something else — a
 * request too large, a timeout — rather than the phone's own parse error.
 */
export async function readJson(res) {
  if (typeof res.text !== 'function') return res.json()
  const raw = await res.text()
  try { return JSON.parse(raw) } catch { /* not JSON */ }
  if (res.status === 413) return { error: 'The pages were too large to send in one go. Nothing was filed or sent — try again, or retake the pages a little further back.' }
  if (res.status === 504) return { error: 'The portal took too long to answer. Check Past scans before trying again — it may already have been filed or sent.' }
  return { error: `The portal could not finish that (error ${res.status}). Check Past scans before trying again.` }
}

function newPageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// A drawn canvas → the same page shape produced by fileToPage.
/** A page from an already-flattened preview, as the scanner hands it over. */
export function pageFromPreview(page, index) {
  return {
    id: newPageId(),
    mediaType: 'image/jpeg',
    data: page.preview.split(',')[1],
    // The sharper copy for filing and the distributor; see filingPages.
    full: page.full ? page.full.split(',')[1] : null,
    preview: page.preview,
    name: `page-${index}.jpg`,
    flattened: page.flattened
  }
}

function canvasToPage(canvas, index) {
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  return {
    id: newPageId(),
    mediaType: 'image/jpeg',
    data: dataUrl.split(',')[1],
    preview: dataUrl,
    name: `page-${index}.jpg`
  }
}

// ─── In-app camera (stays open across pages) ─────────────────
// The native file picker (`<input capture>`) returns to the app after a single
// shot, which meant tapping "Take Photo" again for every page of the form.
// This holds one live camera stream open so a 2–3 page form is one session.

// Frames are analysed at this width. Small enough that detection costs a
// couple of milliseconds, large enough to place an edge within a pixel or two
// once scaled back up.
// Detection runs at this width, and it is not an arbitrary choice. The detector
// measures brightness across a border over a band a few pixels wide, sized to
// clear a form's printed margin without reaching into its text; those distances
// are in pixels, so the whole thing is calibrated for 320 across. Measured on the
// synthetic bench in scanner/scenes.js, the same scenes score 11/15 at 320x240
// and only 5/15 at 240x180 — the bands stop straddling what they are meant to.
// Larger is not better either: 400x300 scores 9/15 and costs a third more time.
const DETECT_WIDTH = 320
const DETECT_FPS = 30

// Mirrors buildFolderName in api/_usageCase.js so the rep sees the folder
// update as they correct fields. The server recomputes it authoritatively.
function folderPreview(c) {
  const seg = v => String(v || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ /g, '-')
  const dmy = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date || '')
  return [
    seg(c.patientSurname) || 'UnknownPatient',
    dmy ? `${dmy[3]}${dmy[2]}${dmy[1]}` : 'UnknownDate',
    seg(c.surgeonSurname) || 'UnknownSurgeon',
    seg(procedureLabel(c.procedure, c.items || [])) || 'Procedure',
    seg(c.hospital) || 'Hospital'
  ].join('_')
}

// ─── Shared bits of chrome ───────────────────────────────────

// Its own header rather than the design system's, because this screen predates it.
// The top padding is the safe-area inset plus normal spacing, not the fixed 56px it
// used to be: that number is one particular iPhone's status bar, and it is wrong on
// a desktop and on the newest phones alike.
function Header({ title, subtitle, children }) {
  // The app's own header, so Usage and Resupply read as one Scan tab (Brent,
  // 6 Nov 2026: "keep it consistent"). It carries the safe-area inset itself.
  return <ShellHeader title={title} subtitle={subtitle}>{children}</ShellHeader>
}

const inputStyle = {
  width: '100%', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 8,
  // 16, not 14: below 16px iOS zooms the page on focus and does not zoom back.
  fontSize: 16, background: 'white', color: NAVY, outline: 'none', boxSizing: 'border-box',
  fontFamily: 'inherit', appearance: 'none', WebkitAppearance: 'none'
}
const labelStyle = { display: 'block', fontSize: 11, fontWeight: 600, color: MUTED, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.4px' }

// A box that grows to show all of its value (Ben, 24 Nov 2026: a BMD cage's
// size — "W: 26mm L: 32mm H: 13mm A: 8°" — had to be scrolled across).
// One line until it needs two; a pressed Enter is not kept.
function GrowField({ label, value, onChange, wide }) {
  const ref = React.useRef(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <div style={{ marginBottom: 12, minWidth: 0, ...(wide ? { gridColumn: '1 / -1' } : {}) }}>
      <label style={labelStyle}>{label}</label>
      <textarea ref={ref} rows={1} value={value || ''} aria-label={label} data-grow-field
        onChange={e => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
        style={{ ...inputStyle, resize: 'none', overflow: 'hidden', fontFamily: 'inherit', lineHeight: 1.35, display: 'block', overflowWrap: 'anywhere' }} />
    </div>
  )
}

/** The registrar text is for RHH cases only (Brent, 24 Nov 2026). */
export const isRhhCase = c => /^\s*(rhh|royal hobart)/i.test(String(c?.hospital || ''))

// Every text box on the review shows its whole value (Brent, 24 Nov 2026:
// "We can't have situations where the names of things are chopped off") —
// a plain text field is a GrowField; dates, numbers and choices stay inputs.
function Field({ label, value, onChange, type = 'text', options, wide }) {
  if (!options && type === 'text') return <GrowField label={label} value={value} onChange={onChange} wide={wide} />
  return (
    <div style={{ marginBottom: 12, minWidth: 0 }}>
      <label style={labelStyle}>{label}</label>
      {options
        ? (
          <select value={value || ''} onChange={e => onChange(e.target.value)} style={inputStyle}>
            {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        )
        : <input type={type} value={value || ''} onChange={e => onChange(e.target.value)} style={inputStyle} />}
    </div>
  )
}

function Banner({ tone, children }) {
  const tones = {
    error: { bg: '#fdecea', fg: '#c0392b' },
    warn: { bg: AMBER, fg: AMBER_TEXT },
    ok: { bg: "#e6f4f2", fg: TEAL },
    success: { bg: "#e6f4f2", fg: TEAL }
  }
  const t = tones[tone] || tones.ok
  return (
    <div style={{ background: t.bg, color: t.fg, padding: '11px 14px', borderRadius: 10, fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
      {children}
    </div>
  )
}

// ─── Main component ──────────────────────────────────────────


// ─── The first screen of a scan ──────────────────────────────────────────────
// Drawn by scan/ScanPages.jsx, shared with the Resupply scanner so the two
// look and work the same (Brent, 6 Nov 2026: "keep it consistent").

/**
 * This case is already filed (api/_usageDuplicate.js). Nothing has been filed
 * or sent; this says what was, and offers the right next step — which is
 * almost never filing it again.
 */
export function AlreadyFiled({ duplicate, busy, onDiscard, onAmend, onSeparate, onSendEarlier }) {
  const { kind, earlier, added } = duplicate
  // Offered when the earlier case is this very usage and has not gone to every
  // distributor it should (the server says which — `unsent`).
  const sendEarlier = Boolean(onSendEarlier && kind === 'identical' && earlier.id && earlier.unsent?.length)
  const when = earlier.at
    ? new Date(earlier.at).toLocaleString('en-AU', { timeZone: 'Australia/Hobart', weekday: 'short', hour: 'numeric', minute: '2-digit' })
    : ''
  const button = { width: '100%', padding: 13, borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: busy ? 'default' : 'pointer', marginTop: 8 }
  return (
    <div data-already-filed style={{ background: AMBER, border: `1px solid ${AMBER_TEXT}`, borderRadius: 12, padding: 14, marginTop: 18, color: AMBER_TEXT }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
        {kind === 'folder' ? 'A case is already filed for this patient today' : 'This usage is already filed'}
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5 }}>
        <strong style={{ wordBreak: 'break-all' }}>{earlier.folderName}</strong>
        {earlier.by || when ? ` — filed${earlier.by ? ` by ${earlier.by}` : ''}${when ? ` ${when}` : ''}` : ''}
        {earlier.sentTo?.length ? `, sent to ${earlier.sentTo.join(', ')}` : ''}.
        {' '}Nothing from this scan has been filed or sent.
      </div>
      {kind === 'identical' && (
        <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6 }}>
          This scan has nothing on it that case does not already have — the same items, lots and graft numbers.
        </div>
      )}
      {kind === 'adds' && (
        <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6 }}>
          It has {added.length} item{added.length === 1 ? '' : 's'} that case does not:{' '}
          {added.map(i => `${i.quantity} × ${i.productName || i.referenceCode}${i.lotNumber ? ` (${i.lotNumber})` : ''}`).join('; ')}.
          Add {added.length === 1 ? 'it' : 'them'} to the earlier case with Amend — the distributor gets a correction, not a second usage.
        </div>
      )}
      {kind === 'adds' && (
        <button type="button" onClick={onAmend} disabled={busy}
          style={{ ...button, background: AMBER_TEXT, color: 'white', border: 'none' }}>
          Amend the earlier case
        </button>
      )}
      {/* Filed but the email never went (Aimee, 30 Nov 2026: signal dropped
          between filing and sending). The same case sent now, with this scan's
          pages; a distributor that already had it is held, never sent twice. */}
      {sendEarlier && (
        <>
          <div data-not-sent style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6, fontWeight: 700 }}>
            {earlier.sentTo?.length
              ? 'It may not have reached every distributor.'
              : 'It was filed but the usage email was never sent.'}
          </div>
          <button type="button" data-send-earlier onClick={onSendEarlier} disabled={busy}
            style={{ ...button, background: '#189a85', color: 'white', border: 'none' }}>
            {busy ? 'Sending…' : earlier.sentTo?.length ? 'Send it to anyone it missed' : 'Send the usage email now'}
          </button>
        </>
      )}
      <button type="button" onClick={onDiscard} disabled={busy}
        style={{ ...button, background: kind === 'adds' || sendEarlier ? 'white' : AMBER_TEXT, color: kind === 'adds' || sendEarlier ? AMBER_TEXT : 'white', border: kind === 'adds' || sendEarlier ? `1px solid ${AMBER_TEXT}` : 'none' }}>
        Discard this scan
      </button>
      <button type="button" onClick={onSeparate} disabled={busy}
        style={{ ...button, background: 'transparent', color: AMBER_TEXT, border: 'none', fontWeight: 600, fontSize: 13 }}>
        It is a different operation — file it as a separate case
      </button>
    </div>
  )
}

// The distributors a filed usage really went to — the ones it can be resent
// to. Tracking forms and notices are not usages.
export function resendable(h) {
  const seen = new Map()
  for (const e of h?.emailsSent || []) {
    if (!e?.ok || e.test || e.notice || !e.key || e.key === 'boost_tracking' || e.key === 'signus_stocktake') continue
    if (!seen.has(e.key)) seen.set(e.key, { key: e.key, name: e.name || e.key })
  }
  return [...seen.values()]
}

export default function UsageScan({ user, switcher, extra, initialPages, onReadAsResupply }) {
  // Usage forms are scanned on a phone, held over the paper on a theatre bench.
  // Nobody has ever scanned one with a laptop and nobody is going to — there is
  // no camera pointed at the right thing and no hand free to hold it.
  //
  // So a desktop gets the other half of this screen: what has already been
  // scanned, which is the part somebody at a desk actually wants. The capture
  // path is not hidden behind a warning, it is simply not offered.
  const desktop = useIsDesktop()

  // On a phone, opens on capture: tapping Scan means "scan something now", and
  // making that three taps was the wrong default.
  const [step, setStep] = useState(desktop ? 'history' : 'capture')
  const [pages, setPages] = useState([])
  // Mirrors `pages` so a capture can check the payload size and answer straight
  // away, without reading state that has not been committed yet.
  const pagesRef = useRef([])
  const [caseRecord, setCaseRecord] = useState(null)
  // Set when the save found this case already filed (see confirmAndSend).
  const [duplicate, setDuplicate] = useState(null)
  // A line of the rep's own for the distributor (Brent, 17 Nov 2026), in every
  // email of this send. Optional.
  const [note, setNote] = useState('')
  // The kit question must be answered before the usage goes (Brent, 13 Dec 2026).
  const [kitsAnswered, setKitsAnswered] = useState(true)
  // Which distributors the note goes to; null until the rep changes it.
  const [noteFor, setNoteFor] = useState(null)
  const noteKeys = [...new Set((caseRecord?.items || []).filter(i => !i.excluded && i.distributorKey).map(i => i.distributorKey))]
  const noteTargets = noteFor ?? defaultNoteFor(noteKeys)
  // Which past usage is open for a correction (scan/AmendUsage.jsx).
  const [amending, setAmending] = useState(null)
  // Which past usage is open to show its filed files (scan/CaseFiles.jsx).
  const [filesFor, setFilesFor] = useState(null)
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [showCamera, setShowCamera] = useState(false)
  // Set when the scanner asks to go straight to reading. The page it just
  // captured arrives through setState, so the read has to wait a render for it
  // to actually be in `pages` — reading here and now would read the page before
  // this one, or none at all.
  const [readWhenReady, setReadWhenReady] = useState(false)
  // The reader says these pages are a supplier's docket (scan/WrongKind.jsx).
  const [wrongKind, setWrongKind] = useState(false)

  const uploadRef = useRef(null)

  const authHeaders = { Authorization: `Bearer ${user?.token || ''}` }

  useEffect(() => { loadHistory() }, [])

  async function loadHistory() {
    setHistoryLoading(true)
    try {
      const res = await fetch('/api/usage/agent?action=list', { headers: authHeaders })
      const data = await readJson(res)
      if (data.error) throw new Error(data.error)
      setHistory(data.records || [])
    } catch (err) {
      setError('Could not load usage history: ' + err.message)
    }
    setHistoryLoading(false)
  }

  // Single gate for both capture paths, so the request-size cap is enforced
  // whether pages arrive from the camera or the photo library.
  // Deliberately not written as a setPages updater. It used to be, with the size
  // check and setError inside it, and that is why the shutter appeared to do
  // nothing and Done did nothing after it: React runs updaters during render, so
  // calling setError from inside one is not allowed and the page was never
  // actually added. The returned flag was wrong for the same reason — it was read
  // before the updater had run, so it always said "accepted".
  //
  // A ref holds the authoritative list so the size check is synchronous and the
  // answer this returns is true.
  const addPages = useCallback(added => {
    const next = [...pagesRef.current, ...added]
    if (payloadBytes(next) > MAX_PAYLOAD_BYTES) {
      setError('That is as many pages as can be processed in one scan. Read these now, then start a second scan for the rest.')
      return false
    }
    pagesRef.current = next
    setPages(next)
    setError('')
    return true
  }, [])

  async function addFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    setError('')
    try {
      const added = []
      for (const file of files) added.push(await fileToPage(file))
      addPages(added)
    } catch (err) {
      setError(err.message)
    }
  }

  function removePage(id) {
    pagesRef.current = pages.filter(p => p.id !== id)
    setPages(pagesRef.current)
  }

  /**
   * Moves a page one place earlier or later.
   *
   * Page order is not presentation. The pages go to Claude in this order and
   * get merged into one PDF in this order, and a usage form reads as a
   * sequence — the patient label and the date are on page one, the overflow
   * stickers on page two. Scanning them out of order and having no way to say
   * so meant re-scanning the lot.
   *
   * Arrows rather than drag. This is used standing up, one-handed, often in
   * gloves; a drag target that has to be grabbed and held is the wrong shape
   * for that, and two taps is not slower than one careful drag.
   */
  function movePage(id, by) {
    const next = reorder(pages, id, by)
    if (next === pages) return
    pagesRef.current = next
    setPages(next)
  }

  // The stream is held open across pages on purpose — see cameraStream.js — so
  // something has to close it when the scanner is actually finished with.
  useEffect(() => () => releaseCamera(), [])

  // Pages brought across from the Resupply scanner ("Read it as a usage"): read straight away.
  useEffect(() => {
    if (!initialPages?.length) return
    pagesRef.current = initialPages
    setPages(initialPages)
    setStep('capture')
    setReadWhenReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function startNew() {
    pagesRef.current = []
    setPages([]); setCaseRecord(null); setResult(null); setDuplicate(null); setNote(''); setNoteFor(null)
    setError(''); setNotice(''); setStep('capture'); setShowCamera(true)
  }

  useEffect(() => {
    if (!readWhenReady || !pages.length || busy) return
    setReadWhenReady(false)
    processScan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readWhenReady, pages.length, busy])

  async function processScan() {
    if (!pages.length) return
    setStep('processing'); setError(''); setBusy(true)
    try {
      const res = await fetch('/api/usage/agent?action=scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          pages: pages.map(p => ({ mediaType: p.mediaType, data: p.data })),
          // The surgery date is taken to be today: a form is scanned in theatre
          // or straight after, and today is a better assumption than a
          // handwritten date read off a photograph. Sent from here because only
          // the device knows what day it is where the rep is standing.
          scanDate: deviceToday()
        })
      })
      const data = await readJson(res)
      if (data.error) throw new Error(data.error)

      // "I scanned a page the other day and it scanned well then it froze with
      // no buttons to proceed/cancel."
      //
      // This is how. The review screen draws only when there is a case to
      // review — `step === 'review' && caseRecord` — and this moved to that
      // step on any answer that merely lacked an error. A reply with no case
      // in it left the app on a screen that renders nothing: no heading, no
      // buttons, no way back, with the scan still in hand.
      //
      // A reply without a case is a failed read, whatever the status code said.
      if (!data.case) {
        throw new Error('The scan came back empty. Try the photograph again — '
          + 'more light, and the whole sheet in frame.')
      }

      setCaseRecord(data.case)
      setWrongKind(data.documentKind === 'resupply' && Boolean(onReadAsResupply))
      if (data.truncated) setNotice('The document was long and extraction may be incomplete — check every row carefully.')
      setStep('review')
    } catch (err) {
      setError(err.message)
      setStep('capture')
    }
    setBusy(false)
  }

  function updateCase(field, value) {
    setCaseRecord(c => ({ ...c, [field]: value }))
  }

  function updateItem(id, field, value) {
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => it.id === id ? { ...it, [field]: value } : it)
    }))
  }

  // Resolving used to clear the flag and the reasons, which moved the row out of
  // "Needs review" and into "Extracted items" further down the page. The next
  // flagged row then slid up into the space it had just left — so the screen
  // barely changed, and it read as the tap not having registered and the same
  // item still being in front of you.
  //
  // The row stays exactly where it is now and turns green. `resolved` is what
  // keeps it in the section; `manualReview` still comes off, because that is what
  // decides whether the item may be emailed. The reasons are kept so it is still
  // possible to see what had been wrong with it.
  function resolveItem(id) {
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => it.id === id ? { ...it, manualReview: false, resolved: true } : it)
    }))
  }

  /** Puts a row back into review, for a tap that landed on the wrong card. */
  function unresolveItem(id) {
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => it.id === id ? { ...it, manualReview: true, resolved: false } : it)
    }))
  }

  // A quantity blank on the form, entered here (Aimee, 7 Dec 2026: "no
  // written usage should trigger us to need to rescan"). Marked, so the filed
  // form's corrections page says it was entered in the portal.
  // The rep's answer on a code the price list put right, or one of ours not on
  // the list (Brent, 15 Dec 2026). 'keep' goes back to the code on the form.
  function answerCode(id, answer) {
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => {
        if (it.id !== id) return it
        if (answer === 'keep') return { ...it, referenceCode: it.codeAsRead, codeChecked: true, codeKept: true }
        return { ...it, codeChecked: true }
      })
    }))
  }

  function enterQuantity(id, value) {
    const n = parseInt(value, 10)
    if (!Number.isFinite(n) || n < 1 || n > 99) return
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => it.id === id ? { ...it, quantity: n, quantityMissing: false, quantityEntered: true } : it)
    }))
  }

  function toggleExcluded(id) {
    setCaseRecord(c => ({
      ...c,
      items: c.items.map(it => it.id === id ? { ...it, excluded: !it.excluded, manualReview: false } : it)
    }))
  }

  // Save to Dropbox, then email. Emails only go out once the files are safely
  // stored, so a Dropbox failure is always retryable without double-sending.
  async function confirmAndSend({ testOnly = false, separate = false } = {}) {
    setBusy(true); setError(''); setNotice('')
    try {
      const sendPages = await fitPages(pages)
      const saveRes = await fetch('/api/usage/agent?action=save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          case: caseRecord,
          pages: sendPages,
          // Only from "It's a different operation" on the already-filed panel.
          confirmSeparate: separate,
          // A surgeon the portal does not know, confirmed as new on review.
          newSurgeonConfirmed: Boolean(caseRecord.newSurgeonConfirmed),
          // Loan stock marked LOAN on the form, confirmed on review.
          loanConfirmed: Boolean(caseRecord.loanConfirmed),
          // LOAN on the form against a consigned system, confirmed as a loan.
          stockConfirmed: Boolean(caseRecord.stockConfirmed),
          // Parts that look missing, checked against the form on review.
          partsChecked: Boolean(caseRecord.partsChecked),
          // File and send in one request (weak hospital wifi, 30 Nov 2026):
          // once the pages are up, the server sends the emails itself.
          send: { testOnly, note, noteFor: noteTargets }
        })
      })
      const saved = await readJson(saveRes)
      // Already filed (api/_usageDuplicate.js): nothing was filed or sent.
      // The panel on this screen says what was, and what to do instead.
      if (saved.error === 'duplicate' && saved.duplicate) {
        setDuplicate(saved.duplicate)
        setBusy(false)
        return
      }
      if (saved.error) throw new Error(saved.error)
      // This scan is now that case. Any later save of it — the real send after
      // a test, a second tap — updates the case rather than making another.
      setCaseRecord(c => ({ ...c, id: saved.record.id, createdAt: saved.record.createdAt }))
      setDuplicate(null)

      // Sent by the server in the same request. A server from before that
      // answers without `emailed`, and the phone sends as it used to.
      const emailed = saved.emailed || await readJson(await fetch('/api/usage/agent?action=email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          usageId: saved.record.id,
          testOnly,
          note,
          noteFor: noteTargets,
          // The pages again, so the merged scan can be attached. Nothing stores
          // them server-side — the record holds the transcription, not the
          // photographs — and this is what lets the distributor get the signed
          // form whether or not Dropbox is connected.
          pages: sendPages
        })
      }))

      setResult({
        record: saved.record,
        dropboxPath: saved.dropboxPath,
        dropboxSkipped: saved.dropboxSkipped,
        filesSaved: saved.filesSaved,
        heldBackCount: saved.heldBackCount,
        attendance: saved.attendance,
        emails: emailed.results || [],
        emailError: emailed.error || '',
        scanAttached: Boolean(emailed.scanAttached),
        scanError: emailed.scanError || '',
        test: Boolean(emailed.test),
        sentTo: emailed.sentTo
      })
      setStep('done')
      loadHistory()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  // Takes a case scanned twice off the record (kept, marked removed — see
  // handleRemoveDuplicate) and deletes the files the portal filed for it
  // (Brent, 15 Dec 2026). Never touches what was emailed.
  async function removeDuplicate(h) {
    const sure = window.confirm(`Remove ${h.folderName} as a duplicate?\n\n`
      + 'It comes off the usage history and resupply matching, and the files the portal filed for it are deleted from Dropbox. Emails already sent are not changed.')
    if (!sure) return
    try {
      const res = await fetch('/api/usage/agent?action=remove-duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ usageId: h.id, reason: 'duplicate scan' })
      })
      const data = await readJson(res)
      if (data.error) throw new Error(data.error)
      setNotice(`${h.folderName} removed as a duplicate.${data.filesDeleted?.length ? ` ${data.filesDeleted.length} file${data.filesDeleted.length === 1 ? '' : 's'} deleted from Dropbox.` : ''}${data.filesError ? ` ${data.filesError}` : ''}`)
      loadHistory()
    } catch (err) {
      setError('Could not remove it: ' + err.message)
    }
  }

  // The rep emailed it themselves (Aimee, 30 Nov 2026): record it, so the
  // portal stops offering to send it again.
  async function markSentByHand(h) {
    const sure = window.confirm(`Mark ${h.folderName} as already emailed?\n\n`
      + 'Only if you sent it to every distributor on it yourself. The portal will stop offering to send it — nothing is emailed from here.')
    if (!sure) return
    setBusy(true); setError(''); setNotice('')
    try {
      const res = await fetch('/api/usage/agent?action=mark-sent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ usageId: h.id })
      })
      const data = await readJson(res)
      if (data.error) throw new Error(data.error)
      setNotice(`Marked as sent by hand${data.marked?.length ? ` to ${data.marked.join(', ')}` : ''}.`)
      loadHistory()
    } catch (err) {
      setError('Could not mark it: ' + err.message)
    }
    setBusy(false)
  }

  // From Past scans: a filed case whose email never went, sent with the scan
  // the portal filed (no pages on this phone needed).
  const [sendingId, setSendingId] = useState(null)
  async function sendFromHistory(h) {
    setBusy(true); setSendingId(h.id); setError(''); setNotice('')
    try {
      const res = await fetch('/api/usage/agent?action=email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ usageId: h.id })
      })
      const data = await readJson(res)
      const went = (data.results || []).filter(r => r.ok && !r.test).map(r => r.name)
      const missed = (data.results || []).filter(r => !r.ok && !r.held).map(r => `${r.name}: ${r.error || 'not sent'}`)
      if (!data.results) throw new Error(data.error || 'The usage email could not be sent — try again.')
      if (went.length) setNotice(`Sent to ${went.join(', ')}${data.scanAttached ? ', with the filed scan' : ` — without the scan (${data.scanError || 'not found'})`}.`)
      if (missed.length) setError(`Not sent — ${missed.join('; ')}`)
      if (!went.length && !missed.length) setNotice('Nothing left to send — every distributor already had it.')
      loadHistory()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false); setSendingId(null)
  }

  // Resend one distributor's usage, and nothing else (Brent, 15 Dec 2026:
  // the team emailed a test to themselves and forwarded it, so the DTBV form
  // did not go twice). The filed scan goes with it; never marked TEST.
  const [resendFor, setResendFor] = useState(null)
  async function resendTo(h, key, name) {
    if (!window.confirm(`Send the usage to ${name} again? Only ${name} gets it.`)) return
    setBusy(true); setSendingId(h.id); setError(''); setNotice('')
    try {
      const res = await fetch('/api/usage/agent?action=email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ usageId: h.id, only: [key], confirmRepeat: true })
      })
      const data = await readJson(res)
      if (!data.results) throw new Error(data.error || 'The usage email could not be sent — try again.')
      const r = data.results.find(x => x.key === key)
      if (r?.ok) setNotice(`Sent to ${name}${data.scanAttached ? ', with the filed scan' : ` — without the scan (${data.scanError || 'not found'})`}.`)
      else setError(`Not sent to ${name} — ${r?.error || 'try again'}`)
      setResendFor(null)
      loadHistory()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false); setSendingId(null)
  }

  // The earlier filing of this same usage, emailed now with this scan's pages.
  async function sendEarlierCase(usageId) {
    setBusy(true); setError(''); setNotice('')
    try {
      const sendPages = await fitPages(pages)
      const res = await fetch('/api/usage/agent?action=email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ usageId, note, noteFor: noteTargets, pages: sendPages })
      })
      const emailed = await readJson(res)
      if (!emailed.record) throw new Error(emailed.error || 'The usage email could not be sent — try again.')
      setDuplicate(null)
      setCaseRecord(c => ({ ...c, id: emailed.record.id }))
      setResult({
        record: emailed.record,
        dropboxPath: emailed.record.dropboxPath,
        filesSaved: emailed.record.filesSaved,
        emails: emailed.results || [],
        emailError: emailed.error || '',
        scanAttached: Boolean(emailed.scanAttached),
        scanError: emailed.scanError || '',
        test: false
      })
      setStep('done')
      loadHistory()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  async function resendFailed({ held = false } = {}) {
    const failedKeys = (result?.emails || []).filter(e => !e.ok && Boolean(e.held) === held).map(e => e.key)
    if (!failedKeys.length) return
    setBusy(true)
    try {
      const res = await fetch('/api/usage/agent?action=email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          usageId: result.record.id,
          only: failedKeys,
          note,
          noteFor: noteTargets,
          // Only from the "Send anyway" button: the rep has seen that this
          // distributor already had this patient's usage today.
          confirmRepeat: held,
          // Still in memory unless the app has been reloaded, in which case the
          // retry sends the sheet without the scan and says so.
          pages: await fitPages(pages)
        })
      })
      const data = await readJson(res)
      const byKey = new Map((data.results || []).map(r => [r.key, r]))
      setResult(r => ({ ...r, emails: r.emails.map(e => byKey.get(e.key) || e) }))
      loadHistory()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  // ── History ──────────────────────────────────────────────
  if (step === 'history') {
    return (
      <div style={{ minHeight: '100%', background: colour.canvas, fontFamily: '-apple-system,sans-serif' }}>
        <Header
          title={desktop ? 'Filed usage' : 'Usage Scanning'}
          subtitle={desktop
            ? 'Every usage form the team has scanned and sent'
            : `${user?.name?.split(' ')[0] || 'Rep'} · scan a usage form to file and send it`}>
          {switcher}
        </Header>
        <div style={{ padding: 16 }}>
          {error && <Banner tone="danger">{error}</Banner>}
          {notice && <Banner tone="success">{notice}</Banner>}
          {!desktop && (
            <NewScanButton label="New usage scan" onClick={startNew} />
          )}
          {/* Said once, plainly, rather than offering a button that cannot
              work. A laptop has no camera pointed at a usage form. */}
          {desktop && (
            <div style={{
              background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12,
              padding: '13px 15px', marginBottom: 16, fontSize: 13, color: MUTED,
              lineHeight: 1.5
            }}>
              Scanning happens on a phone. This is everything that has been
              filed, so you can check it from a desk.
            </div>
          )}

          <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>Recent scans</div>
          {historyLoading && <div style={{ textAlign: 'center', padding: 30, color: MUTED, fontSize: 14 }}>Loading…</div>}
          {!historyLoading && history.length === 0 && (
            <div style={{ background: 'white', borderRadius: 12, padding: 32, textAlign: 'center', color: MUTED, fontSize: 14 }}>
              No usage scans yet.
            </div>
          )}
          {history.map(h => {
            const failed = (h.emailsSent || []).filter(e => !e.ok && !e.held && !e.notice).length
            const heldBack = (h.emailsSent || []).filter(e => e.held && !e.notice).length
            const sent = (h.emailsSent || []).filter(e => e.ok).length
            if (amending === h.id) {
              return <AmendUsage key={h.id} usageId={h.id} user={user}
                onClose={() => setAmending(null)} onDone={loadHistory} />
            }
            return (
              <div key={h.id} style={{ background: 'white', borderRadius: 12, padding: '13px 15px', marginBottom: 10, border: `1px solid ${BORDER}` }}>
                {/* Tap the usage to see its files (Brent, 9 Nov 2026). */}
                <button type="button" data-open-usage={h.id} onClick={() => setFilesFor(v => (v === h.id ? null : h.id))}
                  aria-expanded={filesFor === h.id}
                  style={{ display: 'block', width: '100%', padding: 0, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: NAVY, wordBreak: 'break-all' }}>{h.folderName}</div>
                  <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>
                    {h.itemCount} item{h.itemCount === 1 ? '' : 's'} · {h.repName || '—'}
                    <span style={{ color: TEAL, fontWeight: 600 }}>{filesFor === h.id ? ' · Hide files' : ' · Files'}</span>
                  </div>
                </button>
                {filesFor === h.id && <CaseFiles usage={h} user={user} />}
                <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: '#e6f4f2', color: TEAL }}>
                    {h.filesSaved?.length || 0} file{(h.filesSaved?.length || 0) === 1 ? '' : 's'} in Dropbox
                  </span>
                  {sent > 0 && <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: '#eaf4fc', color: BLUE }}>{sent} emailed</span>}
                  {failed > 0 && <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: '#fdecea', color: '#c0392b' }}>{failed} failed</span>}
                  {heldBack > 0 && <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: AMBER, color: AMBER_TEXT }}>{heldBack} held — already sent</span>}
                  {/* Filed but never emailed — the phone lost signal after
                      filing (Aimee, 30 Nov 2026). Sent from here with the
                      scan the portal filed, so nobody scans it again. */}
                  {h.unsent?.length > 0 && (
                    <button type="button" data-send-unsent={h.id} onClick={() => sendFromHistory(h)} disabled={busy}
                      style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: busy ? 'default' : 'pointer', border: 'none', background: '#c0392b', color: 'white' }}>
                      {busy && sendingId === h.id ? 'Sending…' : 'Not emailed — send now'}
                    </button>
                  )}
                  {h.unsent?.length > 0 && (user?.isAdmin || (h.createdByEmail && h.createdByEmail === user?.email)) && (
                    <button type="button" data-mark-sent={h.id} onClick={() => markSentByHand(h)} disabled={busy}
                      style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: busy ? 'default' : 'pointer', border: `1px solid ${BORDER}`, background: 'white', color: NAVY }}>
                      I sent it myself
                    </button>
                  )}
                  {(h.emailsSent || []).some(e => e.manual) && (
                    <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: '#eaf4fc', color: BLUE }}>Sent by hand</span>
                  )}
                  {h.amendments > 0 && <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20, background: '#fff3cd', color: '#856404' }}>Amended{h.amendments > 1 ? ` ×${h.amendments}` : ''}</span>}
                  {/* Something missed after it had gone — Aimee's cross link. */}
                  {(user?.isAdmin || (h.createdByEmail && h.createdByEmail === user?.email)) && (
                    <button type="button" onClick={() => removeDuplicate(h)}
                      style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: 'pointer', border: `1px solid ${BORDER}`, background: 'white', color: '#c0392b' }}>
                      Remove duplicate
                    </button>
                  )}
                  {resendable(h).length > 0 && (
                    <button type="button" data-resend-open={h.id} onClick={() => setResendFor(v => (v === h.id ? null : h.id))} disabled={busy}
                      style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: busy ? 'default' : 'pointer', border: `1px solid ${BORDER}`, background: 'white', color: NAVY }}>
                      Resend to…
                    </button>
                  )}
                  <button type="button" onClick={() => setAmending(h.id)}
                    style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: 'pointer', border: `1px solid ${BORDER}`, background: 'white', color: NAVY }}>
                    Amend
                  </button>
                </div>
                {resendFor === h.id && (
                  <div data-resend-choices={h.id} style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: MUTED }}>Send again to one distributor only:</span>
                    {resendable(h).map(d => (
                      <button key={d.key} type="button" data-resend-to={d.key} onClick={() => resendTo(h, d.key, d.name)} disabled={busy}
                        style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', minHeight: 32, borderRadius: 20, cursor: busy ? 'default' : 'pointer', border: 'none', background: TEAL, color: 'white' }}>
                        {busy && sendingId === h.id ? 'Sending…' : d.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {/* Patient history and filed usage sheets, moved from Me (Brent, 1 Dec 2026). */}
          {extra}
        </div>
      </div>
    )
  }

  // ── Capture ──────────────────────────────────────────────
  if (step === 'capture') {
    return (
      <div style={{ minHeight: '100%', background: colour.canvas, fontFamily: '-apple-system,sans-serif' }}>
        <Header title="Add pages" subtitle="Photograph or upload every page of the usage form">
          {/* Only before the first page: switching kind mid-scan would drop it. */}
          {pages.length === 0 && switcher}
        </Header>
        <div style={{ padding: 16 }}>
          {error && <Banner tone="danger">{error}</Banner>}

          <input ref={uploadRef} type="file" accept="image/*,application/pdf" multiple style={{ fontSize: 16, display: 'none' }}
            onChange={e => { addFiles(e.target.files); e.target.value = '' }} />

          <ScanPages pages={pages} busy={busy}
            scanLabel="Scan the usage form"
            onScan={() => setShowCamera(true)}
            onUpload={() => uploadRef.current?.click()}
            onRemove={removePage}
            onMove={movePage}
            onRead={processScan} />
          <button onClick={() => setStep('history')}
            style={{
              width: '100%', minHeight: 44, background: 'transparent', border: 'none',
              fontSize: 13.5, color: MUTED, fontWeight: 600, cursor: 'pointer'
            }}>
            Past scans
          </button>
        </div>

        {showCamera && (
          <CameraSheet
            pageCount={pages.length}
            onCapture={page => addPages([pageFromPreview(page, pages.length + 1)])}
            onDone={() => setShowCamera(false)}
            // Straight from the scanner's review into reading, rather than back
            // to a screen with a button that says the same thing.
            onRead={() => { setShowCamera(false); setReadWhenReady(true) }}
            onCancel={() => setShowCamera(false)}
            onFallback={() => { setShowCamera(false); uploadRef.current?.click() }}
          />
        )}
      </div>
    )
  }

  // ── Processing ───────────────────────────────────────────
  if (step === 'processing') {
    return (
      <div style={{ minHeight: '100%', background: NAVY, fontFamily: '-apple-system,sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 44, height: 44, margin: '0 auto 22px', border: '3px solid rgba(255,255,255,0.18)', borderTopColor: TEAL, borderRadius: '50%', animation: 'tmspin 0.9s linear infinite' }} />
          <style>{'@keyframes tmspin{to{transform:rotate(360deg)}}'}</style>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'white', marginBottom: 6 }}>Reading your usage document…</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', lineHeight: 1.6 }}>
            Extracting implant stickers and handwritten entries.<br />This can take up to a minute.
          </div>
        </div>
      </div>
    )
  }

  // ── Review ───────────────────────────────────────────────
  // The paper is a supplier's docket: ask before anything is filed or sent.
  if (step === 'review' && caseRecord && wrongKind) {
    return (
      <div style={{ minHeight: '100%', background: colour.canvas }}>
        <Header title="Is this a usage form?" subtitle={`${pages.length} page${pages.length === 1 ? '' : 's'} read`} />
        <div style={{ padding: 20 }}>
          <WrongKind looksLike="resupply" onMove={() => onReadAsResupply(pagesRef.current)} onStay={() => setWrongKind(false)} />
        </div>
      </div>
    )
  }

  if (step === 'review' && caseRecord) {
    const { inReview, outstanding, clean, excluded, sendable } = partitionItems(caseRecord.items)
    const loanFlags = loanStampFlags(caseRecord.items, caseRecord.bookingKit)
    // LOAN read on the form for a system the booking has as consignment (Toni,
    // 19 Nov 2026): the rep says which it is before it goes.
    const conflicts = stockConflicts(caseRecord.items, caseRecord.bookingKit)
    // No quantity written on the form (Brent, 7 Dec 2026): nothing goes until
    // the form is filled in and scanned again — there is no tick to get past it.
    const noQuantity = quantityGaps(caseRecord.items)
    // Codes the price list put right (Brent, 15 Dec 2026: Aimee's Forza XP
    // "28-31065" for 28-3140 — "flag it with Aimee … that's why you have the
    // price list to cross check"). Said up front so the rep sees what they
    // wrote and what it is, never only in small print on the line.
    // The rep answers each before anything goes (Brent, same day: "Verify with
    // rep before they continue"); ours but not on the list is asked too.
    const toConfirm = codesToConfirm(caseRecord.items)
    const corrected = (caseRecord.items || []).filter(it => !it.excluded && it.codeAsRead && it.referenceCode && it.codeAsRead !== it.referenceCode)
    const itemById = new Map((caseRecord.items || []).map(it => [it.id, it]))
    // An unsigned Boost / DTBV allograft form (Brent, 7 Dec 2026): only a
    // signed form, scanned again, gets past it.
    const unsignedForms = mustSign(caseRecord.unsignedForms)
    // Boost on the usage, no tracking form in the scan (Brent, 8 Dec 2026).
    const noBoostForm = boostFormMissing(caseRecord)
    const noDtbvForm = dtbvFormMissing(caseRecord)
    // Parts that look missing (Brent, 8 Dec 2026): screws and no set screws,
    // or a part nearly every earlier usage of the system had.
    const parts = partFlags(caseRecord.items, caseRecord.partPatterns || {}, { surgeon: caseRecord.surgeonSurname, procedure: caseRecord.procedure, feedback: caseRecord.partFeedback || {} })
    const partsStop = parts.filter(f => f.stop)
    const partsNote = parts.filter(f => !f.stop)
    const loanBlocked = (loanFlags.length > 0 && !caseRecord.loanConfirmed) || (conflicts.length > 0 && !caseRecord.stockConfirmed)
      || noQuantity.length > 0 || unsignedForms.length > 0 || noBoostForm || noDtbvForm
      || (partsStop.length > 0 && !caseRecord.partsChecked) || toConfirm.length > 0

    return (
      <div style={{ minHeight: '100%', background: colour.canvas, fontFamily: '-apple-system,sans-serif' }}>
        <Header title="Review extracted usage" subtitle="Check every field before filing and sending" />
        <div style={{ padding: 16 }}>
          {error && <Banner tone="danger">{error}</Banner>}
          {notice && <Banner tone="warning">{notice}</Banner>}
          {noBoostForm && (
            <div data-boost-form-missing role="alert" style={{ background: colour.dangerSoft, border: `1px solid ${colour.danger}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: colour.danger, marginBottom: 6 }}>Scan the Boost tracking form</div>
              <div style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 10 }}>{BOOST_FORM_MISSING}</div>
              <button type="button" data-boost-form-rescan onClick={() => setStep('capture')} disabled={busy}
                style={{ fontSize: 14, fontWeight: 700, padding: '10px 16px', minHeight: 44, borderRadius: 10, border: 'none', background: colour.danger, color: 'white', cursor: 'pointer' }}>
                Add the tracking form
              </button>
            </div>
          )}
          {partsStop.length > 0 && (
            <div data-parts-missing role="alert" style={{ background: caseRecord.partsChecked ? colour.canvas : colour.dangerSoft, border: `1px solid ${caseRecord.partsChecked ? colour.line : colour.danger}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: caseRecord.partsChecked ? NAVY : colour.danger, marginBottom: 6 }}>Something looks missing</div>
              {partsStop.map((f, i) => (
                <div key={i} data-part-flag={f.part} style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 6 }}>{f.message}</div>
              ))}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                <button type="button" data-parts-rescan onClick={() => setStep('capture')} disabled={busy}
                  style={{ fontSize: 14, fontWeight: 700, padding: '10px 16px', minHeight: 44, borderRadius: 10, border: 'none', background: colour.danger, color: 'white', cursor: 'pointer' }}>
                  Scan the form again
                </button>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, color: NAVY, minHeight: 44, cursor: 'pointer' }}>
                  <input type="checkbox" data-parts-checked checked={Boolean(caseRecord.partsChecked)} onChange={e => updateCase('partsChecked', e.target.checked)}
                    style={{ width: 20, height: 20, fontSize: 16 }} />
                  I've checked the form — it's right
                </label>
              </div>
            </div>
          )}
          {partsNote.length > 0 && (
            <div data-parts-count style={{ background: colour.warningSoft, border: `1px solid ${colour.warning}`, borderRadius: 12, padding: 12, marginBottom: 14, fontSize: 13, color: NAVY, lineHeight: 1.5 }}>
              {partsNote.map((f, i) => <div key={i}>{f.message}</div>)}
            </div>
          )}
          {noDtbvForm && (
            <div data-dtbv-form-missing role="alert" style={{ background: colour.dangerSoft, border: `1px solid ${colour.danger}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: colour.danger, marginBottom: 6 }}>Scan the DTBV allograft form</div>
              <div style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 10 }}>{DTBV_FORM_MISSING}</div>
              <button type="button" data-dtbv-form-rescan onClick={() => setStep('capture')} disabled={busy}
                style={{ fontSize: 14, fontWeight: 700, padding: '10px 16px', minHeight: 44, borderRadius: 10, border: 'none', background: colour.danger, color: 'white', cursor: 'pointer' }}>
                Add the allograft form
              </button>
            </div>
          )}
          {unsignedForms.length > 0 && (
            <div data-form-unsigned role="alert" style={{ background: colour.dangerSoft, border: `1px solid ${colour.danger}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: colour.danger, marginBottom: 6 }}>The allograft form is not signed</div>
              <div style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 10 }}>{unsignedMessage(unsignedForms)}</div>
              <button type="button" data-unsigned-rescan onClick={() => setStep('capture')} disabled={busy}
                style={{ fontSize: 14, fontWeight: 700, padding: '10px 16px', minHeight: 44, borderRadius: 10, border: 'none', background: colour.danger, color: 'white', cursor: 'pointer' }}>
                Scan the form again
              </button>
            </div>
          )}
          {noQuantity.length > 0 && (
            <div data-qty-missing role="alert" style={{ background: colour.dangerSoft, border: `1px solid ${colour.danger}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: colour.danger, marginBottom: 6 }}>You forgot the quantities</div>
              <div style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 8 }}>{quantityGapMessage(noQuantity)}</div>
              <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, marginBottom: 10 }}>
                Or enter each one here — the filed form will say it was entered in the portal.
              </div>
              {noQuantity.map(it => (
                <QuantityEntry key={it.id} item={it} onEnter={v => enterQuantity(it.id, v)} />
              ))}
              <button type="button" data-qty-rescan onClick={() => setStep('capture')} disabled={busy}
                style={{ fontSize: 14, fontWeight: 700, padding: '10px 16px', minHeight: 44, borderRadius: 10, border: 'none', background: colour.danger, color: 'white', cursor: 'pointer', marginTop: 4 }}>
                Scan the form again
              </button>
            </div>
          )}
          {(toConfirm.length > 0 || corrected.length > 0) && (
            <div data-codes-corrected role={toConfirm.length ? 'alert' : 'status'} style={{ background: colour.warningSoft, border: `1px solid ${colour.warning}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: colour.warning, marginBottom: 6 }}>
                {toConfirm.length ? 'Check these codes before it goes' : 'Codes checked'}
              </div>
              {corrected.filter(it => !toConfirm.some(c => c.id === it.id)).map(it => (
                <div key={it.id} data-code-corrected style={{ fontSize: 13, color: MUTED, lineHeight: 1.5 }}>
                  ✓ {it.productName || it.description || 'Item'}: {it.referenceCode}
                </div>
              ))}
              {toConfirm.map(c => {
                const it = itemById.get(c.id) || {}
                const name = `${it.productName || it.description || 'Item'}${it.size ? ` ${it.size}` : ''}`
                return (
                  <div key={c.id} data-code-confirm={c.kind} style={{ padding: '8px 0', borderTop: `1px solid ${colour.line}` }}>
                    <div data-code-corrected style={{ fontSize: 13, color: NAVY, lineHeight: 1.5, marginBottom: 6 }}>
                      {c.kind === 'corrected'
                        ? <>{name}: the form says <b>{c.from}</b>, which is not on the price list. The portal has put it right to <b>{c.to}</b>.</>
                        : <>{name}: <b>{c.code}</b> is not on {c.distributor || 'the distributor'}'s price list. Is the code right?</>}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" data-code-ok onClick={() => answerCode(c.id, 'ok')}
                        style={{ fontSize: 14, fontWeight: 700, padding: '8px 14px', minHeight: 40, borderRadius: 10, border: 'none', background: colour.accent, color: 'white', cursor: 'pointer' }}>
                        {c.kind === 'corrected' ? `Yes — ${c.to} is right` : 'The code is right'}
                      </button>
                      {c.kind === 'corrected' && (
                        <button type="button" data-code-keep onClick={() => answerCode(c.id, 'keep')}
                          style={{ fontSize: 14, fontWeight: 600, padding: '8px 14px', minHeight: 40, borderRadius: 10, border: `1px solid ${colour.line}`, background: 'white', color: NAVY, cursor: 'pointer' }}>
                          No — keep {c.from}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              {toConfirm.length > 0 && (
                <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, marginTop: 8 }}>
                  Check each sticker{corrected.length ? ', and write the full code next time' : ''}. Or change the code on the line below.
                </div>
              )}
            </div>
          )}
          {/* A count that goes down. Previously this said how many items needed
              review and never changed as they were dealt with, so there was
              nothing on the page that answered "how many are left?". */}
          {inReview.length > 0 && (
            <Banner tone={outstanding.length === 0 ? 'info' : 'warning'}>
              {outstanding.length === 0 ? (
                <><strong>All {inReview.length} flagged item{inReview.length === 1 ? '' : 's'} resolved.</strong> Nothing is being held back.</>
              ) : (
                <>
                  <strong>{outstanding.length} of {inReview.length} still need{outstanding.length === 1 ? 's' : ''} review.</strong> Flagged rows are not emailed until you resolve them.
                  <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                    {inReview.map(it => (
                      <div key={it.id} title={it.manualReview ? 'Still to review' : 'Resolved'}
                        style={{ flex: 1, height: 5, borderRadius: 3, background: it.manualReview ? 'rgba(133,100,4,0.25)' : TEAL }} />
                    ))}
                  </div>
                </>
              )}
            </Banner>
          )}

          <div style={{ background: 'white', borderRadius: 12, padding: 14, marginBottom: 14, border: `1px solid ${BORDER}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>Folder & subject</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: BLUE, wordBreak: 'break-all', marginBottom: 14 }}>{folderPreview(caseRecord)}</div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Patient surname" value={caseRecord.patientSurname} onChange={v => updateCase('patientSurname', v)} />
              <Field label="Surgery date" type="date" value={caseRecord.date} onChange={v => updateCase('date', v)} />
              {/* A quiet confirmation, not a question.
                  Forms are always scanned in theatre on the day of surgery, so
                  today's date is right by definition and a date read off the form
                  that differs is a misread. An earlier version said so — "the form
                  looks like it says 18/08/2026" — which invited replacing a
                  correct date with a wrong one. The field is still editable for
                  the day that assumption does not hold; it is just not asked
                  about. */}
              {caseRecord.dateSource === 'scan' && (
                <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, margin: '-4px 0 10px' }}>
                  Today, from this device.
                </div>
              )}
              <Field label="Surgeon surname" value={caseRecord.surgeonSurname} onChange={v => updateCase('surgeonSurname', v)} />
              {caseRecord.surgeonSurname && !SURGEON_KNOWN(caseRecord.surgeonSurname) && (
                <div data-surgeon-unknown style={{ fontSize: 12, color: AMBER_TEXT, lineHeight: 1.5, margin: '-4px 0 10px' }}>
                  "{caseRecord.surgeonSurname}" is not one of our surgeons. Pick the surgeon:
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0' }}>
                    {SURGEON_KEYS.map(k => (
                      <button key={k} type="button" onClick={() => updateCase('surgeonSurname', k === 'JPW' ? 'Peters-Willke' : k)}
                        style={{ fontSize: 12, fontWeight: 600, padding: '4px 10px', minHeight: 32, borderRadius: 16, cursor: 'pointer', border: `1px solid ${BORDER}`, background: 'white', color: NAVY }}>
                        {k}
                      </button>
                    ))}
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: NAVY }}>
                    <input type="checkbox" checked={Boolean(caseRecord.newSurgeonConfirmed)} onChange={e => updateCase('newSurgeonConfirmed', e.target.checked)}
                      style={{ width: 18, height: 18, fontSize: 16 }} />
                    No — this is a new surgeon, make them a folder
                  </label>
                </div>
              )}
              {caseRecord.namesSwapped && (
                <div data-names-swapped style={{ fontSize: 12, color: AMBER_TEXT, lineHeight: 1.5, margin: '-4px 0 10px' }}>
                  The form was read with the patient and surgeon the wrong way round — they have been swapped back. Check both.
                </div>
              )}
              {caseRecord.fromBooking?.length > 0 && (
                <div data-from-booking style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, margin: '-4px 0 10px' }}>
                  Not on the form — the {caseRecord.fromBooking.join(' and ')} {caseRecord.fromBooking.length > 1 ? 'are' : 'is'} from the booking.
                </div>
              )}
              <Field label="Procedure" wide value={caseRecord.procedure} onChange={v => updateCase('procedure', v)} />
              <Field label="Hospital" value={caseRecord.hospital} onChange={v => updateCase('hospital', v)}
                options={[{ key: '', label: 'Select…' }, { key: 'CLV', label: 'CLV — Calvary' }, { key: 'RHH', label: 'Royal Hobart' }]} />
            </div>
            {/* The rep is whoever is signed in — never what the reader made of
                the handwriting (Aimee, 7 Dec 2026: "form reads 'Aimee Vulmovich'"
                — a different spelling of her name every time). */}
            <div data-rep-name style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>Rep: <strong style={{ color: NAVY }}>{caseRecord.repName}</strong></div>
          </div>

          {[
            [outstanding.length ? `Needs review — ${outstanding.length} left` : 'Reviewed', inReview, true],
            ['Extracted items', clean, false],
            ['Excluded', excluded, false]
          ].map(([title, list, isFlagged]) => (
            list.length === 0 ? null : (
              <div key={title}>
                <div style={{ fontSize: 11, fontWeight: 700, color: isFlagged ? AMBER_TEXT : MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', margin: '16px 0 10px' }}>
                  {title} ({list.length})
                </div>
                {list.map((item, n) => {
                  // Three states, not two: still flagged, resolved, or an
                  // ordinary row. The middle one is the whole point — the tap has
                  // to leave something on screen.
                  const needsWork = isFlagged && item.manualReview
                  const done = isFlagged && item.resolved
                  return (
                  <div key={item.id} style={{ background: needsWork ? AMBER : done ? DONE : 'white', borderRadius: 12, padding: 14, marginBottom: 10, border: `1px solid ${needsWork ? 'rgba(133,100,4,0.25)' : done ? DONE_LINE : BORDER}`, opacity: item.excluded ? 0.6 : 1 }}>
                    {isFlagged && (
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: done ? TEAL : AMBER_TEXT }}>
                          {done ? '✓ Resolved' : item.reviewReasons?.length > 0 ? `⚠ ${item.reviewReasons.join(' · ')}` : '⚠ Needs review'}
                        </div>
                        {/* Which of them this is, so a page of near-identical
                            amber cards is countable. */}
                        <div style={{ fontSize: 11, color: MUTED, whiteSpace: 'nowrap' }}>{n + 1} of {list.length}</div>
                      </div>
                    )}
                    {needsWork && itemGaps(item).length > 0 && (
                      <div data-item-gaps style={{ fontSize: 12, color: AMBER_TEXT, marginBottom: 8 }}>
                        Still missing: {itemGaps(item).join(' · ')} — the distributor resupplies by code and size.
                        {suggestedCode(item) && (
                          <button type="button" data-use-code onClick={() => updateItem(item.id, 'referenceCode', suggestedCode(item))}
                            style={{ marginLeft: 6, padding: '3px 8px', borderRadius: 6, border: `1px solid ${TEAL}`, background: 'white', color: TEAL, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                            Use {suggestedCode(item)}
                          </button>
                        )}
                      </div>
                    )}
                    {/* A LOAN stamp on every line going out as loan (Brent, 16 Dec 2026). */}
                    {!item.excluded && stockFor(item, caseRecord.bookingKit) === 'Loan' && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                        <span data-loan-stamp style={{ border: '2px solid #c0262d', color: '#c0262d', borderRadius: 4, padding: '1px 8px', fontSize: 12, fontWeight: 800, letterSpacing: '2px', transform: 'rotate(-4deg)' }}>LOAN</span>
                      </div>
                    )}
                    <Field label="Product / system" value={item.productName} onChange={v => updateItem(item.id, 'productName', v)} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <Field label="Reference code" value={item.referenceCode} onChange={v => updateItem(item.id, 'referenceCode', v)} />
                      <Field label="Lot number" value={item.lotNumber} onChange={v => updateItem(item.id, 'lotNumber', v)} />
                    </div>
                    {/* Size gets the room and the quantity is a narrow box
                        (Ben, 24 Nov 2026), so a long size reads at a glance. */}
                    <div data-size-row style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 76px', gap: 10 }}>
                      <GrowField label="Size" value={item.size} onChange={v => updateItem(item.id, 'size', v)} />
                      <Field label="Qty" type="number" value={item.quantity} onChange={v => updateItem(item.id, 'quantity', v)} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <Field label="Rebate code" value={item.rebateCode} onChange={v => updateItem(item.id, 'rebateCode', v)} />
                    </div>
                    <Field label="Distributor" value={item.distributorKey || ''} onChange={v => updateItem(item.id, 'distributorKey', v)} options={DISTRIBUTOR_OPTIONS} />
                    {/* Against the distributor's price list (Brent, 18 Nov 2026) — never a price. */}
                    {(() => {
                      const pc = priceCheckLine(item)
                      if (!pc) return null
                      const btn = { marginLeft: 6, padding: '3px 8px', borderRadius: 6, border: `1px solid ${TEAL}`, background: 'white', color: TEAL, fontSize: 12, fontWeight: 600, cursor: 'pointer' }
                      return (
                        <div data-price-check={item.priceCheck.status} style={{ fontSize: 12, color: pc.tone === 'ok' ? TEAL : AMBER_TEXT, margin: '-2px 0 8px', lineHeight: 1.5 }}>
                          {pc.tone === 'ok' ? '✓ ' : '⚠ '}{pc.text}
                          {pc.move && <button type="button" data-price-move onClick={() => updateItem(item.id, 'distributorKey', pc.move)} style={btn}>{pc.moveLabel}</button>}
                          {pc.near && <button type="button" data-price-near onClick={() => updateItem(item.id, 'referenceCode', pc.near)} style={btn}>Use {pc.near}</button>}
                        </div>
                      )
                    })()}
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      {needsWork && (() => {
                        // A rod or screw with no size cannot be resolved; a line
                        // with no code can, but only by saying so (Brent, 9 Nov 2026).
                        const gaps = itemGaps(item)
                        const blocked = !item.distributorKey || !item.productName || gaps.some(g => g !== 'no product code')
                        return (
                          <button onClick={() => resolveItem(item.id)} disabled={blocked} data-resolve-item
                            style={{ flex: 1, padding: 10, background: blocked ? '#d9cfae' : TEAL, color: 'white', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: blocked ? 'default' : 'pointer' }}>
                            {gaps.includes('no product code') ? '✓ Resolve without a code' : '✓ Mark resolved'}
                          </button>
                        )
                      })()}
                      {done && (
                        <button onClick={() => unresolveItem(item.id)}
                          style={{ flex: 1, padding: 10, background: 'transparent', color: TEAL, border: `1px solid ${DONE_LINE}`, borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                          Undo resolve
                        </button>
                      )}
                      <button onClick={() => toggleExcluded(item.id)}
                        style={{ flex: 1, padding: 10, background: 'transparent', color: item.excluded ? TEAL : '#c0392b', border: `1px solid ${item.excluded ? 'rgba(24,154,133,0.35)' : 'rgba(192,57,43,0.3)'}`, borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                        {item.excluded ? 'Include' : 'Exclude'}
                      </button>
                    </div>
                  </div>
                  )
                })}
              </div>
            )
          ))}

          {duplicate && (
            <AlreadyFiled duplicate={duplicate} busy={busy}
              onDiscard={() => { startNew(); setShowCamera(false); setStep(desktop ? 'history' : 'capture') }}
              onAmend={() => { setAmending(duplicate.earlier.id); setDuplicate(null); setStep('history'); loadHistory() }}
              onSeparate={() => confirmAndSend({ separate: true })}
              onSendEarlier={() => sendEarlierCase(duplicate.earlier.id)} />
          )}
          {/* The Boost tracking form found in this scan (Brent, 14 Nov 2026). */}
          {(caseRecord.boostPages || []).length > 0 && (
            <div data-boost-pages style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 14, marginTop: 14, fontSize: 12.5, color: NAVY, lineHeight: 1.5 }}>
              <strong>Boost tracking form found</strong> — page {caseRecord.boostPages.map(i => i + 1).join(', ')}.
              It goes on its own to boost@device.com.au (admin@ copied), tracking only, and is filed separately in Dropbox.
              Device's restocking email gets the chargeable form without it.
            </div>
          )}
          {/* The DTBV allograft form found in this scan (Brent, 26 Nov 2026). */}
          {(caseRecord.dtbvPages || []).length > 0 && (
            <div data-dtbv-pages style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: 14, marginTop: 14, fontSize: 12.5, color: NAVY, lineHeight: 1.5 }}>
              <strong>DTBV allograft form found</strong> — page {caseRecord.dtbvPages.map(i => i + 1).join(', ')}.
              It goes with the DTBV usage to DTBV, KT allograft and Ben Reynolds (admin@ copied) only, and is filed separately in Dropbox.
              No other distributor gets it.
            </div>
          )}
          {/* Loan stock not marked LOAN on the form (Brent, 13 Nov 2026). */}
          {loanFlags.length > 0 && (
            <div data-loan-flags style={{ background: '#fff4e5', border: `1px solid ${AMBER_TEXT}`, borderRadius: 12, padding: 14, marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: AMBER_TEXT, marginBottom: 6 }}>Mark the loan stock LOAN</div>
              {loanFlags.map(f => (
                <div key={`${f.system}-${f.problem}`} style={{ fontSize: 12.5, color: NAVY, lineHeight: 1.5, marginBottom: 6 }}>{f.message}</div>
              ))}
              <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, marginBottom: 8 }}>
                The booking has it as a distributor loan, so the distributor must not restock our consignment from this usage. Fix the form, then retake the page so they see it.
              </div>
              <button type="button" onClick={() => setStep('capture')} disabled={busy}
                style={{ fontSize: 13, fontWeight: 600, padding: '8px 14px', minHeight: 40, borderRadius: 10, border: `1px solid ${BORDER}`, background: 'white', color: NAVY, cursor: 'pointer', marginBottom: 8 }}>
                Retake the pages
              </button>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: NAVY }}>
                <input type="checkbox" data-loan-confirm checked={Boolean(caseRecord.loanConfirmed)} onChange={e => updateCase('loanConfirmed', e.target.checked)}
                  style={{ width: 18, height: 18, fontSize: 16 }} />
                I've marked these LOAN on the form
              </label>
            </div>
          )}
          {conflicts.length > 0 && !caseRecord.stockConfirmed && (
            <div data-stock-conflict style={{ background: '#fff4e5', border: `1px solid ${AMBER_TEXT}`, borderRadius: 12, padding: 14, marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: AMBER_TEXT, marginBottom: 6 }}>Loan or consignment?</div>
              {conflicts.map(c => (
                <div key={c.system} style={{ fontSize: 12.5, color: NAVY, lineHeight: 1.5, marginBottom: 6 }}>{c.message}</div>
              ))}
              <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.5, marginBottom: 8 }}>
                The distributor restocks from what the usage says, so it has to be right.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" data-stock-consignment onClick={() => setCaseRecord(c => ({ ...c, items: asConsignment(c.items, conflicts) }))}
                  style={{ fontSize: 13, fontWeight: 600, padding: '8px 14px', minHeight: 40, borderRadius: 10, border: 'none', background: TEAL, color: 'white', cursor: 'pointer' }}>
                  It's consignment
                </button>
                <button type="button" data-stock-loan onClick={() => updateCase('stockConfirmed', true)}
                  style={{ fontSize: 13, fontWeight: 600, padding: '8px 14px', minHeight: 40, borderRadius: 10, border: `1px solid ${BORDER}`, background: 'white', color: NAVY, cursor: 'pointer' }}>
                  It really is a loan
                </button>
              </div>
            </div>
          )}
          {/* The rep's own note to the distributor (Brent, 17 Nov 2026). It goes
              in the email under the case details, as typed. */}
          {/* Where the loan kit goes now (Brent, 13 Dec 2026: "they MUST
              answer the question about the returning of the kit"). Asked
              before Confirm; the portal looks ahead at both hospitals first. */}
          {caseRecord?.date && caseRecord?.patientSurname && (
            <div style={{ marginTop: 18 }}>
              <KitAfterCase key={`${caseRecord.date}|${caseRecord.patientSurname}`} user={user} required
                date={caseRecord.date} surname={caseRecord.patientSurname} onAnswered={setKitsAnswered}
                title="Before you send — the loan kit" />
            </div>
          )}
          <label data-usage-note style={{ display: 'block', marginTop: 18 }}>
            <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: NAVY, marginBottom: 4 }}>Note to the distributor <span style={{ fontWeight: 400, color: MUTED }}>(optional)</span></span>
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={600}
              aria-label="Note to the distributor"
              placeholder="e.g. Two extra screws were opened and not used — they're back in the set."
              style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 16, fontFamily: 'inherit', color: NAVY, resize: 'vertical' }} />
            <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 4 }}>Goes in the emails ticked below, above your signature.</span>
          </label>
          {/* Who the note is for (Brent, 11 Dec 2026): a note about implants
              never goes to the Boost or DTBV email unless ticked. */}
          {noteKeys.length > 0 && (
            <div data-note-for style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {noteKeys.map(k => {
                const on = noteTargets.includes(k)
                const label = (DISTRIBUTOR_OPTIONS.find(o => o.key === k) || {}).label || k
                return (
                  <button key={k} type="button" data-note-to={k} aria-pressed={on}
                    onClick={() => setNoteFor(on ? noteTargets.filter(x => x !== k) : [...noteTargets, k])}
                    style={{ fontSize: 13, fontWeight: 600, padding: '6px 12px', minHeight: 36, borderRadius: 999, cursor: 'pointer',
                      border: `1px solid ${on ? TEAL : BORDER}`, background: on ? colour.accentSoft : 'white', color: on ? NAVY : MUTED }}>
                    {on ? '✓ ' : ''}{label}
                  </button>
                )
              })}
            </div>
          )}
          {!kitsAnswered && (
            <div data-kit-question-needed role="alert" style={{ fontSize: 13, fontWeight: 600, color: colour.danger, marginTop: 14 }}>
              Answer the loan kit question above before you send.
            </div>
          )}
          <button onClick={() => confirmAndSend()} disabled={busy || sendable.length === 0 || Boolean(duplicate) || loanBlocked || !kitsAnswered}
            style={{ width: '100%', padding: 15, background: (busy || sendable.length === 0 || loanBlocked || !kitsAnswered) ? '#c8d2dc' : TEAL, color: 'white', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: (busy || sendable.length === 0) ? 'default' : 'pointer', margin: '18px 0 10px' }}>
            {busy ? 'Saving and sending…' : `Confirm — file to Dropbox & email${sendable.length ? ` (${sendable.length} item${sendable.length === 1 ? '' : 's'})` : ''}`}
          </button>
          {/* Testing the scanner should not mean emailing a distributor. This
              sends the identical message and attachment to whoever is signed in,
              and to nobody else — the address comes from the session, so there is
              no way to type one in. */}
          <button onClick={() => confirmAndSend({ testOnly: true })} disabled={busy || sendable.length === 0 || Boolean(duplicate) || loanBlocked}
            style={{ width: '100%', padding: 13, background: 'transparent', border: `1px solid ${TEAL}`, borderRadius: 10, fontSize: 13.5, fontWeight: 600, color: TEAL, cursor: (busy || sendable.length === 0) ? 'default' : 'pointer', marginBottom: 10 }}>
            {busy ? 'Sending…' : `Send a test to me only (${user?.email || 'your address'})`}
          </button>
          <button onClick={() => setStep('capture')} disabled={busy} style={{ width: '100%', padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 13, color: MUTED, cursor: 'pointer' }}>
            Back to pages
          </button>
        </div>
      </div>
    )
  }

  // ── Done ─────────────────────────────────────────────────
  if (step === 'done' && result) {
    // A notice (no Boost tracking form in the scan) is said, not offered as a
    // send — there is nothing to send anyway.
    const failed = result.emails.filter(e => !e.ok && !e.held && !e.notice)
    const held = result.emails.filter(e => e.held && !e.notice)
    return (
      <div style={{ minHeight: '100%', background: colour.canvas, fontFamily: '-apple-system,sans-serif' }}>
        <Header
          title={result.test ? 'Test sent to you only' : (failed.length ? 'Filed, with email issues' : held.length ? 'Filed — one already sent' : 'Usage filed and sent')}
          subtitle={result.record.folderName} />
        <div style={{ padding: 16 }}>
          {result.test && (
            <Banner tone="warning">
              Test only. Everything went to {result.sentTo} and nothing to any distributor —
              and the case is not recorded as sent, so the real send is still there to do.
            </Banner>
          )}
          {error && <Banner tone="danger">{error}</Banner>}
          {result.emailError && <Banner tone="danger">{result.emailError}</Banner>}
          {result.heldBackCount > 0 && (
            <Banner tone="warning">{result.heldBackCount} unresolved item{result.heldBackCount === 1 ? ' was' : 's were'} saved to the sheet but not emailed.</Banner>
          )}

          <div style={{ background: 'white', borderRadius: 12, padding: 15, marginBottom: 12, border: `1px solid ${BORDER}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>
              {result.dropboxSkipped ? 'Dropbox filing' : 'Saved to Dropbox'}
            </div>
            {result.dropboxSkipped ? (
              <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
                Dropbox isn't connected, so no files were filed. The case is recorded and each
                distributor still received their sheet by email.
              </div>
            ) : (
              <>
                <div style={{ fontSize: 12, color: NAVY, wordBreak: 'break-all', marginBottom: 8 }}>{result.dropboxPath}</div>
                {result.filesSaved.map(f => (
                  <div key={f} style={{ fontSize: 12, color: TEAL, marginTop: 3 }}>✓ {f}</div>
                ))}
              </>
            )}
          </div>

          {/* The text for the registrar.
              
              A draft, never a send. The app does not know which registrar was
              in the room and their number is not on the booking, so this
              writes the message and hands it to the phone's own messaging app
              — where somebody picks the person and reads it before it goes.
              
              Copy as well as the link, because a rep standing in a corridor
              may want it in WhatsApp rather than a text, and the clipboard
              reaches both. */}
          {/* RHH cases only (Brent, 24 Nov 2026: "we don't need a registrar
              text message for calvary bookings, only for RHH"). */}
          {/* The separate Boost tracking form scan is gone (Brent, 24 Nov 2026:
              "obsolete, as the portal automatically recognises and sends the
              boost usage to where it needs to be"). scan/BoostForm.jsx and
              action=boost-form stay for now, unreachable. */}
          {caseRecord && isRhhCase(caseRecord) && (
            <RegistrarText key={caseRecord.id || caseRecord.folderName}
              caseRecord={caseRecord} booking={result.attendance?.booking || null} user={user} />
          )}
          {/* Holding a loan kit for the next case, priority tags, or where it
              goes now (Brent, 21 Nov 2026). Not for a test send. */}
          {caseRecord?.date && caseRecord?.patientSurname && !result.test && (
            <KitAfterCase user={user} date={caseRecord.date} surname={caseRecord.patientSurname} />
          )}

          {/* Whether the booking was marked. Said either way: silently not
              recording attendance looks identical to recording it. */}
          {result.attendance && (
            <div style={{ background: 'white', borderRadius: 12, padding: 15, marginBottom: 12, border: `1px solid ${BORDER}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>Calendar</div>
              {result.attendance.updated ? (
                <div style={{ fontSize: 12.5, color: NAVY, lineHeight: 1.5 }}>
                  ✓ Booking now reads <strong>{result.attendance.title}</strong>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.5 }}>
                  Attendance not recorded — {result.attendance.reason}. The usage is filed
                  regardless; add your name to the booking by hand if it matters.
                </div>
              )}
            </div>
          )}

          <div style={{ background: 'white', borderRadius: 12, padding: 15, marginBottom: 12, border: `1px solid ${BORDER}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
              {result.test ? 'Test emails — to you only' : 'Distributor emails'}
            </div>
            {result.emails.some(e => e.from) && (
              <div style={{ fontSize: 11, color: MUTED, marginBottom: 8 }}>
                Sent from {result.emails.find(e => e.from)?.from}
                {result.scanAttached
                  ? ' · usage sheet and scanned form attached'
                  : ' · usage sheet only'}
              </div>
            )}
            {!result.scanAttached && result.scanError && (
              <div style={{ fontSize: 11, color: '#856404', marginBottom: 8, lineHeight: 1.5 }}>
                The scanned form was not attached — {result.scanError}.
              </div>
            )}
            {result.emails.length === 0 && <div style={{ fontSize: 13, color: MUTED }}>No emails were sent.</div>}
            {result.emails.map(e => (
              <div key={e.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, padding: '7px 0', borderBottom: '1px solid rgba(26,43,74,0.06)' }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: NAVY }}>{e.name}</div>
                  <div style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>
                    {e.key === 'boost_tracking' ? 'Tracking form only' : `${e.itemCount} item${e.itemCount === 1 ? '' : 's'}`}
                    {e.ok ? (e.test ? ` · to you` : ` · ${e.to.length} recipient${e.to.length === 1 ? '' : 's'}`) : ''}
                  </div>
                  {!e.ok && <div style={{ fontSize: 11, color: e.held ? AMBER_TEXT : '#c0392b', marginTop: 3, lineHeight: 1.45 }}>{e.error}</div>}
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: e.ok ? TEAL : '#c0392b', whiteSpace: 'nowrap' }}>
                  {e.ok ? (e.test ? '✓ Test sent' : '✓ Sent') : e.notice ? 'Not sent' : e.held ? 'Held' : '✕ Failed'}
                </span>
              </div>
            ))}
          </div>

          {held.length > 0 && (
            <button onClick={() => resendFailed({ held: true })} disabled={busy}
              style={{ width: '100%', padding: 14, background: 'white', color: AMBER_TEXT, border: `1px solid ${AMBER_TEXT}`, borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>
              {busy ? 'Sending…' : `Send to ${held.map(e => e.name).join(', ')} anyway`}
            </button>
          )}
          {failed.length > 0 && (
            <button onClick={() => resendFailed()} disabled={busy}
              style={{ width: '100%', padding: 14, background: BLUE, color: 'white', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>
              {busy ? 'Resending…' : `Retry ${failed.length} failed email${failed.length === 1 ? '' : 's'}`}
            </button>
          )}
          <button onClick={startNew} style={{ width: '100%', padding: 14, background: TEAL, color: 'white', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>
            New usage scan
          </button>
          <button onClick={() => { setStep('history'); loadHistory() }} style={{ width: '100%', padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 13, color: MUTED, cursor: 'pointer' }}>
            Back to usage history
          </button>
        </div>
      </div>
    )
  }

  // ── Nothing above matched ──
  //
  // There was a bare `return null` here, which is what turned a missing case
  // into a frozen screen: every guarded branch declined to draw and the
  // component rendered nothing at all. The specific cause is fixed above, but
  // a screen that *can* render nothing is one unforeseen state away from doing
  // it again — and this one is held in a theatre corridor with a signed form
  // in the other hand.
  //
  // So the last word is always a way out. It keeps the pages: starting again
  // should not mean photographing the sheet a second time.
  return (
    <div style={{ padding: 20, maxWidth: 520, margin: '0 auto' }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginBottom: 8 }}>
        Something went wrong reading that
      </div>
      <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.5, marginBottom: 18 }}>
        {error || 'The scan did not come back. Your photographs are still here.'}
      </div>
      <button onClick={() => { setError(''); setStep(pages.length ? 'capture' : 'history') }}
        style={{
          width: '100%', padding: 14, background: TEAL, color: 'white',
          border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700,
          cursor: 'pointer', marginBottom: 10
        }}>
        {pages.length
          ? `Back to the ${pages.length === 1 ? 'photograph' : 'photographs'}`
          : 'Back'}
      </button>
      <button onClick={startNew}
        style={{
          width: '100%', padding: 12, background: 'transparent',
          border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 13,
          color: MUTED, cursor: 'pointer'
        }}>
        Start again
      </button>
    </div>
  )
}

/** One item whose quantity is blank on the form: a box and Use (Aimee, 7 Dec 2026). */
function QuantityEntry({ item, onEnter }) {
  const [value, setValue] = useState('')
  const ok = /^\d{1,2}$/.test(value) && Number(value) >= 1
  return (
    <div data-qty-entry style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 64px auto', gap: 8, alignItems: 'center', marginBottom: 8 }}>
      <span style={{ fontSize: 13, color: NAVY, overflowWrap: 'anywhere' }}>{item.productName || item.description || item.referenceCode || 'Item'}{item.size ? ` · ${item.size}` : ''}</span>
      <input inputMode="numeric" aria-label={`Quantity for ${item.productName || item.description || 'item'}`} value={value}
        onChange={e => setValue(e.target.value.replace(/\D/g, '').slice(0, 2))}
        style={{ minHeight: 40, padding: '6px 8px', borderRadius: 8, border: `1px solid ${colour.line}`, fontSize: 16, boxSizing: 'border-box', width: '100%' }} />
      <button type="button" data-qty-use disabled={!ok} onClick={() => onEnter(value)}
        style={{ minHeight: 40, padding: '0 12px', borderRadius: 8, border: 'none', background: ok ? colour.accent : colour.line, color: 'white', fontWeight: 700, cursor: ok ? 'pointer' : 'default' }}>Use</button>
    </div>
  )
}
