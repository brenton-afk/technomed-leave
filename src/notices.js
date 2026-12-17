// ─── Supplier notices waiting for a person to confirm ────────────────────────
// Every booking route hands back the notices a change calls for. Whichever
// screen made the change passes the response here, and the one sheet in App
// shows them — so the same confirmation appears however the booking was
// changed: the edit sheet, the new-booking form, the queue, a cancellation.

const listeners = new Set()
let current = { notices: [], sent: [], failed: [], error: '', freed: [] }

export function offerNotices(response) {
  const notices = response?.notices || []
  const sent = response?.noticesSent || []
  const failed = response?.noticesFailed || []
  const error = response?.noticeError || ''
  // A shelf set that came free for a case on a loan (Toni, 17 Dec 2026).
  const freed = response?.shelfFreed || []
  if (!notices.length && !sent.length && !failed.length && !error && !freed.length) return
  const seen = new Set(current.freed.map(f => `${f.eventId}|${f.system}`))
  current = {
    notices: [...current.notices, ...notices],
    sent: [...current.sent, ...sent],
    failed: [...current.failed, ...failed],
    error: error || current.error,
    freed: [...current.freed, ...freed.filter(f => !seen.has(`${f.eventId}|${f.system}`))]
  }
  for (const fn of listeners) fn(current)
}

/** Takes one shelf offer off once it is answered. */
export function settleFreed(eventId, system) {
  current = { ...current, freed: current.freed.filter(f => !(f.eventId === eventId && f.system === system)) }
  for (const fn of listeners) fn(current)
}

export function clearNotices() {
  current = { notices: [], sent: [], failed: [], error: '', freed: [] }
  for (const fn of listeners) fn(current)
}

export function subscribeNotices(fn) {
  listeners.add(fn)
  fn(current)
  return () => listeners.delete(fn)
}
