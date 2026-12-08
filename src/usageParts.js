// ─── Is anything missing from the usage? (Brent, 8 Dec 2026) ─────────────────
// "We just had a usage sent … without set screws. The portal should have
// flagged that." Then: "The portal should be smart enough to look at previous
// usages and check for anomalies. For example if a staff member forgot tulips
// on a Diplomat usage, the portal should also be able to flag that."
//
// Every other check looks at one line at a time; this one looks at the usage
// as a whole. Two parts:
//  - a rule: screws on a screw-and-rod system and no set screw, cap or closure
//    anywhere on the usage → stopped until the form is scanned again or the
//    rep says it is right. Fewer set screws than screws → said, not stopped.
//  - what earlier usages say: a part on nearly every earlier usage of a system
//    (`learnPatterns`, from the portal's own records) and missing from this one
//    → stopped the same way.
//
// Pure: shared by the review screen and api/usage/agent.js.

import { findSystems } from './clinicalPlan/systems.js'

const lineText = it => [it?.productName, it?.description].filter(Boolean).join(' ')

// What part a line is. First match wins: a set screw is not a screw, and a
// screw "w/o tulip" is a screw, not a tulip.
const PARTS = [
  ['skip', /screw\s*removal|removal\s*(set|kit)|k-?\s*wire|guide\s*wire|\bdrills?\b|\btap\b|\bneedle/i],
  ['setscrew', /set\s*screw|locking\s*cap|\bnut\b|\bcaps?\b|closure|blocker|\bplug\b/i],
  ['screw', /w\/?o\s*(tlp|tul)|without\s*(a\s*)?tulip/i],
  ['tulip', /tulips?|screw\s*head|\bheads?\b/i],
  ['crosslink', /cross\s*-?\s*(link|connector)|crosslink|transverse\s*connector/i],
  ['graft', /graft|allograft|\bdbm\b|boost|\bcbm\b|putty|chips|granules|ultrafib/i],
  ['plate', /plates?\b/i],
  ['cage', /cages?\b|interbody|spacer|\bpeek\b|end\s*body|main\s*body/i],
  ['rod', /\brods?\b/i],
  ['screw', /screws?\b|\bscr\b/i]
]

export const PART_WORDS = {
  screw: ['screw', 'screws'],
  setscrew: ['set screw', 'set screws'],
  tulip: ['tulip', 'tulips'],
  rod: ['rod', 'rods'],
  crosslink: ['cross link', 'cross links'],
  cage: ['cage', 'cages'],
  plate: ['plate', 'plates'],
  graft: ['graft', 'grafts']
}

// Systems whose screws are held on a rod by a set screw, cap or closure.
// Plate screws (ACDF and ALIF plates) are not on it — they need nothing more.
// A KT line may say only "Orthofix" (Brent, 8 Dec 2026: the case was KT's);
// Orthofix's other systems we carry are cages, so its screws are Firebird's.
export const SCREW_ROD_SYSTEMS = ['Diplomat', 'Mariner', 'Mariner Outrigger', 'Reform Lumbar', 'Reform Cervical', 'Orthofix Firebird', 'Orthofix', 'Northstar', 'REline']

// Parts the learned check looks at. Grafts depend on the surgeon, not the system.
const LEARNED_PARTS = ['screw', 'setscrew', 'tulip', 'rod', 'crosslink', 'cage', 'plate']
const MAKER_ONLY = /^(e4|signus|kt|device|globus|nuvasive|orthofix|stryker)$/i

/** What part a usage line is, or null. */
export function partOf(item) {
  const hit = PARTS.find(([, re]) => re.test(lineText(item)))
  return hit && hit[0] !== 'skip' ? hit[0] : null
}

function systemOfLine(item) {
  const found = findSystems(lineText(item))
  const specific = found.filter(f => !MAKER_ONLY.test(f.matched))
  return (specific[0] || found[0])?.name || ''
}

const qty = it => { const n = Number(it?.quantity); return Number.isFinite(n) && n > 0 ? n : 1 }

/**
 * The usage's parts by system: { Diplomat: { screw: 6, tulip: 6, rod: 2 } }.
 * A line naming no system belongs to the usage's only system, when it has one.
 */
