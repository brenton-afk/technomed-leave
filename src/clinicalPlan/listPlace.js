// ─── Where we are on the hospital's list ─────────────────────────────────────
// The hospital rings about four o'clock the afternoon before and reads out the
// running order. What comes back is not "our cases, in order" — it is the whole
// theatre list, most of which is nothing to do with us:
//
//   Mr JPW, Thursday, RHH
//     1. PLIF — KT Medical kit, their rep, we are not needed
//     2. Pennant — ours, so about one o'clock
//
// The first thing built here let the team move our own cases past each other,
// which cannot say that at all. Pennant is our only case at RHH that day, so
// there is nothing to move it past, and the fact that matters — second up,
// behind something we are not at, so nobody drives in for eight o'clock — had
// nowhere to live.
//
// So the fact is recorded against the case:
//
//   · which number we are on that hospital's list
//   · whether it is the morning list or the afternoon list
//   · when we are wanted, if anybody said
//   · what is ahead of us, in words, when it explains the wait
//
// Written into the booking's own notes as one labelled line, the same as every
// other field. The calendar is the record; there is no second copy of the
// running order to disagree with it, and the line reads plainly in Google for
// anybody looking there rather than at the app.

/** The sessions a list runs in. A day can have both, with different orders. */
export const SESSIONS = [
  { id: 'morning', label: 'Morning', short: 'AM' },
  { id: 'afternoon', label: 'Afternoon', short: 'PM' }
]

const SESSION_IDS = SESSIONS.map(s => s.id)

/** 1 → "1st". The team says "first up", "second up"; the card should too. */
export function ordinal(n) {
  const number = Number(n)
  if (!Number.isInteger(number) || number < 1) return ''
  // 11th, 12th and 13th break the pattern the last digit would otherwise give.
  const teens = number % 100
  if (teens >= 11 && teens <= 13) return `${number}th`
  return `${number}${({ 1: 'st', 2: 'nd', 3: 'rd' })[number % 10] || 'th'}`
}

/** Nothing recorded at all, which is the normal state until somebody rings. */
const EMPTY = place => !place
  || (!place.position && !place.session && !place.from && !place.ahead)

const SEPARATOR = ' · '

/**
 * The one line that goes in the booking's notes.
 *
 * Deliberately readable rather than compact. Half the team reads these bookings
 * in Google Calendar on a phone rather than in the app, and a packed field of
 * codes would be worse for them than the WhatsApp message this replaces.
 */
export function formatListPlace(place) {
  if (EMPTY(place)) return ''
  const parts = []
  if (place.position) parts.push(ordinal(place.position))
  if (place.session) {
    parts.push(SESSIONS.find(s => s.id === place.session)?.label.toLowerCase() || '')
  }
  if (place.from) parts.push(`from ${place.from}`)
  if (place.ahead) parts.push(place.ahead)
  return parts.filter(Boolean).join(SEPARATOR)
}

/**
 * Reads that line back.
 *
 * Forgiving about what it is given, because the line is meant to be editable by
 * hand in Google — somebody typing "List: 2nd, afternoon" should not lose it for
 * using a comma. Anything that cannot be placed is kept whole as `ahead`, which
 * is where free words belong, rather than dropped.
 */
export function parseListPlace(line) {
  const text = String(line || '').trim()
  if (!text) return null

  const place = { position: null, session: null, from: '', ahead: '' }
  const leftovers = []

  // Split on what this writes, and on the commas somebody types instead. Not
  // on dashes: "after a PLIF — KT Medical, not ours" is one explanation, and
  // breaking it at the dash rewrote the words the team had chosen.
  for (const raw of text.split(/\s*[·|;]\s*|,\s+/)) {
    const part = raw.trim()
    if (!part) continue

    // "2nd", "2nd on the list", or a bare "2".
    const position = /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+(?:on\s+the\s+list|up))?$/i.exec(part)
    if (position && !place.position) {
      place.position = Number(position[1])
      continue
    }

    const session = SESSIONS.find(s =>
      new RegExp(`^(?:${s.id}|${s.short}|${s.id}\\s+list)$`, 'i').test(part))
    if (session && !place.session) {
      place.session = session.id
      continue
    }

    const from = /^(?:from|at|about|approx\.?|around)\s+(.+)$/i.exec(part)
    if (from && !place.from) {
      place.from = from[1].trim()
      continue
    }

    leftovers.push(part)
  }

  place.ahead = leftovers.join(', ')
  return EMPTY(place) ? null : place
}

