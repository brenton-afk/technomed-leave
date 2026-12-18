import { describe, it, expect } from 'vitest'
import {
  normaliseResupply, compareResupply, lineStatus, receivedQty, lineFlags, awaitingFrom, linesToReport
} from './_resupply.js'
import { resupplyNoticeDraft, noticeRecipients, tracked, ADMIN_CC, RESUPPLY_TRACK_FROM } from './_resupplyNotice.js'
import { DISTRIBUTORS } from './_distributors.js'
import { stampLines } from './_usagePdf.js'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = dirname(fileURLToPath(import.meta.url))

// Brent, 18 Dec 2026: "not received", "wrong item", back orders on the
// resupply, the email to the supplier, and the case tracker. Invented cases.
const usage = {
  id: 'u1', patientSurname: 'Testa', surgeonSurname: 'Ibbett', hospital: 'RHH', date: '2027-01-12',
  items: [
    { id: 'i1', distributorKey: 'e4', productName: 'Reform polyaxial screw', referenceCode: 'RF-4535', quantity: 4 },
    { id: 'i2', distributorKey: 'e4', productName: 'Reform rod', referenceCode: 'RF-ROD-120', quantity: 2 },
    { id: 'i3', distributorKey: 'e4', productName: 'BMD cage', referenceCode: 'BMD-1010', quantity: 1 }
  ]
}

describe('reading what came', () => {
  it('reads "not received" and "wrong item" written beside a line', () => {
    const r = normaliseResupply({ supplier: 'E4 Surgical', lines: [
      { referenceCode: 'RF-4535', quantity: 4, notReceived: true },
      { referenceCode: 'RF-ROD-130', quantity: 2, wrongItem: 'yes' },
      { referenceCode: 'BMD-1010', quantity: 1 }
    ] })
    expect(r.lines.map(lineStatus)).toEqual(['notReceived', 'wrong', 'received'])
  })
  it("the rep's tap is final, over what was read", () => {
    expect(lineStatus({ quantity: 2, notReceived: true, status: 'received' })).toBe('received')
    expect(lineStatus({ quantity: 2, status: 'backorder' })).toBe('backorder')
    expect(lineFlags({ status: 'nonsense', wrongFor: 'RF-ROD-120' })).toEqual({ wrongFor: 'RF-ROD-120' })
  })
  it('counts only what arrived', () => {
    expect(receivedQty({ quantity: 3 })).toBe(3)
    expect(receivedQty({ quantity: 3, status: 'notReceived' })).toBe(0)
    expect(receivedQty({ quantity: 3, status: 'wrong' })).toBe(0)
    expect(receivedQty({ quantity: 3, backordered: 1 })).toBe(3) // supplied 3, one more to follow
    expect(receivedQty({ quantity: 3, status: 'backorder' })).toBe(0)
  })
})

describe('what is still awaited', () => {
  const lines = [
    { referenceCode: 'RF-4535', quantity: 4, status: 'notReceived' },
    { referenceCode: 'RF-ROD-130', quantity: 2, status: 'wrong', wrongFor: 'RF-ROD-120', description: 'Reform rod 130' }
  ]
  it('says why each item is still owed', () => {
    const cmp = compareResupply(usage, 'e4', lines)
    const a = awaitingFrom(cmp)
    expect(a.find(x => x.referenceCode === 'RF-4535')).toMatchObject({ qty: 4, why: 'not-received' })
    expect(a.find(x => x.referenceCode === 'RF-ROD-120')).toMatchObject({ qty: 2, why: 'wrong', came: { referenceCode: 'RF-ROD-130' } })
    expect(a.find(x => x.referenceCode === 'BMD-1010')).toMatchObject({ qty: 1, why: 'not-sent' })
  })
  it('a back order is said as such, and nothing is awaited once everything came', () => {
    const cmp = compareResupply(usage, 'e4', [{ referenceCode: 'BMD-1010', quantity: 1, backordered: 1 }])
    expect(awaitingFrom(cmp).find(x => x.referenceCode === 'BMD-1010').why).toBe('backorder')
    const all = compareResupply(usage, 'e4', [
      { referenceCode: 'RF-4535', quantity: 4 }, { referenceCode: 'RF-ROD-120', quantity: 2 }, { referenceCode: 'BMD-1010', quantity: 1 }])
    expect(awaitingFrom(all)).toEqual([])
  })
  it('lists the lines to tell the supplier about', () => {
    expect(linesToReport([...lines, { quantity: 1 }])).toHaveLength(2)
  })
})

