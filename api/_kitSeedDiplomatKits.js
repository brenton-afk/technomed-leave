// ─── Calvary's Diplomat as three kits and a shelf of spares (Brent, 2 Dec 2026) ─
// "The number 38 is useless. We need to know the number of diplomat kits that
// live at hospitals." The consignment agreement put 38 trays into the three
// Calvary sets in its own order; this regroups them the way the shelf is used:
//
//   Ibbett kit   — Ibbett Custom, Torque & Reduction, Rods & Tulips, Pedicle
//                  Screws, Power, Probe Navigated, Compressor/Distractor (DNO)
//   Thani kit 1  — Thani Custom, Torque & Reduction, Rods & Tulips, Pedicle
//                  Screws, Power, Probe Navigated
//   Thani kit 2  — Thani Custom, Torque & Reduction, Rods & Tulips, Pedicle
//                  Screws, Probe Navigated, Compressor/Distractor (DNO); no
//                  Power tray — there are only two, so this kit uses the
//                  Linvatec drill from Calvary's ortho department
//   Spare trays  — the two Insertion trays (Gupta; Dubey has his own), Dubey
//                  Custom and Dubey Custom Implants, the Pedicle Screw DNO
//                  trays, and everything else the agreement listed.
//
// Brent's corrections: one Insertion tray was dismantled (two remain) and
// there are two Compressor/Distractor trays, not three — the third of each is
// taken off and kept in kits:list:deleted:{kit}. Trays keep their lines and
// photos; a tray away on its own keeps its place. Bookings are untouched —
// they count Diplomat sets from inventory.js.

import { placesFromLoc } from '../src/kit/trayPlaces.js'

export const KITS = [
  { label: 'Ibbett kit', name: 'Diplomat Ibbett kit',
    slots: ['ibbett', 'torque', 'rods', 'screws', 'power', 'probe', 'compressor'] },
  { label: 'Thani kit 1', name: 'Diplomat Thani kit 1',
    slots: ['thani', 'torque', 'rods', 'screws', 'power', 'probe'] },
  { label: 'Thani kit 2', name: 'Diplomat Thani kit 2',
    slots: ['thani', 'torque', 'rods', 'screws', 'probe', 'compressor'],
    note: 'No Power tray — use the Linvatec drill from Calvary’s ortho department' }
]
export const SPARES = { label: 'Spare trays', name: 'Diplomat spare trays', spares: true }
// How many of each Calvary has; any more were dismantled or never existed.
const KEEP = { insertion: 2, compressor: 2 }

const base = name => String(name || '').replace(/\s*\(\d+\)\s*$/, '').trim()
const key = name => base(name).toLowerCase().replace(/\bdiplomat\b/g, '').replace(/&/g, 'and').replace(/\s+/g, ' ').trim()

/** What kind of tray a name is, for the kits. Pure. */
export function slotOf(name) {
  const k = key(name)
  if (/ibbett/.test(k)) return 'ibbett'
  if (/thani/.test(k)) return 'thani'
  if (/torque/.test(k)) return 'torque'
  if (/^rods? and tulips?$/.test(k)) return 'rods'
  if (/^pedicle screws?$/.test(k)) return 'screws'
  if (/^power$/.test(k)) return 'power'
  if (/^probe navigated$/.test(k)) return 'probe'
  if (/compressor|distractor/.test(k)) return 'compressor'
  if (/^insertion$/.test(k)) return 'insertion'
  return 'other'
}

const NAMES = { compressor: 'Diplomat Compressor/Distractor (DNO)' }

/**
 * The plan: for each of the four target sets its trays (each `{tray, from}`,
 * renamed where needed), and the trays taken off. `sets` are the Calvary
 * Diplomat sets in id order, `lists` their tray lists by id. Pure.
 */
export function plannedDiplomatKits(sets, lists) {
  const pool = []
  for (const s of sets) for (const t of lists[s.id]?.trays || []) pool.push({ tray: t, from: s.id })
  const bySlot = {}
  for (const p of pool) (bySlot[slotOf(p.tray.name)] ||= []).push(p)
  const removed = []
  for (const [slot, n] of Object.entries(KEEP)) {
    const all = bySlot[slot] || []
    removed.push(...all.slice(n))
    bySlot[slot] = all.slice(0, n)
  }
  const used = new Set()
  const kits = KITS.map(k => ({
    ...k,
    trays: k.slots.map(slot => (bySlot[slot] || []).find(p => !used.has(p) && used.add(p)))
      .filter(Boolean)
      .map(p => ({ ...p, name: NAMES[slotOf(p.tray.name)] || base(p.tray.name) }))
  }))
  const left = pool.filter(p => !used.has(p) && !removed.includes(p))
  // Dubey's own tray is his custom tray; his implants tray is added, empty,
  // where it is not there yet (Brent: "probably not on the agreement").
  let spares = left.map(p => ({ ...p, name: /^dubey instruments$/.test(key(p.tray.name)) ? 'Diplomat Dubey Custom' : base(p.tray.name) }))
  if (!spares.some(p => /dubey.*implant/.test(key(p.name)))) {
    spares.push({ tray: { name: 'Diplomat Dubey Custom Implants', lines: [] }, from: null, name: 'Diplomat Dubey Custom Implants', added: true })
  }
  // Insertion first (the swap-in tray), Dubey next, then the rest as they were.
  const rank = p => (slotOf(p.name) === 'insertion' ? 0 : /dubey/i.test(p.name) ? 1 : 2)
  spares = spares.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(x => x.p)
  // Two of one name on the spares shelf are numbered: Insertion 1 and 2.
  const count = {}
  for (const p of spares) count[p.name.toLowerCase()] = (count[p.name.toLowerCase()] || 0) + 1
  const seen = {}
  spares = spares.map(p => {
    const lk = p.name.toLowerCase()
    if (count[lk] < 2) return p
    seen[lk] = (seen[lk] || 0) + 1
    return { ...p, name: `${p.name} ${seen[lk]}` }
  })
  return { kits: [...kits, { ...SPARES, trays: spares }], removed }
}

