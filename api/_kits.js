import { placesFromLoc, applyMove, trayPlace, movingFrom } from '../src/kit/trayPlaces.js'
import { uniqueTrayNames } from '../src/trayNames.js'
import { DEFAULT_COURIERS, cleanCouriers, withKnownNumbers } from '../src/kit/couriers.js'
import { redis, redisSetBody } from './_redis.js'
import { INVENTORY } from '../src/clinicalPlan/inventory.js'
import { STAFF } from '../src/staffConfig.js'
import { getNoticeSettings } from './_bookingNotices.js'
import { MARINER_MIS_KIT } from './_kitSeedMarinerMis.js'
import { REFORM_LOAN_KIT } from './_kitSeedReformLoan.js'
import { DISTRIBUTOR_NAMES as DISTRIBUTOR_NAME } from '../src/clinicalPlan/turnAround.js'

// ─── The kit room: where every set is, and telling the hospitals ────────────
// "We move the kit in the portal which updates the kit locations and then the
// kit gets moved back when it is returned. I don't think we need to update the
// loans teams when we are returning it… we don't want inaccurate comms going
// to either team." — Brent, 1 Nov 2026.
//
// The old kit room kept nothing: moves and statuses lived in one phone's
// memory and were gone on reload. This keeps them in Redis, shared.
//
// Three rules carry the "no inaccurate comms" requirement:
//
//   1. Every email is shown in full before it goes, and only the person moving
//      the kit can send it. Recipients come from here, never from the request.
//   2. Hospital emails are OFF until an admin turns them on — after the
//      stock-take has confirmed where everything actually is. Until then a move
//      is recorded and the email is shown as "would have gone to".
//   3. A return never emails anybody. Brent's call.
//
// Storage. The list of kits is one key; each kit's whereabouts is its own key,
// so two people moving two different kits at once cannot overwrite each other.

const DEFS = 'kits:defs'
const LOC = id => `kits:loc:${id}`
const HISTORY = 'kits:history'
const SETTINGS = 'kits:settings'
const PENDING = id => `kits:pending:${id}`

export const PLACES = {
  office: { short: 'TM office', long: 'the TechnoMed office' },
  CLV: { short: 'Calvary', long: 'Calvary Lenah Valley' },
  RHH: { short: 'RHH', long: 'the Royal Hobart Hospital' }
}
const HOSPITAL_CONTACT = { CLV: 'calvary_loans', RHH: 'rhh_loans' }

// Tray lists the team has already written out in their own transfer emails.
// Everything else starts empty and is filled in during the stock-take.
const KNOWN_TRAYS = {
  Diplomat: ['Rods and tulips 3-5', 'Rods and tulips 1-3', 'Pedicle screws 2-5',
    'Pedicle screws DNO 1', 'Iliac/pelvic screws tray', 'Insertion 2-1', 'Torque and reduction 3-2'],
  Lonestar: ['Lonestar insertion', 'Lonestar implants', 'KT Medical bed arm']
}

// TechnoMed's own kits, from the old kit room page. Not in INVENTORY because
// they never need a distributor's loan set.
const TECHNOMED_KITS = [
  { system: 'TM Screw Removal', distributor: 'technomed', home: 'CLV', kind: 'technomed' },
  { system: 'TM Locking Distractor', distributor: 'technomed', home: 'CLV', kind: 'technomed' }
  // Reform Lumbar was here as a TM loan at the office; it went back to E4
  // Surgical (Brent, 2 Nov 2026).
]

// Changes to a kit list already saved in Redis. The seed only runs once, so a
// correction to it alone never reaches the live portal. Each runs once.
export const KIT_CORRECTIONS = [
  { id: 'outrigger-consigned-clv-2026-11-02',
    replace: { from: 'mariner-outrigger-floating', to: {
      id: 'mariner-outrigger-clv', name: 'Mariner Outrigger', system: 'Mariner Outrigger',
      distributor: 'device', kind: 'consignment', home: 'CLV' } } },
  { id: 'reform-lumbar-returned-2026-11-02', remove: 'reform-lumbar-office' },
  // A Mariner MIS consignment set at Calvary, with its seven trays and their
  // photos from the consignment agreement (Brent, 21 Nov 2026).
  { id: 'mariner-mis-clv-2026-11-21', add: MARINER_MIS_KIT, seed: 'mariner-mis' },
  // Three of the seven photos did not reach Dropbox (sent all at once); filed
  // again one at a time (Brent, 21 Nov 2026: "The photos for these trays
  // didn't come across").
  { id: 'mariner-mis-photos-2026-11-21', seed: 'mariner-mis-photos' },
  // Shoreline at both hospitals as the trays are now — trials merged into the
  // instrument trays, Extras / DNO back-up, Calvary's wrong photos gone
  // (Brent, 21 Nov 2026; api/_kitShorelineFix.js).
  { id: 'shoreline-trays-2026-11-21', seed: 'shoreline' },
  // The RHH Shoreline photos on Calvary's trays, which are the same trays now
  // (Brent, 21 Nov 2026: "This is accurate for the Shoreline kits").
  { id: 'shoreline-photos-clv-2026-11-21', seed: 'shoreline-photos' },
  // "This is the Global BMD ALIF. It needs to be called Catenary ALIF" (Brent,
  // 21 Nov 2026) — the inventory and bookings were renamed with it.
  { id: 'catenary-name-2026-11-21', seed: 'catenary-name' },
  // "CYLOX Set 2" saved as its own system: its system is CYLOX (Brent, 21 Nov
  // 2026), so bookings and supplies count it as a second CYLOX set too.
  { id: 'set-n-systems-2026-11-21', seed: 'set-n-systems' },
  // Calvary's three Catenary ALIF trays from Gerardo's renamed CSSD sheets
  // (Brent, 21 Nov 2026: "It has the trays for the E4 Catenary trays").
  { id: 'catenary-trays-clv-2026-11-21', seed: 'catenary-trays' },
  // Calvary's Dakota set as it is on the shelf (Brent, 21 Nov 2026) — see _kitSeedDakotaClv.js.
  { id: 'dakota-clv-shelf-2026-11-21', seed: 'dakota-clv' },
  // E4's Reform loan set at Calvary, from the checklist that came with it, so
  // it can be turned around for the next Reform case (Brent, 21 Nov 2026).
  { id: 'reform-e4-loan-clv-2026-11-21', add: REFORM_LOAN_KIT, seed: 'reform-loan' },
  // System names without the operation in the kit room: Catenary, Global BMD
  // (Brent, 22 Nov 2026). Bookings and the inventory keep theirs.
  { id: 'system-names-2026-11-22', seed: 'system-names' },
  // The TM Corpectomy curette tray's photo in colour, from the Word copy of
  // the agreement (Brent, 22 Nov 2026); the signed PDF was a grey scan.
  { id: 'corpectomy-colour-2026-11-22', seed: 'corpectomy-colour' },
  // The TM Screw Removal tray in colour, as it is now (Brent, 23 Nov 2026).
  { id: 'screw-removal-colour-2026-11-23', seed: 'screw-removal-colour' },
  // Hospital emails on for kit moves (Brent, 30 Nov 2026: "Turn on the kit
  // movement emails but still allow us to check and edit them before they
  // send"). Once: the switch in ⚙ still turns them off again. Every email is
  // still shown, editable, and sent only on the person's Send.
  { id: 'kit-emails-on-2026-11-30', seed: 'emails-on' },
  // Calvary's two CYLOX sets as one tray each, from CSSD's check sheets (Brent,
  // 2 Dec 2026: "two kits, both with one tray each") — _kitSeedCyloxClv.js.
  { id: 'cylox-clv-shelf-2026-12-02', seed: 'cylox-clv' },
  // Calvary's Diplomat as the Ibbett kit, Thani kits 1 and 2 and the spare
  // trays (Brent, 2 Dec 2026: "consolidate … into kits") — _kitSeedDiplomatKits.js.
  { id: 'diplomat-clv-kits-2026-12-02', seed: 'diplomat-kits' },
  // E4's Reform loan set went back to E4 after its last case and was never
  // taken off (Brent, 13 Dec 2026: "can you please clear that kit from the
  // portal"). Kept whole on kits:returned, with a history line.
  { id: 'reform-e4-loan-returned-2026-12-13', seed: 'reform-loan-returned' },
  // Diplomat MIS and its tulips: a long-term TM loan set at RHH, in the CSSD
  // cooling room (Brent, 13 Dec 2026) — _kitSeedDiplomatMis.js.
  { id: 'diplomat-mis-rhh-2026-12-13', seed: 'diplomat-mis' }
]

/** Applies corrections not yet applied. Returns null when nothing changed. */
export function correctKits(defs, applied = []) {
  const due = KIT_CORRECTIONS.filter(c => !applied.includes(c.id))
  if (!due.length) return null
  let kits = defs
  for (const fix of due) {
    if (fix.remove) kits = kits.filter(k => k.id !== fix.remove)
    if (fix.add && !kits.some(k => k.id === fix.add.id)) kits = [...kits, { trays: [], ...fix.add }]
    if (fix.replace) {
      const old = kits.find(k => k.id === fix.replace.from)
      const next = { trays: old?.trays || [], ...fix.replace.to }
      kits = old
        ? kits.map(k => (k.id === fix.replace.from ? next : k))
        : kits.some(k => k.id === next.id) ? kits : [...kits, next]
    }
  }
  return { kits, applied: [...applied, ...due.map(c => c.id)] }
}

const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * The first list, from what Brent dictated in September (inventory.js).
 * Only a starting point: the stock-take is what makes it true.
 */
