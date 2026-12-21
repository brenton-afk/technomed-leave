// The patient's first name, for the weeks a surname repeats (Toni, 21 Dec 2026:
// "Where there are two or more cases during the same week with the same
// surname, can the portal also please include the patient's first name";
// Brent, same day: shown on the Cases page as well as the Case tracker). The
// name is read off the booking — a "Patient: Sam Example" line in its notes,
// as the team writes it. Nothing here writes anything.
import { surnameFromField } from './parse.js'

const keyOf = value => {
  const v = String(value || '').trim()
  if (!v) return ''
  return (surnameFromField(v) || v).toLowerCase().replace(/[^a-z]/g, '')
}

/** The given name a booking's notes write beside the surname, or ''. Pure. */
export function firstNameFrom(description, surname) {
  const key = keyOf(surname)
  if (!key) return ''
  const lines = String(description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').split(/\n/)
  for (const line of lines) {
    const m = line.match(/^\s*(?:patient|pt)\s*[:\-]\s*(.+)$/i)
    if (!m) continue
    const value = m[1].replace(/\(.*?\)/g, ' ').replace(/\b(?:UR|MRN)\b.*$/i, '').trim()
    let given = ''
    const comma = value.match(/^([^,]+),\s*(.+)$/)
    if (comma && keyOf(comma[1]) === key) given = comma[2]
    else {
      const words = value.split(/\s+/).filter(Boolean)
      const at = words.findIndex(w => w.toLowerCase().replace(/[^a-z]/g, '') === key)
      if (at > 0) given = words.slice(0, at).join(' ')
      else if (at === 0 && words.length > 1) given = words.slice(1).join(' ')
    }
    given = given.split(/\s+/).filter(w => /^[A-Za-z][A-Za-z'\-]*$/.test(w)).slice(0, 2).join(' ')
    if (given && !/^(mr|mrs|ms|miss|dr)$/i.test(given)) {
      return given.toLowerCase().replace(/(^|[\s'\-])[a-z]/g, c => c.toUpperCase())
    }
  }
  return ''
}

/**
 * Keep `firstName` only on live cases whose surname another live case shares
 * that Monday-to-Sunday week. `weekOf(case)` gives the case's Monday. Pure;
 * returns new objects.
 */
export function firstNamesWhereRepeated(cases, weekOf) {
  const count = new Map()
  const k = c => `${weekOf(c)}|${keyOf(c.patient)}`
  for (const c of cases) if (!c.cancelled && keyOf(c.patient)) count.set(k(c), (count.get(k(c)) || 0) + 1)
  return cases.map(c => {
    if (!c.firstName) return c
    if (c.cancelled || (count.get(k(c)) || 0) < 2) { const { firstName, ...rest } = c; return rest }
    return c
  })
}
