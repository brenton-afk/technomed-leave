// ─── Diplomat MIS: a long-term TM loan set at RHH (Brent, 13 Dec 2026) ──────
// "Diplomat MIS and Diplomat MIS tulips lives at RHH as a long term TM loan
// set. It lives in the cooling room upstairs in CSSD." The two trays had come
// in with Calvary's Diplomat agreement and sat among Calvary's Diplomat
// trays. They move, lines and photos and all, into a set of their own at the
// RHH — kind 'floating' (ours), home RHH, `longTerm` (stays after a case, is
// never listed as a loan set to send back). If no Diplomat set holds them, the
// set is made from the agreement's lines. Applied once by KIT_CORRECTIONS.

export const DIPLOMAT_MIS_KIT = {
  id: 'diplomat-mis-rhh', name: 'Diplomat MIS', system: 'Diplomat', distributor: 'signus',
  kind: 'floating', home: 'RHH', longTerm: true, kitLabel: 'Diplomat MIS',
  kitNote: 'Long-term TM loan set — lives in the cooling room upstairs in CSSD'
}
const IS_MIS = /^diplomat mis (instruments|tulips)(\s*\(\d+\))?$/i
const baseName = n => String(n || '').replace(/\s*\(\d+\)\s*$/, '').trim()

/** Which trays leave which set, and the new set's trays. Pure. */
export function planDiplomatMis(defs, lists) {
  const moves = []
  const taken = new Set()
  for (const d of defs.filter(k => /diplomat/i.test(k.system || '') && k.id !== DIPLOMAT_MIS_KIT.id)) {
    for (const t of lists[d.id]?.trays || []) {
      const name = baseName(t.name)
      if (!IS_MIS.test(t.name) || taken.has(name.toLowerCase())) continue
      taken.add(name.toLowerCase())
      moves.push({ from: d.id, tray: t, name })
    }
  }
  return moves
}

export async function runDiplomatMis(deps = {}) {
  const { redis, redisSetBody } = deps.redisMod || await import('./_redis.js')
  const { getDefs, getTrayList, addHistory } = deps.kits || await import('./_kits.js')
  const defs = await getDefs()
  if (defs.some(k => k.id === DIPLOMAT_MIS_KIT.id)) return { done: false }
  const lists = {}
  for (const d of defs.filter(k => /diplomat/i.test(k.system || ''))) lists[d.id] = await getTrayList(d.id)
  const moves = planDiplomatMis(defs, lists)
  let trays = moves.map(m => ({ ...m.tray, name: m.name }))
  if (!trays.length) {
    const { AGREEMENTS } = await import('./_kitAgreementData.js')
    trays = (AGREEMENTS.find(a => a.doc === 'clv-diplomat')?.trays || [])
      .filter(t => IS_MIS.test(t.name))
      .map(t => ({ name: t.name, file: '', dropboxPath: '', photo: null, lines: t.lines }))
  }
  const by = 'Claude for Brent'
  const now = new Date().toISOString()
  // Off the sets they were in (their whole selves kept, as a deleted tray is).
  const next = defs.map(d => {
    const gone = moves.filter(m => m.from === d.id)
    return gone.length ? { ...d, trays: (d.trays || []).filter(n => !gone.some(m => m.tray.name === n)) } : d
  })
  for (const from of [...new Set(moves.map(m => m.from))]) {
    const names = moves.filter(m => m.from === from).map(m => m.tray.name)
    await redisSetBody(`kits:list:${from}`, JSON.stringify({ ...lists[from], trays: lists[from].trays.filter(t => !names.includes(t.name)) }))
    try {
      const loc = JSON.parse((await redis('get', `kits:loc:${from}`)) || 'null')
      if (loc?.trayAt) {
        const trayAt = { ...loc.trayAt }
        for (const n of names) delete trayAt[n]
        await redisSetBody(`kits:loc:${from}`, JSON.stringify({ ...loc, trayAt }))
      }
    } catch { /* no location kept */ }
    await redis('lpush', `kits:list:deleted:${from}`, JSON.stringify({ moved: names, to: DIPLOMAT_MIS_KIT.id, deletedBy: by, deletedAt: now })).catch(() => {})
  }
  await redisSetBody(`kits:list:${DIPLOMAT_MIS_KIT.id}`, JSON.stringify({ trays,
    source: { file: 'Diplomat MIS trays (from the Calvary Diplomat consignment agreement)', hospital: 'RHH', by, at: now } }))
  await redisSetBody('kits:defs', JSON.stringify([...next, { ...DIPLOMAT_MIS_KIT, trays: trays.map(t => t.name) }]))
  await addHistory({ kind: 'edit', kitId: DIPLOMAT_MIS_KIT.id, kitName: DIPLOMAT_MIS_KIT.name, by,
    text: `Diplomat MIS made a long-term TM loan set at RHH — ${trays.map(t => t.name).join(', ')}${moves.length ? ' (moved from Calvary’s Diplomat trays)' : ''}` })
  return { done: true, trays: trays.length, moved: moves.length }
}
