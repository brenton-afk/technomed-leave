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

describe('emailed by hand instead (Aimee, 30 Nov 2026)', () => {
  const page = readFileSync('src/pages/UsageScan.jsx', 'utf8')
  const agent = readFileSync('api/usage/agent.js', 'utf8')
  it('offers I sent it myself, for whoever scanned it or an admin', () => {
    expect(page).toMatch(/data-mark-sent/)
    expect(page).toMatch(/I sent it myself/)
  })
  it('records it as sent without emailing any distributor', () => {
    const fn = agent.slice(agent.indexOf('async function handleMarkSent'), agent.indexOf('async function handleRemoveDuplicate'))
    expect(fn).toMatch(/manual: true/)
    expect(fn).not.toMatch(/sendUsageEmail/)
    expect(fn).toMatch(/createdByEmail !== session\.email/)
  })
})

describe('filed and sent in one request (weak hospital wifi, 30 Nov 2026)', () => {
  const page = readFileSync('src/pages/UsageScan.jsx', 'utf8')
  it('asks the save to send, and only sends again itself from an older server', () => {
    expect(page).toMatch(/send: \{ testOnly, note, noteFor: noteTargets \}/)
    expect(page).toMatch(/saved\.emailed \|\|/)
  })
})
