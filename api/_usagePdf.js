// ─── Scan → PDF ───────────────────────────────────────────────────────────────
// The rep may photograph a 2–3 page form or upload a PDF. Dropbox always gets a
// single PDF, so photos are combined and an uploaded PDF passes through as-is.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

// ─── The received stamp (Toni, 20 Nov 2026) ─────────────────────────────────
// "Please get portal to date stamp the resupply sheet with date received and
// uploaded by initials." A small boxed line in the top right of the first
// page — "RECEIVED 20 Nov 2026 · TH" — the way the team stamps paper by hand.
async function addStamp(pdf, lines, { colour = rgb(0.094, 0.604, 0.522), down = 0, size: fontSize = 9 } = {}) {
  const page = pdf.getPages()[0]
  if (!page || !lines?.length) return
  const font = await pdf.embedFont(StandardFonts.HelveticaBold)
  const size = fontSize
  const pad = Math.round(fontSize * 0.6)
  const width = Math.max(...lines.map(l => font.widthOfTextAtSize(l, size))) + pad * 2
  const height = lines.length * (size + 3) + pad * 2 - 3
  const { width: pw, height: ph } = page.getSize()
  const x = pw - width - 14
  const y = ph - height - 10 - down * (height + 6)
  const teal = colour
  page.drawRectangle({ x, y, width, height, color: rgb(1, 1, 1), opacity: 0.92, borderColor: teal, borderWidth: size > 10 ? 2 : 1.2 })
  lines.forEach((l, i) => page.drawText(l, { x: x + pad, y: y + height - pad - size - i * (size + 3) + 2, size, font, color: teal }))
}

/** "20 Nov 2026" in Hobart, and a person's initials from their name. */
// Checked against the usage (Brent, 18 Dec 2026: "marks the resupply paperwork
// as checked and correct digitally"): "RECEIVED & CHECKED 18 Dec 2026 / BY AV",
// and "1 ITEM NOT RECEIVED" under it when the rep marked one.
export function stampLines({ at = new Date(), name = '', checked = false, notReceived = 0, wrong = 0 } = {}) {
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric' }).format(at)
  const initials = String(name).trim().split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('')
  if (!checked) return [`RECEIVED ${day}`, initials ? `UPLOADED BY ${initials}` : 'UPLOADED BY PORTAL']
  const out = [`RECEIVED & CHECKED ${day}`, initials ? `BY ${initials}` : 'BY PORTAL']
  if (notReceived > 0) out.push(`${notReceived} ITEM${notReceived === 1 ? '' : 'S'} NOT RECEIVED`)
  if (wrong > 0) out.push(`${wrong} WRONG ITEM${wrong === 1 ? '' : 'S'}`)
  return out
}

// pages: [{ mediaType: 'image/jpeg' | 'image/png' | 'application/pdf', data: <base64> }]
// stamp: lines drawn in the top right of the first page (a resupply's received stamp).
// corrections: { lines, by, at } — a last page listing what was changed in the
// portal (src/usageCorrections.js, Aimee 7 Dec 2026), so billing from the
// filed form sees what was filed and sent.
export async function buildScanPdf(pages, { stamp, corrections } = {}) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('No pages to build a PDF from')
  }
  const withCorrections = Boolean(corrections?.lines?.length)

  // A single uploaded PDF needs no rebuild — unless it is to be stamped.
  if (pages.length === 1 && pages[0].mediaType === 'application/pdf') {
    if (!stamp && !withCorrections) return Buffer.from(pages[0].data, 'base64')
    const one = await PDFDocument.load(new Uint8Array(Buffer.from(pages[0].data, 'base64')), { ignoreEncryption: true })
    if (stamp) await addStamp(one, stamp)
    if (withCorrections) await addCorrectionsPage(one, corrections)
    return Buffer.from(await one.save())
  }

  const pdf = await PDFDocument.create()
  pdf.setProducer('TechnoMed Staff Portal')
  pdf.setCreationDate(new Date())

  for (const page of pages) {
    const bytes = Buffer.from(page.data, 'base64')

    if (page.mediaType === 'application/pdf') {
      const source = await PDFDocument.load(bytes)
      const copied = await pdf.copyPages(source, source.getPageIndices())
      copied.forEach(p => pdf.addPage(p))
      continue
    }

    const image = page.mediaType === 'image/png'
      ? await pdf.embedPng(bytes)
      : await pdf.embedJpg(bytes)

    // A4 portrait, image scaled to fit with a small margin.
    const sheet = pdf.addPage([595.28, 841.89])
    const margin = 18
    const maxW = sheet.getWidth() - margin * 2
    const maxH = sheet.getHeight() - margin * 2
    const scale = Math.min(maxW / image.width, maxH / image.height, 1)
    const w = image.width * scale
    const h = image.height * scale
    sheet.drawImage(image, {
      x: (sheet.getWidth() - w) / 2,
      y: (sheet.getHeight() - h) / 2,
      width: w,
      height: h
    })
  }

  if (stamp) await addStamp(pdf, stamp)
  if (withCorrections) await addCorrectionsPage(pdf, corrections)
  return Buffer.from(await pdf.save())
}

