// ─── A usage line against the distributor's price list (Brent, 18 Nov 2026) ──
// "… to cross check when usages are sent." Each scanned line's product code is
// looked up in the price lists the portal keeps (api/_priceStore.js):
//
//   listed            on its distributor's list — the rebate code and range come
//                     from the list (the rebate code fills a blank one);
//   other-distributor on another distributor's list only — the line is
//                     probably going to the wrong company, so it goes to review;
//   not-listed        on no list — likely a misread code; said, with the
//                     nearest code on that distributor's list if one is a
//                     single character away. Not stopped: lists are not
//                     complete (Boost, some KT ranges).
//   no-list           the distributor has no list in the portal — nothing said.
//
// Never a price: this is shown to reps. Pure, so the server and tests share it.

export const DISTRIBUTOR_LISTS = {
  signus: ['signus'],
  e4: ['e4'],
  globus: ['globus'],
  device: ['device'],
  kt: ['kt-private', 'kt-rhh'],
  dtbv: ['kt-private']
}
const LABELS = {
  signus: 'Signus', e4: 'E4 Surgical', globus: 'Globus Medical', device: 'Device Technologies', kt: 'KT Medical', dtbv: 'KT Medical'
}

export const codeKey = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Code → every list line carrying it. */
export function indexPriceBook(book) {
  const index = new Map()
  for (const [list, rows] of Object.entries(book?.lists || {})) {
    for (const r of rows || []) {
      const k = codeKey(r.code)
      if (!k) continue
      if (!index.has(k)) index.set(k, [])
      index.get(k).push({ list, row: r })
    }
  }
  return index
}

const distributorOfList = list => Object.keys(DISTRIBUTOR_LISTS).find(d => d !== 'dtbv' && DISTRIBUTOR_LISTS[d].includes(list))

/** One character changed, added or dropped. */
function oneApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  // Two neighbouring characters swapped (Brent, 11 Dec 2026: the fascial blade
  // read SEA-MM2-000321 for SEA-MM2-000231).
  if (a.length === b.length) {
    const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter(i => i >= 0)
    if (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return true
  }
  let i = 0, j = 0, edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++edits > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else { i++; j++ }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

// ─── A misread code is put right from the list (Brent, 27 Nov 2026) ─────────
// "We can't have the portal having incorrect codes … I don't want the staff to
// have to override the incorrect codes. The codes should just be right." Ben's
// Rowley usage: the rod sticker read AB0805-00-150 — the list has AB0855-00150
// — so the resupply of AB0855-00150 matched nothing. A code not on its
// distributor's list is replaced by the one list code it can only have been:
//   - the same letters and digits in another layout (hyphens, spaces);
//   - one character changed, added or dropped;
//   - the read code is the start of it (a suffix like "R/R" missed);
// and only when exactly one list code fits — two candidates, nothing changes
// and the line says "check the code" as before. A listed code is written as
// the list writes it. The code as read is kept on the line (`codeAsRead`).
// A code read short (Brent, 10 Dec 2026: Mariner "SEA-MF1-2550" for the list's
// SEA-MF1-255050, 5.50 x 50): the list code that starts with the same family
// (the code before its last hyphen), holds the read characters in order, and
// whose description gives the same sizes as the line's own words — one only.
// An angle (7°, 7 deg) is not a size, and a short all-digit family ("84" of
// KT's "84-53" for 84-5306, 15 x 13 x 6mm) is enough when the sizes agree.
const sizesIn = text => [...new Set((String(text || '').replace(/\d+(?:\.\d+)?\s*(?:°|deg\w*)/gi, ' ').match(/\d+(?:\.\d+)?/g) || []).map(Number))].sort((a, b) => a - b).join(',')
function shortRead(code, rk, rowDescription, words) {
  const family = codeKey(String(code).replace(/-[^-]*$/, ''))
  const k = codeKey(code)
  if ((family.length < 4 && !/^\d{2,}$/.test(family)) || k.length < 4 || !rk.startsWith(family)) return false
  let i = 0
  for (const ch of rk) if (ch === k[i]) i++
  if (i < k.length) return false
  const want = sizesIn(words)
  return want.split(',').length >= 2 && want === sizesIn(rowDescription)
}

/** Letters that a sticker's digits are misread as, folded to the digit. */
const lookAlike = k => k.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/B/g, '8').replace(/S/g, '5').replace(/Z/g, '2')

