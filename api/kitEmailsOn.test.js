import { describe, it, expect, vi } from 'vitest'

// Brent, 30 Nov 2026: "Turn on the kit movement emails but still allow us to
// check and edit them before they send."
const store = new Map()
vi.mock('./_redis.js', () => ({
  redis: vi.fn(async (cmd, ...args) => {
    if (cmd === 'get') return store.get(args[0]) ?? null
    if (cmd === 'mget') return args.map(k => store.get(k) ?? null)
    if (cmd === 'set') { store.set(args[0], args[1]); return 'OK' }
    return 1
  }),
  redisSetBody: vi.fn(async (k, v) => { store.set(k, v) })
}))
vi.mock('./_bookingNotices.js', () => ({ getNoticeSettings: async () => ({ contacts: [] }) }))
vi.mock('./_dropbox.js', () => ({ uploadFile: vi.fn(async () => {}) }))

const { listKits, getKitSettings, saveKitSettings, KIT_CORRECTIONS } = await import('./_kits.js')

describe('kit movement emails turned on, once', () => {
  it('switches hospital emails on the first time the kit room is read', async () => {
    store.set('kits:defs', JSON.stringify([]))
    store.set('kits:settings', JSON.stringify({ emailsOn: false }))
    store.set('kits:applied', JSON.stringify(KIT_CORRECTIONS.map(c => c.id).filter(id => id !== 'kit-emails-on-2026-11-30')))
    await listKits()
    expect((await getKitSettings()).emailsOn).toBe(true)
  })
  it('never again: the switch in ⚙ can still turn them off', async () => {
    await saveKitSettings({ emailsOn: false }, 'Brent')
    await listKits()
    expect((await getKitSettings()).emailsOn).toBe(false)
  })
})