/** Words that fit a width, split at spaces (a long code breaks where it must). */
function wrap(text, font, size, width) {
  const out = []
  let line = ''
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue }
    if (line) out.push(line)
    line = word
    while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
      let cut = line.length - 1
      while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--
      out.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  if (line) out.push(line)
  return out
}

// Standard fonts only carry WinAnsi: anything else becomes a plain stand-in.
const ansi = t => String(t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/\u00d7/g, 'x').replace(/[^\x20-\x7e\u00a0-\u00ff]/g, '?')

async function addCorrectionsPage(pdf, { lines, by = '', at = new Date(), title = 'Corrections made in the portal', intro = '' }) {
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const teal = rgb(0.094, 0.604, 0.522)
  const ink = rgb(0.1, 0.12, 0.16)
  const W = 595.28; const H = 841.89; const M = 48
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric' }).format(at)
  let page = pdf.addPage([W, H])
  let y = H - M
  page.drawText(ansi(title), { x: M, y: y - 16, size: 16, font: bold, color: teal })
  y -= 34
  for (const l of wrap(ansi(intro || `Read off the form above, then corrected on the review screen${by ? ` by ${by}` : ''} on ${day}. The usage was filed and sent as corrected.`), font, 10, W - M * 2)) {
    page.drawText(l, { x: M, y, size: 10, font, color: ink }); y -= 14
  }
  y -= 10
  for (const entry of lines) {
    const rows = wrap(ansi(entry), font, 10.5, W - M * 2 - 14)
    if (y - rows.length * 15 < M) { page = pdf.addPage([W, H]); y = H - M }
    page.drawText('-', { x: M, y, size: 10.5, font: bold, color: teal })
    for (const r of rows) { page.drawText(r, { x: M + 14, y, size: 10.5, font, color: ink }); y -= 15 }
    y -= 4
  }
}

// ─── The amended mark (Brent, 15 Dec 2026) ──────────────────────────────────
// "It needs an amended mark on the scanned form in Dropbox." A usage
// corrected after it went: a red AMENDED stamp on the first page (a second
// amendment's sits under the first) and a last page saying what changed, who
// and when. The form itself is left readable underneath.
export function amendedStampLines({ at = new Date(), name = '', n = 1 } = {}) {
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric' }).format(at)
  const initials = String(name).trim().split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('')
  return [`AMENDED${n > 1 ? ` (${n})` : ''} ${day}`, `${initials ? `BY ${initials} - ` : ''}SEE END OF FORM`]
}

export async function markAmended(pdfBytes, { lines = [], by = '', at = new Date(), n = 1 } = {}) {
  const pdf = await PDFDocument.load(new Uint8Array(pdfBytes), { ignoreEncryption: true })
  const red = rgb(0.75, 0.16, 0.13)
  await addStamp(pdf, amendedStampLines({ at, name: by, n }), { colour: red, down: Math.max(0, n - 1), size: 14 })
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Hobart', day: 'numeric', month: 'short', year: 'numeric' }).format(at)
  await addCorrectionsPage(pdf, {
    lines: lines.length ? lines : ['A new scan of the form; no change to the items'],
    by, at,
    title: `Amendment ${n} - ${day}`,
    intro: `This usage was amended in the portal after it was sent${by ? `, by ${by}` : ''}, on ${day}. A correction went to the distributors below; the corrected sheet is filed beside this form.`
  })
  return Buffer.from(await pdf.save())
}