export function seedKits() {
  const kits = []
  for (const item of INVENTORY) {
    // TechnoMed's own kits are added below as ours, once each — one TM removal
    // kit, at Calvary (Brent, 4 Nov 2026) — not as a consignment.
    if (item.tmKit) continue
    for (const [site, count] of Object.entries(item.consigned || {})) {
      for (let n = 1; n <= count; n += 1) {
        kits.push({
          id: slug(`${item.system}-${site}${count > 1 ? `-${n}` : ''}`),
          name: count > 1 ? `${item.system} ${n}` : item.system,
          system: item.system, distributor: item.distributor || '',
          kind: 'consignment', home: site,
          trays: [...(KNOWN_TRAYS[item.system] || [])]
        })
      }
    }
    for (let n = 1; n <= (item.floating || 0); n += 1) {
      kits.push({
        id: slug(`${item.system}-floating${item.floating > 1 ? `-${n}` : ''}`),
        name: `${item.system} (TM loan)`, system: item.system, distributor: item.distributor || '',
        kind: 'floating', home: 'office',
        trays: [...(KNOWN_TRAYS[item.system] || [])]
      })
    }
  }
  for (const k of TECHNOMED_KITS) {
    const id = slug(`${k.system}-${k.home}`)
    if (!kits.some(x => x.id === id)) {
      kits.push({ id, name: k.system, system: k.system, distributor: k.distributor, kind: k.kind, home: k.home, trays: [] })
    }
  }
  return kits
}

export async function getKitSettings() {
  try {
    const raw = await redis('get', SETTINGS)
    if (raw) return { emailsOn: false, ...JSON.parse(raw) }
  } catch { /* defaults */ }
  return { emailsOn: false }
}

export async function saveKitSettings({ emailsOn }, by) {
  const settings = { emailsOn: Boolean(emailsOn), changedBy: by, changedAt: new Date().toISOString() }
  await redisSetBody(SETTINGS, JSON.stringify(settings))
  await addHistory({ kind: 'setting', text: `Hospital emails turned ${settings.emailsOn ? 'on' : 'off'}`, by })
  return settings
}

// ─── Courier numbers (Brent, 20 Nov 2026) ── one shared list, offered after a
// move is confirmed. See src/kit/couriers.js.
const COURIERS = 'kits:couriers'

export async function getCouriers() {
  try {
    const raw = await redis('get', COURIERS)
    if (raw) return withKnownNumbers(JSON.parse(raw))
  } catch { /* defaults */ }
  return DEFAULT_COURIERS
}

export async function saveCouriers(list, by) {
  const clean = cleanCouriers(list)
  await redisSetBody(COURIERS, JSON.stringify(clean))
  await addHistory({ kind: 'setting', text: 'Courier numbers changed', by })
  return clean
}

/** A courier called for a move, on the movement history. */
export async function logCourierCall({ kitId, courierId, itemName }, by) {
  const [kit, couriers] = await Promise.all([kitId ? listKits().then(ks => ks.find(k => k.id === kitId)) : null, getCouriers()])
  const courier = couriers.find(c => c.id === courierId)
  // Something that is not one of our kits is named by what was typed.
  const name = kit?.name || String(itemName || '').trim().slice(0, 80)
  if (!name || !courier) throw new Error('No such kit or courier')
  await addHistory({ kind: 'courier', ...(kit ? { kitId } : {}), kitName: name, by, text: `Courier called: ${courier.name}` })
}

const APPLIED = 'kits:applied'

export async function getDefs() {
  const raw = await redis('get', DEFS)
  if (!raw) {
    const kits = seedKits()
    await redisSetBody(DEFS, JSON.stringify(kits))
    await redisSetBody(APPLIED, JSON.stringify(KIT_CORRECTIONS.map(c => c.id)))
    return kits
  }
  const defs = JSON.parse(raw)
  let applied = []
  try { applied = JSON.parse((await redis('get', APPLIED)) || '[]') } catch { applied = [] }
  const corrected = correctKits(defs, applied)
  if (!corrected) return defs
  await redisSetBody(DEFS, JSON.stringify(corrected.kits))
  await redisSetBody(APPLIED, JSON.stringify(corrected.applied))
  // Where the old kit was recorded, the new one starts fresh at its home.
  await redis('del', LOC('mariner-outrigger-floating')).catch(() => {})
  for (const fix of KIT_CORRECTIONS.filter(c => c.seed && !applied.includes(c.id))) {
    try { await runSeed(fix.seed) } catch (err) { console.error('kit seed failed', fix.id, err?.message) }
  }
  return JSON.parse((await redis('get', DEFS)) || '[]')
}

/**
 * A set whose tray list came with it (the Mariner MIS agreement). The list is
 * written only if the set has none, so somebody's edits are never replaced;
 * each tray photo goes to Dropbox like an uploaded one, and a tray whose photo
 * cannot be filed is saved without it.
 */
async function runSeed(name) {
  if (name === 'diplomat-mis') {
    const { runDiplomatMis } = await import('./_kitSeedDiplomatMis.js')
    await runDiplomatMis()
    return
  }
  if (name === 'reform-loan-returned') {
    await settleLoanSet({ kitId: REFORM_LOAN_KIT.id, outcome: 'return', toName: 'E4 Surgical' }, { firstName: 'Claude for Brent' })
    return
  }
  if (name === 'emails-on') {
    await saveKitSettings({ emailsOn: true }, 'Brent (asked Claude, 30 Nov 2026)')
    return
  }
  if (name === 'shoreline') {
    const { runShorelineFix } = await import('./_kitShorelineFix.js')
    await runShorelineFix()
    return
  }
  if (name === 'corpectomy-colour') {
    const { CORPECTOMY_COLOUR } = await import('./_kitSeedCorpectomyPhoto.js')
    await colourTrayPhoto(/corpectomy/i, CORPECTOMY_COLOUR)
    return
  }
  if (name === 'screw-removal-colour') {
    const { SCREW_REMOVAL_COLOUR } = await import('./_kitSeedScrewRemovalPhoto.js')
    await colourTrayPhoto(/screw\s*removal/i, SCREW_REMOVAL_COLOUR)
    return
  }
  if (name === 'system-names') {
    for (const [from, to] of [['Catenary ALIF', 'Catenary'], ['Global BMD PLIF', 'Global BMD']]) {
      try { await renameSystem(from, to, 'Claude (system names without the operation)') } catch { /* none to rename */ }
    }
    return
  }
  if (name === 'reform-loan') {
    const { runReformLoan } = await import('./_kitSeedReformLoan.js')
    await runReformLoan()
    return
  }
  if (name === 'diplomat-kits') {
    const { runDiplomatKits } = await import('./_kitSeedDiplomatKits.js')
    await runDiplomatKits()
    return
  }
  if (name === 'cylox-clv') {
    const { runCyloxClv } = await import('./_kitSeedCyloxClv.js')
    await runCyloxClv()
    return
  }
  if (name === 'dakota-clv') {
    const { runDakotaClv } = await import('./_kitSeedDakotaClv.js')
    await runDakotaClv()
    return
  }
  if (name === 'catenary-trays') {
    const { CATENARY_CLV_TRAYS: trays, CATENARY_CLV_FILE: file } = await import('./_kitSeedCatenaryClv.js')
    const by = 'Claude (Calvary CSSD sheets, Catenary ALIF)'
    const sets = (await getDefs()).filter(k => /catenary|\balif\b/i.test(String(k.system || k.name)) && k.home === 'CLV' && k.kind !== 'floating')
    const key = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    for (const kit of sets.slice(0, 1)) {
      const current = await getTrayList(kit.id)
      const filled = (current?.trays || []).filter(t => (t.lines || []).length)
      const missing = trays.filter(t => !filled.some(f => key(f.name) === key(t.name)))
      if (!missing.length) continue
      await saveTrayList(kit.id, { trays: missing.map(t => ({ ...t, file })), source: { file, hospital: 'CLV' }, mode: filled.length ? 'add' : 'replace' }, by)
    }
    return
  }
  if (name === 'set-n-systems') {
    const defs = await getDefs()
    let changed = 0
    const next = defs.map(k => {
      const sys = String(k.system || '')
      const base = sys.replace(/\s+set\s*\d+$/i, '')
      if (base === sys || !base) return k
      changed += 1
      return { ...k, system: base }
    })
    if (changed) {
      await redisSetBody(DEFS, JSON.stringify(next))
      await addHistory({ kind: 'edit', by: 'Claude (sets under their system)', text: `${changed} set(s) put under their system (e.g. CYLOX Set 2 → CYLOX)` })
    }
    return
  }
  if (name === 'catenary-name') {
    try { await renameSystem('Global BMD ALIF', 'Catenary ALIF', 'Claude (the cage is Catenary ALIF)') } catch { /* none to rename */ }
    return
  }
  if (name === 'shoreline-photos') {
    const { runShorelinePhotos } = await import('./_kitShorelineFix.js')
    await runShorelinePhotos()
    return
  }
  if (name !== 'mariner-mis' && name !== 'mariner-mis-photos') return
  const { MARINER_MIS_KIT: kit, MARINER_MIS_TRAYS: trays, MARINER_MIS_FILE: file } = await import('./_kitSeedMarinerMis.js')
  const { PHOTOS } = await import('./_kitSeedMarinerMisPhotos.js')
  const { uploadFile } = await import('./_dropbox.js')
  // One at a time, each tried three times: Dropbox refuses several writes at
  // once into one folder (too_many_write_operations).
  const file1 = async t => {
    const path = `/Tray Lists/Tray Photos/${kit.name}/${t.name.replace(/[\\/:*?"<>|]/g, ' ')}.jpg`
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { await uploadFile(path, Buffer.from(PHOTOS[t.photo], 'base64')); return path } catch {
        await new Promise(res => setTimeout(res, process.env.VITEST ? 0 : 1500 * (attempt + 1)))
      }
    }
    return null
  }
  if (name === 'mariner-mis') {
    if ((await getTrayList(kit.id))?.trays?.length) return
    const withPhotos = []
    for (const t of trays) {
      const photo = await file1(t)
      withPhotos.push({ name: t.name, file, ...(photo ? { photo } : {}), lines: t.lines })
    }
    await saveTrayList(kit.id, { trays: withPhotos, source: { file, hospital: 'CLV' } }, 'Claude (from the consignment agreement)')
    return
  }
  // The photos missed: only trays of the agreement still without one, matched
  // by name; the list is read again just before writing so no edit is lost.
  const before = await getTrayList(kit.id)
  const missing = trays.filter(t => before?.trays?.some(x => x.name === t.name && !x.photo))
  const filed = new Map()
  for (const t of missing) {
    const photo = await file1(t)
    if (photo) filed.set(t.name, photo)
  }
  if (!filed.size) return
  const now = await getTrayList(kit.id)
  await redisSetBody(LIST(kit.id), JSON.stringify({
    ...now, trays: now.trays.map(t => (!t.photo && filed.has(t.name) ? { ...t, photo: filed.get(t.name) } : t))
  }))
  await addHistory({ kind: 'edit', kitId: kit.id, kitName: kit.name, by: 'Claude (from the consignment agreement)',
    text: `Tray photos added: ${[...filed.keys()].join(', ')}` })
}

