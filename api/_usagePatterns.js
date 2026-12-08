// What earlier usages hold, per system (Brent, 8 Dec 2026) — the learned half
// of src/usageParts.js. Worked out from the portal's own usage records, never
// the Dropbox usage tree, and kept in Redis for 12 hours so a scan costs one
// GET (Upstash's monthly limit). Counts only: no patient, no lot, no price.
import { redis, redisSetBody, getUsageRecordsBulk } from './_redis.js'
import { learnPatterns } from '../src/usageParts.js'

const KEY = 'usage:patterns:v2'
const KEEP_SECONDS = 12 * 60 * 60

/** The cached patterns, or null. One GET. */
export async function cachedPatterns() {
  try {
    const raw = await redis('get', KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

/** The cached patterns, worked out again from the last 600 usages when none are kept. */
export async function usagePatterns() {
  const kept = await cachedPatterns()
  if (kept) return kept
  const patterns = learnPatterns(await getUsageRecordsBulk(600))
  try {
    await redisSetBody(KEY, JSON.stringify(patterns))
    await redis('expire', KEY, String(KEEP_SECONDS))
  } catch { /* next time */ }
  return patterns
}

// ─── What staff tell it (Brent, 8 Dec 2026) ──────────────────────────────────
// One hash, `usage:parts:feedback`: "{system}|{part}|dismissed" counts each
// "I've checked the form — it's right" on a warning that stopped a usage;
// "{system}|{part}|confirmed" counts each amendment that added a part the
// usage lacked — a miss the check should catch. One HGETALL to read.
const FEEDBACK = 'usage:parts:feedback'

/** The feedback hash as { field: count }. */
export async function partsFeedback() {
  try {
    const flat = (await redis('hgetall', FEEDBACK)) || []
    const out = {}
    if (Array.isArray(flat)) for (let i = 0; i < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]) || 0
    else for (const [k, v] of Object.entries(flat)) out[k] = Number(v) || 0
    return out
  } catch { return {} }
}

const field = (system, part, kind) => `${String(system).replace(/\|/g, '/')}|${part}|${kind}`

/** Count each warning the rep said was right. Never fatal. */
export async function recordDismissed(flags = []) {
  for (const f of flags) {
    if (f?.kind !== 'learned' || !f.system || !f.part) continue
    try { await redis('hincrby', FEEDBACK, field(f.system, f.part, 'dismissed'), '1') } catch { /* next time */ }
  }
}

/** Count each part an amendment had to add. Never fatal. */
export async function recordConfirmed(added = []) {
  for (const a of added) {
    if (!a?.system || !a.part) continue
    try { await redis('hincrby', FEEDBACK, field(a.system, a.part, 'confirmed'), '1') } catch { /* next time */ }
  }
}