describe('the email to the supplier', () => {
  const entry = { distributorKey: 'e4', documentNumber: 'DN-1', lines: [
    { referenceCode: 'RF-4535', description: 'Reform polyaxial screw', quantity: 4, status: 'notReceived' },
    { referenceCode: 'RF-ROD-130', description: 'Reform rod 130', quantity: 2, status: 'wrong', wrongFor: 'RF-ROD-120', wrongForName: 'Reform rod 120' },
    { referenceCode: 'BMD-1010', quantity: 1 }
  ] }
  it("goes to the supplier's usage contacts, admin always copied", () => {
    const d = resupplyNoticeDraft({ record: usage, entry })
    expect(d.to).toEqual(DISTRIBUTORS.e4.to)
    expect(d.cc).toEqual([ADMIN_CC])
    expect(noticeRecipients('device_boost').to).toEqual(DISTRIBUTORS.device.to)
  })
  it('names the case and each missing line, and asks for the wrong one to be collected', () => {
    const d = resupplyNoticeDraft({ record: usage, entry })
    expect(d.subject).toContain('Testa 12 January 2027 Ibbett RHH')
    expect(d.text).toContain('Patient: Testa')
    expect(d.text).toContain('Surgeon: Ibbett')
    expect(d.text).toContain('Marked as sent on your paperwork but not received:')
    expect(d.text).toContain('RF-4535 — Reform polyaxial screw × 4')
    expect(d.text).toContain('but the item used was RF-ROD-120 — Reform rod 120')
    expect(d.text).toContain('arrange collection of the incorrect implant and send the correct one')
    expect(d.text).not.toContain('BMD-1010')
    expect(d).toMatchObject({ missing: 1, wrong: 1 })
  })
  it('there is no email when everything came', () => {
    expect(resupplyNoticeDraft({ record: usage, entry: { distributorKey: 'e4', lines: [{ quantity: 1 }] } })).toBeNull()
  })
  it('starts with 2027 cases', () => {
    expect(RESUPPLY_TRACK_FROM).toBe('2027-01-01')
    expect(tracked('2027-01-01')).toBe(true)
    expect(tracked('2026-12-31')).toBe(false)
    expect(tracked('')).toBe(false)
  })
})

describe('the stamp', () => {
  const at = new Date('2027-01-15T01:00:00Z')
  it('says received and checked, with what did not come', () => {
    expect(stampLines({ at, name: 'Toni Hall', checked: true, notReceived: 2, wrong: 1 }))
      .toEqual(['RECEIVED & CHECKED 15 Jan 2027', 'BY TH', '2 ITEMS NOT RECEIVED', '1 WRONG ITEM'])
    expect(stampLines({ at, name: 'Toni Hall', checked: true })).toEqual(['RECEIVED & CHECKED 15 Jan 2027', 'BY TH'])
  })
})

describe('the send', () => {
  const src = readFileSync(join(HERE, 'usage', 'agent.js'), 'utf8')
  it('recipients come from the server, once, and a test goes to the rep alone', () => {
    const fn = src.slice(src.indexOf('async function handleResupplyNotify'), src.indexOf('async function saveResupplyOnly'))
    expect(fn).toContain('noticeRecipients(entry.distributorKey)')
    expect(fn).toContain("`resupply:notified:${entry.id}`, '1', 'NX'")
    expect(fn).toContain('to: [session.email], cc: []')
    expect(fn).not.toMatch(/req\.body[^\n]*\bto\b/)
  })
  it('a resupply save tells the case tracker at once', () => {
    expect(src).toContain("rawRedis('incr', 'ledger:scans:v')")
    const ledger = readFileSync(join(HERE, '_ledger.js'), 'utf8')
    expect(ledger).toContain("SCANS_VERSION = 'ledger:scans:v'")
  })
})
