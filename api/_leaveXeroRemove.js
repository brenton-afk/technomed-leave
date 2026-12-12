// Cancelled leave comes out of Xero by itself (Brent, 12 Dec 2026: "I don't
// want to have to update Xero separately to the portal"). Used by the cancel
// in Admin → Leave, by its "Take it out of Xero" retry, and by the timesheet
// read, which finds cancelled leave Xero still holds and takes it out.
import { getApplication, redisSetBody } from './_redis.js'
import { rejectXeroLeave } from './_xeroClient.js'

/**
 * Reject the Xero application `xeroId` for the cancelled record and note it on
 * the record. Returns the record as saved. Throws Xero's reason when refused.
 */
export async function takeCancelledOutOfXero(record, { xeroId = record?.xero?.id, by = 'the portal', auth = null,
  reject = rejectXeroLeave, load = getApplication, save = redisSetBody } = {}) {
  await reject(xeroId, auth)
  const fresh = (await load(record.id)) || record
  const next = { ...fresh, cancelled: { ...(fresh.cancelled || {}), xeroToRemove: false,
    xeroRemoved: { by, at: new Date().toISOString(), auto: true, id: xeroId } } }
  await save(`leave:${record.id}`, JSON.stringify(next))
  return next
}
