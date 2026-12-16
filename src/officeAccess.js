// ─── Office admin: Toni's slice of admin (Brent, 15 Dec 2026) ────────────────
// "Toni needs admin which includes case tracker, case billing, resupply
// scanner, invoices and POs … Definitely not treasury, timesheets, payroll."
// `officeAdmin: true` on a roster row gives exactly that: the Case tracker with
// its admin columns (POs, commission months, Case billed), Case billing, the
// Admin hub, and Invoices & POs (Xero drafts, accounts@, sales reports). Every
// other admin screen still needs isAdmin. Shared by the server and the screens;
// read from staffConfig.js on every request, so taking it away is immediate.
import { STAFF } from './staffConfig.js'

const find = email => STAFF.find(s => s.email === String(email || '').trim().toLowerCase())

/** Admin, or office admin: may run the admin hub, tracker, billing and invoices. */
export function isOfficeAdmin(email) {
  const s = find(email)
  return Boolean(s && (s.isAdmin || s.officeAdmin))
}

// ─── The Brainlab invoice (Brent, 16 Dec 2026) ───────────────────────────────
// "Toni needs brainlab invoice added to her admin hub. Erin does not."
// `brainlabInvoice: true` on a roster row (Brent, Toni) — not every admin.
export function mayDoBrainlab(email) {
  const s = find(email)
  return Boolean(s && s.brainlabInvoice)
}
