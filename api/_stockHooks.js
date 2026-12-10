// ─── Stock on hand follows the usage and the resupply (Brent, 10 Dec 2026) ───
// Called from api/usage/agent.js once a usage is filed and once a resupply is
// saved. Never throws and never holds the save up: a stock that cannot be
// changed must not cost the filing. Each applies once (stock:applied:*, in
// api/_stock.js); a test send changes nothing. Off under vitest unless
// STOCK=on. Nothing about the patient reaches the server log.

import { stockStore } from './_stock.js'
import { firstNameFor } from '../src/staffConfig.js'

const on = () => !process.env.VITEST || process.env.STOCK === 'on'
// A stock that is slow (another save holding the lock) must not hold the usage up.
const LIMIT_MS = 3000
function within(p) {
  let timer
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('stock took too long')), LIMIT_MS) })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}
const who = session => firstNameFor(session?.email) || session?.name || 'Portal'

export async function stockAfterUsage(record, session, { testOnly = false, store } = {}) {
  if (!on() || testOnly || !record?.id) return { skipped: true }
  try {
    return await within((store || stockStore()).applyUsage(record, who(session)))
  } catch (err) {
    console.error('stock not changed for a usage:', String(err?.message || '').slice(0, 120))
    return { error: true }
  }
}

export async function stockAfterResupply(entry, hospital, session, { store } = {}) {
  if (!on() || !entry?.id) return { skipped: true }
  try {
    return await within((store || stockStore()).applyResupply(entry, hospital, who(session)))
  } catch (err) {
    console.error('stock not changed for a resupply:', String(err?.message || '').slice(0, 120))
    return { error: true }
  }
}
