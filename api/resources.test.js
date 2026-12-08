import { describe, it, expect } from 'vitest'
import { slotOf, systemsForFile, resourcesBySystem, carriedSystems, openablePath } from './_resources.js'

// Brent, 12 Nov 2026: Resources holds, per system we carry, the ARTG
// certificate, the full surgical technique, the rebate codes and prices and
// the tray list. Names below are as filed in Dropbox.
const f = (path, distributor, modified = '2025-01-01') => ({ path, name: path.split('/').pop(), distributor, slot: slotOf(path.split('/').pop()), modified })
const catalogue = [
  f('/Distributors/E4 Surgical/Dakota ACDF/ARTG 317596 (Precision Cervical Interbody) Dakota.pdf', 'e4'),
  f('/Distributors/E4 Surgical/Dakota ACDF/Dakota_Surgical Technique.pdf', 'e4'),
  f('/Distributors/E4 Surgical/E4 Global ALIF/ARTG 323520 (GB lumbar cage including Standalone).pdf', 'e4'),
  f('/Distributors/Device Technologies/Mariner/SeaSpine Mariner Outrigger Surgical Technique 2021_EML.pdf', 'device'),
  f('/Distributors/Device Technologies/Mariner/Mariner/Compressed SeaSpine Mariner MIS Surgical Technique 2021 (1).pdf', 'device'),
  f('/Distributors/Device Technologies/SHORELINE SYSTEM/Shoreline Rebate Codes/Shoreline Rebate Codes 2021.pdf', 'device'),
  f('/Distributors/Nuvasive/Reline/RelineSystem ARTG.pdf', 'globus'),
  f('/Distributors/Nuvasive/Reline/Reline Open-RMM Rebate codes with GTIN.xlsx', 'globus'),
  f('/Distributors/Signus/DIPLOMAT/Diplomat Rebate Codes/Signus DIPLOMAT Implants Rebate Codes- Word.docx', 'signus'),
  f('/Distributors/Signus/ATHLET/athlet surgical technique.pdf', 'signus'),
  f('/Distributors/Signus/ascot surgical technique.pdf', 'signus')
]

describe('reading what a file is', () => {
  it('knows an ARTG, a technique and a rebate list by name, and nothing else', () => {
    expect(slotOf('ARTG 473166.pdf')).toBe('artg')
    expect(slotOf('Dakota_Surgical Technique.pdf')).toBe('technique')
    expect(slotOf('Cervical Rebates.xlsx')).toBe('rebate')
    expect(slotOf('Diplomat brochure.pdf')).toBe('')
    expect(slotOf('Smartguide.pdf')).toBe('')
  })
  it('gives a file to the most precisely named system', () => {
    const device = carriedSystems().filter(s => s.distributor === 'device')
    expect(systemsForFile('/Distributors/Device Technologies/Mariner/SeaSpine Mariner Outrigger Surgical Technique 2021_EML.pdf', device)).toEqual(['Mariner Outrigger'])
    expect(systemsForFile('/Distributors/Device Technologies/Mariner/Mariner/Compressed SeaSpine Mariner MIS Surgical Technique 2021 (1).pdf', device)).toEqual(['Mariner'])
    const globus = carriedSystems().filter(s => s.distributor === 'globus')
    expect(systemsForFile('/Distributors/Nuvasive/Reline/RelineSystem ARTG.pdf', globus)).toEqual(['REline'])
  })
})

describe('the Resources tab', () => {
  const kits = [{ id: 'dakota-clv', name: 'Dakota', system: 'Dakota', trayCount: 3 }, { id: 'ascot-rhh', name: 'Ascot', system: 'Ascot', trayCount: 0 }]
  const by = Object.fromEntries(resourcesBySystem({ catalogue, kits }).map(s => [s.system, s]))
  it('lists only the systems we carry', () => {
    expect(by.Cascadia).toBeUndefined()
    expect(by.Diplomat.distributorName).toBe('Signus')
  })
  it('fills each slot from the system\'s own folder, and the tray list from the kit room', () => {
    expect(by.Dakota.slots.artg.file.name).toMatch(/ARTG 317596/)
    expect(by.Dakota.slots.technique.file.name).toBe('Dakota_Surgical Technique.pdf')
    expect(by.Dakota.trays).toEqual([{ id: 'dakota-clv', name: 'Dakota', trays: 3 }])
    expect(by.Ascot.trays).toEqual([])
    expect(by['Catenary ALIF'].slots.artg.file.name).toMatch(/323520/)
    expect(by.Diplomat.slots.rebate.file.name).toMatch(/DIPLOMAT Implants Rebate/)
    expect(by.REline.slots.rebate.file.name).toMatch(/Rebate codes with GTIN/)
    expect(by.Diplomat.slots.artg.file).toBe(null)
  })
  it('honours a person\'s pick, or their "there is none"', () => {
    const picks = { Dakota: { technique: 'none', artg: '/Distributors/E4 Surgical/E4 Global ALIF/ARTG 323520 (GB lumbar cage including Standalone).pdf' } }
    const d = resourcesBySystem({ catalogue, picks }).find(s => s.system === 'Dakota')
    expect(d.slots.technique).toMatchObject({ file: null, none: true })
    expect(d.slots.artg.file.name).toMatch(/323520/)
    expect(d.slots.artg.others.map(o => o.name)).toEqual(['ARTG 317596 (Precision Cervical Interbody) Dakota.pdf'])
  })
  it('opens only files from the reference folders', () => {
    expect(openablePath(catalogue[0].path, catalogue)).toBe(true)
    expect(openablePath('/ALL SURGEON USAGE/SPINE/x.pdf', catalogue)).toBe(false)
  })
})