/**
 * Tidies whatever came off a form into what gets stored.
 *
 * A position of nought or a session nobody offers is dropped rather than
 * corrected — a running order the app quietly invented is worse than a blank
 * one, because nobody would know to check it.
 */
export function cleanListPlace(given = {}) {
  const position = Number(given.position)
  const place = {
    position: Number.isInteger(position) && position >= 1 && position <= 40 ? position : null,
    session: SESSION_IDS.includes(given.session) ? given.session : null,
    from: String(given.from || '').trim().slice(0, 20),
    ahead: String(given.ahead || '').trim().slice(0, 120)
  }
  return EMPTY(place) ? null : place
}

/**
 * How the card says it.
 *
 * The position leads, because it is the part that decides what time somebody
 * gets out of bed. The words about what is ahead are returned separately: they
 * are an explanation, not part of the fact, and they read as a second line.
 *
 * @returns {{headline: string, ahead: string}|null}
 */
export function describeListPlace(place) {
  if (EMPTY(place)) return null
  const bits = []
  if (place.position) bits.push(`${ordinal(place.position)} on the list`)
  if (place.session) bits.push(SESSIONS.find(s => s.id === place.session)?.short || '')
  if (place.from) bits.push(`from ${place.from}`)
  return { headline: bits.filter(Boolean).join(SEPARATOR), ahead: place.ahead || '' }
}

/**
 * Cases in the order the lists run.
 *
 * Morning before afternoon, then by position, then by whatever order they were
 * already in. A case nobody has rung about yet falls in behind the ones they
 * have — a known place is worth more than an assumed one — and keeps its order
 * among the other unplaced cases. Nothing known at all counts as the morning,
 * which is where a list starts and where the day was laid out before any of
 * this existed.
 */
export function bySession(cases = []) {
  const rank = c => {
    const place = c?.listPlace
    const session = place?.session === 'afternoon' ? 1 : 0
    return [place?.session ? session : 0, place?.position || Number.MAX_SAFE_INTEGER]
  }
  return cases
    .map((c, index) => ({ c, index, rank: rank(c) }))
    .sort((a, b) =>
      a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.index - b.index)
    .map(entry => entry.c)
}

const LIST_LINE = /^\s*list\s*[:\-–]\s*.*$/gim

/**
 * Puts the line into a booking's notes, replacing whatever was there.
 *
 * Appended rather than written at the top. The notes open with the labelled
 * fields the team has typed for years — Surg, Pt, Hosp — and pushing a line
 * above them would rearrange every booking in Google for a fact that changes
 * daily. Passing nothing takes the line out, which is how a list order given
 * wrongly gets undone.
 */
export function withListPlace(description, place) {
  const body = String(description || '').replace(/\r\n?/g, '\n')
    .replace(LIST_LINE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const line = formatListPlace(place)
  if (!line) return body
  return body ? `${body}\nList: ${line}` : `List: ${line}`
}

// ─── Reading what is ahead of us ─────────────────────────────────────────────
// "It should be able to deduce from the information in the bookings what the
// cases are in front of it. For example within patient Whiteley the information
// says 'After two cranis and a discectomy' — that means you can put 1.
// Craniotomy, 2. Craniotomy, 3. Discectomy in the list order page and then our
// cases, rather than '3 cases that aren't ours'. I will ensure the team put
// good amounts of information into the portal when they are getting list
// orders."
//
// The team already writes this down. It was being kept as one line of prose and
// shown as one line of prose, which is accurate and not much use — a theatre
// list is a sequence, and "two cranis and a discectomy" is three places in it.
//
// Read, never invented. A phrase this does not recognise stays as the prose it
// was rather than becoming a case with a made-up name, and a count with no
// procedure attached becomes an unnamed case rather than nothing.

/** Numbers as the team writes them. */
const COUNTS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10
}

