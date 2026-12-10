import { describe, it, expect } from 'vitest'
import {
  inventoryFor, loanNeed, kitArrivalBy, isRush, INVENTORY, dayShortfall, suggestSupply
} from './inventory.js'
import { systemsInKit, resolveE4Product, resolveKit, findSystems, LOAN_SETS } from './systems.js'

// The inventory is dictated knowledge — it lives in people's heads and nowhere
// else — so these tests are really a written record of what was said, in a form
// that fails if the code stops agreeing with it.
//
// It also goes stale as sets are consigned and floating kits move. That is a
// reason to check it against reality, not a reason to distrust the tests: they
// pin what the app believes, which is exactly what needs to be visible when it
// turns out to be out of date.

describe('where the sets are', () => {
  it.each([
    ['Diplomat', 'CLV', 'none'],     // three consigned
    ['Diplomat', 'RHH', 'none'],     // one consigned
    ['Mariner', 'RHH', 'none'],      // one consigned
    ['Mariner', 'CLV', 'none'],      // one Mariner MIS at Calvary (21 Nov 2026)
    ['Mariner MIS', 'CLV', 'none'],
    ['Mariner Open', 'CLV', 'ask'],   // only MIS at Calvary — borrow RHH's Open tray, or a loan?
    ['Reform Cervical', 'RHH', 'none'],
    // RHH only, and a trauma kit there: Calvary asks (Brent, 10 Dec 2026)
    ['Reform Cervical', 'CLV', 'ask'],
    ['Catenary ALIF', 'CLV', 'none'],
    ['Catenary ALIF', 'RHH', 'order'],   // Calvary only
    ['MOBIS', 'CLV', 'none'],
    ['MOBIS', 'RHH', 'order'],
    ['Ascot', 'CLV', 'none'],
    ['Ascot', 'RHH', 'none'],
    ['Dakota', 'CLV', 'none'],
    ['Dakota', 'RHH', 'none']
  ])('%s at %s → %s', (system, hospital, expected) => {
    expect(loanNeed(system, hospital).need).toBe(expected)
  })

  it('knows CYLOX is consigned at Calvary — two sets (Brent, 11 Nov 2026)', () => {
    expect(loanNeed('CYLOX', 'CLV')).toMatchObject({ need: 'none', reason: '2 consigned at CLV.' })
    expect(loanNeed('CYLOX', 'Calvary Lenah Valley').need).toBe('none')
    // Nothing kept at RHH, so a case there still needs a set organised.
    expect(loanNeed('CYLOX', 'RHH').need).not.toBe('none')
  })

  it('says "check where it is" for a kit that travels', () => {
    // Athlet's instrument kit lives at RHH and moves; the floating Shoreline
    // and Dakota kits are the same shape. Neither is a distributor request,
    // but both need somebody to confirm the kit is free.
    expect(loanNeed('Athlet', 'CLV').need).toBe('move')
  })

  it('records where each floating kit sits', () => {
    // The Shoreline and Dakota loan kits are at the TechnoMed office —
    // confirmed 6 October 2026. Both systems are also consigned at both
    // Hobart hospitals, so loanNeed never has to reach for the floating kit
    // and the location does not show on an ordinary booking. It shows when
    // the day needs more kits than the site holds, and it is the difference
    // between "somewhere, check" and "it is on the shelf, take it in".
    for (const system of ['Shoreline', 'Dakota']) {
      expect(inventoryFor(system).floatingAt, system).toBe('office')
      expect(inventoryFor(system).note, system).toMatch(/TechnoMed office/)
    }
  })

  it('has the Mariner Outrigger consigned at Calvary', () => {
    // 2 Nov 2026: no longer a floating kit — it lives at Calvary.
    expect(inventoryFor('Mariner Outrigger').consigned).toEqual({ CLV: 1 })
    expect(inventoryFor('Mariner Outrigger').floating).toBeUndefined()
  })

  it('has the Global BMD PLIF kit at RHH, not floating', () => {
    // Corrected 6 October 2026: it is at RHH on long-term loan. It was
    // recorded as a floating kit that "mostly lives at RHH", which reads as a
    // tray that might be anywhere and has to be chased before every case.
    const atRhh = loanNeed('Global BMD PLIF', 'RHH')
    expect(atRhh.need).toBe('none')
    // And said as a loan, not as consignment: the booking editor now asks
    // which, and calling it consignment would have somebody tick the wrong
    // box all year.
    expect(atRhh.reason).toMatch(/long-term loan/)
  })

  it('sends every Nuvasive and Globus case to the mainland', () => {
    // Nothing is held in Tasmania, so it is a lead time rather than a phone
    // call — the one answer that cannot be fixed on the morning.
    for (const system of ['Nuvasive', 'Globus']) {
      const need = loanNeed(system, 'RHH')
      expect(need.need, system).toBe('order')
      expect(need.reason, system).toMatch(/mainland/)
    }
    // And the same wherever the case is, because the answer does not depend
    // on which hospital it is.
    expect(loanNeed('Globus', 'Calvary').reason).toMatch(/mainland/)
  })
})

