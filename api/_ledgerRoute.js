// ─── Case tracker route (Brent, 10 Dec 2026) ─────────────────────────────────
// api/guides.js?ledger= — access | list | backorders | owing | export | save | brainlab | import | sales-report | mark-invoiced.
// Only Brent, Erin and Toni — admins and office admins (isOfficeAdmin; Brent,
// 18 Dec 2026: "just toni erin and me should have access to business ops"),
// whatever DRAFT_OPEN says; everyone else gets the same plain 404 as a
// missing route. Admin fields (POs, commission months,
// ALL PO's, Case billed, the RHH proforma / recs / quote) are left out of every
// answer to a non-admin by forViewer, and refused on save. isAdmin is read
// from staffConfig.js on every request.

import { STAFF } from '../src/staffConfig.js'
import { isOfficeAdmin } from '../src/officeAccess.js'
import { ledgerStore } from './_ledger.js'

export async function handleLedger(req, res, session, store = ledgerStore()) {
  const staff = STAFF.find(s => s.email === session?.email)
  // Office admins (Toni, 15 Dec 2026) see it whole, admin columns included.
  const office = isOfficeAdmin(session.email)
  if (!staff || !office) return res.status(404).json({ error: 'Not found' })
  const isAdmin = Boolean(staff.isAdmin || office)
  const by = staff.firstName || staff.name
  const what = String(req.query.ledger)
  try {
    if (what === 'access') return res.status(200).json({ ok: true, isAdmin })
    if (what === 'list') return res.status(200).json({ ...(await store.listMonth(String(req.query.month || ''), { isAdmin })), isAdmin })
    if (what === 'owed') return res.status(200).json(await store.owed({ isAdmin }))
    if (what === 'hub') return res.status(200).json(await store.hub({ isAdmin }))
    if (what === 'backorders') return res.status(200).json(await store.backorders({ isAdmin }))
    if (what === 'owing') {
      if (!isAdmin) return res.status(403).json({ error: 'Admins only' })
      return res.status(200).json(await store.owing())
    }
    if (what === 'export') {
      const buf = await store.exportFile({ isAdmin })
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', 'attachment; filename="Case tracker.xlsx"')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).send(buf)
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    if (what === 'save') {
      const out = await store.saveField({
        month: String(body.month || ''), id: String(body.id || ''), field: String(body.field || ''),
        value: body.value == null ? '' : String(body.value),
        expect: body.expect === undefined ? undefined : String(body.expect ?? ''),
        seed: body.seed && typeof body.seed === 'object' ? body.seed : null, by, isAdmin
      })
      if (out.conflict) return res.status(409).json({ error: 'Someone else changed this while you had it open', current: out.current })
      return res.status(200).json(out)
    }
    // An answer for the Brainlab invoice, on the case (admins) — writes what Admin → Brainlab invoice reads.
    if (what === 'brainlab') {
      if (!isAdmin) return res.status(403).json({ error: 'Admins only' })
      return res.status(200).json(await store.brainlabAnswer({ date: String(body.date || ''), eventId: String(body.eventId || ''), change: body.change || {}, by }))
    }
    // A distributor's sales report against every case owed a bill (admins; never stored).
    if (what === 'sales-report') {
      if (!isAdmin) return res.status(403).json({ error: 'Admins only' })
      const file = String(body.file || '')
      if (!file) return res.status(400).json({ error: 'Choose the sales report (.xlsx)' })
      if (file.length > 8 * 1024 * 1024) return res.status(413).json({ error: 'That file is too big — over 6 MB' })
      return res.status(200).json(await store.salesReport({ buffer: Buffer.from(file, 'base64') }))
    }
    if (what === 'mark-invoiced') {
      if (!isAdmin) return res.status(403).json({ error: 'Admins only' })
      return res.status(200).json(await store.markInvoiced({ picks: Array.isArray(body.picks) ? body.picks : [], value: body.value, by }))
    }
    if (what === 'import') {
      if (!isAdmin) return res.status(403).json({ error: 'Only an admin can import the spreadsheet' })
      return res.status(200).json(await store.importFromDropbox({ by }))
    }
    return res.status(400).json({ error: 'Unknown case tracker action' })
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message })
  }
}
