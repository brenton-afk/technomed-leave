// ─── Who the rep's note goes to (Brent, 11 Dec 2026) ─────────────────────────
// "Please don't include implant related changes on the emails that are
// specifically sent to Device for JUST Boost." The note typed on the review
// went to every distributor; a note about screws reached the Boost desk. The
// rep now ticks who it is for. Left alone, it goes to every implant
// distributor and not to the graft-only emails (Boost, DTBV).

export const GRAFT_ONLY = ['device_boost', 'dtbv']

/** Whether the note goes in `key`'s email. `noteFor`: the keys ticked, or none sent. */
export function noteGoesTo(key, noteFor) {
  if (Array.isArray(noteFor)) return noteFor.includes(key)
  return !GRAFT_ONLY.includes(key)
}

/** The keys ticked to start with, from the distributors on the usage. */
export function defaultNoteFor(keys) {
  return [...new Set(keys)].filter(k => k && !GRAFT_ONLY.includes(k))
}
