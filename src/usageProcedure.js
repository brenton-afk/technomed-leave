// Shared by api/_usageCase.js (the folder name) and the review screen's preview.

// ─── The procedure as a label, not a description (Brent, 5 Nov 2026) ─────────
// "You don't need a full op description including hyphens. Just use the
// keywords/acronyms: PLIF, ACDF, Fixation, TLIF, ALIF, Boost UF." A folder
// called Smith_05112026_Thani_C5-6-anterior-cervical-discectomy-and-fusion_CLV
// is a line nobody can scan in Dropbox. Every keyword the operation (or, for
// Boost, the implants used) mentions, in this order, joined by "+".
export const PROCEDURE_KEYWORDS = [
  ['ACDF', /\bacdf\b|anterior\s+cervical\s+disc\w*(\s+(and|&|\+))?\s+fusion/i],
  ['ALIF', /\balif\b|anterior\s+lumbar\s+interbody/i],
  ['PLIF', /\bplif\b|posterior\s+lumbar\s+interbody/i],
  ['TLIF', /\btlif\b|transforaminal/i],
  ['Fixation', /fixation|\bfixate|\bpsf\b|pedicle\s+screw|instrument(ed|ation)|stabili[sz]ation|posterior\s+(spinal\s+)?fusion|percutaneous\s+screw/i],
  ['Boost UF', /\bboost\b|ultrafib/i]
]
const LEVEL = /^[CTLS]\d{1,2}([-/]?[CTLS]?\d{1,2})*$/i

export function procedureLabel(procedure, items = []) {
  const text = String(procedure ?? '').trim()
  const used = items.map(i => `${i?.productName || ''} ${i?.referenceCode || ''}`).join(' ')
  const found = PROCEDURE_KEYWORDS
    .filter(([name, re]) => re.test(text) || (name === 'Boost UF' && /\bboost\b|ultrafib|ABT-AB/i.test(used)))
    .map(([name]) => name)
  if (found.length) return found.join('+')
  // Nothing on the list: an acronym the form used (XLIF, OLIF…), else the
  // first two words — short either way, never the whole description.
  const words = text.replace(/[^A-Za-z0-9/ -]/g, ' ').split(/\s+/).filter(w => w && !LEVEL.test(w))
  const acronym = words.find(w => /^[A-Z]{3,6}$/.test(w))
  return acronym || words.slice(0, 2).join(' ')
}