describe('sets that are not ours', () => {
  it('leaves KT Medical to cover their own Calvary cases', () => {
    // We use the RHH Lonestar for cases we cover there; KT cover Calvary unless
    // they ask us to assist.
    expect(loanNeed('Lonestar', 'RHH').need).toBe('none')
    expect(loanNeed('Lonestar', 'CLV').need).toBe('none')
    expect(loanNeed('Lonestar', 'CLV').reason).toMatch(/KT Medical/)
  })

  it('says the same for Orthofix Firebird and Forza XP', () => {
    // Peters-Willke cases: we help at RHH, mostly not at Calvary.
    for (const system of ['Orthofix Firebird', 'Forza XP']) {
      expect(loanNeed(system, 'CLV').reason, system).toMatch(/KT Medical cover these unless they ask us to|not us/)
    }
  })

  it('knows Cascadia belongs to a competitor', () => {
    // We attend those cases for the Diplomat; the cages are Life Health Care's.
    const need = loanNeed('Cascadia', 'CLV')
    expect(need.need).toBe('none')
    expect(need.reason).toMatch(/Life Health Care/)
  })
})

describe('when it does not know', () => {
  it('says so rather than saying no', () => {
    // A wrong "no loan needed" is a case with no instruments on the day, which
    // is the outcome this whole feature exists to prevent.
    expect(loanNeed('Something New', 'RHH').need).toBe('unknown')
    expect(loanNeed('Diplomat', 'Somewhere else').need).toBe('unknown')
  })

  it('reads a system out of a kit line as the team writes it', () => {
    expect(inventoryFor('Kit - Diplomat (Consignment)').system).toBe('Diplomat')
    expect(inventoryFor('MARINER (LOAN)').system).toBe('Mariner')
    // Longest match wins, or "Global BMD PLIF" could be answered by a shorter
    // entry that happens to appear inside it.
    expect(inventoryFor('Global BMD PLIF').system).toBe('Global BMD PLIF')
  })
})

describe('when the kit has to arrive', () => {
  // Stated as 48 hours, with two worked examples that look inconsistent until
  // the weekend is accounted for.
  it('puts a Thursday case\'s kit in on the Tuesday', () => {
    const by = kitArrivalBy('2026-09-24T08:00:00+10:00')
    expect(by.date).toBe('2026-09-22')
    expect(by.time).toBe('08:00')
  })

  it('pulls a Monday case back to Friday 9am', () => {
    // 48 hours before Monday morning is Saturday, and nobody receives a kit on
    // a Saturday.
    const by = kitArrivalBy('2026-09-21T08:00:00+10:00')
    expect(by.date).toBe('2026-09-18')
    expect(by.time).toBe('09:00')
  })

  it('does the same for a Tuesday case', () => {
    expect(kitArrivalBy('2026-09-22T08:00:00+10:00').date).toBe('2026-09-18')
  })

  it('says when there is no longer time', () => {
    // A booking that arrives inside the window is a phone call, not an email.
    expect(isRush('2026-09-24T08:00:00+10:00', new Date('2026-09-23T00:00:00+10:00'))).toBe(true)
    expect(isRush('2026-09-24T08:00:00+10:00', new Date('2026-09-20T00:00:00+10:00'))).toBe(false)
  })
})

describe('the inventory itself', () => {
  it('names a hospital count or says why not', () => {
    for (const item of INVENTORY) {
      const known = item.consigned && Object.keys(item.consigned).length > 0
      expect(
        known || item.floating || item.loanSets || item.competitor || item.mainlandOnly,
        item.system
      ).toBeTruthy()
    }
  })
})

