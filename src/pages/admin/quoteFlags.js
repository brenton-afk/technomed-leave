// A template code written with x's for the size (AB00955-xxxxx) is priced from
// the list and is not a problem (Brent, 8 Dec 2026: "I don't want this orange
// warning to keep coming up. It looks like an error"). Quotes drafted before
// that carry the old note on their record; it is never shown.
export const shownFlags = flags => (flags || []).filter(f => !/where the code is written/i.test(f?.reason || ''))
