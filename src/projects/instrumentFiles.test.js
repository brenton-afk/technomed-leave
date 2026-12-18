import { describe, it, expect } from 'vitest'
import { allocate, words, folderOf, uploadFolderFor, fileKind, mergeFiles } from './instrumentFiles.js'

const IP = '/Projects & Development/Instrument Production'
const MAC = '/Distributors/MAC Surgical'
const f = path => ({ path, name: path.split('/').pop(), size: 10, modified: '2026-12-01T00:00:00Z' })
const tasks = [
  { id: 'cirq', task: '35 mm fixed-length 3.2 mm drill TM32035-CQ (Brainlab Cirq, Dr Paul Licina)' },
  { id: 'sp', task: 'Brainlab spinous process clamp – low profile (A/Prof Mitchell Hansen, Newcastle)' },
  { id: 'rod', task: 'Brainlab navigation array rod clamp (revision cases)' },
  { id: 'pin', task: 'Single pin fixator sets for MUH (Brainlab, Sydney) – 6 long pins, 2 slap hammers, 2 trays' },
  { id: 'nav', task: '2.6 mm fixed navigated drill TM26012 (Calvary & RHH 2.6 mm guides)' },
  { id: 'sucker', task: 'Frazier suckers for Calvary' }
]
const files = [
  f(`${IP}/Cirq 3.2x35 Fixed Length Drill/Drawing Rev B.pdf`),
  f(`${IP}/Cirq 3.2x35 Fixed Length Drill/photo 1.jpg`),
  f(`${IP}/Brainlab SP Clamp/SP clamp v3.step`),
  f(`${IP}/Single Pin Fixator/Labels 6mm x 100mm.pdf`),
  f(`${IP}/Technomed Fixed Drills 3.2mm/drill.pdf`),
  f(`${IP}/Condyle Retractor Max Fax/a.pdf`),
  f(`${MAC}/CIRQ 3.2 x 35mm Drill (TM32035-CQ)/IFU.pdf`),
  f(`${MAC}/Frazier Suckers Brochure.pdf`),
  f(`${MAC}/IMG_1994.jpg`)
]

describe('files found for each instrument project (Brent, 18 Dec 2026)', () => {
  const out = allocate(tasks, files)
  it('gives a folder that clearly names a project to that project by itself', () => {
    expect(out.cirq.auto).toContain(`${IP}/Cirq 3.2x35 Fixed Length Drill/Drawing Rev B.pdf`)
    expect(out.cirq.auto).toContain(`${IP}/Cirq 3.2x35 Fixed Length Drill/photo 1.jpg`)
    expect(out.sp.auto).toEqual([`${IP}/Brainlab SP Clamp/SP clamp v3.step`])
    expect(out.pin.auto).toEqual([`${IP}/Single Pin Fixator/Labels 6mm x 100mm.pdf`])
  })
  it('matches a product code in a folder name', () => {
    expect([...out.cirq.auto, ...out.cirq.suggest]).toContain(`${MAC}/CIRQ 3.2 x 35mm Drill (TM32035-CQ)/IFU.pdf`)
  })
  it('never gives one project another project\'s folder', () => {
    expect(out.rod.auto).toEqual([])
    expect(out.rod.auto).not.toContain(`${IP}/Brainlab SP Clamp/SP clamp v3.step`)
    expect(Object.values(out).some(o => o.auto.includes(`${IP}/Condyle Retractor Max Fax/a.pdf`))).toBe(false)
  })
  it('only offers a looser match', () => {
    expect(out.sucker.auto).toEqual([])
    expect(out.sucker.suggest).toContain(`${MAC}/Frazier Suckers Brochure.pdf`)
    expect(Object.values(out).some(o => [...o.auto, ...o.suggest].includes(`${MAC}/IMG_1994.jpg`))).toBe(false)
  })
  it('reads the words that matter', () => {
    expect([...words('Cirq 3.2x35 Fixed Length Drill')]).toEqual(['cirq', '3.2', '35', 'fixed', 'length', 'drill'])
    expect(words('TM32035-CQ').has('tm32035')).toBe(true)
    expect(words('Brainlab SP Clamp').has('spinous')).toBe(true)
  })
})

describe('where an upload goes', () => {
  it('into the folder already holding the project\'s files', () => {
    expect(uploadFolderFor(tasks[0], [{ path: `${IP}/Cirq 3.2x35 Fixed Length Drill/a.pdf` }])).toBe(`${IP}/Cirq 3.2x35 Fixed Length Drill`)
  })
  it('else a new folder named after the project', () => {
    expect(uploadFolderFor({ task: 'Rod cutter x2 (4.5/5.5/6.0 mm)' }, [])).toBe(`${IP}/Rod cutter x2 (4.5 5.5 6.0 mm)`)
  })
  it('a loose file is in no folder', () => {
    expect(folderOf(`${MAC}/IMG_1994.jpg`)).toBe('')
  })
})

describe('kinds and the stored list', () => {
  it('tells pictures, drawings and documents apart', () => {
    expect(fileKind('photo.JPG')).toBe('picture')
    expect(fileKind('clamp.step')).toBe('drawing')
    expect(fileKind('Drawing Rev B.pdf')).toBe('drawing')
    expect(fileKind('IFU.pdf')).toBe('pdf')
  })
  it('leaves out a file someone took off', () => {
    const rec = { files: [{ path: '/a.pdf' }, { path: '/b.pdf' }], hidden: ['/B.pdf'] }
    expect(mergeFiles(rec).map(x => x.path)).toEqual(['/a.pdf'])
  })
})
