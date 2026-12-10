import { useEffect, useState } from 'react'

// Stock on hand is a draft until 14 Dec 2026 (src/draftAccess.js). The server
// decides (DRAFT_OPEN lives there); the answer is remembered for the session
// per sign-in so the Kit hub asks once.

const known = new Map()

export function useStockAccess(user) {
  const token = user?.token || ''
  const [ok, setOk] = useState(() => (known.has(token) ? known.get(token) : null))
  useEffect(() => {
    if (!token) { setOk(false); return undefined }
    if (known.has(token)) { setOk(known.get(token)); return undefined }
    let live = true
    fetch('/api/guides?stock=access', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => { const yes = res?.ok === true && res.status === 200; known.set(token, yes); return yes })
      .catch(() => false) // not remembered: asked again next time
      .then(yes => { if (live) setOk(yes) })
    return () => { live = false }
  }, [token])
  return ok
}
