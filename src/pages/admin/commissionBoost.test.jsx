import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import Commissions from './Commissions.jsx'

// Brent, 28 Dec 2026: Boost split by surgeon, and adjustments on a draft.
// Invented figures; no patients.
const line = (key, surgeon, to, extra = {}) => ({ key, billingDoc: key, billingDate: '2026-11-15', hospital: 'CLV', surgeon, surgeonName: surgeon ? 'Ibbett' : '', code: 'ABT-AB-DT401', sales: 1000, tm: 120, to, ...extra })
const RUN = {
  salesMonth: '2026-11', paymentDate: '2027-01-04', status: 'draft', missing: [], adjustments: [],
  blockers: ['1 Boost line has no surgeon the portal knows — choose spine, CMF or orthopaedic for it.'],
  boost: { uploaded: true, otherMonth: 0, spine: 120, ortho: 0, cmf: 0, excluded: 0, report: { sales: 2000, tm: 240 }, xero: { sales: 2000, tm: 240 }, difference: { sales: 0, tm: 0 },
    lines: [line('1', '', 'unassigned'), line('2', 'DR IBBET', 'spine', { specialty: 'spine' })] },
  people: [{ email: 'jeremy@technomed.com.au', name: 'Jeremy Sharpen', total: 0, byPayItem: {}, lines: [{ row: 'boost_ortho', label: 'Boost (ortho)', payItem: 'Commissions Boost Ortho', base: 'tm', rate: 0.2, sales: 0, tm: 0, amount: 0, invoices: [], adjustments: [] }] }]
}
let posts
beforeEach(() => {
  posts = []
  global.fetch = vi.fn(async (url, init) => {
    if (init?.method === 'POST') { posts.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ run: { ...RUN, blockers: [] } }) } }
    if (url.includes('commission-runs')) return { ok: true, json: async () => ({ runs: [{ salesMonth: '2026-11', status: 'draft' }], next: null }) }
    return { ok: true, json: async () => ({ run: RUN }) }
  })
  window.confirm = () => true
})

describe('Boost by surgeon on the commission run', () => {
  it('cannot be approved while a Boost line has no surgeon, and shows the report against Xero', async () => {
    render(<Commissions user={{ token: 't' }} />)
    expect(await screen.findByText(/Can't approve yet/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Approve' }).disabled).toBe(true)
    expect(document.querySelector('[data-commission-boost-diff]').textContent).toBe('$0.00')
  })
  it('assigning the line posts the specialty', async () => {
    render(<Commissions user={{ token: 't' }} />)
    fireEvent.change(await screen.findByRole('combobox', { name: 'Specialty' }), { target: { value: 'ortho' } })
    await waitFor(() => expect(posts.length).toBe(1))
    expect(posts[0].url).toMatch(/commission-boost-assign/)
    expect(posts[0].body).toEqual({ month: '2026-11', key: '1', specialty: 'ortho' })
  })
  it('adds an adjustment with person, pay item, TechnoMed amount, rate and reason', async () => {
    render(<Commissions user={{ token: 't' }} />)
    fireEvent.click(await screen.findByText('+ Add an adjustment'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Person' }), { target: { value: 'jeremy@technomed.com.au' } })
    fireEvent.change(screen.getByLabelText('Pay item'), { target: { value: 'Commissions Boost Ortho' } })
    fireEvent.change(screen.getByLabelText('TechnoMed commission'), { target: { value: '456' } })
    fireEvent.change(screen.getByLabelText('Rate %'), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Boost, orthopaedic, Aug 2026' } })
    fireEvent.change(screen.getByLabelText('Billing doc'), { target: { value: '12345' } })
    expect(screen.getByText('Pays $91.20')).toBeTruthy()
    fireEvent.click(screen.getByText('Add it'))
    await waitFor(() => expect(posts.length).toBe(1))
    expect(posts[0].body.adjustment).toEqual({ email: 'jeremy@technomed.com.au', payItem: 'Commissions Boost Ortho', tm: 456, rate: 0.2, reason: 'Boost, orthopaedic, Aug 2026', paidCase: { billingDoc: '12345', code: '' } })
  })
})
