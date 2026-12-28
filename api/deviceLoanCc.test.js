import { describe, it, expect } from 'vitest'
import { applyCorrections, DEFAULT_CONTACTS, CONTACT_CORRECTIONS } from './_bookingNotices.js'

const device = list => list.find(c => c.id === 'device')

describe('Device loan set requests cc Mike Hand, not Asher', () => {
  it('the default contact', () => {
    const d = device(DEFAULT_CONTACTS)
    expect(d.cc).toContain('mhand@device.com.au')
    expect([...d.to, ...d.cc]).not.toContain('asher.hammond@device.com.au')
  })

  it('a copy already saved is corrected once', () => {
    const saved = {
      contacts: [{ id: 'device', name: 'Device', to: ['DL_VICLoans@device.com.au'],
        cc: ['asher.hammond@device.com.au', 'dl_spine_marketing@device.com.au'] },
      { id: 'incident_device', name: 'Device incidents', to: ['asher.hammond@device.com.au'], cc: [] }],
      applied: CONTACT_CORRECTIONS.map(c => c.id).filter(id => id !== 'device-mike-2026-12-28')
    }
    const fixed = applyCorrections(saved)
    expect(device(fixed.contacts).cc).toEqual(['dl_spine_marketing@device.com.au', 'mhand@device.com.au'])
    expect(device(fixed.contacts).to).toEqual(['DL_VICLoans@device.com.au'])
    // incident reports still go to Asher
    expect(fixed.contacts.find(c => c.id === 'incident_device').to).toEqual(['asher.hammond@device.com.au'])
    expect(applyCorrections(fixed)).toBeNull()
  })
})
