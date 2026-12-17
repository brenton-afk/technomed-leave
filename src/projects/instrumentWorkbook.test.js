import { describe, it, expect } from 'vitest'
import ExcelJS from 'exceljs'
import { buildInstrumentWorkbook, orderedRows, excelDay, STATUS_COLOURS } from './instrumentWorkbook.js'

// The register download, colour coded (Brent, 17 Dec 2026: "This is a super basic excel spreadsheet. Do better").
const columns = [
  { key: 'scoping', label: 'To scope' }, { key: 'maker', label: 'Waiting on maker' }, { key: 'done', label: 'Done', done: true }
]
const project = { id: 'p', name: 'Instruments', columns }
const row = (id, column, extra = {}) => ({
  id, column, project, status: columns.find(c => c.key === column).label, done: column === 'done',
  task: { id, task: `Job ${id}`, assignee: 'Ben Cassidy', priority: 'normal', notes: 'History: invented.', ...extra.task },
  instrument: { maker: 'MAC Surgical', nextAction: 'Chase it', ...extra.instrument }
})

describe('the instrument register workbook', () => {
  const rows = [
    row('a', 'done'),
    row('b', 'maker', { task: { priority: 'urgent', due_date: '2026-12-01' } }),
    row('c', 'scoping', { instrument: { maker: 'E4 Surgical' } })
  ]
  const wb = buildInstrumentWorkbook(ExcelJS, rows, { today: '2026-12-17' })

  it('has the register, a summary and the notes on their own tab', () => {
    expect(wb.worksheets.map(w => w.name)).toEqual(['Register', 'Summary', 'Notes and history'])
  })

  it('groups by pipeline step under a band in that step colour', () => {
    expect(orderedRows(rows).map(r => r.id)).toEqual(['c', 'b', 'a'])
    const ws = wb.getWorksheet('Register')
    const band = ws.getRow(6).getCell(1)
    expect(band.value).toMatch(/TO SCOPE/)
    expect(band.fill.fgColor.argb).toBe(STATUS_COLOURS.scoping[0])
  })

  it('flags urgent and overdue work and real dates', () => {
    const ws = wb.getWorksheet('Register')
    let found
    ws.eachRow(r => { if (r.getCell(2).value === 'Job b') found = r })
    expect(found.getCell(6).value).toBe('Urgent')
    expect(found.getCell(15).value).toEqual(excelDay('2026-12-01'))
    expect(found.getCell(15).font.color.argb).toBe('FFB91C1C')
    expect(String(ws.getCell(2, 1).value)).toMatch(/1 overdue/)
  })

  it('keeps the notes off the register and on the history tab', () => {
    const reg = JSON.stringify(wb.getWorksheet('Register').getSheetValues())
    expect(reg).not.toMatch(/History: invented/)
    expect(JSON.stringify(wb.getWorksheet('Notes and history').getSheetValues())).toMatch(/History: invented/)
  })
})