/** Every kit with where it is now. */
export async function listKits() {
  const defs = await getDefs()
  const locs = defs.length ? await redis('mget', ...defs.map(k => LOC(k.id))) : []
  return defs.map((kit, i) => {
    let loc = null
    try { loc = locs[i] ? JSON.parse(locs[i]) : null } catch { loc = null }
    const { at, away, trayAt } = placesFromLoc(kit, loc)
    return {
      ...kit,
      at, away, trayAt,
      checkedAt: loc?.checkedAt || null,
      checkedBy: loc?.checkedBy || null
    }
  })
}

async function getLoc(id) {
  const raw = await redis('get', LOC(id))
  return raw ? JSON.parse(raw) : null
}

async function setLoc(id, loc) {
  await redisSetBody(LOC(id), JSON.stringify(loc))
}

export async function addHistory(entry) {
  const line = JSON.stringify({ ...entry, at: new Date().toISOString() })
  await redis('lpush', HISTORY, line)
  await redis('ltrim', HISTORY, 0, 499)
}

/** For other kit modules (documents) to write to the same log. */
export const logKitEvent = entry => addHistory(entry)

// ─── The order of the tiles (Brent, 11 Nov 2026: "the tiles … need to be able
// to be moved easily") ── one shared order, dragged on any phone, seen by all.
const ORDER = 'kits:order'

export async function getKitOrder() {
  const raw = await redis('get', ORDER)
  try { return raw ? JSON.parse(raw) : [] } catch { return [] }
}

export async function saveKitOrder(ids, by) {
  const defs = await getDefs()
  const known = new Set(defs.map(k => k.id))
  const clean = [...new Set((ids || []).map(String).filter(id => known.has(id)))]
  await redisSetBody(ORDER, JSON.stringify(clean))
  await addHistory({ kind: 'order', by, text: 'Kit room tiles rearranged' })
  return clean
}

export async function kitHistory(limit = 100) {
  const raw = await redis('lrange', HISTORY, 0, limit - 1)
  return (raw || []).map(r => { try { return JSON.parse(r) } catch { return null } }).filter(Boolean)
}

/** Adds, edits or removes a kit in the list. Trays are the usual reason. */
export async function saveKitDef(kit, by, renames = []) {
  const defs = await getDefs()
  const name = String(kit?.name || '').trim().slice(0, 60)
  if (!name) throw new Error('A kit needs a name')
  if (!PLACES[kit.home]) throw new Error('Choose where the kit lives')
  const trays = (kit.trays || []).map(t => String(t).trim().slice(0, 80)).filter(Boolean).slice(0, 40)
  // Two trays of one name would be one tray to a move or a stock-take.
  const dup = trays.find((t, i) => trays.findIndex(x => x.toLowerCase() === t.toLowerCase()) !== i)
  if (dup) throw new Error(`Two trays are called "${dup}" — give one a different name`)
  const id = kit.id || `${slug(name)}-${Date.now().toString(36)}`
  const clean = {
    id, name, system: String(kit.system || name).slice(0, 60),
    distributor: String(kit.distributor || '').slice(0, 30),
    kind: ['consignment', 'floating', 'technomed', 'loan'].includes(kit.kind) ? kit.kind : 'consignment',
    home: kit.home, trays,
    // The case a distributor's loan set is held for stays through an edit.
    ...(defs.find(k => k.id === kit.id)?.heldFor ? { heldFor: defs.find(k => k.id === kit.id).heldFor } : {}),
    // A set's kit label, its note and the spares mark stay through an edit (Brent, 2 Dec 2026).
    ...Object.fromEntries(['kitLabel', 'kitNote', 'spares', 'longTerm'].map(f => [f, defs.find(k => k.id === kit.id)?.[f]]).filter(([, v]) => v != null))
  }
  const at = defs.findIndex(k => k.id === id)
  const next = at >= 0 ? defs.map(k => (k.id === id ? clean : k)) : [...defs, clean]
  await redisSetBody(DEFS, JSON.stringify(next))
  const renamed = at >= 0 ? await renameTrays(id, renames) : []
  await addHistory({
    kind: 'edit', kitId: id, kitName: name, by,
    text: at < 0 ? 'Kit added'
      : renamed.length ? `Tray renamed: ${renamed.map(r => `${r.from} → ${r.to}`).join(', ')}` : 'Kit details changed'
  })
  return clean
}

/**
 * A tray renamed on the kit carries its new name everywhere the old one was
 * written: the tray list (contents and photo stay with it) and a kit that is
 * away with that tray. Without this the list and the kit would disagree.
 */
async function renameTrays(kitId, renames) {
  const map = new Map((renames || [])
    .map(r => [String(r?.from || '').trim(), String(r?.to || '').trim().slice(0, 80)])
    .filter(([from, to]) => from && to && from !== to))
  if (!map.size) return []
  const rename = n => (map.has(n) ? map.get(n) : n)
  const list = await getTrayList(kitId)
  if (list?.trays?.length) {
    await redisSetBody(LIST(kitId), JSON.stringify({ ...list, trays: list.trays.map(t => ({ ...t, name: rename(t.name) })) }))
  }
  const loc = await getLoc(kitId)
  if (loc?.trays?.length) await setLoc(kitId, { ...loc, trays: loc.trays.map(rename) })
  return [...map].map(([from, to]) => ({ from, to }))
}

export async function removeKitDef(id, by) {
  const defs = await getDefs()
  const kit = defs.find(k => k.id === id)
  if (!kit) throw new Error('No such kit')
  await redisSetBody(DEFS, JSON.stringify(defs.filter(k => k.id !== id)))
  await redis('del', LOC(id))
  await addHistory({ kind: 'edit', kitId: id, kitName: kit.name, text: 'Kit removed', by })
}

/** Stock-take: "it is here, I have seen it." */
export async function checkKit(id, at, by) {
  if (!PLACES[at]) throw new Error('Choose where the kit is')
  const kit = (await getDefs()).find(k => k.id === id)
  if (!kit) throw new Error('No such kit')
  const loc = (await getLoc(id)) || {}
  const moved = (loc.at || kit.home) !== at
  const next = moved
    ? { at, since: new Date().toISOString(), by, trays: kit.trays, note: 'Found here at stock-take' }
    : { ...loc }
  await setLoc(id, { ...next, at, checkedAt: new Date().toISOString(), checkedBy: by })
  await addHistory({
    kind: 'check', kitId: id, kitName: kit.name, to: at, by,
    text: moved ? `Stock-take: found at ${PLACES[at].short}` : `Stock-take: confirmed at ${PLACES[at].short}`
  })
}

// ─── The email ───────────────────────────────────────────────────────────────

function longDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''))
  if (!m) return ''
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()]
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'][d.getUTCMonth()]
  return `${day} ${Number(m[3])} ${month}`
}
const shortDate = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? `${Number(m[2])}/${Number(m[1])}` : '' }

/**
 * Copied on anything moving between Calvary and RHH, either way (Brent, 23 Nov
 * 2026: Brett, Julie Robinson and Toby Long) — the `hospital_transfers`
 * contact in Admin → Supplier notices, never from the request.
 */
export function betweenHospitalsCc(from, to, contacts = []) {
  const pair = [from, to].sort().join('-')
  if (pair !== 'CLV-RHH') return []
  const c = contacts.find(x => x.id === 'hospital_transfers')
  return c ? [...(c.to || []), ...(c.cc || [])] : []
}

const KIND_WORD = { consignment: 'consignment', floating: 'TechnoMed loan', technomed: 'TechnoMed', loan: 'distributor loan' }