/** A hyphenated code with leading zeros off its last part, or '' ("55-ST-005120" → "55ST|5120"). */
function unpadded(code) {
  const parts = String(code || '').toUpperCase().split(/[-\s]+/).filter(Boolean)
  if (parts.length < 2) return ''
  const last = parts.pop().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '')
  const head = parts.join('').replace(/[^A-Z0-9]/g, '')
  return head && last ? `${head}|${last}` : ''
}

export function listedCodeFor(code, dist, book, index = indexPriceBook(book), { hospital = '', words = '', named = words } = {}) {
  const k = codeKey(code)
  if (!k || !book) return null
  const d = dist === 'device_boost' ? 'device' : dist
  const lists = (DISTRIBUTOR_LISTS[d] || []).filter(l => (book.lists?.[l] || []).length)
  if (!lists.length) return null
  const rank = l => ((hospital === 'RHH') === (l === 'kt-rhh') ? 0 : 1)
  const exact = (index.get(k) || []).filter(h => lists.includes(h.list)).sort((a, b) => rank(a.list) - rank(b.list))
  if (exact.length) return { code: exact[0].row.code, how: 'exact' }
  // The line's own words name a list code (Brent, 11 Dec 2026: a DTBV graft
  // read with its allograft ID as the code, "barcode DTBVCBM10014" beside it).
  if (named) {
    const hits = new Map()
    for (const t of String(named).match(/[A-Z0-9][A-Z0-9.\-/]{4,}/gi) || []) {
      const hit = (index.get(codeKey(t)) || []).find(h => lists.includes(h.list))
      if (hit) hits.set(codeKey(t), hit.row.code)
    }
    if (hits.size === 1) return { code: [...hits.values()][0], how: 'corrected' }
  }
  const found = new Map()
  // A sticker read with letters for look-alike digits, or a suffix the list
  // leaves off (Brent, 16 Dec 2026: the Diplomat K-wire read "MACNITIB470 R/R"
  // — I for 1, B for 8 — and went unpriced: "you cannot have these errors
  // popping up"). Both sides are compared with O/I/L/B/S/Z as 0/1/1/8/5/2,
  // and with a trailing "R/R" off the read code; still one list code only.
  const bare = codeKey(String(code).replace(/[\s/-]*R\s*\/\s*R\s*$/i, ''))
  const lk = lookAlike(bare)
  for (const l of lists) {
    for (const r of book.lists[l]) {
      const rk = codeKey(r.code)
      if (!rk) continue
      if (bare.length >= 6 && (bare === rk || lookAlike(rk) === lk || lookAlike(rk) === lookAlike(k))) { found.set(rk, r.code); continue }
      if (oneApart(k, rk) || (k.length >= 6 && rk.startsWith(k) && rk.length - k.length <= 3)) found.set(rk, r.code)
      // The maker's prefix left off (Brent, 10 Dec 2026: "12-1065" for SEA-12-1065).
      else if (k.length >= 5 && rk.endsWith(k) && /^\d?[A-Z]{2,4}$/.test(rk.slice(0, rk.length - k.length))) found.set(rk, r.code)
      // Zeros padded into the last part (Brent, 11 Dec 2026: a Reform rod read
      // "55-ST-005120" for the list's 55-ST-5120).
      else if (unpadded(code) && unpadded(code) === unpadded(r.code)) found.set(rk, r.code)
    }
  }
  // Two near codes (Brent, 11 Dec 2026: "AB0955-00.06" fits both the 60 and
  // the 65mm curved rod): the one whose description holds the line's sizes.
  if (found.size > 1 && words) {
    const want = sizesIn(words).split(',').filter(Boolean)
    const rows = new Map()
    for (const l of lists) for (const r of book.lists[l]) if (found.has(codeKey(r.code))) rows.set(codeKey(r.code), r)
    const fits = [...found.keys()].filter(rk => {
      const have = sizesIn(rows.get(rk)?.description).split(',')
      return want.length && want.every(w => have.includes(w))
    })
    if (fits.length === 1) return { code: found.get(fits[0]), how: 'corrected' }
  }
  if (found.size !== 1 && String(code).includes('-') && words) {
    found.clear()
    for (const l of lists) {
      for (const r of book.lists[l]) {
        const rk = codeKey(r.code)
        if (rk && rk !== k && shortRead(code, rk, r.description, words)) found.set(rk, r.code)
      }
    }
  }
  // A code printed short and finished by hand (Brent, 15 Dec 2026: KT's
  // Forza XP sticker prints "REF: 28-31__"; the rep wrote the height, "065",
  // for 28-3140, 6.5 x 10 x 24mm Lordotic). The list codes that share the
  // printed start (four characters at least, half the code) and whose
  // description gives exactly the line's sizes — the longest shared start,
  // one code only.
  if (found.size !== 1 && words) {
    const want = sizesIn(words)
    if (want.split(',').length >= 2) {
      const common = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n }
      let best = 0
      const hits = new Map()
      for (const l of lists) {
        for (const r of book.lists[l]) {
          const rk = codeKey(r.code)
          if (!rk || rk === k) continue
          const n = common(k, rk)
          if (n < 4 || n < Math.ceil(rk.length / 2) || sizesIn(r.description) !== want) continue
          if (n > best) { best = n; hits.clear() }
          if (n === best) hits.set(rk, r.code)
        }
      }
      if (hits.size === 1) return { code: [...hits.values()][0], how: 'corrected' }
    }
  }
  if (found.size !== 1) return null
  return { code: [...found.values()][0], how: 'corrected' }
}

