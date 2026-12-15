import { describe, it, expect } from 'vitest'
import { resendable } from './UsageScan.jsx'

describe('Resend to one distributor', () => {
  it('offers only distributors the usage really went to', () => {
    const h = { emailsSent: [
      { key: 'signus', name: 'Signus', ok: true },
      { key: 'dtbv', name: 'DTBV', ok: true },
      { key: 'e4', name: 'E4 Surgical', ok: false },
      { key: 'kt', name: 'KT Medical', ok: true, test: true },
      { key: 'boost_tracking', name: 'Boost tracking', ok: true },
      { key: 'signus', name: 'Signus', ok: true }
    ] }
    expect(resendable(h).map(d => d.key)).toEqual(['signus', 'dtbv'])
  })
  it('offers nothing for a usage never sent', () => {
    expect(resendable({})).toEqual([])
  })
})
