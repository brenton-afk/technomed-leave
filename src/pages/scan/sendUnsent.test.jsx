import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Aimee, 30 Nov 2026: filed, signal lost, never emailed — sent from Past
// scans with the scan the portal filed, no second scan.
describe('a filed case that was never emailed', () => {
  const page = readFileSync('src/pages/UsageScan.jsx', 'utf8')
  const agent = readFileSync('api/usage/agent.js', 'utf8')
  it('has Send now on its Past scans row', () => {
    expect(page).toMatch(/data-send-unsent/)
    expect(page).toMatch(/Not emailed — send now/)
  })
  it('is sent with the scan the portal filed, opened as portal-filed only', () => {
    expect(agent).toMatch(/_Usage_Scan\.pdf/)
    expect(agent).toMatch(/downloadFile\(.*\{ portalFiled: true \}\)/)
    expect(agent).toMatch(/filesSaved \|\| \[\]\)\.includes\(name\)/)
  })
})