/**
 * Who hears about a move, and the words they get. Pure, so it can be tested
 * line by line — this is the part that must never say something untrue.
 *
 * Every hospital at either end hears about it: into a hospital, that
 * hospital; out of one hospital into the other, both; out of a hospital back
 * to the office, the hospital it left. A return is announced like any move
 * (Brent, 26 Nov 2026: "we would like to turn on notification emails when a
 * kit is returned (same as when we send a kit) … close the loop after the
 * transfer is complete") — only an office-to-office move tells nobody.
 */
export function draftKitEmail({ kit, from, to, trays, date, today, caseDate, surname, note, sender, contacts, team, isReturn = false }) {
  const hospitals = [to, from].filter((h, i, a) => HOSPITAL_CONTACT[h] && a.indexOf(h) === i)
  if (!hospitals.length) return null
  const people = hospitals.map(h => contacts.find(c => c.id === HOSPITAL_CONTACT[h])).filter(Boolean)
  if (!people.length) return null
  const toList = [...new Set(people.flatMap(p => p.to || []))]
  const ccList = [...new Set([...people.flatMap(p => p.cc || []), ...betweenHospitalsCc(from, to, contacts), 'bookings@technomed.com.au', ...team]
    .filter(a => !toList.map(x => x.toLowerCase()).includes(String(a).toLowerCase())))]
  const names = people.map(p => p.greeting || p.name)
  // "Hi Katelin, Sharon and Loans team" — the receiving hospital first.
  const greeting = names.join(', ')

  const when = !date || date === today ? 'today' : `on ${longDate(date)}`
  const allTrays = kit.trays || []
  const sending = trays && trays.length ? trays : allTrays
  const partial = allTrays.length > 0 && sending.length < allTrays.length
  const what = `${kit.system} ${KIND_WORD[kit.kind] || ''} ${sending.length === 1 ? 'tray' : 'trays'}`.replace(/\s+/g, ' ')

  const verb = isReturn
    ? (when === 'today' ? 'is returning' : 'will be returning')
    : (when === 'today' ? 'is moving' : 'will be moving')
  const lines = [
    `Hi ${greeting},`,
    '',
    `Just letting you know TechnoMed ${verb} the ${what} from ${PLACES[from]?.long || from} to ${PLACES[to].long} ${when}.`,
    ''
  ]
  if (sending.length) {
    lines.push(`${kit.system}${partial ? ` (${sending.length} of ${allTrays.length} trays)` : ''}:`)
    for (const t of sending) lines.push(`- ${t}`)
    lines.push('')
  }
  if (isReturn) {
    lines.push(`This closes off the earlier transfer — the ${sending.length === 1 ? 'tray goes' : 'trays go'} back to ${PLACES[to].short}.`)
    lines.push('')
  }
  if (caseDate && !isReturn) {
    lines.push(`It's needed for a case at ${PLACES[to].short} on ${longDate(caseDate)}${surname ? ` — please assign it to pt ${surname}` : ''}.`)
    lines.push('')
  }
  if (note && String(note).trim()) { lines.push(String(note).trim()); lines.push('') }
  // Signed off by sendBookingNotice, with the sender's name, role and details.
  lines.push('Any questions, let me know.')

  const subject = `TechnoMed kit ${isReturn ? 'return' : 'transfer'} — ${kit.system} to ${PLACES[to].short} ${shortDate(date || today)}`.trim()
  return { to: toList, cc: ccList, subject, text: lines.join('\n') }
}

function clinicalTeam() {
  return STAFF.filter(s => s.isClinicalTeam || s.email === 'brenton@technomed.com.au').map(s => s.email)
}

/**
 * Step one of a move: what will happen, and the email, held for an hour under
 * an id. Nothing is moved or sent yet.
 */
export async function prepareMove({ kitId, to, trays, date, today, caseDate, surname, surgeon, note }, sender) {
  if (!PLACES[to]) throw new Error('Choose where the kit is going')
  const kit = (await listKits()).find(k => k.id === kitId)
  if (!kit) throw new Error('No such kit')
  const validTrays = (trays || []).filter(t => (kit.trays || []).includes(t))
  if ((kit.trays || []).length && !validTrays.length) throw new Error('Tick at least one tray')
  // Trays move on their own now (Brent, 20 Nov 2026): refused only when every
  // tray chosen is already there.
  const already = (kit.trays || []).length ? validTrays.every(t => trayPlace(kit, t) === to) : kit.at === to
  if (already) throw new Error(`${validTrays.length === 1 ? validTrays[0] : kit.name} ${validTrays.length > 1 ? 'are' : 'is'} already at ${PLACES[to].short}`)
  const from = (kit.trays || []).length ? movingFrom(kit, validTrays) : kit.at
  const settings = await getKitSettings()
  const { contacts } = await getNoticeSettings()
  const isReturn = to === kit.home
  const email = draftKitEmail({
    kit, from, to, trays: validTrays, date, today, isReturn,
    caseDate: /^\d{4}-\d{2}-\d{2}$/.test(caseDate || '') ? caseDate : '',
    surname: String(surname || '').trim().slice(0, 40),
    note: String(note || '').slice(0, 500), sender, contacts,
    team: clinicalTeam().filter(e => e !== sender?.email)
  })
  const id = `${kitId}-${Date.now().toString(36)}`
  const pending = {
    id, kitId, kitName: kit.name, from, to, trays: validTrays, date: date || today,
    note: String(note || '').slice(0, 500), caseDate: caseDate || '', surname: String(surname || '').slice(0, 40),
    surgeon: String(surgeon || '').trim().slice(0, 40), email, by: sender?.email
  }
  await redisSetBody(PENDING(id), JSON.stringify(pending))
  await redis('expire', PENDING(id), 3600)
  return { ...pending, emailsOn: settings.emailsOn, isReturn }
}

/**
 * Step two: do it. The location changes only here. With `send`, and emails
 * switched on, the email goes first — a move whose email failed is not
 * recorded, so it can be tried again rather than half-done.
 */
export async function confirmMove({ id, send, text }, sender, sendEmail) {
  const raw = await redis('get', PENDING(id))
  if (!raw) throw new Error('This move has expired — start it again')
  const pending = JSON.parse(raw)
  if (pending.by !== sender?.email) throw new Error('Only the person who started this move can confirm it')
  const settings = await getKitSettings()
  let emailed = false
  if (send && pending.email && settings.emailsOn) {
    const body = String(text || pending.email.text).slice(0, 5000)
    await sendEmail({ ...pending.email, text: body }, sender)
    emailed = true
  }
  const kit = (await getDefs()).find(k => k.id === pending.kitId)
  const isReturn = kit && pending.to === kit.home
  const before = (await getLoc(pending.kitId)) || {}
  await setLoc(pending.kitId, applyMove(kit || { home: pending.to, trays: [] }, before, {
    to: pending.to, trays: pending.trays,
    meta: {
      since: new Date().toISOString(), by: sender?.email, byName: sender?.firstName,
      caseDate: pending.caseDate, surname: pending.surname, surgeon: pending.surgeon, note: pending.note, date: pending.date
    }
  }))
  await redis('del', PENDING(id))
  await addHistory({
    kind: isReturn ? 'return' : 'move', kitId: pending.kitId, kitName: pending.kitName,
    from: pending.from, to: pending.to, trays: pending.trays, by: sender?.firstName || sender?.email,
    emailed, emailTo: emailed ? pending.email.to : [],
    text: `${isReturn ? 'Returned' : 'Moved'} ${PLACES[pending.from]?.short || pending.from} → ${PLACES[pending.to].short}`
      + (kit && pending.trays?.length && pending.trays.length < (kit.trays || []).length ? ` (${pending.trays.join(', ')})` : '')
      + (emailed ? ' · hospital emailed' : pending.email ? ' · no email sent' : '')
  })
  return { ok: true, emailed }
}

// ─── Any trays from any sets, in one move (Brent, 21 Dec 2026) ─────────────
// "Select ANY tray from ANY of the sets and transfer them individually … say
// we have borrowed torque and reduction, pedicle screws, insertion etc and
// have the emails sent." One move, one email naming each tray and the set it
// is from; each set's stored place is changed for its own trays, so the kit
// room shows them as transferred and asks for them back as for any tray.

const setWords = kit => (kit.kitLabel ? `${PLACES[kit.home]?.short || kit.home} ${kit.kitLabel}` : kit.name)

