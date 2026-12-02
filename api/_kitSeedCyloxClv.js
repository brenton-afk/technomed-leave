// ─── Calvary's two CYLOX sets, as they are on the shelf (Brent, 2 Dec 2026) ──
// "There should be CYLOX instruments and Trials 1 and CYLOX instruments and
// trials 2. That's 2 kits on shelf at Calvary … both with one tray each and
// the tray list and photo of the tray." The kit room had been filled from the
// consignment agreement, which lists Instruments, Trials and Implants apart
// per set — and with only one CYLOX set on file then, set 2's trays landed in
// set 1 too, so set 1 showed five trays. Calvary CSSD packs each set as one
// tray, the trials caddy inside the instrument tray; their check sheets of
// 15 Oct 2026 ("CYLOX INST & TRIALS 1" and "2", sent by Hana Yates on 27 Oct)
// are the lists here. The tray tags are left out. Set 2 has one straight
// screwdriver and a self-retaining screwdriver shaft where set 1 has two
// straight screwdrivers. No prices.

const I = (code, description, qty = 1) => ({ code, description, qty, kind: 'instrument' })

export const CYLOX_CLV_FILE = 'Calvary CSSD check sheets, CYLOX Inst & Trials 1 and 2 (15 Oct 2026)'

const TRIALS = [
  I('CZ02AY', 'CYLOX trials caddy'),
  ...[[5, 15, 12], [6, 15, 12], [7, 15, 12], [8, 15, 12], [5, 16, 14], [6, 16, 14], [7, 16, 14], [8, 16, 14], [5, 18, 15], [6, 18, 15], [7, 18, 15], [8, 18, 15]]
    .map(([h, w, d]) => I(`CZ080${h}${w}${d}`, `Trial ${h}x${w}x${d}mm 8° (${{ 12: 'gold', 14: 'blue', 15: 'silver' }[d]})`)),
  ...[[6, 15, 12], [7, 15, 12], [8, 15, 12], [6, 16, 14], [7, 16, 14], [8, 16, 14], [6, 18, 15], [7, 18, 15], [8, 18, 15]]
    .map(([h, w, d]) => I(`CZ120${h}${w}${d}`, `Trial ${h}x${w}x${d}mm 12° (${{ 12: 'gold', 14: 'blue', 15: 'silver' }[d]})`)),
  I('SC0009', 'Inserter depth stop'),
  I('CZ0001', 'Cage inserter', 2)
]

const instruments = set => [
  I('CZ0003-05', 'Drill guide cage 5'),
  I('CZ0003-06', 'Drill guide cage 6'),
  I('CZ0003-07', 'Drill guide cage 7'),
  I('CZ0003-08', 'Drill guide cage 8'),
  I('CZ0005-56', 'Drill guide 2 hole cage 5'),
  I('CZ0005-78', 'Drill guide 2 hole cage 7/8'),
  I('CZ0004-56', 'Drill guide 4 hole cage 5/6'),
  I('CZ0004-78', 'Drill guide 4 hole cage 7/8'),
  I('SN0020-A', 'Slotted mallet'),
  I('SN0020-B', 'Nylon cap for mallet', 2),
  I('CZ0019', 'Handle straight black'),
  I('SN0004', 'Handle straight red', 2),
  I('SN0026', 'Ratchet handle straight red'),
  I('CZ0011', 'Awl straight'),
  I('CZ0012', 'Awl angled'),
  I('CZ0002', 'Graft loading platform'),
  I('DZ-0101-A', 'Plate holding forceps'),
  I('CZ0008', 'Screwdriver angled'),
  I('CZ0014', 'Screwdriver angled short'),
  I('CZ0015', 'Drill angled 3.5 x 10mm'),
  ...(set === 1
    ? [I('CZ0007', 'Screwdriver straight', 2)]
    : [I('CZ0007', 'Screwdriver straight'), I('22-40-0305', 'Screwdriver shaft self retaining')]),
  I('CZ0017', 'Tap straight'),
  I('CZ0013', 'Drill straight'),
  I('CZ0006', 'Locking instrument plate'),
  I('SC0005', 'Graft impactor'),
  I('CZ0009-1', 'Screwdriver handle angled inner'),
  I('CZ0009-2', 'Screwdriver handle angled outer'),
  I('CZ0010-1', 'Screwdriver revision outer part'),
  I('CZ0010-2', 'Screwdriver revision inner part')
]

export const trayName = n => `CYLOX Instruments and Trials ${n}`
export const CYLOX_CLV_TRAYS = [1, 2].map(n => ({ set: n, name: trayName(n), lines: [...TRIALS, ...instruments(n)] }))

const isCyloxAtCalvary = k => /^cylox\b/i.test(String(k.system || k.name || '')) && k.home === 'CLV'
  && k.kind !== 'floating' && k.kind !== 'loan'
const setNo = k => Number((`${k.name || ''} ${k.id || ''}`.match(/(?:set\s*|\b|-)(\d)\b/i) || [])[1]) || 1

/**
 * Which kit is set 1 and which set 2, which kits to add (fewer than two on
 * file) and which spare empty ones to take off. A third set with a tray list
 * filled in is left alone. Pure.
 */
