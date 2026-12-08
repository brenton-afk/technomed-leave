import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Brent, 8 Dec 2026: a usage went with screws and no set screws; "the portal
// should also be able to flag" tulips forgotten on a Diplomat usage.
describe('parts missing from a usage', () => {
  const agent = readFileSync(join(__dirname, 'usage/agent.js'), 'utf8')
  const screen = readFileSync(join(__dirname, '../src/pages/UsageScan.jsx'), 'utf8')
  const patterns = readFileSync(join(__dirname, '_usagePatterns.js'), 'utf8')

  it('the server refuses the save unless the rep checked the form, before anything is filed or emailed', () => {
    const at = agent.indexOf('const partsMissing = partsStopping(caseRecord.items, partPatterns')
    expect(at).toBeGreaterThan(0)
    expect(agent.slice(at, at + 500)).toMatch(/if \(partsMissing\.length && !req\.body\?\.partsChecked\)/)
    expect(agent.slice(at, at + 500)).toMatch(/status\(400\)\.json\(\{ error: `Check the form before it goes/)
    expect(at).toBeLessThan(agent.indexOf('const included = caseRecord.items.filter(i => !i.excluded)'))
  })
  it('the scan carries what earlier usages of its systems held', () => {
    expect(agent).toMatch(/caseRecord\.partPatterns = patternsFor\(caseRecord\.items, patterns\)/)
    expect(agent).toMatch(/caseRecord\.partFeedback = feedback/)
  })
  it('learns from the portal\'s own records, cached, never the Dropbox usage tree', () => {
    expect(patterns).toMatch(/getUsageRecordsBulk\(600\)/)
    expect(patterns).not.toMatch(/_dropbox/)
    expect(patterns).toMatch(/'expire', KEY/)
  })
  it('the review says so, with Scan again and a tick, and Send waits for one', () => {
    expect(screen).toMatch(/data-parts-missing role="alert"/)
    expect(screen).toMatch(/data-parts-rescan onClick=\{\(\) => setStep\('capture'\)\}/)
    expect(screen).toMatch(/data-parts-checked/)
    expect(screen).toMatch(/\(partsStop\.length > 0 && !caseRecord\.partsChecked\)/)
    expect(screen).toMatch(/partsChecked: Boolean\(caseRecord\.partsChecked\)/)
    expect(screen).toMatch(/data-parts-count/)
  })

  it('learns from staff: each "it\'s right" once per case, each amendment that added a part', () => {
    expect(agent).toMatch(/if \(partsMissing\.length && !stored\?\.partsDismissed\) await recordDismissed\(partsMissing\)/)
    expect(agent).toMatch(/await recordConfirmed\(partsAdded\(record\.items \|\| \[\], amended\.items \|\| \[\]\)\)/)
    expect(patterns).toMatch(/'hincrby', FEEDBACK/)
  })
  it('what it has learned is for admins only', () => {
    const at = agent.indexOf('async function handlePartsLearned')
    expect(agent.slice(at, at + 200)).toMatch(/requireAdmin/)
  })
})
