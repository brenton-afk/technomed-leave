import { describe, it, expect } from 'vitest'
import { calvarySupplyDue, calvarySupplyItems } from './_calvarySupply.js'
import { usageEmailContent } from './_usageEmailBody.js'
import { DEFAULT_CONTACTS, CONTACT_CORRECTIONS } from './_bookingNotices.js'
import { usageSubject } from './_usageCase.js'

const sent = [{ key: 'e4', ok: true, itemCount: 3 }]
const rec = { selfFundingQuote: 'QU-0001', hospital: 'CLV', emailsSent: [] }

describe('Calvary Supply on self-funding usages', () => {
  it('only a self-funding case at Calvary, once a usage went', () => {
    expect(calvarySupplyDue(rec, sent)).toBe(true)
    expect(calvarySupplyDue({ ...rec, selfFundingQuote: '' }, sent)).toBe(false)
    expect(calvarySupplyDue({ ...rec, hospital: 'RHH' }, sent)).toBe(false)
    expect(calvarySupplyDue(rec, [{ key: 'e4', ok: false, itemCount: 3 }])).toBe(false)
    expect(calvarySupplyDue(rec, [{ key: 'e4', ok: false, held: true, itemCount: 3 }])).toBe(false)
  })
  it('once per case; a test always goes to the rep', () => {
    const done = { ...rec, emailsSent: [{ key: 'calvary_supply', ok: true }] }
    expect(calvarySupplyDue(done, sent)).toBe(false)
    expect(calvarySupplyDue(done, sent, { test: true })).toBe(true)
  })
  it('every distributed item', () => {
    expect(calvarySupplyItems(new Map([['e4', [1, 2]], ['signus', [3]]]))).toEqual([1, 2, 3])
  })
  it('is for information, never asked to bill', () => {
    const { text } = usageEmailContent({ greeting: 'Sam and Leigh', record: { patientSurname: 'Testa' }, selfFunding: 'QU-0001', scanAttached: true, forInformation: true })
    expect(text).toMatch(/For your information/)
    expect(text).toMatch(/No action is needed/)
    expect(text).not.toMatch(/Please bill/)
  })
  it('the contact is in Supplier notices and added to saved settings', () => {
    expect(DEFAULT_CONTACTS.find(c => c.id === 'calvary_supply')?.to).toHaveLength(2)
    expect(CONTACT_CORRECTIONS.some(c => (c.addContacts || []).includes('calvary_supply'))).toBe(true)
    expect(usageSubject('Testa_16122026_Gupta_PLIF_CLV', { items: [] })).toMatch(/16 December 2026/)
  })
})
