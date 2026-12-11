// ─── Draft modules: Case tracker and Stock on hand (Brent, 10 Dec 2026) ─────
// "A working draft for her to shape": built and working, but seen only by
// Brent, Erin, Mat and Toni until after the 14 Dec 2026 workshop with Toni.
// It goes to all staff once she has had her say — then empty this list's use
// (`DRAFT_OPEN=on` in Vercel opens it to everyone without a deploy).
// Shared by the server (404 for anyone else) and the screens (no card).

// Brent alone until he has tested it all (10 Dec 2026: "Make sure it's only
// live for me"); then Erin, Mat and Toni for the workshop.
// Erin added 11 Dec 2026 (Brent: "allow her account to view everything my
// account can view").
export const DRAFT_USERS = [
  'brenton@technomed.com.au',
  'erin@technomed.com.au'
]

/** May this person see the draft Case tracker and Stock on hand? */
export function mayUseDraft(email, env = (typeof process !== 'undefined' ? process.env : {}) || {}) {
  if (String(env.DRAFT_OPEN || '').toLowerCase() === 'on') return !!email
  return DRAFT_USERS.includes(String(email || '').trim().toLowerCase())
}