// Aimee, 17 Nov 2026: "Trying to add the ARTGs and it doesn't allow you to
// upload a document; I uploaded the Shoreline one to the distributor folder
// but it didn't appear in the options."
import { uploadPathFor } from './_resources.js'

describe('names the team actually uses', () => {
  it('reads "Surgical_Tech" as a surgical technique', () => {
    expect(slotOf('Shoreline_Surgical_Tech D0000975C.pdf')).toBe('technique')
  })
  it('reads the ARTG Aimee filed', () => {
    expect(slotOf('298002 ARTG Device Technologies Shoreline.pdf')).toBe('artg')
  })
})

describe('uploading a reference file', () => {
  it("goes beside that system's other files, named as it is", () => {
    const out = uploadPathFor({ system: 'Shoreline', slot: 'artg', filename: '298002 ARTG Shoreline.pdf', catalogue })
    expect(out.path).toBe('/Distributors/Device Technologies/SHORELINE SYSTEM/Shoreline Rebate Codes/298002 ARTG Shoreline.pdf')
  })
  it('is named so the portal reads it as that slot and system', () => {
    const out = uploadPathFor({ system: 'Northstar', slot: 'artg', filename: 'certificate 123.pdf', catalogue })
    expect(out.path).toBe('/Distributors/Device Technologies/Northstar/Northstar ARTG - certificate 123.pdf')
    expect(slotOf(out.path.split('/').pop())).toBe('artg')
  })
  it('refuses a system we do not carry, or a picture', () => {
    expect(() => uploadPathFor({ system: 'Nope', slot: 'artg', filename: 'x.pdf' })).toThrow(/Unknown system/)
    expect(() => uploadPathFor({ system: 'Shoreline', slot: 'artg', filename: 'x.jpg' })).toThrow(/Upload a PDF/)
  })
  it('cannot climb out of the folder', () => {
    const out = uploadPathFor({ system: 'Shoreline', slot: 'artg', filename: '../../ALL SURGEON USAGE/ARTG x.pdf', catalogue })
    expect(out.path).not.toMatch(/\.\.|ALL SURGEON USAGE/)
  })
})

// Brent, 30 Nov 2026: the gap hunt found techniques the page could not see.
describe('names the gap hunt found', () => {
  it('reads OpTech, Tech and TechGuide as techniques, never an IFU', () => {
    expect(slotOf('Reform_POCT_Tech_Rev_A.pdf')).toBe('technique')
    expect(slotOf('FORTIFY_TechGuide_RevC.pdf')).toBe('technique')
    expect(slotOf('1a.FX-1902 FORZA XP OpTech - FMR.pdf')).toBe('technique')
    expect(slotOf('Reform_Ti_STG_RevA IFU.pdf')).toBe('')
    expect(slotOf('cylox-st-intIFU.pdf')).toBe('')
    expect(slotOf('Device Technologies Commissioned Agent Agreement.pdf')).toBe('')
    expect(slotOf('Device Tech Shoreline Interbody return.xlsx')).toBe('')
    expect(slotOf('2022-01-06 device tech consignment shoreline rt sea-85-6507.pdf')).toBe('')
  })
  it('files the plates and Fortify under Fortify, each X-Core under its own card (8 Dec 2026)', () => {
    const globus = carriedSystems().filter(s => s.distributor === 'globus')
    expect(globus.map(s => s.system)).toEqual(['X-Core 2', 'X-Core Mini', 'Fortify', 'Citadel', 'REline'])
    expect(systemsForFile('/Distributors/NuVasive/Plates/ACP technique guide.PDF', globus)).toEqual(['Fortify'])
    expect(systemsForFile('/Distributors/Nuvasive/Fortify/FORTIFY_TechGuide_RevC.pdf', globus)).toEqual(['Fortify'])
    expect(systemsForFile('/Distributors/NuVasive/XCore/XCore 2 Technique Guide.PDF', globus)).toEqual(['X-Core 2'])
    expect(systemsForFile('/Distributors/NuVasive/XCore Mini/XCore Mini Surgical Technique.pdf', globus)).toEqual(['X-Core Mini'])
  })
  it('keeps a lumbar technique off a cervical system', () => {
    const e4 = carriedSystems().filter(s => s.distributor === 'e4')
    expect(systemsForFile('/Distributors/E4 Surgical/Reform MC Surgical Technique (Lumbar).pdf', e4)).toEqual([])
  })
})

describe('Poseidon ST on the tab (Brent, 30 Nov 2026)', () => {
  it('is listed under Signus without being a bookings system', () => {
    expect(carriedSystems()).toContainEqual({ system: 'Poseidon ST', distributor: 'signus' })
    expect(carriedSystems([], []).length).toBe(0)
  })
  it('takes its technique from the Signus folder', () => {
    const signus = carriedSystems().filter(s => s.distributor === 'signus')
    const path = '/Distributors/Signus/POSEIDON/POSEIDON ST Surgical Technique - POSEIDON ST_PI_GB_2023-01-02.pdf'
    expect(slotOf(path.split('/').pop())).toBe('technique')
    expect(systemsForFile(path, signus)).toEqual(['Poseidon ST'])
    // The shared IFU names Athlet and Poseidon; it is never a technique.
    expect(slotOf('IFU_ATHLET-PALIO-POSEIDON-POSEIDON ST_GB_2021-08-06.pdf')).toBe('')
  })
})
