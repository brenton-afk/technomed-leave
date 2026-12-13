import { describe, it, expect } from 'vitest'
import { findNavigation } from './systems.js'
import { readBooking } from './parse.js'
import { brainlabService } from './brainlabBilling.js'

// Brent, 13 Dec 2026: "Why was AIRO and Curve applied to patient Berwick when he
// had his anterior lumbar corpectomy?" — the List line told the other surgeon's
// list ahead ("2. PLIF"), and that was read as this case's navigation.
const DESC = 'Surgeon: Thani\nPatient: Testcase\nDate: 03/12/2026\nHospital: RHH\nProcedure: L4 Corpectomy and Plating (Direct Anterior Approach)\nKit: X-Core 2 (Distributor Loan) + Citadel (Distributor Loan)\n\nList: 1st · afternoon · Following after Ankush’s list is finished which is 1. transphenoidal, 2. PLIF, 3. ACDF, 4. Discectomy\nPlanned rep: Brent / Aimee'

describe('the list line is not this case', () => {
  it('an anterior corpectomy behind someone else\'s PLIF has no navigation', () => {
    const read = readBooking('Testcase X-CORE 2 - Thani (Aimee/Brent)', DESC)
    expect(read.navigation).toBeUndefined()
    expect(brainlabService({ hospital: 'RHH', procedure: read.operation, kit: read.kit, notes: 'List: following after Ankush’s list, 2. PLIF' }).kind).toBeNull()
  })

  it('this case\'s own words still count', () => {
    expect(findNavigation('L4-5 PLIF\nList: 2nd')).toContain('AIRO')
    expect(findNavigation('L4 corpectomy with AIRO')).toContain('AIRO')
  })
})
