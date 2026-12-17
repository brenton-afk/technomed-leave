// The Instrument Projects Register as a spreadsheet worth opening (Brent,
// 17 Dec 2026: "tidy it up so it's colour coded and looking great. This is a
// super basic excel spreadsheet"). Built from the sheet's rows (`sheetRows`)
// with whatever ExcelJS the caller has — the phone's on the Download button,
// node's in a script — so both give the same file. The long notes and history have
// their own tab, so the register's rows stay a readable height.
//
// Register: a navy title band, a summary line, then the projects grouped by
// where they are in the pipeline, each group under a band in its status
// colour; the status and priority cells filled, MAC Surgical's maker in teal,
// an overdue due date in red, finished work greyed. Summary: counts by status,
// lead and maker, and what is overdue. No prices are ever on a task.

import { othersOn } from './model.js'
import { isMac, isOverdue } from './instrumentSheet.js'

const NAVY = 'FF042746'
const TEAL = 'FF189A85'
const INK = 'FF1F2937'
const MUTED = 'FF6B7280'
const LINE = 'FFD9DEE5'
const ZEBRA = 'FFF7F9FB'

/** Each pipeline step's colour: [band / pill fill, text on it]. */
export const STATUS_COLOURS = {
  scoping: ['FFE3E8EF', 'FF334155'],
  design: ['FFE4DDF7', 'FF4C1D95'],
  maker: ['FFFDE7C8', 'FF92400E'],
  customer: ['FFD6E9FB', 'FF1E3A8A'],
  production: ['FFD3F2EA', 'FF065F46'],
  confirm: ['FFFBE0E6', 'FF9F1239'],
  done: ['FFE5E7EB', 'FF4B5563']
}
const PRIORITY_COLOURS = {
  urgent: ['FFFDE2E2', 'FFB91C1C'],
  normal: ['FFEEF2F6', 'FF334155'],
  low: ['FFF8FAFC', 'FF94A3B8']
}

const COLUMNS = [
  { key: 'n', header: '#', width: 5 },
  { key: 'item', header: 'Project / item', width: 44 },
  { key: 'customer', header: 'Customer', width: 26 },
  { key: 'maker', header: 'Maker / supplier', width: 22 },
  { key: 'status', header: 'Status', width: 20 },
  { key: 'priority', header: 'Priority', width: 10 },
  { key: 'lead', header: 'Lead', width: 16 },
  { key: 'also', header: 'Also on it', width: 18 },
  { key: 'next', header: 'Next action', width: 52 },
  { key: 'theirQuote', header: 'Their quote #', width: 15 },
  { key: 'ourQuote', header: 'Our quote #', width: 15 },
  { key: 'ourPo', header: 'Our PO #', width: 12 },
  { key: 'artg', header: 'ARTG / TGA', width: 26 },
  { key: 'leadTime', header: 'Lead time', width: 18 },
  { key: 'due', header: 'Due', width: 12 },
  { key: 'updated', header: 'Last update', width: 13 }
]
const FONT = 'Calibri'

const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const hair = { style: 'thin', color: { argb: LINE } }
const box = { top: hair, left: hair, bottom: hair, right: hair }

/** A 'YYYY-MM-DD' day as a date Excel shows as a date (noon UTC, so no zone moves it). */
export function excelDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null
}

const plainDay = s => {
  const d = excelDay(s)
  return d ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
}

const firstName = name => String(name || '').split(/\s+/)[0]

/** The rows in pipeline order (the board's columns), urgent first, then by name. */
export function orderedRows(rows) {
  const order = new Map()
  for (const r of rows) for (const [i, c] of (r.project?.columns || []).entries()) if (!order.has(c.key)) order.set(c.key, i)
  const rank = { urgent: 0, normal: 1, low: 2 }
  return [...rows].sort((a, b) =>
    (order.get(a.column) ?? 99) - (order.get(b.column) ?? 99) ||
    (rank[a.task.priority] ?? 1) - (rank[b.task.priority] ?? 1) ||
    String(a.task.task).localeCompare(String(b.task.task)))
}

function rowValues(r, n) {
  return {
    n,
    item: r.task.task || '',
    customer: r.instrument.customer || '',
    maker: r.instrument.maker || '',
    status: r.status,
    priority: r.task.priority === 'urgent' ? 'Urgent' : r.task.priority === 'low' ? 'Low' : 'Normal',
    lead: r.task.assignee || '',
    also: othersOn(r.task).map(firstName).join(', '),
    next: r.instrument.nextAction || '',
    theirQuote: r.instrument.theirQuote || '',
    ourQuote: r.instrument.ourQuote || '',
    ourPo: r.instrument.ourPo || '',
    artg: r.instrument.artg || '',
    leadTime: r.instrument.leadTime || '',
    due: excelDay(r.task.due_date),
    updated: excelDay(r.instrument.lastUpdate)
  }
}