export function plannedCyloxSets(defs, lists = {}) {
  const sets = defs.filter(isCyloxAtCalvary).sort((a, b) => setNo(a) - setNo(b) || String(a.id).localeCompare(String(b.id)))
  const keep = sets.slice(0, 2)
  const extra = sets.slice(2)
  const filled = id => (lists[id]?.trays || []).some(t => (t.lines || []).length)
  const add = []
  for (let n = keep.length + 1; n <= 2; n += 1) {
    let id = `cylox-clv-${n}`
    while (defs.some(k => k.id === id)) id += 'x'
    add.push({ id, name: `CYLOX ${n}`, system: 'CYLOX', distributor: 'signus', kind: 'consignment', home: 'CLV', trays: [] })
  }
  return {
    sets: [...keep, ...add].map((k, i) => ({ kit: k, n: i + 1, isNew: add.includes(k) })),
    remove: extra.filter(k => !filled(k.id)).map(k => k.id),
    leave: extra.filter(k => filled(k.id)).map(k => k.id)
  }
}

/** The set's list: its one tray, a repair mark kept from an old line of the same code. Pure. */
export function plannedCyloxList(current, n) {
  const tray = CYLOX_CLV_TRAYS[n - 1]
  const before = current?.trays || []
  const repairs = before.flatMap(t => (t.lines || []).filter(l => l.repair))
  const lines = tray.lines.map(l => {
    const r = repairs.find(x => x.code === l.code)
    return r ? { ...l, repair: r.repair } : { ...l }
  })
  const removed = before.filter(b => String(b.name).toLowerCase() !== tray.name.toLowerCase())
  return { tray: { name: tray.name, file: CYLOX_CLV_FILE, lines }, removed }
}

export async function runCyloxClv(deps = {}) {
  const { redis, redisSetBody } = deps.redisMod || await import('./_redis.js')
  const { getDefs, getTrayList, addHistory } = deps.kits || await import('./_kits.js')
  const upload = deps.upload || (await import('./_dropbox.js')).uploadFile
  const { CYLOX_TRAY_PHOTO } = deps.photo || await import('./_kitSeedCyloxClvPhoto.js')
  const by = 'Claude (Calvary CYLOX — CSSD check sheets)'
  const now = () => new Date().toISOString()
  const defs = await getDefs()
  // Only tidies what is there: with no CYLOX set at Calvary on file, nothing to do.
  if (!defs.some(isCyloxAtCalvary)) return null
  const lists = {}
  for (const k of defs.filter(isCyloxAtCalvary)) lists[k.id] = await getTrayList(k.id)
  const plan = plannedCyloxSets(defs, lists)
  const done = []
  for (const { kit, n } of plan.sets) {
    const { tray, removed } = plannedCyloxList(lists[kit.id], n)
    // One at a time, three tries (Dropbox refuses several writes at once).
    const path = `/Tray Lists/Tray Photos/CYLOX Calvary/${tray.name}.jpg`
    for (let a = 0; a < 3; a += 1) {
      try { await upload(path, Buffer.from(CYLOX_TRAY_PHOTO, 'base64')); tray.photo = path; break } catch {
        await new Promise(r => setTimeout(r, process.env.VITEST ? 0 : 1500 * (a + 1)))
      }
    }
    await redisSetBody(`kits:list:${kit.id}`, JSON.stringify({ ...(lists[kit.id] || {}), trays: [tray],
      source: { file: CYLOX_CLV_FILE, hospital: 'CLV', by, at: now() } }))
    for (const t of removed) {
      await redis('lpush', `kits:list:deleted:${kit.id}`, JSON.stringify({ ...t, deletedBy: by, deletedAt: now() })).catch(() => {})
    }
    // A tray of the old split that was moved on its own has gone; the set stays where it is.
    try {
      const raw = await redis('get', `kits:loc:${kit.id}`)
      const loc = raw ? JSON.parse(raw) : null
      if (loc && (loc.trayAt || loc.trays)) {
        const { trayAt, trays, ...rest } = loc
        await redisSetBody(`kits:loc:${kit.id}`, JSON.stringify(rest))
      }
    } catch { /* no location kept */ }
    done.push({ id: kit.id, n, tray: tray.name, removed: removed.map(t => t.name) })
  }
  const nowDefs = await getDefs()
  const byId = new Map(plan.sets.map(s => [s.kit.id, s]))
  const next = nowDefs
    .filter(k => !plan.remove.includes(k.id))
    .map(k => (byId.has(k.id)
      ? { ...k, name: `CYLOX ${byId.get(k.id).n}`, system: 'CYLOX', trays: [trayName(byId.get(k.id).n)] }
      : k))
  for (const s of plan.sets.filter(s => s.isNew)) {
    if (!next.some(k => k.id === s.kit.id)) next.push({ ...s.kit, trays: [trayName(s.n)] })
  }
  await redisSetBody('kits:defs', JSON.stringify(next))
  await addHistory({ kind: 'edit', by,
    text: `Calvary CYLOX tidied to two sets of one tray each (${done.map(d => d.tray).join(', ')})`
      + (done.some(d => d.removed.length) ? ` · taken off (kept): ${done.flatMap(d => d.removed).join(', ')}` : '')
      + (plan.remove.length ? ` · spare empty set(s) removed: ${plan.remove.join(', ')}` : '') })
  return { sets: done, removed: plan.remove, left: plan.leave }
}
