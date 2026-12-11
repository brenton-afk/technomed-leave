import { describe, it, expect, vi } from 'vitest'
import { labelStore, imageSize } from './_labels.js'

/** Just enough of Upstash for the label store, in memory. */
function fakeRedis() {
  const kv = new Map()
  const sets = new Map()
  const lists = new Map()
  const calls = []
  const redis = async (cmd, ...a) => {
    calls.push(cmd)
    switch (cmd) {
      case 'get': return kv.get(a[0]) ?? null
      case 'set': {
        if (a.includes('NX') && kv.has(a[0])) return null
        kv.set(a[0], a[1]); return 'OK'
      }
      case 'del': kv.delete(a[0]); return 1
      case 'mget': return a.map(k => kv.get(k) ?? null)
      case 'sadd': { const s = sets.get(a[0]) || new Set(); a.slice(1).forEach(v => s.add(v)); sets.set(a[0], s); return 1 }
      case 'srem': sets.get(a[0])?.delete(a[1]); return 1
      case 'smembers': return [...(sets.get(a[0]) || [])]
      case 'lpush': lists.set(a[0], [a[1], ...(lists.get(a[0]) || [])]); return 1
      case 'ltrim': return 'OK'
      default: throw new Error(`unexpected ${cmd}`)
    }
  }
  const setBody = async (k, v) => { calls.push('set'); kv.set(k, v); return 'OK' }
  return { redis, setBody, kv, sets, lists, calls }
}

const PNG_1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
const seed = {
  SEED_LOGOS: [{ k: 'seaspine', name: 'SeaSpine', w: 1, h: 1, type: 'image/png' }],
  SEED_LABELS: [
    { id: 'a', name: 'Beta', w: 70.7, h: 23, items: [{ id: 'i1', t: 'img', k: 'seaspine', x: 1, y: 1, w: 5, h: 2, rot: 0 }] },
    { id: 'b', name: 'Alpha', w: 70.7, h: 24, items: [], check: 'Name says 1.6, label reads 1.8' }
  ]
}
const seedLogos = { LOGO_DATA: { seaspine: PNG_1x1 } }

function store(extra = {}) {
  const f = fakeRedis()
  const put = vi.fn(async path => `https://x.public.blob.vercel-storage.com/${path}`)
  return { f, put, s: labelStore({ redis: f.redis, setBody: f.setBody, put, seed, seedLogos, lockWait: 1, extras: [], ...extra }) }
}

