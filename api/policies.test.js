import { describe, it, expect } from 'vitest'
import { arrangePolicies, openable, uploadPath, POLICY_ROOT, policyCatalogue } from './_policies.js'

const R = POLICY_ROOT
const f = (rel, extra = {}) => ({ name: rel.split('/').pop(), path: `${R}/${rel}`, rev: 'r1', modified: '2026-02-17T03:40:46Z', ...extra })

describe('policies from the Dropbox folder', () => {
  const files = [
    f('Work Health & Safety/WHS Policy 2026.pdf'),
    f('Work Health & Safety/WHS Policy 2026.docx'),
    f('Work Health & Safety/Old Policy.docx'),
    f('TechnoMed Staff Leave Procedures/TechnoMed Leave Request Policy - APRIL 2026.docx'),
    f('TechnoMed Staff Leave Procedures/Superseded/Old leave form.pdf'),
    f('TechnoMed Staff Leave Procedures/Superseded/MASTER TEMPLATES - DO NOT USE/Master.pdf'),
    f('Backorder protocol.docx'),
    f('Employee Assistance Program/EAP Quick Reference Guide.pdf'),
    f('Work Health & Safety/~$WHS Policy 2026.docx'),
    { name: 'Elsewhere.pdf', path: '/Admin/Accounts/Elsewhere.pdf' }
  ]
  const sections = arrangePolicies(files)

  it('a section per folder, General last, superseded and templates left out', () => {
    expect(sections.map(s => s.section)).toEqual(['Employee Assistance Program', 'TechnoMed Staff Leave Procedures', 'Work Health & Safety', 'General'])
    expect(sections.find(s => s.section === 'TechnoMed Staff Leave Procedures').docs.map(d => d.title)).toEqual(['TechnoMed Leave Request Policy - APRIL 2026'])
  })

  it('the ACAN anti-slavery record stays in Dropbox but is not shown (Brent, 13 Dec 2026)', () => {
    const out = arrangePolicies([f('ACAN (Anti-Slavery)/SUP21-10876 _ TechnoMed - 83610153298.pdf'), f('SUP21-10876 copy.pdf'), f('Work Health & Safety/WHS Policy.pdf')])
    expect(out.map(s => s.section)).toEqual(['Work Health & Safety'])
  })

  it('a PDF and a Word copy of the same name are one document, the PDF', () => {
    const whs = sections.find(s => s.section === 'Work Health & Safety').docs
    expect(whs.map(d => d.name)).toEqual(['Old Policy.docx', 'WHS Policy 2026.pdf'])
    expect(whs[1].also.map(a => a.name)).toEqual(['WHS Policy 2026.docx'])
  })

  it('only listed paths open', () => {
    expect(openable(`${R}/Work Health & Safety/WHS Policy 2026.docx`, sections)).toBe(true)
    expect(openable(`${R}/TechnoMed Staff Leave Procedures/Superseded/Old leave form.pdf`, sections)).toBe(false)
    expect(openable('/Admin/Accounts/Elsewhere.pdf', sections)).toBe(false)
  })

  it('an upload goes into its section, never a hidden folder', () => {
    expect(uploadPath({ section: 'Work Health & Safety', filename: 'New.pdf' })).toBe(`${R}/Work Health & Safety/New.pdf`)
    expect(uploadPath({ section: 'General', filename: 'a/b.pdf' })).toBe(`${R}/a b.pdf`)
    expect(() => uploadPath({ section: 'Superseded', filename: 'x.pdf' })).toThrow()
    expect(() => uploadPath({ section: 'X', filename: 'noext' })).toThrow()
  })

  it('reads from the cache while fresh, else Dropbox', async () => {
    let reads = 0, stored = null
    const deps = {
      redis: async () => stored,
      redisSetBody: async (_k, v) => { stored = v },
      listFilesUnder: async () => { reads++; return files }
    }
    await policyCatalogue({}, deps)
    await policyCatalogue({}, deps)
    expect(reads).toBe(1)
    await policyCatalogue({ fresh: true }, deps)
    expect(reads).toBe(2)
  })
})