export function partsBySystem(items = []) {
  const live = (items || []).filter(i => i && !i.excluded)
  const named = live.map(i => ({ item: i, system: systemOfLine(i), part: partOf(i) }))
  const systems = [...new Set(named.map(n => n.system).filter(Boolean))]
  const out = {}
  for (const n of named) {
    if (!n.part) continue
    const system = n.system || (systems.length === 1 ? systems[0] : '')
    if (!system) continue
    out[system] ||= {}
    out[system][n.part] = (out[system][n.part] || 0) + qty(n.item)
  }
  return out
}

/** Every part on the usage, whatever the system. */
function partsOverall(items = []) {
  const out = {}
  for (const i of (items || []).filter(i => i && !i.excluded)) {
    const p = partOf(i)
    if (p) out[p] = (out[p] || 0) + qty(i)
  }
  return out
}

/**
 * What earlier usages hold, per system: { Diplomat: { cases: 24, parts: { tulip: 23, … } } }.
 * Removed records and tests are left out. Counts usages, not items.
 */
export function learnPatterns(records = []) {
  const out = {}
  for (const r of records || []) {
    if (!r || r.removed || r.testOnly) continue
    const bySystem = partsBySystem(r.items || [])
    for (const [system, parts] of Object.entries(bySystem)) {
      out[system] ||= { cases: 0, parts: {} }
      out[system].cases += 1
      for (const p of Object.keys(parts)) out[system].parts[p] = (out[system].parts[p] || 0) + 1
    }
  }
  return out
}

/** Only the systems this usage has — what the review screen needs. */
export function patternsFor(items, patterns) {
  const out = {}
  for (const s of Object.keys(partsBySystem(items))) if (patterns?.[s]) out[s] = patterns[s]
  return out
}

export const MIN_CASES = 8
export const USUAL_SHARE = 0.8

/**
 * What looks missing. Each { kind: 'rule' | 'learned' | 'count', stop, system, part, message }.
 * `stop` ones keep the usage from going until the form is scanned again or the
 * rep ticks that it is right; a count is said only.
 */
export function partFlags(items = [], patterns = {}) {
  const flags = []
  const bySystem = partsBySystem(items)
  const overall = partsOverall(items)
  const setScrews = overall.setscrew || 0

  const screwRod = Object.entries(bySystem).filter(([s, p]) => SCREW_ROD_SYSTEMS.includes(s) && p.screw)
  const screws = screwRod.reduce((n, [, p]) => n + p.screw, 0)
  if (screws > 0 && setScrews === 0) {
    const names = screwRod.map(([s]) => s).join(' and ')
    flags.push({ kind: 'rule', stop: true, system: names, part: 'setscrew',
      message: `${screws} ${names} screw${screws === 1 ? '' : 's'} and no set screws, caps or closures on this usage. Check the form — were the set screws left off?` })
  } else if (screws > 0 && setScrews < screws) {
    flags.push({ kind: 'count', stop: false, system: screwRod.map(([s]) => s).join(' and '), part: 'setscrew',
      message: `${screws} screws but only ${setScrews} set screw${setScrews === 1 ? '' : 's'}. Fine if some were on a connector or not used — otherwise check the form.` })
  }

  for (const [system, parts] of Object.entries(bySystem)) {
    const seen = patterns?.[system]
    if (!seen || seen.cases < MIN_CASES) continue
    for (const part of LEARNED_PARTS) {
      if (parts[part]) continue
      if (part === 'setscrew' && flags.some(f => f.kind === 'rule')) continue
      const had = seen.parts?.[part] || 0
      if (had / seen.cases < USUAL_SHARE) continue
      const [, many] = PART_WORDS[part]
      flags.push({ kind: 'learned', stop: true, system, part,
        message: `No ${many} on this ${system} usage — ${had} of the last ${seen.cases} ${system} usages had them. Check the form.` })
    }
  }
  return flags
}

/** The flags that stop the usage until the rep says it is right. */
export function partsStopping(items, patterns) {
  return partFlags(items, patterns).filter(f => f.stop)
}
