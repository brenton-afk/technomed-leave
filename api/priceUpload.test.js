import { describe, it, expect, vi, beforeEach } from 'vitest'

// Uploading a distributor's own price file (Brent, 13 Dec 2026). Invented products and prices only.

const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, ...args) => {
    if (cmd === 'mget') return args.map(k => store.get(k) ?? null)
    if (cmd === 'del') { store.delete(args[0]); return 1 }
    if (cmd === 'set') { if (store.has(args[0])) return null; store.set(args[0], args[1]); return 'OK' }
    return null
  }),
  redisSetBody: vi.fn(async (k, v) => { store.set(k, v) })
}))
vi.mock('./_dropbox.js', () => ({ dropboxConfigured: () => true, listFolder: vi.fn(), downloadFile: vi.fn() }))
vi.mock('./_dropboxInbox.js', () => ({ deliverInbox: vi.fn(async () => []) }))

const { savePriceBook, loadPriceBook, uploadPriceList, undoPriceUpload, searchPriceBook, allLists } = await import('./_priceStore.js')

const workbookLists = () => ({
  lists: {
    signus: [{ code: 'AB-1', description: 'Test tulip', price: 100, setting: 'All hospitals' }, { code: 'AB-2', description: 'Test rod', price: 200 }],
    e4: [{ code: 'E-1', description: 'Test pin', price: 0 }]
  },
  notes: {}
})

beforeEach(async () => {
  store.clear()
  await savePriceBook({ file: 'book.xlsx', modified: '1' }, workbookLists())
})

describe('uploading a distributor\'s price file', () => {
  it('checks first and saves nothing', async () => {
    const out = await uploadPriceList({ list: 'signus', lines: [{ code: 'AB-1', price: 110 }, { code: 'AB-3', description: 'Test cap', price: 5 }], preview: true })
    expect(out).toMatchObject({ status: 200, added: 1, changed: 1, unchanged: 0, before: 2, after: 3, version: 0 })
    expect(out.changes[0].diffs.price).toEqual({ from: 100, to: 110 })
    expect((await loadPriceBook({ fresh: true })).lists.signus.map(r => r.price)).toEqual([100, 200])
  })

  it('saves against the version checked, and the list is the portal\'s from then on', async () => {
    const lines = [{ code: 'AB-1', price: 110 }]
    const stale = await uploadPriceList({ list: 'signus', lines, preview: false, version: 3, by: 'Brent' })
    expect(stale.status).toBe(409)
    const out = await uploadPriceList({ list: 'signus', lines, file: 'signus 2027.xlsx', preview: false, version: 0, by: 'Brent' })
    expect(out).toMatchObject({ status: 200, saved: true, version: 1 })
    const book = await loadPriceBook({ fresh: true })
    expect(book.lists.signus.map(r => r.price)).toEqual([110, 200])
    expect(book.meta.portalLists.signus).toMatchObject({ file: 'signus 2027.xlsx', by: 'Brent' })
    expect(book.meta.uploads[0]).toMatchObject({ list: 'signus', changed: 1 })

    // Reading the workbook again leaves that list alone, and still reads the rest.
    const again = workbookLists()
    again.lists.e4[0].price = 7
    await savePriceBook({ file: 'book.xlsx', modified: '2' }, again)
    const after = await loadPriceBook({ fresh: true })
    expect(after.lists.signus.map(r => r.price)).toEqual([110, 200])
    expect(after.lists.e4[0].price).toBe(7)
    expect(after.meta.portalLists.signus).toBeTruthy()
  })

  it('undo puts the list back and hands it back to the workbook', async () => {
    await uploadPriceList({ list: 'signus', lines: [{ code: 'AB-1', price: 999 }], preview: false, version: 0 })
    const out = await undoPriceUpload({ list: 'signus' })
    expect(out.status).toBe(200)
    const book = await loadPriceBook({ fresh: true })
    expect(book.lists.signus.map(r => r.price)).toEqual([100, 200])
    expect(book.meta.portalLists.signus).toBeUndefined()
    expect((await undoPriceUpload({ list: 'signus' })).status).toBe(404)
  })

  it('a new distributor\'s file starts its own list, found by search', async () => {
    const out = await uploadPriceList({ newList: { label: 'Acme Spine' }, lines: [{ code: 'AC-1', description: 'Acme screw', price: 50 }], preview: false, version: 0 })
    expect(out).toMatchObject({ status: 200, list: 'acme-spine', isNew: true, added: 1 })
    const book = await loadPriceBook({ fresh: true })
    expect(allLists(book.meta).map(l => l.key)).toContain('acme-spine')
    expect(book.lists['acme-spine'][0].price).toBe(50)
    expect(searchPriceBook(book, 'acme')[0]).toMatchObject({ list: 'acme-spine', distributor: 'Acme Spine' })
    expect((await uploadPriceList({ newList: { label: 'acme spine' }, lines: [{ code: 'AC-2' }] })).status).toBe(409)
    await undoPriceUpload({ list: 'acme-spine' })
    expect(allLists((await loadPriceBook({ fresh: true })).meta).map(l => l.key)).not.toContain('acme-spine')
  })

  it('refuses a file with no codes, and a second save while one is running', async () => {
    expect((await uploadPriceList({ list: 'signus', lines: [{ description: 'x' }] })).status).toBe(400)
    store.set('prices:lock', 'x')
    expect((await uploadPriceList({ list: 'signus', lines: [{ code: 'AB-1', price: 1 }], preview: false, version: 0 })).status).toBe(409)
  })
})