describe('Label Studio storage', () => {
  it('seeds once — labels in Redis, logos in Blob — and lists them by name', async () => {
    const { s, put, f } = store()
    const first = await s.listLabels()
    expect(first.labels.map(l => l.name)).toEqual(['Alpha', 'Beta'])
    expect(first.labels[0]).toMatchObject({ version: 1, check: 'Name says 1.6, label reads 1.8' })
    expect(first.logos.seaspine.url).toMatch(/blob\.vercel-storage\.com\/labels\/logos\/seaspine\.png$/)
    expect(put).toHaveBeenCalledTimes(1)
    f.calls.length = 0
    await s.listLabels()
    expect(put).toHaveBeenCalledTimes(1)
    // A list after seeding is a handful of commands, not one per label.
    expect(f.calls.length).toBeLessThanOrEqual(4)
  })

  it('does not seed twice at once', async () => {
    const { s, f } = store()
    await f.redis('set', 'labels:seeding', '1')
    expect((await s.listLabels()).seeding).toBe(true)
    expect(f.sets.get('labels:index')).toBeUndefined()
  })

  it('keeps a logo inline when Blob is not there', async () => {
    const { s } = store({ put: async () => { throw new Error('no token') } })
    const { logos } = await s.listLabels()
    expect(logos.seaspine.url).toBe(PNG_1x1)
  })

  it('saves against the version it opened, and refuses when someone saved first', async () => {
    const { s } = store()
    const { labels } = await s.listLabels()
    const beta = labels.find(l => l.id === 'a')
    const ok = await s.saveLabel('a', { ...beta, name: 'Beta 2' }, 1, 'Erin')
    expect(ok.label).toMatchObject({ name: 'Beta 2', version: 2, updatedBy: 'Erin' })
    const late = await s.saveLabel('a', { ...beta, name: 'Mine' }, 1, 'Brent')
    expect(late.conflict).toBe(true)
    expect(late.current.name).toBe('Beta 2')
    expect((await s.saveLabel('zzz', beta, 1, 'Brent')).missing).toBe(true)
  })

  it('never saves a logo that is not in the library', async () => {
    const { s } = store()
    await s.listLabels()
    const made = await s.createLabel({ name: 'New', w: 70.7, h: 23, items: [
      { t: 'img', k: 'seaspine', x: 1, y: 1, w: 2, h: 2 }, { t: 'img', k: 'elsewhere', x: 1, y: 1, w: 2, h: 2 }] }, 'Brent')
    expect(made.items.map(i => i.k)).toEqual(['seaspine'])
    expect(made.version).toBe(1)
    expect((await s.listLabels()).labels).toHaveLength(3)
  })

  it('deletes, keeping the label in labels:deleted', async () => {
    const { s, f } = store()
    await s.listLabels()
    await s.deleteLabel('b', 'Brent')
    expect((await s.listLabels()).labels.map(l => l.id)).toEqual(['a'])
    expect(JSON.parse(f.lists.get('labels:deleted')[0])).toMatchObject({ id: 'b', deletedBy: 'Brent' })
  })

  it('takes PNG and JPEG logos up to 2 MB, into Blob', async () => {
    const { s, put } = store()
    await s.listLabels()
    const out = await s.addLogo({ name: 'Globus logo.png', data: PNG_1x1 }, 'Brent')
    expect(out.logo).toMatchObject({ name: 'Globus logo', w: 1, h: 1, type: 'image/png' })
    expect(put.mock.calls.at(-1)[0]).toMatch(/^labels\/logos\/globus-logo-[0-9a-f]{6}\.png$/)
    expect((await s.listLabels()).logos[out.logo.k]).toBeTruthy()
    expect((await s.addLogo({ name: 'x', data: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'B')).error).toMatch(/PNG or JPEG/)
    const big = `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 10).toString('base64')}`
    expect((await s.addLogo({ name: 'x', data: big }, 'B')).error).toMatch(/2 MB/)
  })

  it('reads a JPEG\'s size', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x40, 0x03, 0, 0, 0, 0, 0, 0])
    expect(imageSize(jpeg)).toEqual({ type: 'image/jpeg', w: 64, h: 32 })
    expect(imageSize(Buffer.from('nope'))).toBeNull()
  })
})

describe('labels seeded before fit-to-box', () => {
  it('get fit on their text once, unless someone has saved them since', async () => {
    const txt = text => ({ id: 't', t: 'txt', x: 1, y: 1, w: 9, h: 3, runs: [{ text, size: 8 }] })
    const { s, f } = store({ seed: { SEED_LOGOS: [], SEED_LABELS: [
      { id: 'a', name: 'A', w: 70.7, h: 23, source: 'vistaprint', items: [txt('x')] },
      { id: 'b', name: 'B', w: 70.7, h: 23, source: 'vistaprint', items: [txt('y')] }
    ] } })
    await s.listLabels()
    f.kv.delete('labels:fit-v1') // as if seeded by the first build
    f.kv.set('labels:b', JSON.stringify({ ...JSON.parse(f.kv.get('labels:b')), version: 2 }))
    const { labels } = await s.listLabels()
    expect(labels.find(l => l.id === 'a').items[0].fit).toBe(true)
    expect(labels.find(l => l.id === 'b').items[0].fit).toBeUndefined()
    expect(f.kv.get('labels:fit-v1')).toBeTruthy()
  })
})