describe('two cases, one kit, same day', () => {
  it('catches a second Diplomat at RHH', () => {
    // The case that prompted this: a Friday already had a Diplomat booking, a
    // second was added by voice, and both said "Consignment". RHH holds one.
    const short = dayShortfall('Diplomat', 'RHH', 2)
    expect(short).toBeTruthy()
    expect(short.held).toBe(1)
    expect(short.short).toBe(1)
    // Calvary has three, so moving one beats ordering one.
    expect(short.from).toBe('Calvary')
    expect(short.reason).toMatch(/Borrow one from Calvary, which has 3/)
  })

  it('says nothing about a single case', () => {
    expect(dayShortfall('Diplomat', 'RHH', 1)).toBeNull()
  })

  it('knows Calvary can take three Diplomats and not four', () => {
    expect(dayShortfall('Diplomat', 'CLV', 3)).toBeNull()
    expect(dayShortfall('Diplomat', 'CLV', 4)).toBeTruthy()
  })

  it('asks for a loan when there is nothing to borrow', () => {
    // Calvary holds only a Mariner MIS, so a second Mariner Open at RHH cannot
    // be covered by moving a set across.
    const short = dayShortfall('Mariner Open', 'RHH', 2)
    expect(short.from).toBeNull()
    expect(short.reason).toMatch(/loan set has to be requested/)
  })

  it('counts the floating kit, which is a real set', () => {
    // Dakota: one at RHH plus the floating one. Two cases are covered, three
    // are not.
    expect(dayShortfall('Dakota', 'RHH', 2)).toBeNull()
    expect(dayShortfall('Dakota', 'RHH', 3)).toBeTruthy()
  })

  it('stays out of what is not ours', () => {
    // A competitor's cage, and KT's Calvary sets, are not our problem to solve.
    expect(dayShortfall('Cascadia', 'RHH', 3)).toBeNull()
    expect(dayShortfall('Lonestar', 'CLV', 3)).toBeNull()
  })

  it('does not guess at an unrecognised hospital or system', () => {
    expect(dayShortfall('Diplomat', 'Somewhere else', 3)).toBeNull()
    expect(dayShortfall('Not a system', 'RHH', 3)).toBeNull()
  })
})

describe('the names a system is written under', () => {
  // Two naming schemes for one product: the detector called it "E4 Global PLIF"
  // and the inventory "Global BMD PLIF". A booking that spelled the product out
  // properly matched nothing — no loan verdict, no clash check — on every PLIF
  // that named its cage.
  it('finds the inventory entry however the booking spells it', () => {
    for (const written of ['Global BMD PLIF', 'E4 Global PLIF', 'Global PLIF', 'global bmd plif']) {
      const found = systemsInKit(written)
      expect(found, written).toContain('Global BMD PLIF')
      expect(inventoryFor(found[0]), written).toBeTruthy()
    }
  })

  it('does the same for the ALIF cage', () => {
    for (const written of ['Catenary ALIF', 'Global BMD ALIF', 'E4 Global ALIF']) {
      expect(systemsInKit(written), written).toContain('Catenary ALIF')
    }
  })

  it('every system a kit line resolves to is one we hold', () => {
    // The check that would have caught it. A system the app names but the
    // inventory has never heard of gives no supply answer and no clash warning,
    // and does so silently.
    const kits = [
      'Diplomat (Consignment)', 'Global BMD PLIF', 'Mariner (Monoaxial Screws)',
      'Dakota', 'Reform Cervical (Loan set)', 'Athlet + Ascot', 'CYLOX (LOAN)',
      'Diplomat + Global BMD PLIF', 'Shoreline', 'Lonestar (KT Medical)'
    ]
    const missing = []
    for (const kit of kits) {
      for (const system of systemsInKit(kit)) {
        if (!inventoryFor(system)) missing.push(`${kit} → ${system}`)
      }
    }
    expect(missing).toEqual([])
  })
})

describe('what Thani writes', () => {
  it('reads "E4 cages" on a PLIF as the Global BMD PLIF cage', () => {
    // On a PLIF there is no other E4 product it could be.
    expect(resolveE4Product('E4 cages', 'L4/5 PLIF')).toBe('Global BMD PLIF')
    expect(resolveE4Product('E4 cages', 'L5/S1 PLIF and PSF')).toBe('Global BMD PLIF')
  })

  it('leaves "E4 cages" alone when nothing says which', () => {
    // E4 make four products and the wrong one is a tray nobody can use.
    expect(resolveE4Product('E4 cages', '')).toBeNull()
    expect(resolveE4Product('E4 cages', 'C5/6 ACDF')).toBeNull()
  })

  it('does not override a product that was named outright', () => {
    expect(resolveE4Product('E4 Dakota', 'L4/5 PLIF')).toBeNull()
    expect(resolveE4Product('Catenary ALIF', 'L5/S1 PLIF')).toBeNull()
  })
})