/** Rough lines a wrapped cell needs, for the row height. */
function linesFor(text, width) {
  return String(text || '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / Math.max(8, width * 1.15))), 0)
}

function register(wb, rows, { today, title }) {
  const ws = wb.addWorksheet('Register', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '5:5', margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: '&L&8TechnoMed · Instrument Projects Register&R&8Page &P of &N' },
    properties: { tabColor: { argb: NAVY } }
  })
  ws.columns = COLUMNS.map(c => ({ key: c.key, width: c.width }))
  const last = COLUMNS.length

  // Title band.
  ws.mergeCells(1, 1, 1, last)
  const t = ws.getCell(1, 1)
  t.value = title
  t.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFFFFFFF' } }
  t.fill = fill(NAVY)
  t.alignment = { vertical: 'middle', indent: 1 }
  ws.getRow(1).height = 34

  const open = rows.filter(r => !r.done)
  const mac = open.filter(isMac)
  const overdue = open.filter(r => isOverdue(r, today))
  const urgent = open.filter(r => r.task.priority === 'urgent')
  ws.mergeCells(2, 1, 2, last)
  const s = ws.getCell(2, 1)
  s.value = `As at ${plainDay(today)}   ·   ${rows.length} projects   ·   ${open.length} open   ·   ${mac.length} open with MAC Surgical   ·   ${urgent.length} urgent   ·   ${overdue.length} overdue`
  s.font = { size: 11, color: { argb: 'FFFFFFFF' } }
  s.fill = fill(TEAL)
  s.alignment = { vertical: 'middle', indent: 1 }
  ws.getRow(2).height = 22

  // Legend: one cell per step in its own colour.
  const steps = []
  for (const r of rows) for (const c of r.project?.columns || []) if (!steps.some(x => x.key === c.key)) steps.push(c)
  ws.getRow(3).height = 20
  ws.getCell(3, 1).value = 'Key'
  ws.getCell(3, 1).font = { size: 9, bold: true, color: { argb: MUTED } }
  ws.getCell(3, 1).alignment = { vertical: 'middle' }
  steps.forEach((c, i) => {
    const cell = ws.getCell(3, 2 + i)
    const [bg, ink] = STATUS_COLOURS[c.key] || STATUS_COLOURS.scoping
    cell.value = c.label
    cell.font = { size: 9, bold: true, color: { argb: ink } }
    cell.fill = fill(bg)
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
  })
  ws.getRow(4).height = 6

  // Header.
  const head = ws.getRow(5)
  COLUMNS.forEach((c, i) => {
    const cell = head.getCell(i + 1)
    cell.value = c.header
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
    cell.fill = fill(NAVY)
    cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'center' : 'left', wrapText: true, indent: i === 0 ? 0 : 1 }
    cell.border = { bottom: { style: 'medium', color: { argb: TEAL } } }
  })
  head.height = 26
  ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: last } }

  // Groups.
  let n = 0
  let group = null
  let stripe = false
  for (const r of orderedRows(rows)) {
    if (r.column !== group) {
      group = r.column
      stripe = false
      const count = rows.filter(x => x.column === group).length
      const band = ws.addRow({})
      ws.mergeCells(band.number, 1, band.number, last)
      const [bg, ink] = STATUS_COLOURS[group] || STATUS_COLOURS.scoping
      const c = band.getCell(1)
      c.value = `${r.status.toUpperCase()}   ·   ${count}`
      c.font = { bold: true, size: 11, color: { argb: ink } }
      c.fill = fill(bg)
      c.alignment = { vertical: 'middle', indent: 1 }
      c.border = { top: { style: 'thin', color: { argb: ink } } }
      band.height = 22
    }
    n += 1
    const v = rowValues(r, n)
    const row = ws.addRow(v)
    const [bg, ink] = STATUS_COLOURS[r.column] || STATUS_COLOURS.scoping
    const base = r.done ? MUTED : INK
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { size: 10, color: { argb: base }, italic: r.done }
      cell.alignment = { vertical: 'top', wrapText: true, indent: col === 1 ? 0 : 1, horizontal: col === 1 ? 'center' : 'left' }
      cell.border = box
      if (stripe) cell.fill = fill(ZEBRA)
    })
    const at = key => row.getCell(COLUMNS.findIndex(c => c.key === key) + 1)
    at('n').font = { size: 9, color: { argb: MUTED } }
    at('item').font = { size: 10, bold: true, color: { argb: base }, italic: r.done }
    const status = at('status')
    status.fill = fill(bg)
    status.font = { size: 10, bold: true, color: { argb: ink } }
    status.alignment = { vertical: 'top', horizontal: 'center', wrapText: true }
    const [pbg, pink] = PRIORITY_COLOURS[r.task.priority] || PRIORITY_COLOURS.normal
    const pr = at('priority')
    pr.fill = fill(pbg)
    pr.font = { size: 10, bold: r.task.priority === 'urgent', color: { argb: pink } }
    pr.alignment = { vertical: 'top', horizontal: 'center' }
    if (isMac(r)) at('maker').font = { size: 10, bold: true, color: { argb: r.done ? MUTED : TEAL } }
    at('next').font = { size: 10, color: { argb: base }, bold: !r.done && Boolean(v.next) }
    for (const key of ['due', 'updated']) {
      const c = at(key)
      c.numFmt = 'd mmm yyyy'
      c.alignment = { vertical: 'top', horizontal: 'center' }
    }
    if (isOverdue(r, today)) {
      const c = at('due')
      c.fill = fill('FFFEE2E2')
      c.font = { size: 10, bold: true, color: { argb: 'FFB91C1C' } }
    }
    const tallest = Math.max(...COLUMNS.map(c => linesFor(c.key === 'due' || c.key === 'updated' ? '' : v[c.key], c.width)))
    row.height = Math.max(20, tallest * 14 + 6)
    stripe = !stripe
  }
  return ws
}

