// Calvary Supply hears about every self-funding usage at Calvary (Brent,
// 16 Dec 2026: "When a self funding patient usage is sent, and only for self
// funding patients, I want the quote and usage to be also sent to … Calvary
// supply … just so they have a heads up that we have provided that quote").
//
// One email of its own, once per case, after the distributors' emails: the
// usage sheet of every item that went, the scanned form and the quote. Never
// the DTBV allograft form. Recipients from the `calvary_supply` contact in
// Admin → Supplier notices. Pure rules here; the send is in api/usage/agent.js.

export const CALVARY_SUPPLY = 'calvary_supply'

/** Whether this send should copy Calvary Supply. */
export function calvarySupplyDue(record, results = [], { test = false } = {}) {
  if (!String(record?.selfFundingQuote || '').trim()) return false
  if (String(record?.hospital || '').toUpperCase() !== 'CLV') return false
  // Only once a real usage went to a distributor in this send.
  if (!results.some(r => r && r.ok && !r.held && r.key !== CALVARY_SUPPLY && (r.itemCount || 0) > 0)) return false
  if (test) return true
  return !(record?.emailsSent || []).some(e => e && e.key === CALVARY_SUPPLY && e.ok && !e.test)
}

/** Every item that goes to a distributor, in distributor order. */
export function calvarySupplyItems(groups) {
  return [...(groups?.values?.() || [])].flat()
}