describe('the kit line, resolved wherever it is read', () => {
  // The fix kept not taking: it was applied only where an email is read, so a
  // candidate already queued — and a booking already on the calendar — went on
  // naming a product nobody can bring. It runs in one place now and is called
  // from every path that shows or writes a kit.
  it('turns Implanet into Diplomat', () => {
    // Implanet is not a pedicle screw system and we do not carry it.
    expect(resolveKit('Implanet', 'L4/5 pedicle screw fixation')).toBe('Diplomat')
    expect(resolveKit('IMPLANET', '')).toBe('Diplomat')
  })

  it('names the E4 cage on a PLIF', () => {
    expect(resolveKit('E4 Cages', 'L5/S1 PLIF')).toBe('Global BMD PLIF')
    expect(resolveKit('Implanet + E4 Cages', 'L4/5 PLIF'))
      .toBe('Diplomat + Global BMD PLIF')
  })

  it('leaves E4 alone where the procedure does not settle it', () => {
    expect(resolveKit('E4 Cages', 'C5/6 ACDF')).toBe('E4 Cages')
  })

  it('resolves to systems the inventory actually holds', () => {
    // The whole point: a kit line nobody can act on is the failure.
    const kit = resolveKit('Implanet + E4 Cages', 'L4/5 PLIF')
    for (const system of systemsInKit(kit)) {
      expect(inventoryFor(system), system).toBeTruthy()
    }
  })

  it('leaves an ordinary kit line untouched', () => {
    expect(resolveKit('Diplomat (Consignment)', 'L4/5 PLIF')).toBe('Diplomat (Consignment)')
    expect(resolveKit('Dakota', 'C5/6 ACDF')).toBe('Dakota')
    expect(resolveKit('', 'L4/5 PLIF')).toBe('')
  })
})

describe('Reform against the shelf', () => {
  it('is on the shelf at RHH, however the booking spells it', () => {
    for (const written of ['Reform', 'E4 Reform', 'Reform Cervical']) {
      for (const system of systemsInKit(written)) {
        expect(loanNeed(system, 'RHH').reason, written).toMatch(/consigned at RHH/)
      }
    }
  })

  it('needs a loan kit at Calvary, which is the real answer there', () => {
    // RHH only. A Calvary case has to have one requested, and that is the
    // warning worth keeping — unlike the one it was giving at RHH.
    const [system] = systemsInKit('Reform')
    expect(loanNeed(system, 'CLV').reason).not.toMatch(/not in the inventory/i)
  })
})

describe('the three Calvary hospitals', () => {
  // Calvary run three we see. Lenah Valley is the Hobart one we are at
  // constantly; St John's is the other Hobart campus; St Luke's is in
  // Launceston, two hours up the highway. They were one site here, matched on
  // the word "Calvary" — so a St Luke's case was told the kit was already
  // there. It is: in Hobart. Rare is not never, and the rare case is exactly
  // the one nobody double-checks.
  it('knows Lenah Valley holds the Diplomat kits', () => {
    expect(loanNeed('Diplomat', 'CALVARY LENAH VALLEY').reason).toMatch(/consigned at CLV/)
    expect(loanNeed('Diplomat', 'CLV').reason).toMatch(/consigned at CLV/)
  })

  it('does not pretend the Hobart shelf is in Launceston', () => {
    const verdict = loanNeed('Diplomat', 'CALVARY ST LUKES')
    expect(verdict.need).toBe('order')
    expect(verdict.reason).toMatch(/Launceston/)
    expect(verdict.reason).not.toMatch(/consigned/)
  })

  it('knows nothing is kept at St John\'s either', () => {
    const verdict = loanNeed('Diplomat', 'CALVARY ST JOHNS')
    expect(verdict.need).toBe('order')
    expect(verdict.reason).toMatch(/St John/)
  })

  it('does not offer the floating kit to Launceston', () => {
    // Dakota floats between the two Hobart sites. "Check it is free" is a
    // reassuring thing to read about a tray that is not in the same city.
    const verdict = loanNeed('Dakota', 'CALVARY ST LUKES')
    expect(verdict.need).toBe('order')
    expect(verdict.reason).not.toMatch(/floating/i)
  })

  it('still offers it at the Hobart sites', () => {
    expect(loanNeed('Dakota', 'RHH').reason).toMatch(/consigned at RHH/)
  })

  it('handles the apostrophe and the full stop', () => {
    for (const written of ["Calvary St Luke's", 'Calvary St. Lukes', 'ST LUKES', "St Luke's Launceston"]) {
      expect(loanNeed('Diplomat', written).reason, written).toMatch(/Launceston/)
    }
  })
})