function summary(wb, rows, { today, title }) {
  const ws = wb.addWorksheet('Summary', {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    properties: { tabColor: { argb: TEAL } }
  })
  ws.columns = [{ width: 3 }, { width: 34 }, { width: 10 }, { width: 10 }, { width: 3 }, { width: 34 }, { width: 10 }]
  ws.mergeCells('A1:G1')
  const t = ws.getCell('A1')
  t.value = `${title} — summary`
  t.font = { size: 16, bold: true, color: { argb: 'FFFFFFFF' } }
  t.fill = fill(NAVY)
  t.alignment = { vertical: 'middle', indent: 1 }
  ws.getRow(1).height = 30
  ws.mergeCells('A2:G2')
  ws.getCell('A2').value = `As at ${plainDay(today)}`
  ws.getCell('A2').font = { size: 10, color: { argb: MUTED } }

  const heading = (r, c, text, cols) => {
    const cells = cols.map((h, i) => ws.getCell(r, c + i))
    cells[0].value = text
    cols.forEach((h, i) => {
      const cell = ws.getCell(r + 1, c + i)
      cell.value = h
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
      cell.fill = fill(NAVY)
      cell.alignment = { horizontal: i ? 'center' : 'left', indent: i ? 0 : 1 }
    })
    cells[0].font = { bold: true, size: 12, color: { argb: NAVY } }
  }
  const line = (r, c, values, colours) => {
    values.forEach((v, i) => {
      const cell = ws.getCell(r, c + i)
      cell.value = v
      cell.border = box
      cell.font = { size: 10, color: { argb: colours?.[1] || INK }, bold: i === 0 && Boolean(colours) }
      cell.alignment = { horizontal: i ? 'center' : 'left', indent: i ? 0 : 1 }
      if (colours && i === 0) cell.fill = fill(colours[0])
    })
  }

  // By status.
  heading(4, 2, 'Where they are', ['Status', 'All', 'MAC'])
  let r = 6
  const steps = []
  for (const x of rows) for (const c of x.project?.columns || []) if (!steps.some(s => s.key === c.key)) steps.push(c)
  for (const c of steps) {
    const here = rows.filter(x => x.column === c.key)
    line(r++, 2, [c.label, here.length, here.filter(isMac).length], STATUS_COLOURS[c.key])
  }
  line(r, 2, ['Total', rows.length, rows.filter(isMac).length])
  for (let i = 0; i < 3; i++) ws.getCell(r, 2 + i).font = { bold: true, size: 10, color: { argb: NAVY } }

  // By lead (open only).
  const open = rows.filter(x => !x.done)
  heading(4, 6, 'Who has them (open)', ['Lead', 'Open'])
  const leads = new Map()
  for (const x of open) leads.set(x.task.assignee || 'Unassigned', (leads.get(x.task.assignee || 'Unassigned') || 0) + 1)
  let lr = 6
  for (const [name, count] of [...leads].sort((a, b) => b[1] - a[1])) line(lr++, 6, [name, count])

  // By maker (open only).
  lr += 1
  heading(lr, 6, 'Who is making them (open)', ['Maker / supplier', 'Open'])
  lr += 2
  const makers = new Map()
  for (const x of open) {
    const m = isMac(x) ? 'MAC Surgical' : (x.instrument.maker || 'Not set')
    makers.set(m, (makers.get(m) || 0) + 1)
  }
  for (const [name, count] of [...makers].sort((a, b) => b[1] - a[1])) line(lr++, 6, [name, count])

  // Urgent and overdue.
  let ur = Math.max(r, lr) + 2
  ws.mergeCells(ur, 2, ur, 7)
  ws.getCell(ur, 2).value = 'Needs attention'
  ws.getCell(ur, 2).font = { bold: true, size: 12, color: { argb: NAVY } }
  ur += 1
  const hot = open.filter(x => x.task.priority === 'urgent' || isOverdue(x, today))
  if (!hot.length) {
    ws.getCell(ur, 2).value = 'Nothing urgent or overdue.'
    ws.getCell(ur, 2).font = { size: 10, color: { argb: MUTED } }
  }
  for (const x of hot) {
    ws.mergeCells(ur, 3, ur, 7)
    const tag = ws.getCell(ur, 2)
    tag.value = isOverdue(x, today) ? `Overdue — due ${plainDay(x.task.due_date)}` : 'Urgent'
    tag.fill = fill('FFFDE2E2')
    tag.font = { bold: true, size: 10, color: { argb: 'FFB91C1C' } }
    tag.alignment = { vertical: 'top', indent: 1 }
    const what = ws.getCell(ur, 3)
    what.value = `${x.task.task}${x.instrument.nextAction ? `\nNext: ${x.instrument.nextAction}` : ''}`
    what.font = { size: 10, color: { argb: INK } }
    what.alignment = { wrapText: true, vertical: 'top' }
    ws.getRow(ur).height = x.instrument.nextAction ? 44 : 18
    ur += 1
  }
  return ws
}

