// A self-funding case, the day before, to the team leader on shift (Brent,
// 9 Dec 2026: "Email to the team leader before the case important"). From the
// morning cron, for tomorrow's live bookings carrying a "Self funding:" line
// (or the word self funding); once per booking. The quote the portal filed
// is attached where there is one.
import { redis } from './_redis.js'

const ALERTED = id => `selffunding:alerted:${id}`
const KEEP_SECONDS = 60 * 60 * 24 * 21

export async function selfFundingAlerts({ today, addDays, casesOn, leaderEmailOn, send, quoteFor = async () => null }) {
  const day = addDays(today, 1)
  const cases = (await casesOn(day)).filter(c => c.selfFunding && !c.cancelled && !c.notRequired)
  if (!cases.length) return { day, alerted: 0 }
  const leader = await leaderEmailOn(today)
  if (!leader) return { day, alerted: 0, skipped: 'no team leader on shift today' }
  const sent = []
  const failed = []
  for (const c of cases) {
    const claimed = await redis('set', ALERTED(c.id), new Date().toISOString(), 'NX', 'EX', String(KEEP_SECONDS))
    if (claimed !== 'OK') continue
    try {
      const number = typeof c.selfFunding === 'string' ? c.selfFunding : ''
      let quote = null
      if (number) { try { quote = await quoteFor(number) } catch { quote = null } }
      await send({ to: leader, case: c, quoteNumber: number, quote })
      sent.push(c.id)
    } catch (err) {
      await redis('del', ALERTED(c.id)).catch(() => {})
      failed.push({ id: c.id, error: err.message })
    }
  }
  return { day, alerted: sent.length, to: leader, ...(failed.length ? { failed } : {}) }
}