/**
 * The check for one usage line.
 * @param item  { referenceCode, distributorKey }
 * @param book  { lists } from loadPriceBook
 * @param index from indexPriceBook(book)
 * @param hospital 'RHH' | 'CLV' — KT prices differ, so its RHH list is preferred at the RHH
 */
export function priceCheckItem(item, book, index, { hospital = '' } = {}) {
  const code = String(item?.referenceCode || '').trim()
  const k = codeKey(code)
  const dist = item?.distributorKey && item.distributorKey !== 'null' ? (item.distributorKey === 'device_boost' ? 'device' : item.distributorKey) : ''
  if (!k) return { status: 'no-code' }
  const lists = DISTRIBUTOR_LISTS[dist] || []
  const held = lists.filter(l => (book?.lists?.[l] || []).length)
  const hits = index.get(k) || []
  // KT: the RHH list at the RHH, the private list everywhere else.
  const rank = h => ((hospital === 'RHH') === (h.list === 'kt-rhh') ? 0 : 1)
  const ours = hits.filter(h => lists.includes(h.list)).sort((a, b) => rank(a) - rank(b))
  if (ours.length) {
    const r = ours[0].row
    return { status: 'listed', code, list: ours[0].list, rebate: r.rebate && !/no rebate/i.test(r.rebate) ? r.rebate : '', range: r.range, description: r.description }
  }
  if (hits.length) {
    const other = distributorOfList(hits[0].list)
    if (other && other !== dist) return { status: 'other-distributor', code, distributorKey: other, distributor: LABELS[other], range: hits[0].row.range }
  }
  if (!held.length) return { status: 'no-list', code }
  let near = ''
  for (const l of held) {
    for (const r of book.lists[l]) {
      if (oneApart(k, codeKey(r.code))) { near = r.code; break }
    }
    if (near) break
  }
  return { status: 'not-listed', code, distributor: LABELS[dist] || '', ...(near ? { near } : {}) }
}

/** Every line of a case, checked; the rebate code filled from the list where blank. */
export function priceCheckCase(items = [], book, { hospital = '' } = {}) {
  if (!book) return items
  const index = indexPriceBook(book)
  return items.map(it0 => {
    if (it0.excluded) return it0
    const it = withListedCode(it0, book, index, { hospital })
    const check = priceCheckItem(it, book, index, { hospital })
    if (it.codeAsRead && check.status === 'listed') check.correctedFrom = it.codeAsRead
    const next = { ...it, priceCheck: check }
    if (check.status === 'listed' && check.rebate && !String(it.rebateCode || '').trim()) next.rebateCode = check.rebate
    if (check.status === 'other-distributor') {
      const why = `code is on ${check.distributor}'s price list`
      next.manualReview = true
      next.resolved = false
      next.reviewReasons = [...new Set([...(it.reviewReasons || []), why])]
    }
    return next
  })
}

