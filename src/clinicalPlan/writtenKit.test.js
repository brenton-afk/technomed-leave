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