/** The email for trays from several sets. Pure. `groups`: [{ kit, from, trays }]. */
export function draftTraysEmail({ groups, to, date, today, caseDate, surname, note, contacts, team }) {
  const live = (groups || []).filter(g => g.trays?.length)
  if (!live.length || !PLACES[to]) return null
  const froms = [...new Set(live.map(g => g.from))]
  const hospitals = [to, ...froms].filter((h, i, a) => HOSPITAL_CONTACT[h] && a.indexOf(h) === i)
  const people = hospitals.map(h => contacts.find(c => c.id === HOSPITAL_CONTACT[h])).filter(Boolean)
  if (!people.length) return null
  const toList = [...new Set(people.flatMap(p => p.to || []))]
  const lower = toList.map(x => x.toLowerCase())
  const ccList = [...new Set([...people.flatMap(p => p.cc || []), ...froms.flatMap(f => betweenHospitalsCc(f, to, contacts)), 'bookings@technomed.com.au', ...team])]
    .filter(a => !lower.includes(String(a).toLowerCase()))
  const isReturn = live.every(g => g.kit.home === to)
  const systems = [...new Set(live.map(g => g.kit.system || g.kit.name))]
  const count = live.reduce((n, g) => n + g.trays.length, 0)
  const what = `${systems.length === 1 ? `${systems[0]} ` : ''}${count === 1 ? 'tray' : 'trays'}`
  const when = !date || date === today ? 'today' : `on ${longDate(date)}`
  const verb = isReturn ? (when === 'today' ? 'is returning' : 'will be returning') : (when === 'today' ? 'is moving' : 'will be moving')
  const fromWords = froms.length === 1 ? ` from ${PLACES[froms[0]]?.long || froms[0]}` : ''
  const lines = [
    `Hi ${people.map(p => p.greeting || p.name).join(', ')},`,
    '',
    `Just letting you know TechnoMed ${verb} ${count === 1 ? 'this' : `these ${count}`} ${what}${fromWords} to ${PLACES[to].long} ${when}:`,
    ''
  ]
  const many = live.length > 1
  for (const f of froms) {
    if (froms.length > 1) lines.push(`From ${PLACES[f]?.short || f}:`)
    for (const g of live.filter(x => x.from === f)) {
      for (const t of g.trays) lines.push(`- ${systems.length > 1 ? `${g.kit.system || g.kit.name} ` : ''}${t}${many ? ` (from the ${setWords(g.kit)} set)` : ''}`)
    }
    lines.push('')
  }
  if (isReturn) { lines.push(`This closes off the earlier transfer — the ${count === 1 ? 'tray goes' : 'trays go'} back to ${PLACES[to].short}.`); lines.push('') }
  if (caseDate && !isReturn) {
    lines.push(`${count === 1 ? "It's" : "They're"} needed for a case at ${PLACES[to].short} on ${longDate(caseDate)}${surname ? ` — please assign ${count === 1 ? 'it' : 'them'} to pt ${surname}` : ''}.`)
    lines.push('')
  }
  if (note && String(note).trim()) { lines.push(String(note).trim()); lines.push('') }
  lines.push('Any questions, let me know.')
  const subject = `TechnoMed kit ${isReturn ? 'return' : 'transfer'} — ${systems.length === 1 ? systems[0] : 'trays'} to ${PLACES[to].short} ${shortDate(date || today)}`.trim()
  return { to: toList, cc: ccList, subject, text: lines.join('\n') }
}

/** Groups of { kit, from, trays } for the trays chosen, those already at `to` left out. Pure. */
export function traysToMove(kits, parts, to) {
  const groups = []
  for (const part of parts || []) {
    const kit = kits.find(k => k.id === part?.kitId)
    if (!kit) continue
    const chosen = [...new Set((part.trays || []).filter(t => (kit.trays || []).includes(t)))]
    for (const t of chosen) {
      const from = trayPlace(kit, t)
      if (from === to) continue
      let g = groups.find(x => x.kit.id === kit.id && x.from === from)
      if (!g) { g = { kit, from, trays: [] }; groups.push(g) }
      g.trays.push(t)
    }
  }
  return groups
}

export async function prepareTraysMove({ parts, to, date, today, caseDate, surname, surgeon, note }, sender) {
  if (!PLACES[to]) throw new Error('Choose where the trays are going')
  const kits = await listKits()
  const chosen = (parts || []).reduce((n, p) => n + (p?.trays?.length || 0), 0)
  if (!chosen) throw new Error('Tick at least one tray')
  const groups = traysToMove(kits, parts, to)
  if (!groups.length) throw new Error(`${chosen === 1 ? 'That tray is' : 'Those trays are'} already at ${PLACES[to].short}`)
  const settings = await getKitSettings()
  const { contacts } = await getNoticeSettings()
  const clean = {
    caseDate: /^\d{4}-\d{2}-\d{2}$/.test(caseDate || '') ? caseDate : '',
    surname: String(surname || '').trim().slice(0, 40),
    surgeon: String(surgeon || '').trim().slice(0, 40),
    note: String(note || '').slice(0, 500)
  }
  const email = draftTraysEmail({ groups, to, date, today, ...clean, contacts, team: clinicalTeam().filter(e => e !== sender?.email) })
  const id = `trays-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const pending = {
    id, many: true, to, date: date || today, ...clean, email, by: sender?.email,
    groups: groups.map(g => ({ kitId: g.kit.id, kitName: g.kit.name, from: g.from, trays: g.trays }))
  }
  await redisSetBody(PENDING(id), JSON.stringify(pending))
  await redis('expire', PENDING(id), 3600)
  return { ...pending, emailsOn: settings.emailsOn, isReturn: groups.every(g => g.kit.home === to) }
}

export async function confirmTraysMove({ id, send, text }, sender, sendEmail) {
  const raw = await redis('get', PENDING(id))
  if (!raw) throw new Error('This move has expired — start it again')
  const pending = JSON.parse(raw)
  if (!pending.many) throw new Error('This move has expired — start it again')
  if (pending.by !== sender?.email) throw new Error('Only the person who started this move can confirm it')
  const settings = await getKitSettings()
  let emailed = false
  if (send && pending.email && settings.emailsOn) {
    await sendEmail({ ...pending.email, text: String(text || pending.email.text).slice(0, 5000) }, sender)
    emailed = true
  }
  const defs = await getDefs()
  const meta = {
    since: new Date().toISOString(), by: sender?.email, byName: sender?.firstName,
    caseDate: pending.caseDate, surname: pending.surname, surgeon: pending.surgeon, note: pending.note, date: pending.date
  }
  const byKit = new Map()
  for (const g of pending.groups) byKit.set(g.kitId, [...(byKit.get(g.kitId) || []), g])
  for (const [kitId, gs] of byKit) {
    const def = defs.find(k => k.id === kitId)
    if (!def) continue
    const trays = gs.flatMap(g => g.trays)
    const before = (await getLoc(kitId)) || {}
    await setLoc(kitId, applyMove(def, before, { to: pending.to, trays, meta }))
    const isReturn = pending.to === def.home
    const from = gs.map(g => PLACES[g.from]?.short || g.from).filter((x, i, a) => a.indexOf(x) === i).join(' + ')
    await addHistory({
      kind: isReturn ? 'return' : 'move', kitId, kitName: def.name, from: gs[0].from, to: pending.to, trays,
      by: sender?.firstName || sender?.email, emailed, emailTo: emailed ? pending.email.to : [],
      text: `${isReturn ? 'Returned' : 'Moved'} ${from} → ${PLACES[pending.to].short}`
        + (trays.length < (def.trays || []).length ? ` (${trays.join(', ')})` : '')
        + (emailed ? ' · hospital emailed' : pending.email ? ' · no email sent' : '')
    })
  }
  await redis('del', PENDING(id))
  return { ok: true, emailed }
}

// ─── Keep it here for another case (Brent, 30 Nov 2026) ─────────────────────
// "An option to be able to keep this kit on site at RHH and reallocate it to
// another case for Wednesday." A set away from home is given a new case where
// it is: nothing moves, no email goes; the case it was for is kept on the
// history line. Pure: `reassignedLoc`.
export function reassignedLoc(loc, { caseDate = '', surname = '', surgeon = '' } = {}, who = {}) {
  if (!loc || !loc.at) throw new Error('This set is at home — use Move to send it somewhere')
  return {
    ...loc,
    caseDate: String(caseDate || '').slice(0, 10),
    surname: String(surname || '').slice(0, 60),
    surgeon: String(surgeon || '').slice(0, 60),
    keptBy: who.firstName || who.email || '',
    keptAt: new Date().toISOString(),
    previousCase: loc.surname || loc.caseDate ? { caseDate: loc.caseDate || '', surname: loc.surname || '', surgeon: loc.surgeon || '' } : (loc.previousCase || null)
  }
}

/**
 * The email for a set kept where it is for another case (Brent, 30 Nov 2026:
 * "draft an email to RHH loans to keep the kit and ask them to turn it
 * around"). To the loans team of the hospital the set is at. Pure.
 */
export function draftKeepEmail({ kit, at, caseDate, surname, surgeon, previous, today, contacts, team }) {
  const person = contacts.find(c => c.id === HOSPITAL_CONTACT[at])
  if (!person) return null
  const toList = [...new Set(person.to || [])]
  const lower = toList.map(x => x.toLowerCase())
  const ccList = [...new Set([...(person.cc || []), 'bookings@technomed.com.au', ...team])]
    .filter(a => !lower.includes(String(a).toLowerCase()))
  const home = kit.home && kit.home !== at && PLACES[kit.home] ? `${PLACES[kit.home].short} ` : ''
  const what = `${home}${kit.system || kit.name} ${KIND_WORD[kit.kind] || ''} set`.replace(/\s+/g, ' ').trim()
  const trays = kit.trays || []
  const after = previous?.surname ? ` after pt ${previous.surname}'s case` : ''
  const lines = [
    `Hi ${person.greeting || person.name},`,
    '',
    `Could you please keep the ${what} at ${PLACES[at]?.short || at}${after}, and turn it around for another case:`,
    '',
    `Pt ${surname || '—'}${surgeon ? ` · ${surgeon}` : ''} · ${longDate(caseDate)}`,
    ''
  ]
  if (trays.length) {
    lines.push(`${kit.system || kit.name}:`)
    for (const t of trays) lines.push(`- ${t}`)
    lines.push('')
  }
  const soon = today && caseDate && caseDate <= addDays(today, 1)
  lines.push(soon ? "It's needed again within a day — please process it as a priority." : 'Please reprocess it and hold it for that case rather than sending it back.')
  lines.push('')
  lines.push('Any questions, let me know.')
  const subject = `TechnoMed kit — please keep and turn around ${kit.system || kit.name} at ${PLACES[at]?.short || at} for ${shortDate(caseDate)}`
  return { to: toList, cc: ccList, subject, text: lines.join('\n') }
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Keep a set where it is for another case. With `preview` it only returns the
 * email; with `send` the email (its `text` as edited) goes first and the set is
 * kept only once it has; without either, it is kept and nobody is told.
 * Asking again for the same case is fine — that is how an email is re-sent.
 */
export async function reassignCase({ kitId, caseDate, surname, surgeon, preview = false, send = false, text = '', today = '' }, sender, sendEmail) {
  const kit = (await getDefs()).find(k => k.id === kitId)
  if (!kit) throw new Error('That kit is not on the list')
  const loc = await getLoc(kitId)
  if (!loc?.at || loc.at === kit.home) throw new Error('This set is at home — use Move to send it somewhere')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(caseDate || ''))) throw new Error('Choose the case it is staying for')
  const next = reassignedLoc(loc, { caseDate, surname, surgeon }, sender)
  // The case it came for: the one already on the set, unless this is a re-send
  // for the same case, when it is the one before that.
  const sameCase = loc.caseDate === next.caseDate && String(loc.surname || '').toLowerCase() === next.surname.toLowerCase()
  const previous = sameCase ? loc.previousCase : next.previousCase
  if (sameCase) next.previousCase = loc.previousCase || null
  let email = null
  if (preview || send) {
    const { contacts } = await getNoticeSettings()
    email = draftKeepEmail({ kit, at: loc.at, caseDate: next.caseDate, surname: next.surname, surgeon: next.surgeon, previous, today, contacts, team: clinicalTeam() })
  }
  if (preview) return { email }
  let emailed = false
  if (send) {
    if (!email) throw new Error(`No loans contact for ${PLACES[loc.at]?.short || loc.at} — add one in Admin → Supplier notices`)
    const body = String(text || '').trim() ? String(text).slice(0, 8000) : email.text
    await sendEmail({ ...email, text: body }, sender)
    emailed = true
  }
  await setLoc(kitId, next)
  const was = previous?.surname ? ` (was pt ${previous.surname})` : ''
  await addHistory({
    kind: 'keep', kitId, kitName: kit.name, from: loc.at, to: loc.at, by: sender?.firstName || sender?.email,
    text: `Kept at ${PLACES[loc.at]?.short || loc.at} for pt ${next.surname || '—'}${next.caseDate ? ` · ${next.caseDate}` : ''}${was}${emailed ? ' · loans team emailed' : ''}`
  })
  return { ok: true, emailed }
}

