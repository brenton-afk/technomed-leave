// The corrected form, read again (Brent, 15 Dec 2026: "we need a rescan
// button which automatically … resends the usage that has been amended to
// the distributor that needs it, but doesn't resend (or ask you to rescan) a
// form that isn't being amended"). Pure: the lines read off the new scan are
// laid over the usage as it went, so Amend shows only what changed.
//
// Each line already sent is matched to a line on the new scan — by product
// code, then lot number, then name and size. Matched: it keeps its id and
// distributor and takes the new quantity, size and code. Not on the new scan:
// taken off (excluded). On the new scan only: a new line. Lines taken off
// before stay off.

const key = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const words = i => key(`${i.productName || i.description || ''}${i.size || ''}`)

export function mergeReread(oldItems = [], readItems = []) {
  const fresh = readItems.filter(i => i && !i.excluded).map(i => ({ ...i }))
  const used = new Set()
  const take = test => {
    const at = fresh.findIndex((n, idx) => !used.has(idx) && test(n))
    if (at < 0) return null
    used.add(at)
    return fresh[at]
  }
  const out = []
  let changed = 0
  for (const old of oldItems) {
    if (!old) continue
    if (old.excluded) { out.push({ ...old }); continue }
    const code = key(old.referenceCode)
    const lot = key(old.lotNumber)
    const name = words(old)
    const match = (code && take(n => key(n.referenceCode) === code))
      || (lot && take(n => key(n.lotNumber) === lot))
      || (name && take(n => words(n) === name))
    if (!match) { out.push({ ...old, excluded: true, takenOffByRescan: true }); changed++; continue }
    const next = {
      ...old,
      referenceCode: match.referenceCode || old.referenceCode,
      size: match.size || old.size,
      lotNumber: match.lotNumber || old.lotNumber,
      quantity: Number(match.quantity) > 0 ? Number(match.quantity) : old.quantity
    }
    if (next.quantity !== old.quantity || key(next.referenceCode) !== code || key(next.size) !== key(old.size)) changed++
    out.push(next)
  }
  fresh.forEach((n, idx) => {
    if (used.has(idx)) return
    const { id, ...rest } = n
    out.push({ ...rest, quantity: Number(n.quantity) > 0 ? Number(n.quantity) : 1, addedByRescan: true })
    changed++
  })
  return { items: out, changed }
}
