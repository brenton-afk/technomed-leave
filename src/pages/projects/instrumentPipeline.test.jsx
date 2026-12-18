import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import InstrumentSheet from './InstrumentSheet.jsx'

// Brent, 18 Dec 2026: "Go with B" — each instrument project one row with its
// stage as a track of dots; tap a dot to move it, tap the row to edit it.
const COLUMNS = [
  { key: 'scoping', label: 'To scope' }, { key: 'design', label: 'In design (in-house)' },
  { key: 'maker', label: 'Waiting on maker' }, { key: 'done', label: 'Done', done: true }
]
const PROJECT = { id: 'prj-instruments', name: 'Instrument projects', division: 'Engineering', columns: COLUMNS }
const ITEM = { id: 'i1', task: 'Rod cutter x2', projectId: 'prj-instruments', column: 'design', assignee: 'Ben Cassidy', due_date: '', instrument: { maker: 'MAC Surgical', nextAction: 'Drawing to MAC' } }
let sent
beforeEach(() => {
  sent = []
  window.matchMedia = q => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  try { localStorage.removeItem('tm_instr_view') } catch { /* fine */ }
  global.fetch = vi.fn(async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null
    sent.push({ url, method: opts.method || 'GET', body })
    if (String(url).includes('op=sheet')) return { ok: true, json: async () => ({ projects: [PROJECT], items: [ITEM], suggestions: [], staff: ['Ben Cassidy'], today: '2026-12-18', fileCounts: { i1: 3 } }) }
    if (String(url).includes('op=files')) return { ok: true, json: async () => ({ files: [{ path: '/Projects & Development/Instrument Production/Rod cutter/Quote.pdf', name: 'Quote.pdf', size: 2048, by: 'Ben Cassidy' }], suggest: [{ path: '/Distributors/MAC Surgical/Rod cutter drawing.pdf', name: 'Rod cutter drawing.pdf' }], folder: '/Projects & Development/Instrument Production/Rod cutter' }) }
    if (String(url).includes('action=task')) return { ok: true, json: async () => ({ item: { ...ITEM, column: body.column } }) }
    return { ok: true, json: async () => ({}) }
  })
})

describe('instrument projects as a pipeline', () => {
  it('draws each project with its stage track, next action and files', async () => {
    render(<InstrumentSheet user={{ token: 't' }} onBack={() => {}} />)
    await screen.findByText('Rod cutter x2')
    expect(document.querySelector('[data-instrument-pipeline]')).not.toBeNull()
    expect(document.querySelectorAll('[data-stage-dot]').length).toBe(4)
    expect(screen.getByText('Drawing to MAC')).toBeInTheDocument()
    expect(screen.getByText('3 files')).toBeInTheDocument()
  })
  it('moves a project when a dot is tapped, without opening it', async () => {
    render(<InstrumentSheet user={{ token: 't' }} onBack={() => {}} />)
    await screen.findByText('Rod cutter x2')
    fireEvent.click(document.querySelector('[data-stage-dot="maker"]'))
    await waitFor(() => expect(sent.some(c => c.url.includes('action=task') && c.body?.column === 'maker')).toBe(true))
    expect(document.querySelector('[data-instrument-row-sheet]')).toBeNull()
  })
  it('opens the project to edit when the row is tapped', async () => {
    render(<InstrumentSheet user={{ token: 't' }} onBack={() => {}} />)
    fireEvent.click(await screen.findByText('Rod cutter x2'))
    expect(document.querySelector('[data-instrument-row-sheet]')).not.toBeNull()
  })
  it('shows the project\'s files, offers what else was found, and has Upload', async () => {
    render(<InstrumentSheet user={{ token: 't' }} onBack={() => {}} />)
    fireEvent.click(await screen.findByText('Rod cutter x2'))
    expect(await screen.findByText('Quote.pdf')).toBeInTheDocument()
    expect(document.querySelector('[data-upload-file]')).not.toBeNull()
    fireEvent.click(document.querySelector('[data-attach-file]'))
    await waitFor(() => expect(sent.some(c => c.body?.op === 'attach' && c.body.path.endsWith('Rod cutter drawing.pdf'))).toBe(true))
  })
})
