import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Brent, 11 Dec 2026: "when you hit view, nothing happens" — the photo / PDF
// viewer opened from a usage (UsageView, an overlay at 3000) drew underneath it.
const zOf = (file, marker) => {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8')
  const at = src.indexOf(marker)
  expect(at).toBeGreaterThan(-1)
  return Number(src.slice(at).match(/zIndex:\s*(\d+)/)[1])
}

describe('the file viewer draws above every page it is opened from', () => {
  it('is above the usage page and an open chat', () => {
    const viewer = zOf('./Chat.jsx', 'data-file-viewer')
    expect(viewer).toBeGreaterThan(zOf('./cases/UsageView.jsx', 'zIndex'))
    expect(viewer).toBeGreaterThan(3100)
  })
})
