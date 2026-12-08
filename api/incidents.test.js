import { describe, it, expect, vi } from 'vitest'
import { recipientsFor, incidentSubject, saveIncident, sendIncident, mayEdit } from './_incidents.js'

const contacts = [
  { id: 'incident_device', greeting: 'Asher', to: ['asher@device.example'], cc: [] },
  { id: 'rhh_repairs', greeting: 'Kirsty', to: ['csd@rhh.example'], cc: [] }
]

function memory() {
  const store = new Map(), lists = new Map()
  const redis = vi.fn(async (cmd, k, ...a) => {
    if (cmd === 'get') return store.get(k) ?? null
    if (cmd === 'set') { if (a.includes('NX') && store.has(k)) return null; store.set(k, a[0]); return 'OK' }
    if (cmd === 'del') { store.delete(k); return 1 }
    if (cmd === 'lpush') { lists.set(k, [a[0], ...(lists.get(k) || [])]); return 1 }
    if (cmd === 'ltrim') return 'OK'
    if (cmd === 'lrange') return lists.get(k) || []
    if (cmd === 'mget') return [k, ...a].map(x => store.get(x) ?? null)
    return null
  })
  return { store, redis, redisSetBody: async (k, v) => store.set(k, v) }
}

const rep = { email: 'mat@technomed.com.au', name: 'Mat Usher' }

describe('who hears about an incident', () => {
  it('the distributor, the hospital if ticked, Brent and the clinical team copied', () => {
    const r = recipientsFor({ distributor: 'device', tell: { distributor: true, hospital: true }, case: { hospital: 'RHH' } }, contacts, rep.email)
    expect(r.to).toEqual(['asher@device.example'])
    expect(r.cc).toContain('csd@rhh.example')
    expect(r.cc).toContain('brenton@technomed.com.au')
    expect(r.cc).not.toContain(rep.email)
    expect(r.told).toEqual(['Device Technologies', 'RHH CSD'])
    expect(r.greeting).toBe('Asher')
  })
  it('nobody outside ticked: it goes to Brent only', () => {
    const r = recipientsFor({ distributor: 'device', tell: { distributor: false } }, contacts, rep.email)
    expect(r.to).toEqual(['brenton@technomed.com.au'])
  })
  it('the subject names the case', () => {
    expect(incidentSubject({ report: { title: 'Mariner' }, case: { hospital: 'RHH', surgeonSurname: 'Atallah', patientSurname: 'Testpatient' } }))
      .toBe('Incident report – Mariner – RHH, Atallah, Pt Testpatient')
  })
})

describe('saving and sending', () => {
  it('saves a draft, then sends it once to the server-side recipients', async () => {
    const m = memory()
    const saved = await saveIncident({ incident: { kind: 'implant', distributor: 'device', report: { title: 'T', text: 'What happened' } } }, rep,
      { ...m, uploadFile: vi.fn(), dropboxConfigured: () => true })
    expect(saved.status).toBe('draft')
    const sendIncidentEmail = vi.fn(async () => ({}))
    const deps = { ...m, getNoticeSettings: async () => ({ contacts }), downloadFile: vi.fn(), getUsageRecord: vi.fn(), buildUsageWorkbook: vi.fn(), sendIncidentEmail }
    const sent = await sendIncident(saved.id, rep, {}, deps)
    expect(sent.status).toBe('sent')
    expect(sendIncidentEmail.mock.calls[0][0].to).toEqual(['asher@device.example'])
    await expect(sendIncident(saved.id, rep, {}, deps)).rejects.toMatchObject({ status: 409 })
    // A sent report cannot be changed.
    await expect(saveIncident({ id: saved.id, incident: { kind: 'implant' } }, rep, { ...m, uploadFile: vi.fn(), dropboxConfigured: () => true }))
      .rejects.toMatchObject({ status: 409 })
  })
  it('someone else cannot change it; an admin can', () => {
    const inc = { createdBy: 'mat@technomed.com.au' }
    expect(mayEdit(inc, { email: 'aimee@technomed.com.au' })).toBe(false)
    expect(mayEdit(inc, { email: 'brenton@technomed.com.au' })).toBe(true)
  })
})