/** The line with its code as the list writes it, or put right from the list. */
export function withListedCode(it, book, index = indexPriceBook(book), { hospital = '' } = {}) {
  const words = [it?.description, it?.size].filter(Boolean).join(' ')
  const named = [it?.productName, it?.description, it?.size].filter(Boolean).join(' ')
  const fix = listedCodeFor(it?.referenceCode, it?.distributorKey, book, index, { hospital, words, named })
  if (!fix || fix.code === it.referenceCode) return it
  if (fix.how === 'exact') return { ...it, referenceCode: fix.code }
  return { ...it, referenceCode: fix.code, codeAsRead: it.codeAsRead || it.referenceCode }
}

/** A saved case's items with their codes as the list has them — for matching. */
export function withListedCodes(record, book, { hospital = '' } = {}) {
  if (!book || !record) return record
  const index = indexPriceBook(book)
  return { ...record, items: (record.items || []).map(it => (it.excluded ? it : withListedCode(it, book, index, { hospital: hospital || record.hospital }))) }
}

/** The one line the review shows under an item, while its code is the one checked. */
export function priceCheckLine(item) {
  const c = item?.priceCheck
  if (!c || codeKey(c.code) !== codeKey(item.referenceCode)) return null
  if (c.status === 'listed' && c.correctedFrom) return { tone: 'ok', text: `Code put right from the price list (read as ${c.correctedFrom})${c.range ? ` · ${c.range}` : ''}${c.rebate ? ` · ${c.rebate}` : ''}` }
  if (c.status === 'listed') return { tone: 'ok', text: `On the price list${c.range ? ` · ${c.range}` : ''}${c.rebate ? ` · ${c.rebate}` : ''}` }
  if (c.status === 'other-distributor') return { tone: 'warn', text: `This code is on ${c.distributor}'s price list, not this distributor's.`, move: c.distributorKey, moveLabel: `Send to ${c.distributor}` }
  if (c.status === 'not-listed') return { tone: 'warn', text: `Not on ${c.distributor || 'the distributor'}'s price list — check the code.`, near: c.near }
  return null
}

// ─── A resupply paper against the price lists (Brent, 19 Nov 2026) ───────────
// "The resupply scanner must use the list also." Every line of a docket or
// packing slip is checked the same way as a usage line. Two things more:
//   - a paper whose distributor was not recognised takes the one most of its
//     codes are listed under (`infer`, only on the first read — a person who
//     cleared the choice is not overruled);
//   - when most checked lines sit on one other distributor's list, the paper
//     is probably from them: `listSuggests` says so for the screen to offer.
// Advisory, never a stop, and never a price.

export function priceCheckResupply(resupply, book, { hospital = '', infer = false, nameOf = k => LABELS[k] || k } = {}) {
  if (!book || !resupply) return resupply
  const index = indexPriceBook(book)
  let { distributorKey } = resupply
  let distributor = resupply.distributor
  const tally = keys => {
    const n = {}
    for (const k of keys) if (k) n[k] = (n[k] || 0) + 1
    const [best, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0] || []
    return best && count * 2 > keys.length ? best : ''
  }
  if (infer && !distributorKey) {
    const owners = resupply.lines.map(l => {
      const hits = index.get(codeKey(l.referenceCode)) || []
      const owners = [...new Set(hits.map(h => distributorOfList(h.list)).filter(Boolean))]
      return owners.length === 1 ? owners[0] : ''
    }).filter(Boolean)
    const found = tally(owners)
    if (found) { distributorKey = found; distributor = nameOf(found) }
  }
  const lines = resupply.lines.map(l0 => {
    const l = withListedCode({ ...l0, distributorKey }, book, index, { hospital })
    const { distributorKey: _d, ...line } = l
    const check = priceCheckItem({ referenceCode: line.referenceCode, distributorKey }, book, index, { hospital })
    if (line.codeAsRead && check.status === 'listed') check.correctedFrom = line.codeAsRead
    return { ...line, priceCheck: check }
  })
  const checked = lines.filter(l => ['listed', 'other-distributor', 'not-listed'].includes(l.priceCheck.status))
  const elsewhere = tally(checked.map(l => (l.priceCheck.status === 'other-distributor' ? l.priceCheck.distributorKey : '')))
  return {
    ...resupply,
    distributorKey,
    distributor,
    ...(distributorKey !== resupply.distributorKey ? { distributorFromList: true } : {}),
    lines,
    listSuggests: elsewhere && checked.length ? { distributorKey: elsewhere, distributor: nameOf(elsewhere) } : null
  }
}