/**
 * What the theatre actually calls them, and what we should write.
 *
 * The short forms are the point — nobody types "craniotomy" into a phone at
 * half past four while a hospital reads out a list. Longest first, so "micro
 * discectomy" is not read as "discectomy" with "micro" left over.
 */
const PROCEDURES = [
  [/\bmicro\s*disc(?:ectom(?:y|ies))?\b/i, 'Microdiscectomy'],
  // Brent, 1 Dec 2026: "1. transphenoidal" was read as an unnamed case.
  [/\btrans\s*-?\s*sphen\w*|\bpituitar(?:y|ies)\b/i, 'Transphenoidal'],
  [/\bcrani(?:o|os|s|otom(?:y|ies)|ectom(?:y|ies))?\b/i, 'Craniotomy'],
  [/\bdisc(?:ectom(?:y|ies)|s)?\b/i, 'Discectomy'],
  [/\blami(?:nectom(?:y|ies)|s)?\b/i, 'Laminectomy'],
  [/\bdecompress(?:ion|ions)?\b/i, 'Decompression'],
  [/\bacdf?s?\b/i, 'ACDF'],
  [/\bplifs?\b/i, 'PLIF'],
  [/\btlifs?\b/i, 'TLIF'],
  [/\balifs?\b/i, 'ALIF'],
  [/\bfusions?\b/i, 'Fusion'],
  [/\bshunts?\b/i, 'Shunt'],
  [/\bbiops(?:y|ies)\b/i, 'Biopsy'],
  [/\bwashouts?\b/i, 'Washout'],
  [/\btum(?:our|or)s?\b/i, 'Tumour'],
  [/\bspines?\b/i, 'Spine case'],
  [/\bhips?\b/i, 'Hip'],
  [/\bknees?\b/i, 'Knee'],
  [/\bscopes?\b|\barthroscop(?:y|ies)\b/i, 'Arthroscopy'],
  [/\bcases?\b|\blists?\b/i, 'Case']
]

/** The leading word "after"/"behind" and friends, which say nothing about what. */
const LEAD_IN = /^\s*(?:we\s+are\s+)?(?:after|behind|following|comes?\s+after|on\s+after)\s+/i

/**
 * The cases ahead of ours, named, in the order they run.
 *
 * "After two cranis and a discectomy" → Craniotomy, Craniotomy, Discectomy.
 *
 * Empty where nothing is recognised, which is the signal to say how many
 * rather than what — a theatre list with a name invented onto it is worse than
 * one that admits it does not know.
 *
 * @param {string} text the free words from a list-order line
 * @returns {string[]} one entry per case, in order
 */
export function casesAhead(text) {
  const said = String(text || '').trim().replace(LEAD_IN, '')
  if (!said) return []

  // A numbered running order — "1. transphenoidal, 2. PLIF, 3. ACDF, 4.
  // Discectomy" — is one case per number, never "2 PLIFs, 3 ACDFs" (Brent,
  // 1 Dec 2026: the discectomy before Thani's case was lost that way).
  const numbered = numberedCases(said)
  if (numbered.length) return numbered

  const out = []
  // "two cranis and a discectomy" → ["two cranis", "a discectomy"]. Also
  // handles "2 cranis, 1 disc" and "a crani then a lami".
  for (const chunk of said.split(/\s*(?:,|;|\band\b|\bthen\b|\+|&)\s*/i)) {
    const part = chunk.trim()
    if (!part) continue

    const digits = /^(\d{1,2})\b/.exec(part)
    const word = /^([a-z]+)\b/i.exec(part)
    const count = digits
      ? Number(digits[1])
      : (word && COUNTS[word[1].toLowerCase()]) || 1
    if (count < 1 || count > 10) continue

    const found = PROCEDURES.find(([pattern]) => pattern.test(part))
    const counted = digits || (word && COUNTS[word[1].toLowerCase()])
    // Counted but not a procedure on the list above: the words as the team
    // typed them, not the word "Case". "After a VNS battery change" is a VNS
    // battery change — "the list view also needs to show what the other cases
    // are, not just the word 'case'" (Brent, 2 Nov 2026). Only a bare count
    // ("two cases", "3") still has nothing better to say than "Case".
    const asTyped = counted && part.replace(/^(\d{1,2}|[a-z]+)\s*(?:x\s*)?/i, '').trim()
    const plain = asTyped && !/^(?:cases?|lists?|others?|more)?$/i.test(asTyped)
    const named = found && found[1] !== 'Case'
      ? found[1]
      : plain
        ? asTyped.charAt(0).toUpperCase() + asTyped.slice(1)
        : (found || counted ? 'Case' : null)
    if (!named) continue
    for (let i = 0; i < count; i++) out.push(named)
  }
  return out
}

