// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { markAmended, amendedStampLines } from './_usagePdf.js'

// Brent, 15 Dec 2026: "it needs an amended mark on the scanned form in Dropbox".
async function onePage() {
  const pdf = await PDFDocument.create()
  pdf.addPage([595, 842])
  return Buffer.from(await pdf.save())
}

describe('the amended mark on a filed usage scan', () => {
  it('says AMENDED, the day and who', () => {
    const lines = amendedStampLines({ at: new Date('2026-12-15T01:00:00Z'), name: 'Aimee Example', n: 1 })
    expect(lines).toEqual(['AMENDED 15 Dec 2026', 'BY AE - SEE END OF FORM'])
    expect(amendedStampLines({ at: new Date('2026-12-15T01:00:00Z'), n: 2 })[0]).toBe('AMENDED (2) 15 Dec 2026')
  })
  it('keeps the form and adds a page listing the changes', async () => {
    const out = await markAmended(await onePage(), { lines: ['Signus: Added: 1 x cross link'], by: 'Aimee Example', n: 1 })
    const pdf = await PDFDocument.load(out)
    expect(pdf.getPageCount()).toBe(2)
    const again = await markAmended(out, { lines: [], by: 'Mat Example', n: 2 })
    expect((await PDFDocument.load(again)).getPageCount()).toBe(3)
  })
})
