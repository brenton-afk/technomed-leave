// What earlier usages hold, per system (Brent, 8 Dec 2026) — the learned half
// of src/usageParts.js. Worked out from the portal's own usage records, never
// the Dropbox usage tree, and kept in Redis for 12 hours so a scan costs one
// GET (Upstash's monthly limit). Counts only: no patient, no lot, no price.
import { redis, redisSetBody, getUsageRecordsBulk } from './_redis.js'
import { learnPatterns } from '../src/usageParts.js'

const KEY = 'usage:patterns'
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
