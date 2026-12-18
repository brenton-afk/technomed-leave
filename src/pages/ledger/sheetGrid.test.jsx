import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import SheetGrid, { sheetColumns, nextCell } from './SheetGrid.jsx'

// Brent, 18 Dec 2026: "She needs to be able to edit the cells as easily as
// she could in an excel spreadsheet." Invented cases.
const rows = [
  { id: 'a', date: '2027-01-12', f: { patient: 'Exampleton', notes: '' }, auto: { e4Resupply: { value: 'Waiting on E4 resupply', from: 'resupply' } } },
  { id: 'b', date: '2027-01-13', f: { patient: 'Sampleford', notes: 'old note' } }
]

function setup(call = vi.fn(async (what, { body }) => ({ row: { id: body.id, date: '2027-01-12', f: { [body.field]: body.value } }, month: '2027-01' })), isAdmin = false) {
  const onSaved = vi.fn()
  const utils = render(<SheetGrid rows={rows} isAdmin={isAdmin} call={call} onSaved={onSaved} onOpen={() => {}} />)
  const cell = (id, field) => utils.container.querySelector(`[data-sheet-row="${id}"] [data-sheet-cell="${field}"]`)
  return { ...utils, call, onSaved, cell }
}

describe('the spreadsheet view', () => {
  it("shows every column of Toni's sheet the viewer may see", () => {
    expect(sheetColumns(false).some(c => c.admin)).toBe(false)
    expect(sheetColumns(true).some(c => c.key === 'signusPo')).toBe(true)
  })
  it('moves like a spreadsheet', () => {
    expect(nextCell({ row: 0, col: 2 }, 'Enter', false, 3, 5)).toEqual({ row: 1, col: 2 })
    expect(nextCell({ row: 0, col: 4 }, 'Tab', false, 3, 5)).toEqual({ row: 1, col: 0 })
    expect(nextCell({ row: 1, col: 0 }, 'Tab', true, 3, 5)).toEqual({ row: 0, col: 4 })
    expect(nextCell({ row: 2, col: 0 }, 'Enter', false, 3, 5)).toBeNull()
  })
  it("shows the portal's words in italics until something is typed", () => {
    const { cell } = setup()
    expect(cell('a', 'e4Resupply').querySelector('[data-auto]')).toHaveTextContent('Waiting on E4 resupply')
  })
  it('Enter saves against what was showing and goes down a row', async () => {
    const { cell, call, onSaved } = setup()
    fireEvent.click(cell('a', 'notes'))
    const box = cell('a', 'notes').querySelector('textarea')
    fireEvent.change(box, { target: { value: 'chased Mon' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1))
    expect(call.mock.calls[0][1].body).toMatchObject({ month: '2027-01', id: 'a', field: 'notes', value: 'chased Mon', expect: '' })
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(cell('b', 'notes').querySelector('textarea')).toHaveValue('old note')
  })
  it('Esc puts it back without saving', () => {
    const { cell, call } = setup()
    fireEvent.click(cell('b', 'notes'))
    const box = cell('b', 'notes').querySelector('textarea')
    fireEvent.change(box, { target: { value: 'nope' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(call).not.toHaveBeenCalled()
    expect(cell('b', 'notes')).toHaveTextContent('old note')
  })
  it('clearing typed text saves a blank, so the portal shows again', async () => {
    const { cell, call } = setup()
    fireEvent.click(cell('b', 'notes'))
    const box = cell('b', 'notes').querySelector('textarea')
    fireEvent.change(box, { target: { value: '' } })
    fireEvent.keyDown(box, { key: 'Tab' })
    await waitFor(() => expect(call).toHaveBeenCalled())
    expect(call.mock.calls[0][1].body).toMatchObject({ field: 'notes', value: '', expect: 'old note' })
  })
  it("asks when someone else changed the cell meanwhile", async () => {
    const call = vi.fn(async (what, { body }) => {
      if (body.expect === 'old note') throw Object.assign(new Error('changed'), { status: 409, json: { current: 'their note' } })
      return { row: { id: 'b', f: { notes: body.value } }, month: '2027-01' }
    })
    const { cell, container } = setup(call)
    fireEvent.click(cell('b', 'notes'))
    const box = cell('b', 'notes').querySelector('textarea')
    fireEvent.change(box, { target: { value: 'mine' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await screen.findByText(/Someone changed this cell meanwhile/)
    fireEvent.click(container.querySelector('[data-sheet-mine]'))
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2))
    expect(call.mock.calls[1][1].body).toMatchObject({ value: 'mine', expect: 'their note' })
  })
})
