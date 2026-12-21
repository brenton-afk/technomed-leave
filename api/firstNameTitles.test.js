import { describe, it, expect } from 'vitest'
import { addFirstNamesToTitles } from './_firstNameTitles.js'
import { titleWithFirstName } from '../src/clinicalPlan/firstName.js'

// Brent, 21 Dec 2026: the first name on the calendar title when a surname
// repeats that week. Invented names only.
const ev = (id, day, title, given, extra = {}) => ({
  id, etag: `"e-${id}"`, summary: title,
  description: `Surgeon: Thani\nPatient: Example\nHospital: CLV\nProcedure: L4/5 PLIF\n\nPatient: ${given} Example`,
  start: { dateTime: `${day}T09:00:00+11:00` }, end: { dateTime: `${day}T10:00:00+11:00` }, ...extra
})

describe('first names on calendar titles', () => {
  it('puts the first name after the surname, once', () => {
    expect(titleWithFirstName('Example DIPLOMAT - Thani (Ben)', 'Example', 'Sam')).toBe('Example, Sam DIPLOMAT - Thani (Ben)')
    expect(titleWithFirstName('Example, Sam DIPLOMAT - Thani', 'Example', 'Sam')).toBe(null)
    expect(titleWithFirstName('Pt Example DIPLOMAT', 'Example', 'Sam')).toBe(null)
    expect(titleWithFirstName('Examples DIPLOMAT', 'Example', 'Sam')).toBe(null)
  })

  it('retitles both bookings of a repeated surname that week, checked against the version read', async () => {
    const patched = []
    const out = await addFirstNamesToTitles({ from: '2026-12-21', days: 6 }, {
      list: async () => [
        ev('a', '2026-12-21', 'Example DIPLOMAT - Thani (Ben)', 'Sam'),
        ev('b', '2026-12-24', 'Example DIPLOMAT - Thani', 'Jo'),
        ev('c', '2026-12-22', 'Other DAKOTA - Ibbett', 'Lee')
      ],
      patch: async (id, summary, etag) => patched.push({ id, summary, etag })
    })
    expect(out.retitled).toBe(2)
    expect(patched).toEqual([
      { id: 'a', summary: 'Example, Sam DIPLOMAT - Thani (Ben)', etag: '"e-a"' },
      { id: 'b', summary: 'Example, Jo DIPLOMAT - Thani', etag: '"e-b"' }
    ])
  })

  it('leaves a surname alone that week, a cancelled twin, and a title already done', async () => {
    const patched = []
    await addFirstNamesToTitles({ from: '2026-12-21', days: 6 }, {
      list: async () => [
        ev('a', '2026-12-21', 'Example DIPLOMAT - Thani', 'Sam'),
        ev('b', '2026-12-24', 'CANCELLED - Example DIPLOMAT - Thani', 'Jo'),
        ev('c', '2026-12-29', 'Example, Kim DAKOTA - Ibbett', 'Kim'),
        ev('d', '2026-12-30', 'Example DAKOTA - Ibbett', 'Ash')
      ],
      patch: async (id, summary) => patched.push({ id, summary })
    })
    expect(patched).toEqual([{ id: 'd', summary: 'Example, Ash DAKOTA - Ibbett' }])
  })
})
