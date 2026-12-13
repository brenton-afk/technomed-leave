import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import PriceUpload from './PriceUpload.jsx'

// Admin → Price lists → Upload a price file (Brent, 13 Dec 2026). Invented prices.

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('uploading a price file', () => {
  it('reads the file, shows what it would change, and saves only on Save', async () => {
    const calls = []
    globalThis.fetch = vi.fn(async (url, opts) => {
      const body = JSON.parse(opts.body)
      calls.push(body)
      return { ok: true, json: async () => body.preview
        ? { list: 'signus', label: 'Signus', version: 2, inFile: 2, before: 5, after: 6, added: 1, changed: 1, unchanged: 0, removed: 0,
            changes: [{ code: 'AB-1', description: 'Tulip', diffs: { price: { from: 100, to: 110 } } }], addedLines: [{ code: 'AB-9', description: 'Cap', price: 5 }], removedLines: [] }
        : { list: 'signus', label: 'Signus', added: 1, changed: 1, removed: 0, saved: true } }
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onSaved = vi.fn()
    const { container } = render(<PriceUpload user={{ token: 't' }} lists={[{ key: 'signus', label: 'Signus' }]} onSaved={onSaved} />)
    fireEvent.change(container.querySelector('[data-price-upload-list]'), { target: { value: 'signus' } })
    const file = new File(['Signus prices\nItem Code,Description,Unit Price\nAB-1,Tulip,$110\nAB-9,Cap,5\n'], 'signus.csv', { type: 'text/csv' })
    fireEvent.change(container.querySelector('[data-price-upload-file]'), { target: { files: [file] } })
    await waitFor(() => expect(container.querySelector('[data-price-upload-count]').textContent).toMatch(/2 products read/))
    fireEvent.click(container.querySelector('[data-price-upload-check]'))
    await waitFor(() => expect(container.querySelector('[data-price-upload-preview]')).toBeTruthy())
    expect(calls[0]).toMatchObject({ list: 'signus', preview: true, replace: false, file: 'signus.csv' })
    expect(calls[0].lines).toEqual([{ code: 'AB-1', description: 'Tulip', price: 110 }, { code: 'AB-9', description: 'Cap', price: 5 }])
    expect(container.querySelector('[data-price-change]').textContent).toMatch(/\$100 → \$110/)
    fireEvent.click(container.querySelector('[data-price-upload-save]'))
    await waitFor(() => expect(container.querySelector('[data-price-upload-done]')).toBeTruthy())
    expect(calls[1]).toMatchObject({ preview: false, version: 2 })
    expect(onSaved).toHaveBeenCalled()
  })
})
