// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { snapshotAsRead, portalCorrections, unsignedForms, unsignedMessage, mustSign, dtbvFormMissing } from './usageCorrections.js'
import { buildScanPdf } from '../api/_usagePdf.js'

// Invented case. Aimee, 7 Dec 2026: "any changes made in the 'resolve' area of
// usages should be updated on the saved dropbox form as well for billing".
const read = snapshotAsRead({
  patientSurname: 'Sample', surgeonSurname: 'Fowler', date: '2026-12-07', hospital: 'RHH', procedure: 'C5/6 ACDF',
  items: [
    { id: 'a', productName: 'Dakota screw', referenceCode: 'S-414', size: '4.0 x 14mm', lotNumber: 'L1', quantity: 4 },
    { id: 'b', productName: 'Dakota interbody', referenceCode: 'C-16', size: '16 x 14mm', lotNumber: 'L2', quantity: 1 },
    { id: 'c', productName: 'Dakota plate', referenceCode: 'P-20', size: '20mm', lotNumber: '', quantity: 1, quantityMissing: true },
    { id: 'd', productName: 'Rod', referenceCode: 'AB0855-00150', codeAsRead: 'AB0805-00-150', size: '150mm', lotNumber: 'L3', quantity: 1 }
  ]
})

describe('corrections made in the portal', () => {
  it('lists nothing when nothing was changed', () => {
    expect(portalCorrections(read)).toEqual(['Rod 150mm (AB0855-00150): code "AB0805-00-150" on the form, put right from the price list'])
  })
  it('lists each change, a left-out line, a quantity entered and a header change', () => {
    const now = {
      ...read,
      surgeonSurname: 'Ibbett',
      items: read.items.map(it => it.id === 'a' ? { ...it, lotNumber: 'L9' }
        : it.id === 'b' ? { ...it, excluded: true }
        : it.id === 'c' ? { ...it, quantity: 2, quantityEntered: true, quantityMissing: false }
        : it)
    }
    const lines = portalCorrections(now)
    expect(lines).toContain('Surgeon: "Fowler" on the form, filed as "Ibbett"')
    expect(lines).toContain('Dakota screw 4.0 x 14mm (S-414): lot changed from "L1" to "L9"')
    expect(lines).toContain('Dakota interbody 16 x 14mm (C-16): left out — not billed')
    expect(lines).toContain('Dakota plate 20mm (P-20): quantity 2 entered in the portal — blank on the form')
    expect(lines.some(l => /plate.*quantity changed/.test(l))).toBe(false)
  })
  it('a line added in the portal says so', () => {
    const lines = portalCorrections({ ...read, items: [...read.items, { id: 'e', productName: 'Cross link', quantity: 1 }] })
    expect(lines).toContain('Cross link: added in the portal — not on the form as read')
  })
  it('the filed form gets a last page, and none when nothing changed', async () => {
    const page = { mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }
    const plain = await PDFDocument.load(await buildScanPdf([page]))
    const fixed = await PDFDocument.load(await buildScanPdf([page], { corrections: { lines: ['Rod: quantity 2 entered in the portal — blank on the form'], by: 'Test Rep' } }))
    expect(plain.getPageCount()).toBe(1)
    expect(fixed.getPageCount()).toBe(2)
    const many = await PDFDocument.load(await buildScanPdf([page], { corrections: { lines: Array.from({ length: 80 }, (_, i) => `Line ${i} ×2 ‘quoted’`) } }))
    expect(many.getPageCount()).toBeGreaterThan(2)
  })
})