describe('working out the supply from what is where', () => {
  // "Those labels must be on every booking in every entry in the app." and
  // "you need to scan and know what kits are where at each hospital (you
  // already know) and then assign."
  //
  // It did already know — that is what the inventory is for — and only ever
  // used it to warn. A booking saying "Kit: KT Lonestar" with no supply showed
  // no supply at all.
  it('calls a kit on the shelf consignment', () => {
    expect(suggestSupply('KT Lonestar', 'RHH')).toBe('Consignment')
    expect(suggestSupply('Dakota', 'Calvary')).toBe('Consignment')
    expect(suggestSupply('Diplomat', 'CLV')).toBe('Consignment')
  })

  it('calls a Calvary Mariner Open case a distributor loan, and MIS consignment', () => {
    // Not "there is one at RHH, go and get it". Calvary holds one Mariner MIS
    // (21 Nov 2026); an Open case there still gets a distributor set.
    expect(suggestSupply('Mariner Open', 'CLV')).toBeNull()
    expect(suggestSupply('Mariner MIS', 'CLV')).toBe('Consignment')
    expect(suggestSupply('Mariner', 'CLV')).toBe('Consignment')
  })

  it('calls the office loan kits ours', () => {
    // The Shoreline and the Dakota loan kits sit at the TechnoMed office.
    // Somebody puts one in a car and no request is made at all, which is a
    // different job from fetching a tray out of RHH. Only visible where the
    // system is not already consigned at that hospital — both of these are.
    expect(inventoryFor('Shoreline').floatingAt).toBe('office')
    expect(inventoryFor('Dakota').floatingAt).toBe('office')
  })

  it('only sends somebody to RHH for a kit that actually travels', () => {
    // Athlet's instrument kit is recorded as moving between sites. Reform is
    // RHH-only and a trauma kit there, so a Calvary case is asked, never
    // given one (Brent, 10 Dec 2026).
    expect(suggestSupply('Athlet', 'CLV')).toBe('RHH Loan')
    expect(suggestSupply('Reform', 'CLV')).toBeNull()
  })

  it('sends a mainland-only system to the mainland', () => {
    expect(suggestSupply('Nuvasive', 'RHH')).toBe('Distributor Loan')
  })

  it('says nothing about kit that is not ours to supply', () => {
    // KT cover their own Calvary cases unless they ask us.
    expect(suggestSupply('Lonestar', 'CLV')).toBeNull()
    expect(suggestSupply('Cascadia', 'RHH')).toBeNull()
  })

  it('says nothing about a system it has never heard of', () => {
    // Better than a confident wrong answer on a card somebody packs from.
    expect(suggestSupply('Something Nobody Stocks', 'RHH')).toBeNull()
    expect(suggestSupply('', 'RHH')).toBeNull()
    expect(suggestSupply('Dakota', '')).toBeNull()
  })

  it('finds a system under the name the booking writes', () => {
    // The inventory says "Global BMD PLIF" and "Reform Cervical"; the
    // bookings say "E4 Global PLIF" and "Reform". Without the aliases the
    // lookup missed, so the app held the answer and could not find it.
    for (const [written, held] of [
      ['Reform', 'Reform Cervical'],
      ['REFORM POCT', 'Reform Cervical'],
      ['E4 Global PLIF', 'Global BMD PLIF'],
      ['Global PLIF', 'Global BMD PLIF'],
      ['Firebird', 'Orthofix Firebird'],
      ['KT Lonestar', 'Lonestar']
    ]) {
      expect(inventoryFor(written)?.system, written).toBe(held)
    }
  })
})


