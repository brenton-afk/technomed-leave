import { describe, it, expect } from 'vitest'
import { parseTheatreList } from './parseTheatreList.js'
import { assumedKit, writtenSystems } from './deduceKit.js'

// Brent, 18 Dec 2026: an RHH list put the UR number between the kit line
// ("Trauma ACDF Shoreline") and the patient. The UR was read as the kit, and
// the ACDF was booked on JPW's usual Lonestar. Names invented.
const HTML = `<table>
<tr><td>Tuesday</td><td>22nd December 2026</td><td>Neurosurgery</td></tr>
<tr><td>PETERS-WILLKE</td><td>Theatre Number 11</td><td>List duration 13:30pm to 17:00pm - PM List</td></tr>
<tr><td>Trauma ACDF Shoreline</td><td>100000001</td><td>TESTER, Alan</td><td></td><td>ACDF C4/5</td></tr>
</table>`

describe('a system written in the booking is the kit', () => {
  it('never takes a UR number as the kit', () => {
    const [c] = parseTheatreList({ html: HTML })
    expect(c.patient).toBe('Tester')
    expect(c.kit).toMatch(/Shoreline/)
    expect(c.kit).not.toMatch(/\d{6}/)
  })

  it('finds a system written beside the procedure', () => {
    const html = HTML.replace('<td>Trauma ACDF Shoreline</td>', '<td></td>')
      .replace('ACDF C4/5', 'ACDF C4/5 Shoreline')
    const [c] = parseTheatreList({ html })
    expect(c.kit).toMatch(/Shoreline/)
  })

  it('beats the surgeon\'s usual kit when written in the operation or a note', () => {
    expect(assumedKit({ surgeon: 'JPW', procedure: 'C4/5 ACDF', hospital: 'RHH', kit: '' })?.system).toBe('Lonestar')
    const a = assumedKit({ surgeon: 'JPW', procedure: 'Trauma ACDF Shoreline C4/5', hospital: 'RHH', kit: '' })
    expect(a.system).toBe('Shoreline')
    expect(a.why).toMatch(/written in the booking/)
    const b = assumedKit({ surgeon: 'JPW', procedure: 'C4/5 ACDF', note: 'Shoreline please', hospital: 'RHH', kit: '' })
    expect(b.system).toBe('Shoreline')
  })

  it('does not take what is already in the patient as the kit', () => {
    expect(writtenSystems('Diplomat insitu - removal tray coming over')).toEqual([])
    expect(writtenSystems('extension, existing Mariner')).toEqual([])
    expect(writtenSystems('Trauma ACDF Shoreline')).toEqual(['Shoreline'])
  })
})

// Brent, 18 Dec 2026, the same email: the UR sat in the patient cell before
// the name, so "ACDF C4/5" was read as a patient called Acdf; a surname in
// ordinary case was missed; "VNS generator replacement" became a patient; and a
// sentence about a removal tray went in as the kit. Names invented.
const WEEK = `<table>
<tr><td>Monday</td><td>21st December 2026</td><td>Neurosurgery</td></tr>
<tr><td>FOWLER</td><td>Theatre Number 11</td><td>List duration 08:00am - All Day List</td></tr>
<tr><td>Diplomat open Everest insitu - removal tray coming over (cheers Anna)</td><td>TESTER Pat</td><td></td><td>L1/2 Laminectomy with extension fixation</td></tr>
<tr><td>Tuesday</td><td>22nd December 2026</td><td>Neurosurgery</td></tr>
<tr><td>PETERS-WILLKE</td><td>Theatre Number 11</td><td>List duration 13:30pm - PM List</td></tr>
<tr><td>Trauma ACDF Shoreline</td><td>100000001 SAMPLER, Mick</td><td></td><td>ACDF C4/5</td></tr>
<tr><td>Wednesday</td><td>23rd December 2026</td><td>Neurosurgery</td></tr>
<tr><td>DUBEY</td><td>Theatre Number 11</td><td>List duration 08:00am - All Day List</td></tr>
<tr><td>Diplomat + E4</td><td>Example, Rob</td><td></td><td>L4/5 PLIF + Screws L4-S1</td></tr>
<tr><td>Thursday</td><td>24th December 2026</td><td>Neurosurgery</td></tr>
<tr><td>THANI</td><td>Theatre Number 11</td><td>List duration 08:00am - All Day List</td></tr>
<tr><td></td><td></td><td></td><td>VNS generator replacement</td></tr>
<tr><td>Diplomat + E4</td><td>PLACEHOLDER Andy</td><td></td><td>L4/5 + L5/S1 PLIF</td></tr>
</table>`

describe('patients are names, kits are systems', () => {
  const cases = parseTheatreList({ html: WEEK })
  it('reads every patient, and nothing else as one', () => {
    expect(cases.map(c => c.patient)).toEqual(['Tester', 'Sampler', 'Example', 'Placeholder'])
  })
  it('keeps the UR off the patient and the procedure on the case', () => {
    const c = cases.find(x => x.patient === 'Sampler')
    expect(c.kit).toBe('Shoreline')
    expect(c.procedure).toBe('ACDF C4/5')
    expect(JSON.stringify(c)).not.toMatch(/100000001/)
  })
  it('puts only the system on the kit line, the rest in the note', () => {
    const c = cases.find(x => x.patient === 'Tester')
    expect(c.kit).toBe('Diplomat open')
    expect(c.note).toMatch(/removal tray coming over/)
  })
})