describe('Tidy all labels: keep the old version, put it back', () => {
  it('a tidy save keeps the label as it was; Put back restores it as a new version', async () => {
    const { s, f } = store()
    await s.listLabels()
    const before = await s.getLabel('a')
    const { label: tidied } = await s.saveLabel('a', { ...before, items: [] }, before.version, 'Brent', { tidy: true })
    expect(tidied.tidied).toMatchObject({ by: 'Brent', fromVersion: 1 })
    expect(JSON.parse(f.kv.get('labels:prev:a')).items).toHaveLength(1)
    // An edit after tidying keeps the mark; tidying again keeps the original.
    const { label: edited } = await s.saveLabel('a', { ...tidied, name: 'Beta 2' }, tidied.version, 'Erin', { tidy: true })
    expect(edited.tidied.by).toBe('Brent')
    expect(JSON.parse(f.kv.get('labels:prev:a')).version).toBe(1)
    const { label: back } = await s.restoreLabel('a', 'Brent')
    expect(back).toMatchObject({ name: 'Beta', version: 4 })
    expect(back.items).toHaveLength(1)
    expect(back.tidied).toBeUndefined()
    expect(f.kv.has('labels:prev:a')).toBe(false)
    expect(await s.restoreLabel('a', 'Brent')).toEqual({ nothing: true })
  })
})

