import { describe, it, expect } from 'vitest'
import { syncFiles, filesFor, changeFile, openLink, uploadToProject, readFileRecords, fileCounts } from './_instrumentFiles.js'

// Brent, 18 Dec 2026: files allocated to the instrument projects by
// themselves, and uploaded into the project's own Dropbox folder.
const IP = '/Projects & Development/Instrument Production'
function fakeRedis() {
  const kv = new Map(), hash = new Map()
  const r = async (cmd, ...a) => {
    if (cmd === 'get') return kv.get(a[0]) ?? null
    if (cmd === 'set') { if (a.includes('NX') && kv.has(a[0])) return null; kv.set(a[0], a[1]); return 'OK' }
    if (cmd === 'del') { kv.delete(a[0]); return 1 }
    if (cmd === 'hset') { hash.set(a[1], a[2]); return 1 }
    if (cmd === 'hgetall') return [...hash.entries()].flat()
    throw new Error(cmd)
  }
  return { r, kv }
}
const tasks = [
  { id: 'cirq', task: '35 mm fixed-length 3.2 mm drill TM32035-CQ (Brainlab Cirq)' },
  { id: 'cutter', task: 'Rod cutter x2 (4.5/5.5/6.0 mm)' }
]
const files = [
  { path: `${IP}/Cirq 3.2x35 Fixed Length Drill/Drawing.pdf`, name: 'Drawing.pdf', size: 10 },
  { path: `${IP}/Cirq 3.2x35 Fixed Length Drill/photo.jpg`, name: 'photo.jpg', size: 10 }
]
const deps = ({ r }) => ({ redis: r, setBody: (k, v) => r('set', k, v), listFilesUnder: async root => files.filter(f => f.path.startsWith(root + '/')) })

describe('instrument project files', () => {
  it('attaches a project\'s own folder by itself, once', async () => {
    const f = fakeRedis()
    const out = await syncFiles(tasks, {}, deps(f))
    expect(out.added).toBe(2)
    expect((await syncFiles(tasks, {}, deps(f))).added).toBe(0)
    expect(fileCounts(await readFileRecords(f.r))).toEqual({ cirq: 2 })
  })
  it('never puts back a file someone took off', async () => {
    const f = fakeRedis()
    await syncFiles(tasks, {}, deps(f))
    await changeFile(tasks[0], { path: files[0].path, attach: false }, {}, deps(f))
    await syncFiles(tasks, { fresh: true }, deps(f))
    expect((await filesFor(tasks[0], tasks, deps(f))).files.map(x => x.name)).toEqual(['photo.jpg'])
  })
  it('opens only a file on the project', async () => {
    const f = fakeRedis()
    await syncFiles(tasks, {}, deps(f))
    const d = { ...deps(f), temporaryLink: async p => ({ url: 'u', name: p.split('/').pop() }) }
    expect((await openLink(tasks[0], files[0].path, d)).url).toBe('u')
    expect((await openLink(tasks[1], files[0].path, d)).status).toBe(404)
  })
  it('uploads into a new folder named after the project, and lists it at once', async () => {
    const f = fakeRedis()
    let to = ''
    const d = { ...deps(f), uploadFile: async (path, buf, o) => { to = path; expect(o.keep).toBe(true); return { path_display: path, size: buf.length } } }
    const out = await uploadToProject(tasks[1], tasks, { filename: 'Quote 123.pdf', data: Buffer.from('x').toString('base64') }, { by: 'Ben Cassidy' }, d)
    expect(to).toBe(`${IP}/Rod cutter x2 (4.5 5.5 6.0 mm)/Quote 123.pdf`)
    expect(out.file.by).toBe('Ben Cassidy')
    expect((await filesFor(tasks[1], tasks, d)).files.map(x => x.name)).toEqual(['Quote 123.pdf'])
  })
})