// ─── Moving something else (Brent, 23 Nov 2026) ─────────────────────────────
// "An entry page ... for kit transfers that aren't part of our day to day kit
// ... when we get asked to transfer the Brainlab trays on behalf of the
// hospital ... still be able to email the respective loans departments and
// book couriers." Not a kit record: nothing's location is kept, only a line on
// the movement history. Same two steps as a kit move — the email is shown and
// editable, then sent — and, like an instrument repair, it is sent whatever
// the kit-move hospital-email switch says (that switch waits on the stock-take
// of our own kits).

const OTHER_PLACES = ['office', 'CLV', 'RHH']
const clip = (v, n) => String(v || '').trim().slice(0, n)

/** The email for something that is not one of our kits. Pure. */
export function draftOtherEmail({ item, owner, from, to, trays = [], date, today, caseDate, surname, note, contacts, team }) {
  // Every hospital at either end hears about it — out of a hospital as much as
  // into one, since it is usually their property we are carrying.
  const hospitals = [to, from].filter((h, i, a) => HOSPITAL_CONTACT[h] && a.indexOf(h) === i)
  const people = hospitals.map(h => contacts.find(c => c.id === HOSPITAL_CONTACT[h])).filter(Boolean)
  if (!people.length) return null
  const toList = [...new Set(people.flatMap(p => p.to || []))]
  const lower = toList.map(x => x.toLowerCase())
  const ccList = [...new Set([...people.flatMap(p => p.cc || []), ...betweenHospitalsCc(from, to, contacts), 'bookings@technomed.com.au', ...team]
    .filter(a => !lower.includes(String(a).toLowerCase())))]
  const greeting = people.map(p => p.greeting || p.name).join(', ')
  const when = !date || date === today ? 'today' : `on ${longDate(date)}`
  const whose = owner ? ` (${/^(RHH|Calvary)$/i.test(owner) ? `${PLACES[owner.toUpperCase() === 'RHH' ? 'RHH' : 'CLV'].short}'s` : owner}${/^(RHH|Calvary)$/i.test(owner) ? '' : "'s"})` : ''
  const lines = [
    `Hi ${greeting},`,
    '',
    `Just letting you know TechnoMed ${when === 'today' ? 'is moving' : 'will be moving'} the ${item}${whose} from ${PLACES[from].long} to ${PLACES[to].long} ${when}.`,
    ''
  ]
  if (trays.length) {
    lines.push(`${item}:`)
    for (const t of trays) lines.push(`- ${t}`)
    lines.push('')
  }
  if (caseDate && PLACES[to] && to !== 'office') {
    lines.push(`It's needed for a case at ${PLACES[to].short} on ${longDate(caseDate)}${surname ? ` — please assign it to pt ${surname}` : ''}.`)
    lines.push('')
  }
  if (note) { lines.push(note); lines.push('') }
  lines.push('Any questions, let me know.')
  const subject = `TechnoMed transfer — ${item} to ${PLACES[to].short} ${shortDate(date || today)}`.trim()
  return { to: toList, cc: ccList, subject, text: lines.join('\n') }
}