describe('labels added after the import', () => {
  const extra = () => ({ id: 'printer-reminder', name: 'Printer sign', w: 199.6, h: 143.5, trim: { w: 199.6, h: 143.5 },
    items: [{ id: 'm', t: 'txt', x: 10, y: 36, w: 179.6, h: 48, rot: 0, ha: 'center', runs: [{ text: 'PLACE PAPER', font: 'Mulish', size: 38, color: '#042746', bold: true }] }] })

  it('is added once, as sanitiseLabel leaves it, by Claude for Brent', async () => {
    const { s, f } = store({ extras: [extra] })
    await s.listLabels()
    await s.listLabels()
    const { labels } = await s.listLabels()
    const added = labels.filter(l => l.id === 'printer-reminder')
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ version: 1, createdBy: 'Claude for Brent', trim: { w: 199.6, h: 143.5 } })
    const { sanitiseLabel } = await import('../src/labels/model.js')
    const { id: _i, version: _v, createdAt: _c, createdBy: _cb, updatedAt: _u, updatedBy: _ub, ...body } = added[0]
    expect(body).toEqual(sanitiseLabel(extra()))
    expect(f.kv.get('labels:extra:printer-reminder')).toBeTruthy()
  })

  it('never writes over a label of that id someone has since edited, nor brings back a deleted one', async () => {
    const { s, f } = store({ extras: [] })
    await s.listLabels()
    f.kv.set('labels:printer-reminder', JSON.stringify({ id: 'printer-reminder', name: 'Edited', version: 3, items: [] }))
    const later = labelStore({ redis: f.redis, setBody: f.setBody, put: vi.fn(), seed, seedLogos, extras: [extra] })
    await later.listLabels()
    expect(JSON.parse(f.kv.get('labels:printer-reminder'))).toMatchObject({ name: 'Edited', version: 3 })
    f.kv.delete('labels:printer-reminder')
    await later.listLabels()
    expect(f.kv.get('labels:printer-reminder')).toBeUndefined()
  })

  it('the 2.8 mm K-wire label brings its wire picture into the library, once', async () => {
    const { kwire28Label } = await import('./_labelExtras.js')
    const extraLogos = { EXTRA_LOGO_DATA: { 'kwire-28': 'data:image/png;base64,iVBORw0KGgo=' } }
    const { s, f, put } = store({ extras: [kwire28Label], extraLogos })
    await s.listLabels()
    const { labels, logos } = await s.listLabels()
    const kw = labels.find(l => l.id === 'kwire-28-mactm28500')
    expect(kw).toMatchObject({ w: 99.1, h: 33.9, trim: { w: 99.1, h: 33.9 } })
    expect(kw.items.map(i => i.id)).toEqual(['name', 'ref', 'size', 'gmdn', 'artg', 'wire']) // the test library has no TechnoMed logo
    expect(logos['kwire-28']).toMatchObject({ k: 'kwire-28', w: 1373, h: 66 })
    expect(put.mock.calls.filter(c => String(c[0]).includes('kwire-28'))).toHaveLength(1)
    expect(f.kv.get('labels:extra:kwire-28-mactm28500')).toBeTruthy()
  })

  it('the K-wire label fits inside its J8162 label', async () => {
    const { kwire28Label } = await import('./_labelExtras.js')
    const { sanitiseLabel } = await import('../src/labels/model.js')
    const { suggestedStock } = await import('../src/labels/sheetStocks.js')
    const clean = sanitiseLabel(kwire28Label(), { logoKeys: new Set(['technomed', 'kwire-28']) })
    expect(clean.items).toHaveLength(7)
    for (const it of clean.items) {
      expect(it.x).toBeGreaterThanOrEqual(1.5); expect(it.y).toBeGreaterThanOrEqual(1.5)
      expect(it.x + it.w).toBeLessThanOrEqual(99.1 - 1.5); expect(it.y + it.h).toBeLessThanOrEqual(33.9 - 1.5)
    }
    expect(suggestedStock(clean)).toBe('J8162')
  })

  it('the CIRQ drill label is the K-wire layout with its own Ref, ARTG, GMDN and drawing', async () => {
    const { cirqDrillLabel, EXTRA_LABELS } = await import('./_labelExtras.js')
    const { EXTRA_LOGO_DATA } = await import('./_labelExtraLogos.js')
    const { sanitiseLabel } = await import('../src/labels/model.js')
    const { suggestedStock } = await import('../src/labels/sheetStocks.js')
    expect(EXTRA_LABELS).toContain(cirqDrillLabel)
    const clean = sanitiseLabel(cirqDrillLabel(), { logoKeys: new Set(['technomed', 'cirq-drill']) })
    const text = clean.items.filter(i => i.t === 'txt').map(i => i.runs.map(r => r.text).join('')).join(' | ')
    expect(text).toBe('CIRQ DRILL | Ref: TM32035-CQ | 3.2mm x 35mm | Fixed length | GMDN: 32390 | ARTG: 185996')
    expect(clean.items.find(i => i.id === 'drill')).toMatchObject({ k: 'cirq-drill' })
    for (const it of clean.items) {
      expect(it.x).toBeGreaterThanOrEqual(1.5); expect(it.y).toBeGreaterThanOrEqual(1.5)
      expect(it.x + it.w).toBeLessThanOrEqual(99.1 - 1.5); expect(it.y + it.h).toBeLessThanOrEqual(33.9 - 1.5)
    }
    expect(suggestedStock(clean)).toBe('J8162')
    expect(EXTRA_LOGO_DATA['cirq-drill']).toMatch(/^data:image\/png;base64,iVBORw0KGgo/)
  })

  it('the printer sign itself passes sanitiseLabel whole', async () => {
    const { printerReminderLabel } = await import('./_labelExtras.js')
    const { sanitiseLabel } = await import('../src/labels/model.js')
    const sign = printerReminderLabel()
    const clean = sanitiseLabel(sign, { logoKeys: new Set(['technomed']) })
    expect(clean.items).toHaveLength(sign.items.length)
    expect(clean).toMatchObject({ w: 199.6, h: 143.5, trim: { w: 199.6, h: 143.5 } })
    for (const it of clean.items.filter(i => !i.rot)) {
      expect(it.x).toBeGreaterThanOrEqual(1.5); expect(it.y).toBeGreaterThanOrEqual(1.5)
      expect(it.x + it.w).toBeLessThanOrEqual(199.6 - 1.5); expect(it.y + it.h).toBeLessThanOrEqual(143.5 - 1.5)
    }
  })
})
