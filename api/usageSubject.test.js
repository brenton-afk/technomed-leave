import { describe, it, expect } from 'vitest'
import { usageSubject } from './_usageCase.js'

describe('usage email subjects (Toni, 9 Dec 2026)', () => {
  it('spells the date out so the inbox can be searched by month', () => {
    expect(usageSubject('Testa_26112026_Peters-Willke_posterior-interbody_CLV')).toBe('Testa 26 November 2026 Peters-Willke posterior-interbody CLV')
    expect(usageSubject('Testa_05012027_Thani_ACDF+Fixation_CLV_2')).toBe('Testa 5 January 2027 Thani ACDF+Fixation CLV (2)')
  })
  it('always says DTBV, with the grafts, on a DTBV email', () => {
    const items = [{ productName: 'Cancellous bone matrix 5cc' }, { productName: 'DBM putty' }]
    expect(usageSubject('Testa_24112026_Peters-Willke_ACDF_RHH', { distributor: 'dtbv', items })).toBe('Testa 24 November 2026 Peters-Willke ACDF DTBV CBM DBM RHH')
    expect(usageSubject('Testa_24112026_Peters-Willke_ACDF_RHH', { distributor: 'dtbv' })).toBe('Testa 24 November 2026 Peters-Willke ACDF DTBV RHH')
    expect(usageSubject('Testa_24112026_Peters-Willke_ACDF+DTBV_RHH', { distributor: 'dtbv' })).toBe('Testa 24 November 2026 Peters-Willke ACDF+DTBV RHH')
  })
  it('leaves other distributors as named, and a name it cannot read readable', () => {
    expect(usageSubject('Testa_01122026_Gupta_PLIF_CLV', { distributor: 'signus' })).toBe('Testa 1 December 2026 Gupta PLIF CLV')
    expect(usageSubject('Testa_31022026_Gupta_PLIF_CLV')).toBe('Testa 31022026 Gupta PLIF CLV')
  })
})
