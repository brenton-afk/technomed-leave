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

describe('Asher has left Device — everything to him goes to Mike', () => {
  it('no default contact names Asher', () => {
    const all = DEFAULT_CONTACTS.flatMap(c => [...(c.to || []), ...(c.cc || [])])
    expect(all.join(' ')).not.toMatch(/asher/i)
    const inc = DEFAULT_CONTACTS.find(c => c.id === 'incident_device')
    expect(inc).toMatchObject({ greeting: 'Mike', to: ['mhand@device.com.au'] })
  })

  it('a saved copy has Asher replaced wherever he is, once, with no doubles', () => {
    const saved = {
      contacts: [
        { id: 'device', name: 'Device', to: ['DL_VICLoans@device.com.au'], cc: ['mhand@device.com.au', 'asher.hammond@device.com.au'] },
        { id: 'incident_device', name: 'Device incidents', greeting: 'Asher', to: ['Asher.Hammond@device.com.au'], cc: [] },
        { id: 'other', name: 'Other', greeting: 'Asher', to: ['someone@example.com'], cc: [] }
      ],
      applied: CONTACT_CORRECTIONS.map(c => c.id).filter(id => id !== 'device-asher-left-2026-12-28')
    }
    const fixed = applyCorrections(saved)
    const get = id => fixed.contacts.find(c => c.id === id)
    expect(get('device').cc).toEqual(['mhand@device.com.au'])
    expect(get('incident_device')).toMatchObject({ greeting: 'Mike', to: ['mhand@device.com.au'] })
    expect(get('other').greeting).toBe('Asher')
    expect(JSON.stringify(fixed.contacts)).not.toMatch(/asher\.hammond/i)
    expect(applyCorrections(fixed)).toBeNull()
  })
})