// Brent, 7 Dec 2026: "Don't let the usage be sent if the Boost allograft form,
// or the DTBV allograft form is not signed".
describe('the allograft form must be signed', () => {
  it('finds an unsigned page from a page-by-page read', () => {
    const readings = [{ pageType: 'usage' }, { pageType: 'boost_tracking', formSigned: false }, { pageType: 'dtbv_allograft', formSigned: true }]
    expect(unsignedForms({ readings: [{ pageType: 'usage' }, { pageType: 'dtbv_allograft', formSigned: false }], dtbvPages: [1] })).toEqual([{ form: 'dtbv', page: 2 }])
  })
  // Brent, 8 Dec 2026: "The form doesn't need to be signed" (the Boost form).
  it('an unsigned Boost tracking form does not stop it', () => {
    const readings = [{ pageType: 'usage' }, { pageType: 'boost_tracking', formSigned: false }, { pageType: 'dtbv_allograft', formSigned: true }]
    expect(unsignedForms({ readings, boostPages: [1], dtbvPages: [2] })).toEqual([])
    expect(mustSign([{ form: 'boost', page: 3 }])).toEqual([])
    expect(mustSign([{ form: 'boost', page: 3 }, { form: 'dtbv', page: 4 }])).toEqual([])
  })
  it('and from a whole read', () => {
    expect(unsignedForms({ whole: { dtbvFormSigned: 'false' }, dtbvPages: [1] })).toEqual([{ form: 'dtbv', page: 2 }])
  })
  it('a signed form, or no answer, does not stop it', () => {
    expect(unsignedForms({ readings: [{ formSigned: true }, {}], boostPages: [0, 1] })).toEqual([])
  })
  it('says what to do', () => {
    expect(unsignedMessage([{ form: 'dtbv', page: 3 }])).toMatch(/DTBV allograft form is not signed \(page 3\)\. Get it signed, then scan it again/)
  })
  it('the server refuses the save and the review stops on it', () => {
    const agent = readFileSync(new URL('../api/usage/agent.js', import.meta.url), 'utf8')
    expect(agent).toMatch(/"formSigned"/)
    expect(agent).toMatch(/status\(400\)\.json\(\{ error: unsignedMessage\(unsignedNow\), unsignedForm: true \}\)/)
    const screen = readFileSync(new URL('./pages/UsageScan.jsx', import.meta.url), 'utf8')
    expect(screen).toMatch(/data-form-unsigned role="alert"/)
    expect(screen).toMatch(/\|\| noQuantity\.length > 0 \|\| unsignedForms\.length > 0/)
  })
})

describe('a Boost graft needs its tracking form scanned (Brent, 8 Dec 2026)', () => {
  const boost = { distributorKey: 'device_boost', productName: 'Boost UltraFibres' }
  it('stops a usage with Boost and no tracking form', async () => {
    const { boostFormMissing } = await import('./usageCorrections.js')
    expect(boostFormMissing({ items: [boost], boostPages: [] })).toBe(true)
  })
  it('lets it go with the form scanned, signed or not, or already sent', async () => {
    const { boostFormMissing } = await import('./usageCorrections.js')
    expect(boostFormMissing({ items: [boost], boostPages: [2] })).toBe(false)
    expect(boostFormMissing({ items: [boost], emailsSent: { boost_tracking: { ok: true } } })).toBe(false)
  })
  it('asks nothing of a usage without Boost, or with Boost left out', async () => {
    const { boostFormMissing } = await import('./usageCorrections.js')
    expect(boostFormMissing({ items: [{ distributorKey: 'signus' }] })).toBe(false)
    expect(boostFormMissing({ items: [{ ...boost, excluded: true }] })).toBe(false)
  })
})

describe('dtbvFormMissing (Brent, 9 Dec 2026)', () => {
  const item = { distributorKey: 'dtbv', description: 'CBM 5cc' }
  it('stops a DTBV usage with no allograft form in the scan', () => {
    expect(dtbvFormMissing({ items: [item] })).toBe(true)
    expect(dtbvFormMissing({ items: [item], dtbvPages: [2] })).toBe(false)
  })
  it('lets through a form already sent, an excluded line, or no DTBV at all', () => {
    expect(dtbvFormMissing({ items: [item], emailsSent: { dtbv: { ok: true } } })).toBe(false)
    expect(dtbvFormMissing({ items: [{ ...item, excluded: true }] })).toBe(false)
    expect(dtbvFormMissing({ items: [{ distributorKey: 'signus' }] })).toBe(false)
  })
})