export async function prepareOtherMove({ item, owner, from, to, trays, date, today, caseDate, surname, surgeon, note }, sender) {
  const what = clip(item, 80)
  if (!what) throw new Error('Say what is being moved')
  if (!OTHER_PLACES.includes(from)) throw new Error('Choose where it is coming from')
  if (!OTHER_PLACES.includes(to)) throw new Error('Choose where it is going')
  if (from === to) throw new Error('It is already there — choose another place')
  const list = (Array.isArray(trays) ? trays : String(trays || '').split('\n'))
    .map(t => clip(t, 80)).filter(Boolean).slice(0, 30)
  const { contacts } = await getNoticeSettings()
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : today
  const pending = {
    id: `other-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind: 'other', item: what, owner: clip(owner, 60), from, to, trays: list, date: day,
    caseDate: /^\d{4}-\d{2}-\d{2}$/.test(caseDate || '') ? caseDate : '',
    surname: clip(surname, 40), surgeon: clip(surgeon, 40), note: clip(note, 500), by: sender?.email
  }
  pending.email = draftOtherEmail({ ...pending, today, contacts, team: clinicalTeam().filter(e => e !== sender?.email) })
  await redisSetBody(PENDING(pending.id), JSON.stringify(pending))
  await redis('expire', PENDING(pending.id), 3600)
  return pending
}

export async function confirmOtherMove({ id, send, text }, sender, sendEmail) {
  const raw = String(id || '').startsWith('other-') ? await redis('get', PENDING(id)) : null
  if (!raw) throw new Error('This move has expired — start it again')
  const pending = JSON.parse(raw)
  if (pending.by !== sender?.email) throw new Error('Only the person who started this move can confirm it')
  let emailed = false
  if (send && pending.email) {
    await sendEmail({ ...pending.email, text: String(text || pending.email.text).slice(0, 5000) }, sender)
    emailed = true
  }
  await redis('del', PENDING(id))
  await addHistory({
    kind: 'other', kitName: pending.item, from: pending.from, to: pending.to, trays: pending.trays,
    by: sender?.firstName || sender?.email, emailed, emailTo: emailed ? pending.email.to : [],
    text: `Moved ${PLACES[pending.from].short} → ${PLACES[pending.to].short}${pending.owner ? ` for ${pending.owner}` : ''} (not one of our kits)`
      + (emailed ? ' · hospital emailed' : pending.email ? ' · no email sent' : '')
  })
  return { ok: true, emailed }
}

/** A return: home, no email. */
export async function returnKit(kitId, sender) {
  const kit = (await listKits()).find(k => k.id === kitId)
  if (!kit) throw new Error('No such kit')
  if (!kit.away) throw new Error(`${kit.name} is already home`)
  const before = (await getLoc(kitId)) || {}
  await setLoc(kitId, { at: kit.home, checkedAt: before.checkedAt || null, checkedBy: before.checkedBy || null })
  await addHistory({
    kind: 'return', kitId, kitName: kit.name, from: kit.at, to: kit.home,
    by: sender?.firstName || sender?.email,
    text: `Returned ${PLACES[kit.at]?.short || kit.at} → ${PLACES[kit.home].short}`
  })
}

/**
 * A system's name, on every set of it (Brent, 21 Nov 2026: the name on a
 * system's tile could not be changed — it is the sets' `system`, and Set
 * details only edited one set's own name). A set's name that starts with the
 * old system name takes the new one too.
 */
export async function renameSystem(from, to, by) {
  const old = String(from || '').trim()
  const name = String(to || '').trim().slice(0, 60)
  if (!old || !name) throw new Error('A system needs a name')
  const defs = await getDefs()
  const same = s => String(s || '').trim().toLowerCase() === old.toLowerCase()
  const hit = defs.filter(k => same(k.system) || (!k.system && same(k.name)))
  if (!hit.length) throw new Error(`No system called "${old}"`)
  if (name.toLowerCase() !== old.toLowerCase() && defs.some(k => !hit.includes(k) && String(k.system || k.name).trim().toLowerCase() === name.toLowerCase())) {
    throw new Error(`There is already a system called "${name}"`)
  }
  const next = defs.map(k => {
    if (!hit.includes(k)) return k
    const kitName = String(k.name || '').toLowerCase().startsWith(old.toLowerCase()) ? name + String(k.name).slice(old.length) : k.name
    return { ...k, system: name, name: kitName }
  })
  await redisSetBody(DEFS, JSON.stringify(next))
  await addHistory({ kind: 'edit', by, text: `System renamed ${old} → ${name}` })
  return { renamed: hit.length }
}

/**
 * Every set and every tray back where it lives, in one go (Brent, 20 Nov
 * 2026: "a button to reset all trays to their original locations in one
 * tap"). Nobody is emailed; the stock-take ticks are kept. One history line.
 */
export async function resetAllLocations(by) {
  const kits = await listKits()
  const moved = kits.filter(k => k.away || Object.keys(k.trayAt || {}).length)
  if (!moved.length) return { reset: 0, trays: 0 }
  const locs = await redis('mget', ...moved.map(k => LOC(k.id)))
  let trays = 0
  for (const [i, k] of moved.entries()) {
    let before = {}
    try { before = locs[i] ? JSON.parse(locs[i]) : {} } catch { before = {} }
    trays += k.away ? (k.trays || []).length || 1 : Object.keys(k.trayAt || {}).length
    await setLoc(k.id, { at: k.home, checkedAt: before.checkedAt || null, checkedBy: before.checkedBy || null })
  }
  await addHistory({ kind: 'return', by, text: `Every tray reset to where it lives (${moved.length} ${moved.length === 1 ? 'set' : 'sets'}, ${trays} ${trays === 1 ? 'tray' : 'trays'})` })
  return { reset: moved.length, trays }
}

// ─── Tray lists ──────────────────────────────────────────────────────────────
// What each tray in a kit should hold, read from the hospital's own copy (or
// ours) by api/_trayLists.js and checked by a person before it is saved. Kept
// apart from the kit list because a set's lines run to hundreds, and the kit
// list is read on every visit to the kit room.

const LIST = id => `kits:list:${id}`

export async function getTrayList(kitId) {
  const raw = await redis('get', LIST(kitId))
  return raw ? JSON.parse(raw) : null
}

/**
 * Saves a checked tray list onto a kit. The kit's tray names become the
 * list's, so a move ticks the same trays the list counts.
 */
// `mode: 'add'` (Aimee, 4 Nov 2026: "Can only save one tray list document,
// trying to add another one replaces over the previous document"): a kit like
// Diplomat comes as one document per tray, so a save adds its trays to the
// list the kit has — a tray of the same name is replaced, every other tray is
// kept. `'replace'` (the default, as before) starts the list again.
export async function saveTrayList(kitId, { trays, source, mode = 'replace' }, by) {
  const defs = await getDefs()
  const kit = defs.find(k => k.id === kitId)
  if (!kit) throw new Error('No such kit')
  const incoming = (trays || []).slice(0, 40).map(t => ({
    name: String(t?.name || '').trim().slice(0, 80),
    // Which document each tray came from, now that a list can be built from
    // several.
    file: String(t?.file || source?.file || '').slice(0, 160),
    dropboxPath: String(t?.dropboxPath || '').slice(0, 300),
    // The tray's photograph, kept in Dropbox; only a path under the photos
    // folder is accepted, so this cannot point the portal at any other file.
    photo: /^\/Tray Lists\/Tray Photos\//.test(String(t?.photo || '')) ? String(t.photo).slice(0, 300) : null,
    lines: (t?.lines || []).slice(0, 400).map(l => ({
      code: String(l?.code || '').trim().slice(0, 40),
      description: String(l?.description || '').trim().slice(0, 120),
      qty: Math.max(0, Math.round(Number(l?.qty) || 0)),
      kind: l?.kind === 'implant' ? 'implant' : 'instrument',
      // The item's own picture, under the same folder rule as the tray's.
      ...(isTrayPhotoPath(l?.photo) ? { photo: String(l.photo).slice(0, 300) } : {})
    })).filter(l => l.code || l.description)
  })).filter(t => t.name && t.lines.length)
  if (!incoming.length) throw new Error('There is nothing in that tray list to save')

  const before = mode === 'add' ? await getTrayList(kitId) : null
  const key = name => name.toLowerCase()
  // A tray replaces a kept one only when it is from the same document; any
  // other clash gets a number (Aimee, 11 Nov 2026 — see trayNames.js).
  const fresh = new Map(uniqueTrayNames(incoming, before?.trays || []).map(t => [key(t.name), t]))
  const kept = (before?.trays || []).filter(t => !fresh.has(key(t.name)))
  const clean = [...kept, ...fresh.values()].slice(0, 60)
  const files = [...new Set(clean.map(t => t.file).filter(Boolean))]

  const list = {
    trays: clean,
    source: {
      file: (files.join(', ') || String(source?.file || '')).slice(0, 400),
      hospital: ['CLV', 'RHH', 'office'].includes(source?.hospital) ? source.hospital : '',
      dropboxPath: String(source?.dropboxPath || '').slice(0, 300),
      by, at: new Date().toISOString()
    }
  }
  await redisSetBody(LIST(kitId), JSON.stringify(list))
  await redisSetBody(DEFS, JSON.stringify(defs.map(k => (k.id === kitId ? { ...k, trays: clean.map(t => t.name) } : k))))
  await addHistory({
    kind: 'edit', kitId, kitName: kit.name, by,
    text: before?.trays?.length
      ? `Tray list: ${incoming.length} tray${incoming.length === 1 ? '' : 's'} added or updated — now ${clean.length} trays`
      : `Tray list saved — ${clean.length} trays, ${clean.reduce((n, t) => n + t.lines.length, 0)} lines${list.source.file ? ` (${list.source.file})` : ''}`
  })
  return list
}


/** A temporary link to a tray photo — only ever from the photos folder. */
export function isTrayPhotoPath(path) {
  return /^\/Tray Lists\/Tray Photos\/[^]+\.jpg$/.test(String(path || '')) && !String(path).includes('..')
}

// ─── Editing a saved tray list ───────────────────────────────────────────────
// "It needs to be a live ecosystem, not a static read only page." Staff change
// quantities, codes and descriptions as the kits change, add and remove lines,
// and rename a tray — one change at a time, saved as it is made, each logged
// with who made it.
//
// A change names the line it was made against (`expect`: the code and
// description the person was looking at). If somebody else has changed or
// removed that line meanwhile, the change is refused and the screen reloads,
// rather than one person's edit silently landing on another's line.

const cleanLine = l => ({
  code: String(l?.code || '').trim().slice(0, 40),
  description: String(l?.description || '').trim().slice(0, 120),
  qty: Math.max(0, Math.min(999, Math.round(Number(l?.qty) || 0))),
  kind: l?.kind === 'implant' ? 'implant' : 'instrument'
})

function stale() {
  const err = new Error('Somebody else has just changed this tray — it has been reloaded, make the change again')
  err.code = 'conflict'
  return err
}

/**
 * One change to a saved tray list. `op` is one of
 *   set      replace line `index` with `line`
 *   add      append `line`
 *   remove   take line `index` out
 *   rename   rename the tray to `name`
 * Returns the whole list as it now stands.
 */
/**
 * One edit to a kit's list at a time. Each edit reads the whole list, changes
 * a line and writes the whole list back, so two people saving at once (both
 * phones open on the same tray during a stock-take) could each write a list
 * without the other's change. The line check alone could not see that, since
 * they were editing different lines.
 */
export async function editTrayList(kitId, change, by) {
  const lock = `kits:list:lock:${kitId}`
  for (let i = 0; i < 25; i++) {
    if (await redis('set', lock, '1', 'NX', 'EX', '15') === 'OK') {
      try { return await editTrayListNow(kitId, change, by) } finally { await redis('del', lock).catch(() => {}) }
    }
    await new Promise(r => setTimeout(r, 120))
  }
  throw new Error('Someone else is saving this tray list — try again in a moment')
}

const DELETED_TRAYS = kitId => `kits:list:deleted:${kitId}`

async function editTrayListNow(kitId, { op, tray, index, line, expect, name, repair }, by) {
  const defs = await getDefs()
  const kit = defs.find(k => k.id === kitId)
  // Every tray of the kit can be edited, whether or not a document was ever
  // uploaded for it (Brent, 20 Nov 2026: "the ability to click all of the
  // trays and edit them"): a tray the kit names but the list does not hold is
  // started empty on its first change.
  const list = (await getTrayList(kitId)) || { trays: [], source: {} }
  let t = list.trays.find(x => x.name === tray)
  if (!t && (kit?.trays || []).includes(tray)) {
    t = { name: tray, lines: [] }
    list.trays.push(t)
  }
  if (!t) throw stale()
  let note = ''

  const at = Number(index)
  const matches = () => Number.isInteger(at) && t.lines[at]
    && t.lines[at].code === String(expect?.code ?? '') && t.lines[at].description === String(expect?.description ?? '')

  if (op === 'set') {
    if (!matches()) throw stale()
    const next = cleanLine(line)
    if (!next.code && !next.description) throw new Error('A line needs a code or a description')
    const was = t.lines[at]
    // An edit to the words keeps the item's picture, and its repair.
    if (was.photo) next.photo = was.photo
    if (was.repair) next.repair = was.repair
    t.lines[at] = next
    const what = next.description || next.code
    note = was.qty !== next.qty && was.code === next.code && was.description === next.description && was.kind === next.kind
      ? `${what}: qty ${was.qty} → ${next.qty}`
      : `${what}: line changed`
  } else if (op === 'add') {
    const next = cleanLine(line)
    if (!next.code && !next.description) throw new Error('A line needs a code or a description')
    if (t.lines.length >= 400) throw new Error('That tray is full')
    t.lines.push(next)
    note = `${next.description || next.code}: added (qty ${next.qty})`
  } else if (op === 'remove') {
    if (!matches()) throw stale()
    const [gone] = t.lines.splice(at, 1)
    note = `${gone.description || gone.code}: removed`
  } else if (op === 'rename') {
    const to = String(name || '').trim().slice(0, 80)
    if (!to) throw new Error('A tray needs a name')
    if (to !== t.name && list.trays.some(x => x.name.toLowerCase() === to.toLowerCase())) {
      throw new Error(`There is already a tray called "${to}"`)
    }
    const from = t.name
    t.name = to
    if (kit) {
      await redisSetBody(DEFS, JSON.stringify(defs.map(k => (k.id === kitId
        ? { ...k, trays: (k.trays || []).map(n => (n === from ? to : n)) } : k))))
      const loc = await getLoc(kitId)
      // A tray moved on its own keeps its place under its new name.
      if (loc?.trays?.length || loc?.trayAt?.[from]) {
        const trayAt = { ...(loc.trayAt || {}) }
        if (trayAt[from]) { trayAt[to] = trayAt[from]; delete trayAt[from] }
        await setLoc(kitId, { ...loc, ...(loc.trays ? { trays: loc.trays.map(n => (n === from ? to : n)) } : {}), trayAt })
      }
    }
    note = `tray renamed ${from} → ${to}`
  } else if (op === 'repair' || op === 'repaired') {
    // An instrument off the kit for repair, and back (Brent, 20 Nov 2026).
    // The email to the hospital is sent by the caller first (see
    // sendRepairNotice); this only marks the line.
    if (!matches()) throw stale()
    const l = t.lines[at]
    if (op === 'repair') {
      l.repair = {
        since: new Date().toISOString(), by,
        hospital: repair?.hospital === 'RHH' ? 'RHH' : 'CLV',
        fault: String(repair?.fault || '').trim().slice(0, 400)
      }
      note = `${l.description || l.code}: off for repair (${PLACES[l.repair.hospital]?.short || l.repair.hospital}) — ${l.repair.fault}`
    } else {
      if (!l.repair) throw new Error('That instrument is not marked away for repair')
      delete l.repair
      note = `${l.description || l.code}: back from repair`
    }
  } else if (op === 'deleteTray') {
    // A whole tray off the list (Aimee, 16 Nov 2026: "I accidentally loaded
    // the Ascot into the Athlet tray and there's no way for me to delete
    // them"). The tray is kept, whole, in kits:list:deleted:{kit} and its
    // lines in the history, so a wrong tap can be put back.
    if (Number(expect?.lines) !== t.lines.length) throw stale()
    list.trays = list.trays.filter(x => x !== t)
    // "From …" names only the documents still behind the list.
    if (list.source && t.file) list.source.file = [...new Set(list.trays.map(x => x.file).filter(Boolean))].join(', ')
    await redis('lpush', DELETED_TRAYS(kitId), JSON.stringify({ ...t, deletedBy: by, deletedAt: new Date().toISOString() })).catch(() => {})
    await redis('ltrim', DELETED_TRAYS(kitId), '0', '49').catch(() => {})
    if (kit) {
      await redisSetBody(DEFS, JSON.stringify(defs.map(k => (k.id === kitId
        ? { ...k, trays: (k.trays || []).filter(n => n !== t.name) } : k))))
      const loc = await getLoc(kitId)
      if (loc?.trays?.length) await setLoc(kitId, { ...loc, trays: loc.trays.filter(n => n !== t.name) })
    }
    await redisSetBody(LIST(kitId), JSON.stringify(list))
    await addHistory({ kind: 'edit', kitId, kitName: kit?.name || kitId, by, text: `${t.name} — tray deleted (${t.lines.length} item${t.lines.length === 1 ? '' : 's'}; kept, can be put back)` })
    return list
  } else {
    throw new Error('Unknown change')
  }

  t.updatedBy = by
  t.updatedAt = new Date().toISOString()
  await redisSetBody(LIST(kitId), JSON.stringify(list))
  await addHistory({ kind: 'edit', kitId, kitName: kit?.name || kitId, by, text: `${t.name} — ${note}` })
  return list
}


// A Calvary TM set's one tray photo, replaced where it is in Dropbox (or filed
// and put on the tray when it has none). Used for the colour photos of 22 and
// 23 Nov 2026 (Corpectomy, Screw Removal).
async function colourTrayPhoto(match, b64) {
  const { uploadFile } = await import('./_dropbox.js')
  const sets = (await getDefs()).filter(k => match.test(String(k.system || k.name)) && k.home === 'CLV')
  for (const kit of sets) {
    const list = await getTrayList(kit.id)
    const tray = (list?.trays || []).find(t => match.test(t.name)) || list?.trays?.[0]
    if (!tray) continue
    const safe = x => String(x || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
    const path = tray.photo || `/Tray Lists/Tray Photos/${safe(kit.name)}/${safe(tray.name)}.jpg`
    let done = false
    for (let a = 0; a < 3 && !done; a += 1) {
      try { await uploadFile(path, Buffer.from(b64, 'base64')); done = true } catch {
        await new Promise(r => setTimeout(r, process.env.VITEST ? 0 : 1500 * (a + 1)))
      }
    }
    if (!done) continue
    if (!tray.photo) {
      const now = await getTrayList(kit.id)
      await redisSetBody(LIST(kit.id), JSON.stringify({ ...now, trays: now.trays.map(t => (t.name === tray.name ? { ...t, photo: path } : t)) }))
    }
    await addHistory({ kind: 'edit', kitId: kit.id, kitName: kit.name, by: 'Claude (colour tray photo)', text: `${tray.name}: photo now in colour` })
  }
}

// ─── A loan set after its case (Brent, 13 Dec 2026) ─────────────────────────
// "If they ticked yes, at that point the kit needs to move back to the
// distributor so it doesn't sit in the portal." The usage's kit question
// (action=kit-after) calls this once the person answers. Back to the
// distributor: a distributor's loan set comes off the kit room (kept whole on
// `kits:returned`, last 50, so a wrong tap can be put back); one of our loan
// sets goes home to the office. Held for the next case: the set is down for
// that case where it is. Nothing is emailed from here — the loans team's email
// goes through the notice sheet as before.
const RETURNED = 'kits:returned'

export async function settleLoanSet({ kitId, outcome, after = {}, next = null, toName = '' }, sender) {
  const by = sender?.firstName || sender?.email || ''
  const defs = await getDefs()
  const kit = defs.find(k => k.id === kitId)
  if (!kit) return { ok: false, reason: 'not on the list' }
  const loc = (await getLoc(kitId)) || {}
  const afterWords = after.patient ? ` after pt ${after.patient}${after.date ? ` · ${after.date}` : ''}` : ''
  if (outcome === 'return') {
    if (kit.kind === 'loan') {
      await redis('lpush', RETURNED, JSON.stringify({ kit, loc, at: new Date().toISOString(), by }))
      await redis('ltrim', RETURNED, '0', '49').catch(() => {})
      await redisSetBody(DEFS, JSON.stringify(defs.filter(k => k.id !== kitId)))
      await redis('del', LOC(kitId)).catch(() => {})
      await addHistory({ kind: 'return', kitId, kitName: kit.name, from: loc.at || kit.home, to: 'distributor', by,
        text: `Going back to ${toName || 'the distributor'}${afterWords} — off the kit room` })
      return { ok: true, done: 'removed' }
    }
    if (loc.at && loc.at !== kit.home) {
      await setLoc(kitId, { at: kit.home, checkedAt: loc.checkedAt || null, checkedBy: loc.checkedBy || null })
      await addHistory({ kind: 'return', kitId, kitName: kit.name, from: loc.at, to: kit.home, by,
        text: `Coming back to ${PLACES[kit.home]?.short || kit.home}${afterWords}` })
      return { ok: true, done: 'home' }
    }
    return { ok: true, done: 'nothing' }
  }
  if (outcome === 'hold' && next) {
    const forNext = { surname: String(next.patient || '').slice(0, 60), surgeon: String(next.surgeon || '').slice(0, 60), caseDate: String(next.date || '').slice(0, 10) }
    if (kit.kind === 'loan' && !(loc.at && loc.at !== kit.home)) {
      await redisSetBody(DEFS, JSON.stringify(defs.map(k => (k.id === kitId ? { ...k, heldFor: forNext } : k))))
    } else if (loc.at && loc.at !== kit.home) {
      await setLoc(kitId, reassignedLoc(loc, forNext, sender))
    } else return { ok: true, done: 'nothing' }
    await addHistory({ kind: 'keep', kitId, kitName: kit.name, from: loc.at || kit.home, to: loc.at || kit.home, by,
      text: `Kept for pt ${forNext.surname} · ${forNext.caseDate}${afterWords}` })
    return { ok: true, done: 'held' }
  }
  return { ok: true, done: 'nothing' }
}

/** Takes a loan set off the kit room without a case (the ⚙ tidy-up). */
export async function loanSetGoneBack(kitId, sender) {
  const kit = (await getDefs()).find(k => k.id === kitId)
  if (!kit) throw new Error('That kit is not on the list')
  const toName = kit.kind === 'loan' ? (DISTRIBUTOR_NAME[kit.distributor] || 'the distributor') : ''
  return settleLoanSet({ kitId, outcome: 'return', toName }, sender)
}
