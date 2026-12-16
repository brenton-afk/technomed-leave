// Brent, 16 Dec 2026: a usage went without its self-funding quote — the quote
// was filed before the portal noted where, and the path it guessed did not
// open. The quote now comes from Xero by its number when the filed copy fails.
import { describe, it, expect } from 'vitest'
import { quotePdfForUsage } from './_quoteAuto.js'

const quotes = async () => [
  { id: 'q-draft', number: 'QU-0600', status: 'DRAFT' },
  { id: 'q-sent', number: 'QU-0508', status: 'SENT' }
]
const pdf = async id => `pdf:${id}`

describe('the quote PDF for a usage', () => {
  it('uses the copy the portal filed', async () => {
    const got = await quotePdfForUsage('QU-0508', { filedPath: async () => '/x/Self Funding Quotes/a.pdf', download: async () => Buffer.from('filed'), quotes, pdf })
    expect(Buffer.from(got, 'base64').toString()).toBe('filed')
  })
  it('asks Xero when the filed copy cannot be read', async () => {
    const got = await quotePdfForUsage('QU-0508', { filedPath: async () => '/x/a.pdf', download: async () => { throw new Error('not_found') }, quotes, pdf, log: () => {} })
    expect(got).toBe('pdf:q-sent')
  })
  it('asks Xero when no filed copy is known, matching with or without the hyphen', async () => {
    expect(await quotePdfForUsage('QU0508', { filedPath: async () => null, quotes, pdf })).toBe('pdf:q-sent')
  })
  it('never attaches a quote Xero has not sent', async () => {
    expect(await quotePdfForUsage('QU-0600', { filedPath: async () => null, quotes, pdf })).toBe(null)
  })
  it('ignores something that is not a quote number', async () => {
    expect(await quotePdfForUsage('hello', { quotes, pdf })).toBe(null)
  })
})
