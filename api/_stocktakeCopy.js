// ─── Signus usage copied to Ben for the stock take ───────────────────────────
// Brent, 30 Nov 2026: "From 4pm today until 7pm Friday 4/12/26 all Signus
// usages need to be sent separately to Ben, just with a simplified version of
// the excel spreadsheet … purely for the purposes of us recording stock
// movement for stock take." And the week's Signus usages already sent
// (Pt Barwick's that afternoon among them).
//
// Each case goes once (`stocktakeCopy` on the record, claimed like a usage
// send), only for a Signus usage that really went to Signus (never a test),
// and only to STOCKTAKE_TO — a fixed internal address, never one from a
// request. Sent from the portal, not as the rep: it is a copy, not a usage,
// and Signus never sees it. After the window closes nothing goes.
import ExcelJS from 'exceljs'
import { groupByDistributor } from './_distributors.js'
import { emailShell, para, factsPanel, aside } from './_emailLayout.js'

// 4pm AEDT Monday 30 Nov 2026 (the copies start) … 7pm AEDT Friday 4 Dec.
// The week's earlier Signus usages, from Monday 00:00 Hobart, are copied too.
export const STOCKTAKE_WEEK_FROM = '2026-11-29T13:00:00.000Z'
export const STOCKTAKE_UNTIL = '2026-12-04T08:00:00.000Z'
export const STOCKTAKE_TO = ['ben@technomed.com.au']
export const STOCKTAKE_KEY = 'signus_stocktake'

export const stocktakeOpen = (now = new Date()) => now.getTime() <= Date.parse(STOCKTAKE_UNTIL)
// Off under vitest unless STOCKTAKE=on, so other suites' stores are left alone.
export const stocktakeLive = (now = new Date()) => stocktakeOpen(now) && !(process.env.VITEST && process.env.STOCKTAKE !== 'on')

/** When this case's usage went to Signus for real, or '' if it has not. */
export function signusSentAt(record) {
  const sent = (record?.emailsSent || [])
    .filter(e => e && e.key === 'signus' && e.ok && !e.test && !e.testOnly && e.sentAt)
    .map(e => e.sentAt).sort()
  return sent[0] || ''
}

/** Does this case want a stock-take copy now? Pure. */
export function needsStocktakeCopy(record, now = new Date()) {
  if (!record || record.removed || record.stocktakeCopy?.sentAt) return false
  if (!stocktakeOpen(now)) return false
  const at = signusSentAt(record)
  if (!at || at < STOCKTAKE_WEEK_FROM || at > STOCKTAKE_UNTIL) return false
  return (groupByDistributor(record.items || []).get('signus') || []).length > 0
}

const auDate = v => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v || '')
}

/** The Signus lines only: code, what it is, size, lot, quantity, loan or consignment. */
export async function stocktakeWorkbook(record, items) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Stock take')
  ws.columns = [
    { width: 16 }, { width: 38 }, { width: 14 }, { width: 16 }, { width: 6 }, { width: 13 }
  ]
  const facts = [
    ['Surgery date', auDate(record.date)],
    ['Hospital', record.hospital],
    ['Surgeon', record.surgeonSurname || record.surgeonName],
    ['Patient surname', record.patientSurname],
    ['Case', record.folderName]
  ]
  for (const [k, v] of facts) {
    const row = ws.addRow([k, v || ''])
    row.getCell(1).font = { bold: true, color: { argb: 'FF6B7A8D' } }
  }
  ws.addRow([])
  const head = ws.addRow(['Reference', 'Description', 'Size', 'Lot', 'Qty', 'Stock'])
  head.eachCell(c => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF042746' } }
  })
  for (const i of items) {
    const what = [i.productName, i.description].filter(Boolean).join(' — ')
    const row = ws.addRow([i.referenceCode || '', what, i.size || '', i.lotNumber || '', Number(i.quantity) || i.quantity || 1, i.stock || ''])
    row.alignment = { wrapText: true, vertical: 'top' }
  }
  const total = items.reduce((n, i) => n + (Number(i.quantity) || 1), 0)
  const t = ws.addRow(['', 'Total items', '', '', total, ''])
  t.font = { bold: true }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/**
 * Sends one case's copy. deps: { send, claim, release, getRecord, saveRecord }.
 * Returns { sent } / { skipped } / { error }. Never throws.
 */
