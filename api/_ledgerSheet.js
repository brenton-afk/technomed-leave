// ─── Case tracker: the workbook in and out (Brent, 10 Dec 2026) ─────────────
// Reading Toni's booking spreadsheet into plain rows for the pure importer
// (src/ledger/model.js parseBookingRows), and writing the tracker back out in
// the same column layout. Nothing here logs a cell: it holds patient surnames.

import ExcelJS from 'exceljs'
import { exportTable } from '../src/ledger/model.js'

/** A cell as a plain value: Date, number or text (formulas by their result). */
export function plainCell(value) {
  if (value == null) return null
  if (value instanceof Date) return value
  if (typeof value !== 'object') return value
  if (Array.isArray(value.richText)) return value.richText.map(r => r.text).join('')
  if ('result' in value) return plainCell(value.result)
  if ('formula' in value || 'sharedFormula' in value) return null
  if (value.text != null) return plainCell(value.text)
  if (value.error) return null
  return null
}

/** A worksheet → { header, rows } with row 1 as the header. */
export function rowsOfSheet(ws) {
  const width = ws.columnCount
  const read = r => Array.from({ length: width }, (_, i) => plainCell(ws.getRow(r).getCell(i + 1).value))
  const header = read(1)
  const rows = []
  for (let r = 2; r <= ws.rowCount; r++) rows.push(read(r))
  return { header, rows }
}

/** The workbook's Bookings sheet (or its first sheet). */
export async function readBookingsWorkbook(buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const ws = wb.getWorksheet('Bookings') || wb.worksheets[0]
  if (!ws) throw new Error('That workbook has no sheets')
  return rowsOfSheet(ws)
}

/** The tracker as a workbook: one Bookings sheet, the sheet's own columns. */
export async function trackerWorkbook(rows, { isAdmin }) {
  const { header, body } = exportTable(rows, { isAdmin })
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Bookings', { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.addRow(header)
  ws.getRow(1).font = { bold: true }
  ws.getRow(1).alignment = { wrapText: true, vertical: 'top' }
  for (const line of body) {
    const [date, ...rest] = line
    ws.addRow([/^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : date, ...rest])
  }
  ws.getColumn(1).numFmt = 'dd/mm/yyyy'
  header.forEach((h, i) => { ws.getColumn(i + 1).width = i === 0 ? 12 : Math.min(28, Math.max(10, String(h).length * 0.6)) })
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
