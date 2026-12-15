// Delete a design from inside the editor (Brent, 15 Dec 2026). Admins only,
// as on the library cards: the studio passes onDelete only to them.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const deleteLabel = vi.fn(async () => ({ ok: true }))
vi.mock('./api.js', async orig => ({
  ...(await orig()),
  listLabels: vi.fn(async () => ({ labels: [{ id: 'l1', name: 'Test screw label', w: 70.7, h: 23, items: [] }], logos: {} })),
  deleteLabel: (...a) => deleteLabel(...a)
}))
vi.mock('./fonts.js', () => ({ loadLabelFonts: async () => {} }))
// The real editor needs Fabric's canvas; this stand-in shows what the studio hands it.
vi.mock('./LabelEditor.jsx', () => ({
  default: ({ label, onDelete, onClose }) => (
    <div data-label-editor>
      {onDelete
        ? <button data-editor-delete onClick={async () => { await onDelete(label); onClose() }}>Delete label</button>
        : <span data-no-delete />}
    </div>
  )
}))
const LabelStudio = (await import('./LabelStudio.jsx')).default

describe('Delete a label from inside the editor', () => {
  beforeEach(() => deleteLabel.mockClear())

  it('an admin can delete the open design, and it leaves the library', async () => {
    render(<LabelStudio user={{ token: 't', isAdmin: true }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Test screw label' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete label' }))
    await waitFor(() => expect(deleteLabel).toHaveBeenCalledWith('t', 'l1'))
    await waitFor(() => expect(document.querySelector('[data-label-editor]')).toBeNull())
    expect(screen.getByRole('status').textContent).toMatch(/Deleted “Test screw label”/)
    expect(screen.queryByText('Test screw label')).toBeNull()
  })

  it('anyone else gets no delete in the editor', async () => {
    render(<LabelStudio user={{ token: 't', isAdmin: false }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Test screw label' }))
    await waitFor(() => expect(document.querySelector('[data-no-delete]')).not.toBeNull())
  })
})
