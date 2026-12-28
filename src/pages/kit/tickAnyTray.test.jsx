import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import SystemDetail from './SystemDetail.jsx'

// Brent, 21 Dec 2026: "select ANY tray from ANY of the sets and transfer them
// individually". Invented sets.
beforeEach(() => { globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ list: null }) })) })

describe('ticking trays across sets', () => {
  it('keeps trays ticked in two sets and moves them together', async () => {
    const system = { name: 'Diplomat', kits: [
      { id: 'd1', name: 'Diplomat 1', kitLabel: 'Ibbett kit', system: 'Diplomat', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Torque & Reduction', 'Power'] },
      { id: 'd4', name: 'Diplomat spares', kitLabel: 'Spare trays', system: 'Diplomat', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Insertion 1'] }
    ] }
    const onMoveTrays = vi.fn(); const onMoveTray = vi.fn()
    render(<SystemDetail system={system} canEdit user={{ token: 't' }} post={vi.fn()} onClose={() => {}} onMoveTrays={onMoveTrays} onMoveTray={onMoveTray} />)
    const box = name => document.querySelector(`[aria-label="Select ${name}"]`)
    await vi.waitFor(() => expect(box('Insertion 1')).toBeTruthy())
    fireEvent.click(box('Torque & Reduction'))
    fireEvent.click(box('Insertion 1'))
    expect(document.querySelector('[data-selection-bar]')).toHaveTextContent('2 trays ticked from 2 sets')
    fireEvent.click(document.querySelector('[data-move-ticked]'))
    expect(onMoveTray).not.toHaveBeenCalled()
    expect(onMoveTrays.mock.calls[0][0].map(p => [p.kit.id, p.trays])).toEqual([['d1', ['Torque & Reduction']], ['d4', ['Insertion 1']]])
  })
  it('trays from one set still use the ordinary move', async () => {
    const system = { name: 'Diplomat', kits: [{ id: 'd1', name: 'Diplomat 1', system: 'Diplomat', home: 'CLV', at: 'CLV', kind: 'consignment', trays: ['Power'] }] }
    const onMoveTray = vi.fn()
    render(<SystemDetail system={system} canEdit user={{ token: 't' }} post={vi.fn()} onClose={() => {}} onMoveTray={onMoveTray} />)
    await vi.waitFor(() => expect(document.querySelector('[aria-label="Select Power"]')).toBeTruthy())
    fireEvent.click(document.querySelector('[aria-label="Select Power"]'))
    fireEvent.click(document.querySelector('[data-move-ticked]'))
    expect(onMoveTray).toHaveBeenCalledWith(system.kits[0], ['Power'])
  })
})
