import { describe, it, expect } from 'vitest'
import { parseKitSupplies, formatKitSupplies, setLoanImplants, setSupply, matchSupply, drawsOnLocalStock } from './kitSupply.js'
import { kitNamesOnly, onlyAboutNavigation } from './systems.js'
import { brainlabFromKit } from './attendance.js'

// Brent, 18 Dec 2026: "Occasionally we require an implant bank of implants only
// (without instruments) … Some cases we might use consignment instruments and
// loan implants."
describe('loan implants, an add-on beside the instruments', () => {
  it('reads and writes it in the supply bracket', () => {
    const e = parseKitSupplies('Diplomat (Consignment) / Global BMD PLIF (Consignment + loan implants)')
    expect(e[1]).toMatchObject({ system: 'Global BMD PLIF', supply: 'Consignment', loanImplants: true })
    expect(formatKitSupplies(e)).toBe('Diplomat (Consignment) / Global BMD PLIF (Consignment + loan implants)')
    expect(parseKitSupplies('Global BMD PLIF (implant bank)')[0]).toMatchObject({ supply: null, loanImplants: true })
    expect(formatKitSupplies(parseKitSupplies('Global BMD PLIF (implant bank)'))).toBe('Global BMD PLIF (Loan implants)')
  })
  it('is never read as a bare loan', () => {
    expect(matchSupply('loan implants')).toBe(null)
    expect(matchSupply('Consignment + loan implants')).toBe('Consignment')
    expect(drawsOnLocalStock('Global BMD PLIF (Consignment + loan implants)', 'Global BMD PLIF')).toBe(true)
  })
  it('is turned on and off without touching the supply', () => {
    const on = setLoanImplants('Diplomat (Consignment) / Global BMD PLIF (Consignment)', 'Global BMD PLIF', true)
    expect(on).toBe('Diplomat (Consignment) / Global BMD PLIF (Consignment + loan implants)')
    expect(setLoanImplants(on, 'Global BMD PLIF', false)).toBe('Diplomat (Consignment) / Global BMD PLIF (Consignment)')
    expect(setSupply('Global BMD PLIF (Loan implants)', 'Global BMD PLIF', 'Consignment'))
      .toBe('Global BMD PLIF (Consignment + loan implants)')
  })
  it('is read from an email kit line', () => {
    expect(kitNamesOnly('Global BMD PLIF loan implants').kit).toBe('Global BMD PLIF (Loan implants)')
  })
})

// Brent, same day: "stop including spinal Brainlab in bookings … It's not
// needed when adding bookings. The only purpose of it is to inform the billing."
describe('Brainlab is not written onto a booking from an email', () => {
  it('comes off the kit line', () => {
    expect(kitNamesOnly('Spinal Brainlab').kit).toBe('')
    expect(kitNamesOnly('Mariner + BLabs').kit).toBe('Mariner')
    expect(kitNamesOnly('Diplomat (Consignment) / Cascadia (Consignment) / Spinal / BRAINLAB').kit)
      .toBe('Diplomat (Consignment) / Cascadia (Consignment)')
    expect(kitNamesOnly('Diplomat + E4').kit).toBe('Diplomat + E4')
  })
  it('keeps Varioguide, which is listed like a system', () => {
    expect(kitNamesOnly('Varioguide').kit).toBe('Varioguide')
  })
  it('keeps No F2F from a theatre list but not the word Brainlab', () => {
    expect(brainlabFromKit('BLabs no F2F required')).toEqual({ kit: '', attendance: 'No F2F' })
  })
  it('drops a note line that only talks about navigation', () => {
    expect(onlyAboutNavigation('Spinal Brainlab navigation ticked')).toBe(true)
    expect(onlyAboutNavigation('Airo intraoperative CT/navigation requested')).toBe(true)
    expect(onlyAboutNavigation('Neuromonitoring booked by rooms X-ray and AIRO requested')).toBe(false)
    expect(onlyAboutNavigation('Brainlab Varioguide')).toBe(false)
  })
})