export async function runDiplomatKits(deps = {}) {
  const { redis, redisSetBody } = deps.redisMod || await import('./_redis.js')
  const { getDefs, getTrayList, addHistory } = deps.kits || await import('./_kits.js')
  const by = 'Claude (Calvary Diplomat as three kits)'
  const now = new Date().toISOString()
  const defs = await getDefs()
  const sets = defs
    .filter(k => String(k.system || '').toLowerCase() === 'diplomat' && k.home === 'CLV' && k.kind === 'consignment')
    .sort((x, y) => x.id.localeCompare(y.id, 'en', { numeric: true }))
  if (!sets.length) return null
  const lists = {}
  const locs = {}
  for (const s of sets) {
    lists[s.id] = await getTrayList(s.id)
    try { locs[s.id] = JSON.parse((await redis('get', `kits:loc:${s.id}`)) || 'null') } catch { locs[s.id] = null }
  }
  const plan = plannedDiplomatKits(sets, lists)

  // The four sets: the first three as the kits, the fourth (or a new one) as spares.
  const targets = plan.kits.map((k, i) => sets[i]
    ? { ...sets[i], name: k.name }
    : { id: i < 3 ? `diplomat-clv-kit-${i + 1}` : 'diplomat-clv-spares', name: k.name, system: 'Diplomat', distributor: 'signus', kind: 'consignment', home: 'CLV' })
  const placeOf = p => {
    if (!p.from) return null
    const from = sets.find(s => s.id === p.from)
    const places = placesFromLoc(from, locs[p.from])
    const t = places.trayAt[p.tray.name]
    if (t) return t
    return places.at !== 'CLV' ? { at: places.at, ...(places.away || {}), trays: undefined } : null
  }
  for (const [i, k] of plan.kits.entries()) {
    const target = targets[i]
    const trays = k.trays.map(p => ({ ...p.tray, name: p.name }))
    await redisSetBody(`kits:list:${target.id}`, JSON.stringify({ ...(lists[target.id] || {}), trays,
      source: { ...(lists[target.id]?.source || {}), regrouped: { by, at: now } } }))
    const trayAt = {}
    for (const p of k.trays) {
      const place = placeOf(p)
      if (place?.at && place.at !== 'CLV') { const { trays: _t, trayAt: _a, ...rest } = place; trayAt[p.name] = rest }
    }
    const old = locs[target.id] || {}
    await redisSetBody(`kits:loc:${target.id}`, JSON.stringify({ at: 'CLV',
      ...(old.checkedAt ? { checkedAt: old.checkedAt, checkedBy: old.checkedBy } : {}),
      ...(Object.keys(trayAt).length ? { trayAt } : {}) }))
  }
  for (const p of plan.removed) {
    await redis('lpush', `kits:list:deleted:${p.from}`, JSON.stringify({ ...p.tray, deletedBy: by, deletedAt: now,
      why: slotOf(p.tray.name) === 'insertion' ? 'Dismantled — two Insertion trays remain' : 'Calvary has two of these' })).catch(() => {})
  }
  const extra = sets.slice(plan.kits.length).map(s => s.id)
  for (const id of extra) await redisSetBody(`kits:list:${id}`, JSON.stringify({ trays: [] }))

  const nowDefs = await getDefs()
  const defOf = (t, k) => ({ ...t, ...(nowDefs.find(d => d.id === t.id) || {}), name: t.name, trays: k.trays.map(p => p.name),
    kitLabel: k.label, ...(k.note ? { kitNote: k.note } : {}), ...(k.spares ? { spares: true } : {}) })
  let next = nowDefs.filter(d => !extra.includes(d.id))
  for (const [i, k] of plan.kits.entries()) {
    const d = defOf(targets[i], k)
    next = next.some(x => x.id === d.id) ? next.map(x => (x.id === d.id ? d : x)) : [...next, d]
  }
  await redisSetBody('kits:defs', JSON.stringify(next))
  await addHistory({ kind: 'edit', by,
    text: `Calvary Diplomat regrouped: ${plan.kits.map(k => `${k.label} (${k.trays.length})`).join(', ')}`
      + (plan.removed.length ? ` · taken off (kept): ${plan.removed.map(p => p.tray.name).join(', ')}` : '') })
  return { kits: plan.kits.map((k, i) => ({ id: targets[i].id, label: k.label, trays: k.trays.map(p => p.name) })), removed: plan.removed.map(p => p.tray.name) }
}