function history(wb, rows) {
  const ws = wb.addWorksheet('Notes and history', {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' },
    properties: { tabColor: { argb: 'FF94A3B8' } }
  })
  ws.columns = [{ key: 'n', width: 5 }, { key: 'item', width: 44 }, { key: 'status', width: 20 }, { key: 'notes', width: 110 }]
  const head = ws.getRow(1)
  ;['#', 'Project / item', 'Status', 'Notes and history'].forEach((h, i) => {
    const c = head.getCell(i + 1)
    c.value = h
    c.font = { name: FONT, bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
    c.fill = fill(NAVY)
    c.alignment = { vertical: 'middle', indent: i ? 1 : 0, horizontal: i ? 'left' : 'center' }
  })
  head.height = 24
  orderedRows(rows).forEach((r, i) => {
    const row = ws.addRow({ n: i + 1, item: r.task.task || '', status: r.status, notes: r.task.notes || '' })
    const [bg, ink] = STATUS_COLOURS[r.column] || STATUS_COLOURS.scoping
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.font = { name: FONT, size: 10, color: { argb: col === 4 ? INK : INK }, bold: col === 2 }
      c.alignment = { vertical: 'top', wrapText: true, indent: col === 1 ? 0 : 1, horizontal: col === 1 ? 'center' : 'left' }
      c.border = box
      if (i % 2) c.fill = fill(ZEBRA)
    })
    const st = row.getCell(3)
    st.fill = fill(bg)
    st.font = { name: FONT, size: 10, bold: true, color: { argb: ink } }
    row.height = Math.max(20, Math.max(linesFor(r.task.notes, 110), linesFor(r.task.task, 44)) * 14 + 6)
  })
  return ws
}

/**
 * The workbook: Register (grouped, colour coded) and Summary. `ExcelJS` is
 * the module's default export; `today` is 'YYYY-MM-DD' (Hobart).
 */
export function buildInstrumentWorkbook(ExcelJS, rows, { today, title = 'TechnoMed · Instrument Projects Register' } = {}) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'TechnoMed staff portal'
  wb.created = new Date()
  register(wb, rows, { today, title })
  summary(wb, rows, { today, title })
  history(wb, rows)
  for (const ws of wb.worksheets) ws.eachRow(r => r.eachCell(c => { if (c.font && !c.font.name) c.font = { ...c.font, name: FONT } }))
  return wb
}