// ─── Not ours, and the codes the rep confirms (Brent, 15 Dec 2026) ──────────
// "I gave you the price list as a single source of truth, if the codes do not
// exist in the price list they are not ours and should be excluded" — Tulip's
// usage had several hospital products the team had to exclude one by one.
// A line the reader gave no distributor (its words name none of ours):
//   - its code on one of our lists → that distributor's line;
//   - one small slip from one distributor's list code → that code, put right;
//   - otherwise, with a code, it is not ours: left off the usage silently
//     (kept on the record as `notOurs`). A line with no code stays to review —
//     nothing to judge it by.
// A line naming one of our systems is never dropped, listed or not.
export function splitNotOurs(items = [], book, { hospital = '' } = {}) {
  if (!book) return { items, notOurs: [] }
  const index = indexPriceBook(book)
  const keep = []
  const notOurs = []
  for (const it of items) {
    const dist = it?.distributorKey && it.distributorKey !== 'null' ? it.distributorKey : ''
    const k = codeKey(it?.referenceCode)
    if (it?.excluded || dist || !k) { keep.push(it); continue }
    const owners = [...new Set((index.get(k) || []).map(h => distributorOfList(h.list)).filter(Boolean))]
    let owner = owners.length === 1 ? owners[0] : ''
    let line = it
    if (!owner && !owners.length) {
      const words = [it.description, it.size].filter(Boolean).join(' ')
      const fits = Object.keys(DISTRIBUTOR_LISTS).filter(d => d !== 'dtbv')
        .map(d => [d, listedCodeFor(it.referenceCode, d, book, index, { hospital, words, named: '' })])
        .filter(([, fix]) => fix)
      if (fits.length === 1) {
        owner = fits[0][0]
        line = { ...it, referenceCode: fits[0][1].code, codeAsRead: it.codeAsRead || it.referenceCode }
      }
    }
    if (owners.length > 1) { keep.push(it); continue }
    if (!owner) { notOurs.push(it); continue }
    const reasons = (line.reviewReasons || []).filter(r => r !== 'distributor not identified')
    keep.push({ ...line, distributorKey: owner, distributor: LABELS[owner] || owner, reviewReasons: reasons, manualReview: reasons.length > 0 })
  }
  return { items: keep, notOurs }
}

/**
 * The lines the rep must confirm before the usage goes (Brent, 15 Dec 2026:
 * "Auto correct and tell the rep they have the code wrong and the portal has
 * corrected it. Verify with rep before they continue"; an unlisted code that
 * names one of ours: "Keep it ask the rep"). `kind` is 'corrected' or
 * 'unlisted'. A line the rep has answered carries `codeChecked`.
 */
export function codesToConfirm(items = []) {
  const out = []
  for (const it of items) {
    if (!it || it.excluded || it.codeChecked) continue
    if (it.codeAsRead && it.referenceCode && codeKey(it.codeAsRead) !== codeKey(it.referenceCode)) {
      out.push({ id: it.id, kind: 'corrected', from: it.codeAsRead, to: it.referenceCode })
      continue
    }
    const c = it.priceCheck
    if (c?.status === 'not-listed' && codeKey(c.code) === codeKey(it.referenceCode)) {
      out.push({ id: it.id, kind: 'unlisted', code: it.referenceCode, distributor: c.distributor || '' })
    }
  }
  return out
}
