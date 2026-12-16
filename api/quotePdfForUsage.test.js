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

import { fileQuotesWithUsages } from './_quoteAuto.js'

describe('a self-funding usage keeps its quote in its case folder', () => {
  const base = () => {
    const uploads = []; const done = {}; const remembered = {}
    return {
      uploads, done, remembered,
      deps: {
        records: async () => [
          { id: 'u1', patientSurname: 'Testa', selfFundingQuote: 'QU-0508', dropboxPath: '/ALL SURGEON USAGE/SPINE/Thani/December 2026/Testa_16122026_Thani_PLIF_CLV/' },
          { id: 'u2', patientSurname: 'Other', selfFundingQuote: '', dropboxPath: '/x' },
          { id: 'u3', removed: true, patientSurname: 'Gone', selfFundingQuote: 'QU-0001', dropboxPath: '/y' }
        ],
        done: async id => done[id] || null,
        markDone: async (id, p) => { done[id] = p },
        filedPath: async () => null,
        pdf: async () => Buffer.from('the quote').toString('base64'),
        upload: async (p, buf) => uploads.push([p, buf.toString()]),
        remember: async (n, p) => { remembered[n] = p }
      }
    }
  }
  it('files the quote from Xero into the usage folder, once', async () => {
    const t = base()
    const got = await fileQuotesWithUsages(t.deps)
    expect(got).toEqual([{ usage: 'u1', quote: 'QU-0508' }])
    expect(t.uploads).toEqual([['/ALL SURGEON USAGE/SPINE/Thani/December 2026/Testa_16122026_Thani_PLIF_CLV/Testa Self Funding Quote QU0508.pdf', 'the quote']])
    expect(t.remembered['QU-0508']).toBe(t.uploads[0][0])
    expect(await fileQuotesWithUsages(t.deps)).toEqual([])
    expect(t.uploads).toHaveLength(1)
  })
  it('leaves a quote already filed in that folder alone', async () => {
    const t = base()
    t.deps.filedPath = async () => '/ALL SURGEON USAGE/SPINE/Thani/December 2026/Testa_16122026_Thani_PLIF_CLV/Testa Self Funding Quote QU0508.pdf'
    expect(await fileQuotesWithUsages(t.deps)).toEqual([])
    expect(t.uploads).toHaveLength(0)
    expect(t.done.u1).toBeTruthy()
  })
  it('tries again next pass when the quote cannot be found', async () => {
    const t = base()
    t.deps.pdf = async () => null
    expect(await fileQuotesWithUsages(t.deps)).toEqual([])
    expect(t.done.u1).toBeUndefined()
  })
})
