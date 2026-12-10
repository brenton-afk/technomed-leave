import { describe, it, expect } from 'vitest'
import {
  cleanInstrument, mergedInstrument, conflictOn, fieldValue, sheetRows, filterRows, sortRows, isMac,
  cleanSuggestion, registerRows, historyEntry
} from './instrumentSheet.js'

// The instrument projects sheet (Brent, 10 Dec 2026). Invented data throughout.
const COLUMNS = [
  { key: 'scoping', label: 'To scope' }, { key: 'maker', label: 'Waiting on maker' },
  { key: 'customer', label: 'Waiting on customer' }, { key: 'done', label: 'Done', done: true }
]
const eng = { id: 'prj-instruments', name: 'Instruments', division: 'Engineering', columns: COLUMNS }
const other = { id: 'prj-x', name: 'Office', division: 'Operations' }
const t = (id, extra = {}) => ({ id, task: `Widget ${id}`, projectId: 'prj-instruments', assignee: 'Ben Cassidy', column: 'scoping', status: 'open', ...extra })

describe('cleanInstrument', () => {
  it('keeps the known fields only, trimmed and cut to length', () => {
    expect(cleanInstrument({ maker: '  Acme  Tools ', evil: '<script>', nextAction: 'x'.repeat(900), theirQuote: 42 }))
      .toEqual({ maker: 'Acme Tools', nextAction: 'x'.repeat(500), theirQuote: '42' })
  })
  it('keeps a last update only when it is a real day', () => {
    expect(cleanInstrument({ lastUpdate: '2026-12-10' })).toEqual({ lastUpdate: '2026-12-10' })
    expect(cleanInstrument({ lastUpdate: '10/12/2026' })).toEqual({})
    expect(cleanInstrument({ lastUpdate: '2026-13-45' })).toEqual({})
  })
  it('takes nothing from a non-object, and objects inside are dropped', () => {
    expect(cleanInstrument(null)).toEqual({})
    expect(cleanInstrument(['a'])).toEqual({})
    expect(cleanInstrument({ maker: { a: 1 } })).toEqual({})
  })
  it('merges one change and clears a field set blank', () => {
    expect(mergedInstrument({ maker: 'Acme', ourPo: 'PO-1' }, { ourPo: '', customer: 'RHH' })).toEqual({ maker: 'Acme', customer: 'RHH' })
  })
})

describe('the 409 check', () => {
  it('finds a cell somebody changed since it was shown', () => {
    const task = t('a', { instrument: { nextAction: 'Chase quote' } })
    expect(conflictOn(task, { nextAction: 'Chase quote' }, eng)).toBeNull()
    expect(conflictOn(task, { nextAction: 'Old words' }, eng)).toEqual({ field: 'nextAction', seen: 'Old words', now: 'Chase quote' })
  })
  it('reads the status by the project\'s columns, and ignores unknown fields', () => {
    expect(fieldValue(t('a', { column: '' , status: 'done' }), 'column', eng)).toBe('done')
    expect(conflictOn(t('a'), { column: 'scoping', nonsense: 'x' }, eng)).toBeNull()
  })
  it('writes a short history line', () => {
    expect(historyEntry({ field: 'ourPo', from: '', to: 'PO-9', by: 'Ben', at: '2026-12-10T00:00:00Z' }))
      .toEqual({ field: 'ourPo', from: '', to: 'PO-9', by: 'Ben', at: '2026-12-10T00:00:00Z' })
  })
})

describe('rows, filters and sorting', () => {
  const items = [
    t('a', { column: 'maker', instrument: { maker: 'MAC Surgical', customer: 'RHH' }, due_date: '2026-12-01', priority: 'urgent' }),
    t('b', { column: 'customer', notes: 'Maker: MAC (Cody).', assignee: 'Brenton Lovering', alsoAssigned: ['Ben Cassidy'] }),
    t('c', { column: 'done', status: 'done', instrument: { maker: 'Other Co' } }),
    t('d', { archived: true }),
    { ...t('e'), projectId: 'prj-x' }
  ]
  const rows = sheetRows(items, [eng, other])

  it('takes Engineering tasks only, archived left out', () => {
    expect(rows.map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(rows.find(r => r.id === 'c').done).toBe(true)
  })
  it('filters MAC Surgical by maker, else the notes', () => {
    expect(rows.filter(isMac).map(r => r.id)).toEqual(['a', 'b'])
    expect(filterRows(rows, { mac: true }).map(r => r.id)).toEqual(['a', 'b'])
  })
  it('hides done unless asked; waiting on maker; overdue; lead includes those also on it', () => {
    expect(filterRows(rows, {}).map(r => r.id)).toEqual(['a', 'b'])
    expect(filterRows(rows, { showDone: true }).map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(filterRows(rows, { waiting: true }).map(r => r.id)).toEqual(['a'])
    expect(filterRows(rows, { overdue: true, today: '2026-12-10' }).map(r => r.id)).toEqual(['a'])
    expect(filterRows(rows, { lead: 'Ben Cassidy' }).map(r => r.id)).toEqual(['a', 'b'])
    expect(filterRows(rows, { lead: 'Brenton Lovering' }).map(r => r.id)).toEqual(['b'])
  })
  it('searches every word', () => {
    expect(filterRows(rows, { q: 'mac rhh' }).map(r => r.id)).toEqual(['a'])
    expect(filterRows(rows, { q: 'widget customer' }).map(r => r.id)).toEqual(['b'])
  })
  it('sorts status by the pipeline, text with blanks last', () => {
    expect(sortRows(rows, 'column').map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(sortRows(rows, 'column', 'desc').map(r => r.id)).toEqual(['c', 'b', 'a'])
    expect(sortRows(rows, 'customer').map(r => r.id)[0]).toBe('a')
    expect(sortRows(rows, 'customer', 'desc').map(r => r.id)[0]).toBe('a')
    expect(sortRows(rows, 'priority').map(r => r.id)[0]).toBe('a')
  })
  it('makes the register\'s spreadsheet rows', () => {
    const [first] = registerRows(rows)
    expect(first).toMatchObject({ 'Project / item': 'Widget a', 'Maker / supplier': 'MAC Surgical', Status: 'Waiting on maker' })
  })
})

describe('suggestions from projects@', () => {
  const opts = { taskIds: ['a', 'b'], columns: COLUMNS }
  it('keeps an update to a row offered, with its fields cleaned', () => {
    expect(cleanSuggestion({ kind: 'update', taskId: 'a', column: 'maker', instrument: { theirQuote: 'Q-1', phone: '0400' }, note: ' Quote in ' }, opts))
      .toEqual({ kind: 'update', taskId: 'a', title: '', column: 'maker', instrument: { theirQuote: 'Q-1' }, note: 'Quote in' })
  })
  it('refuses a row it was not offered, an unknown status, and an empty update', () => {
    expect(cleanSuggestion({ kind: 'update', taskId: 'zzz', note: 'x' }, opts)).toBeNull()
    expect(cleanSuggestion({ kind: 'update', taskId: 'a', column: 'nowhere' }, opts)).toBeNull()
    expect(cleanSuggestion({ kind: 'none' }, opts)).toBeNull()
  })
  it('a new project needs a title', () => {
    expect(cleanSuggestion({ kind: 'new', note: 'x' }, opts)).toBeNull()
    expect(cleanSuggestion({ kind: 'new', title: 'Slap hammer', column: 'scoping' }, opts)).toMatchObject({ kind: 'new', title: 'Slap hammer', column: 'scoping' })
  })
})