// ─── The two lists have to know the same kits ────────────────────────────────
// "Nova's CYLOX bookings for tomorrow say something about ACDF — nothing
// allocated for Thani... the kit IS named in the kit description."
//
// CYLOX has been in this inventory since it was written and was never in
// SYSTEMS, so findSystems could not see a word that was on the booking. The
// same gap existed for Forza XP, Cascadia, Nuvasive and Globus — four more
// bookings that would have been told they named no kit while naming one.
//
// This is the third time the two lists have disagreed. Reform was "Reform"
// here and "Reform Cervical" there; the E4 cages were "E4 Global PLIF" and
// "Global BMD PLIF". Both are written up in systems.js as faults worth not
// repeating, and both were repeated. So it is a test now rather than a comment.
describe('every kit the inventory knows', () => {
  it('can be found by the reader that looks for kit in a booking', () => {
    // TechnoMed's own kits (tmKit) are read by LOAN_SETS instead — kit a rep
    // brings, never mistaken for the implant system — so they are held to
    // that reader, under the same rule.
    const unfindable = INVENTORY
      .filter(item => !item.tmKit)
      .map(item => item.system)
      .filter(system => !findSystems(system).length)
    const tmUnfindable = INVENTORY.filter(item => item.tmKit)
      .flatMap(item => [item.system, ...(item.aka || [])])
      .filter(label => !LOAN_SETS.some(set => set.test.test(label)))
    expect(tmUnfindable, 'TechnoMed kits the loan-set reader cannot see').toEqual([])
    expect(unfindable, 'in the inventory but invisible to findSystems').toEqual([])
  })

  it('is found under a name the inventory can then look up', () => {
    // Not merely matched by something. "Reform" matching a detector called
    // "Reform" while the inventory calls it "Reform Cervical" is exactly the
    // shape of the original bug: both sides worked, and neither could look the
    // other up. So the round trip is what is tested — detector name back into
    // the inventory — rather than the strings being identical.
    //
    // Case is not part of it. The inventory shouts MOBIS and the detector says
    // Mobis; inventoryFor is case-insensitive, so that costs nothing.
    for (const item of INVENTORY.filter(i => !i.tmKit)) {
      const found = findSystems(item.system).map(f => f.name)
      const roundTrips = found.some(name => inventoryFor(name)?.system === item.system)
      expect(roundTrips, `${item.system} → ${found.join(', ') || 'nothing'}`).toBe(true)
    }
  })
})

// "Need to add TM REMOVAL KIT as an option in kits in PORTAL" — Toni, 3 Nov.
describe("TechnoMed's own kits", () => {
  it('are offered as buttons, consigned at Calvary and a TM loan at RHH', async () => {
    const { SYSTEM_BUTTONS } = await import('./inventory.js')
    expect(SYSTEM_BUTTONS).toEqual(expect.arrayContaining(['TM Screw Removal', 'TM Locking Distractor']))
    expect(suggestSupply('TM Screw Removal', 'CLV')).toBe('Consignment')
    expect(suggestSupply('TM Screw Removal', 'RHH')).toBe('TM Loan')
    expect(loanNeed('TM Screw Removal', 'RHH').need).toBe('move')
  })
  it('are known by the names the team writes', () => {
    expect(inventoryFor('TM REMOVALS')?.system).toBe('TM Screw Removal')
    expect(inventoryFor('TM Removal Tray')?.system).toBe('TM Screw Removal')
  })
  it('are never read as the implant system on a booking', () => {
    expect(systemsInKit('Diplomat (Consignment) + TM REMOVALS')).toEqual(['Diplomat'])
  })
})

import { suggestSupplyOnDay } from './inventory.js'
describe('a second case on the day (Toni, 4 Nov 2026)', () => {
  it('takes the office loan kit once the shelf set is used', () => {
    expect(suggestSupplyOnDay('Dakota', 'CLV', 1)).toBe('Consignment')
    expect(suggestSupplyOnDay('Dakota', 'CLV', 2)).toBe('TM Loan')
    expect(suggestSupplyOnDay('Dakota', 'CLV', 3)).toBe('RHH Loan')
  })
})

describe('the Mariner Open add-on tray at RHH (Brent, 21 Nov 2026)', () => {
  it('a Mariner Open case at Calvary asks: borrow the RHH tray, or a loan?', async () => {
    const { loanNeed, suggestSupply } = await import('./inventory.js')
    const v = loanNeed('Mariner Open', 'CLV')
    expect(v.need).toBe('ask')
    expect(v.reason).toMatch(/RHH has a Mariner Open add-on tray — borrow it \(RHH Loan\)/)
    expect(suggestSupply('Mariner Open', 'CLV')).toBeNull()
  })
  it('at RHH it is on the shelf, and an MIS at Calvary is not asked', async () => {
    const { loanNeed } = await import('./inventory.js')
    expect(loanNeed('Mariner Open', 'RHH').need).toBe('none')
    expect(loanNeed('Mariner MIS', 'CLV').need).toBe('none')
  })
})