/**
 * Another surgeon's whole list, as told on one of our bookings: "following
 * after Ankush's list … 1. transphenoidal, 2. PLIF, 3. ACDF, 4. Discectomy"
 * → { who: 'Ankush', cases: ['Transphenoidal', 'PLIF', 'ACDF', 'Discectomy'] }.
 * Only a numbered list counts — that is the hospital's running order.
 */
export function toldListOf(text) {
  const who = listBefore(text)
  if (!who) return null
  const cases = numberedCases(String(text || '').replace(LEAD_IN, ''))
  return cases.length ? { who, cases } : null
}

/** "1. x, 2. y" or "1) x 2) y" → one name per numbered item, in order. */
function numberedCases(said) {
  const items = [...said.matchAll(/(?:^|[\s,;(])(\d{1,2})\s*[.)]\s+([^,;]+?)(?=\s*(?:[,;]|\band\b|\bthen\b|\s\d{1,2}\s*[.)]\s|$))/gi)]
  if (items.length < 2) return []
  return items.map(([, , what]) => {
    const part = what.trim()
    const found = PROCEDURES.find(([pattern]) => pattern.test(part))
    if (found && found[1] !== 'Case') return found[1]
    return part.charAt(0).toUpperCase() + part.slice(1)
  })
}

/** Whose list runs before ours, when the words say ("after Ankush's list …"). */
export function listBefore(text) {
  const hit = /\b([A-Z][a-z]+(?:[-'’][A-Za-z]+)?)[’']s\s+list\b/.exec(String(text || ''))
  return hit ? hit[1] : ''
}

/**
 * Making room on a list (Brent, 8 Nov 2026: "If it put the add-on 1st then
 * other cases need to move automatically into 2nd and 3rd place").
 *
 * `target` is the case just placed ({ position, session }); `others` are the
 * other cases on the same surgeon's list at the same hospital that day
 * ({ id, position, session }). Returns the moves — [{ id, position }] — that
 * push whoever holds the place down one, and whoever that lands on down one
 * more, stopping at the first gap. A morning place never moves an afternoon
 * case; a case with no session recorded is treated as on the same list.
 */
/**
 * A case already on the list moving from one place to another (Brent, 9 Nov
 * 2026: two cases, 1st and 2nd; the 1st set to 2nd should bring the other up
 * to 1st, not push it to 3rd). Only the cases between the old place and the
 * new one move, each one place towards the gap the case left — so a place
 * held by somebody else's case (a gap in our numbers) is never filled or
 * taken. Without a usable old place it is a new arrival: makeRoomFor.
 */
export function moveWithinList(target, from, others = []) {
  const to = Number(target?.position)
  const was = Number(from)
  if (!Number.isInteger(was) || was < 1) return makeRoomFor(target, others)
  if (!Number.isInteger(to) || to < 1 || to === was) return []
  const sameList = others
    .filter(o => Number.isInteger(Number(o?.position)) && Number(o.position) >= 1)
    .filter(o => !target.session || !o.session || o.session === target.session)
  if (to > was) {
    return sameList
      .filter(o => o.position > was && o.position <= to)
      .map(o => ({ id: o.id, position: o.position - 1 }))
  }
  return sameList
    .filter(o => o.position >= to && o.position < was)
    .map(o => ({ id: o.id, position: o.position + 1 }))
}

export function makeRoomFor(target, others = []) {
  const at = Number(target?.position)
  if (!Number.isInteger(at) || at < 1) return []
  const sameList = others
    .filter(o => Number.isInteger(Number(o?.position)) && Number(o.position) >= 1)
    .filter(o => !target.session || !o.session || o.session === target.session)
    .sort((a, b) => a.position - b.position)
  const moves = []
  let next = at
  for (const o of sameList) {
    if (o.position < next) continue
    if (o.position > next) break
    next += 1
    moves.push({ id: o.id, position: next })
  }
  return moves
}

// ─── One list or several (Aimee via Brent, 21 Dec 2026) ─────────────────────
// "I updated the list order on the portal and put the etbs one as second AM
// list but the order of cases on portal didn't change … would be nice if it
// reordered where they sit on the page related to list order." Fowler 1st and
// 3rd with Dubey 2nd at the RHH is one list, numbered through. JPW 1st and 2nd
// with Ibbett 1st and 2nd at Calvary is two theatres. The places say which:
// two surgeons claiming the same place are two lists.

const slotKey = place => `${place?.session || ''}|${place?.position || ''}`
const surgeonKey = c => String(c?.surgeon || '').trim().toLowerCase()

/** True when two surgeons' live cases claim the same list place. */
export function placesCollide(cases = []) {
  const held = new Map()
  for (const c of cases) {
    if (c?.cancelled || c?.notRequired || !c?.listPlace?.position) continue
    const key = slotKey(c.listPlace)
    const who = surgeonKey(c)
    if (held.has(key) && held.get(key) !== who) return true
    held.set(key, who)
  }
  return false
}

/** One hospital's day as lists: the whole day when the places agree, else a list per surgeon. */
export function listsOf(cases = []) {
  if (!placesCollide(cases)) return [cases]
  const groups = new Map()
  for (const c of cases) {
    const key = surgeonKey(c) || `\u0000${groups.size}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(c)
  }
  return [...groups.values()]
}

/** Slots in running order: morning (or none) before afternoon, then position. */
function slotRank(place) {
  return [place?.session === 'afternoon' ? 1 : 0, place?.position || Number.MAX_SAFE_INTEGER]
}

/**
 * The running order learned from the usages (Brent, 21 Dec 2026: "The list
 * order must follow the update to when case usages are put in. So if a
 * different case is scanned first, the portal must learn that this case was
 * done first"). Within each list, the places the cases already hold are given
 * out again: first to the cases whose usage was scanned that day, in the order
 * they were scanned, then to the rest in their present order. Only cases with
 * a place take part; a surname twice on one list is left alone (no guessing
 * which). `done` is [{ surname, at }] — the day's usages for that hospital.
 * Returns the moves: [{ id, place }]. Pure.
 */
export function orderFromUsage(cases = [], done = [], { surnameKey: key = s => String(s || '').trim().toLowerCase() } = {}) {
  const moves = []
  for (const list of listsOf(cases)) {
    const placed = list.filter(c => !c.cancelled && !c.notRequired && c.listPlace?.position)
    if (placed.length < 2) continue
    const counts = new Map()
    for (const c of placed) counts.set(key(c.patient), (counts.get(key(c.patient)) || 0) + 1)
    const scanAt = new Map()
    for (const u of done) {
      const k = key(u.surname)
      if (!k || counts.get(k) !== 1) continue
      if (!scanAt.has(k) || String(u.at) < scanAt.get(k)) scanAt.set(k, String(u.at || ''))
    }
    const byPlace = (a, b) => {
      const [sa, pa] = slotRank(a.listPlace); const [sb, pb] = slotRank(b.listPlace)
      return sa - sb || pa - pb
    }
    const inOrder = placed.slice().sort(byPlace)
    const doneCases = inOrder.filter(c => scanAt.has(key(c.patient)))
      .sort((a, b) => scanAt.get(key(a.patient)).localeCompare(scanAt.get(key(b.patient))))
    if (!doneCases.length) continue
    const rest = inOrder.filter(c => !scanAt.has(key(c.patient)))
    const slots = inOrder.map(c => c.listPlace)
    ;[...doneCases, ...rest].forEach((c, i) => {
      const slot = slots[i]
      if (slotKey(slot) !== slotKey(c.listPlace)) {
        moves.push({ id: c.id, place: { ...c.listPlace, session: slot.session, position: slot.position } })
      }
    })
  }
  return moves
}
