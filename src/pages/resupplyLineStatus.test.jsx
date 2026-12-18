import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ScanTab from './ScanTab.jsx'

// Brent, 18 Dec 2026: each line's status a tap, the rep's choice final; the
// email to the supplier drafted, edited and sent from the done screen.
// Invented case and products.
const CASE = { id: 'u1', folderName: 'Testa_12012027_Ibbett_Fixation_RHH', patientSurname: 'Testa', surgeonSurname: 'Ibbett', hospital: 'RHH', date: '2027-01-12', filed: true }
const COMPARISON = {
  rows: [
    { key: 'RF4535', referenceCode: 'RF-4535', product: 'Reform polyaxial screw', used: 4, before: 0, now: 4, owing: 0 },
    { key: 'RFROD', referenceCode: 'RF-ROD-120', product: 'Reform rod', used: 2, before: 0, now: 2, owing: 0 }
  ],
  extras: [],
  totals: { used: 6, before: 0, now: 6, owing: 0 }
}
const RESUPPLY = {
  distributorKey: 'e4', distributor: 'E4 Surgical', documentNumber: 'DN-1', documentDate: '2027-01-20',
  lines: [{ id: 'line-0', referenceCode: 'RF-4535', description: 'Reform polyaxial screw', quantity: 4, notReceived: true },
    { id: 'line-1', referenceCode: 'RF-ROD-130', description: 'Reform rod 130', quantity: 2 }]
}
const NOTICE = { to: ['orders@example.test'], cc: ['admin@technomed.com.au'], subject: 'Resupply not received – Testa', text: 'Hi E4 Surgical team,\n\nNot received.' }

let calls
beforeEach(() => {
  calls = []
  localStorage.clear(); sessionStorage.clear()
  sessionStorage.setItem('tm_scan_kind', 'resupply')
  global.fetch = vi.fn(async (url, init) => {
    const action = new URL(url, 'http://x').searchParams.get('action')
    calls.push({ action, body: init?.body ? JSON.parse(init.body) : null })
    const body = {
      'resupply-read': { resupply: RESUPPLY, candidates: [{ ...CASE, why: ['surname'] }], matchedId: 'u1', comparison: COMPARISON },
      'resupply-compare': { comparison: COMPARISON },
      'resupply-save': { entry: { id: 'rs-1', distributor: 'E4 Surgical' }, comparison: COMPARISON, case: CASE, notice: NOTICE },
      'resupply-notify': { ok: true, notice: { status: 'sent' } }
    }[action] || { records: [] }
    return { ok: true, json: async () => body }
  })
})
afterEach(() => vi.restoreAllMocks())

async function review() {
  const { container } = render(<ScanTab user={{ token: 't' }} />)
  fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [new File(['%PDF-1.4 x'], 'd.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Read 1 page' }))
  await screen.findByText('What came')
  return container
}

describe('what came, line by line', () => {
  it('shows what was read, and a tap changes it', async () => {
    const c = await review()
    const line0 = c.querySelector('[data-line="line-0"]')
    expect(line0.querySelector('[data-line-status="notReceived"]')).toHaveAttribute('aria-pressed', 'true')
    const line1 = c.querySelector('[data-line="line-1"]')
    fireEvent.click(line1.querySelector('[data-line-status="wrong"]'))
    expect(line1.querySelector('[data-line-status="wrong"]')).toHaveAttribute('aria-pressed', 'true')
    // Which item it should have been, from the usage.
    fireEvent.change(line1.querySelector('[data-wrong-for]'), { target: { value: 'RF-ROD-120' } })
    await waitFor(() => expect(calls.some(x => x.action === 'resupply-compare')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Record and file in the case folder' }))
    await screen.findByText('Tell the supplier')
    const saved = calls.find(x => x.action === 'resupply-save').body.resupply.lines
    expect(saved[1]).toMatchObject({ status: 'wrong', wrongFor: 'RF-ROD-120', wrongForName: 'Reform rod' })
  })

  it('the email is edited and sent from the done screen, once', async () => {
    const c = await review()
    fireEvent.click(screen.getByRole('button', { name: 'Record and file in the case folder' }))
    await screen.findByText('Tell the supplier')
    expect(screen.getByText('Cc: admin@technomed.com.au')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Edited words' } })
    fireEvent.click(c.querySelector('[data-resupply-notify]'))
    await screen.findByText(/Sent to the supplier/)
    const sent = calls.find(x => x.action === 'resupply-notify').body
    expect(sent).toMatchObject({ id: 'rs-1', text: 'Edited words', testOnly: false })
    expect(sent.to).toBeUndefined()
    expect(c.querySelector('[data-resupply-notify]')).toBeNull()
  })

  it('a test goes to the rep', async () => {
    const c = await review()
    fireEvent.click(screen.getByRole('button', { name: 'Record and file in the case folder' }))
    await screen.findByText('Tell the supplier')
    fireEvent.click(c.querySelector('[data-resupply-notify-test]'))
    await screen.findByText('Test sent to you.')
    expect(calls.find(x => x.action === 'resupply-notify').body.testOnly).toBe(true)
  })
})