export async function sendStocktakeCopy(record, deps, now = new Date()) {
  if (!needsStocktakeCopy(record, now)) return { skipped: true }
  if (!(await deps.claim(record.id, STOCKTAKE_KEY))) return { skipped: true, busy: true }
  try {
    const fresh = (await deps.getRecord(record.id)) || record
    if (!needsStocktakeCopy(fresh, now)) return { skipped: true }
    const items = groupByDistributor(fresh.items || []).get('signus') || []
    const xlsx = await stocktakeWorkbook(fresh, items)
    const name = `${fresh.folderName || 'Usage'}_Signus_Stock_Take.xlsx`
    const count = items.reduce((n, i) => n + (Number(i.quantity) || 1), 0)
    const html = emailShell({
      label: 'Stock take',
      body: [
        para('Hi Ben,'),
        para('For the stock take only — this Signus usage has already gone to Signus. Nothing to send on.', { strong: true }),
        factsPanel([
          ['Patient', fresh.patientSurname], ['Surgeon', fresh.surgeonSurname || fresh.surgeonName],
          ['Hospital', fresh.hospital], ['Date', auDate(fresh.date)], ['Signus items', String(count)]
        ]),
        aside('Sent by the TechnoMed staff portal until 7pm Friday 4 December.')
      ].join('\n')
    })
    await deps.send({
      to: STOCKTAKE_TO,
      kind: 'usage',
      caseId: fresh.id,
      label: 'Stock take copy · Signus → Ben',
      subject: `Stock take – Signus usage – ${fresh.folderName || ''}`.trim(),
      html,
      text: `For the stock take only — this Signus usage has already gone to Signus.\n\n${count} Signus item(s), sheet attached.`,
      attachments: [{ filename: name, content: xlsx.toString('base64') }]
    })
    const latest = (await deps.getRecord(fresh.id)) || fresh
    await deps.saveRecord({ ...latest, stocktakeCopy: { sentAt: new Date().toISOString(), to: STOCKTAKE_TO, items: count } })
    return { sent: true }
  } catch (err) {
    console.error('stock take copy failed:', err.message)
    return { error: err.message }
  } finally {
    await deps.release(record.id, STOCKTAKE_KEY)
  }
}

/** Every case of the week still owed a copy. Newest 25 records only. */
export async function sweepStocktake(deps, now = new Date()) {
  if (!stocktakeOpen(now)) return { closed: true }
  const records = await deps.history(25)
  const out = []
  for (const r of records) {
    if (!needsStocktakeCopy(r, now)) continue
    out.push({ id: r.id, ...(await sendStocktakeCopy(r, deps, now)) })
  }
  return { results: out }
}

/** The real store and sender. */
export async function liveDeps() {
  const store = await import('./_redis.js')
  const { sendStocktakeEmail } = await import('./_email.js')
  return {
    send: sendStocktakeEmail,
    claim: store.claimUsageSend,
    release: store.releaseUsageSend,
    getRecord: store.getUsageRecord,
    saveRecord: store.saveUsageRecord,
    history: store.getUsageHistory,
    redis: store.redis
  }
}

/** The sweep, at most once every ten minutes across every caller. */
export async function sweepStocktakeSoon(now = new Date()) {
  if (!stocktakeLive(now)) return { closed: true }
  const deps = await liveDeps()
  if ((await deps.redis('set', 'stocktake:sweep', '1', 'NX', 'EX', '600')) !== 'OK') return { skipped: true }
  return sweepStocktake(deps, now)
}
