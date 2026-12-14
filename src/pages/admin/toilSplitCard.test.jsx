import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { LeaveBlock } from './TimesheetApprovals.jsx'
import { toilOverflow, contractFor } from '../../timesheetRules.js'

// Mat Usher, 30 Nov – 13 Dec 2026 (Brent, 14 Dec 2026).
const CATS = [{ key: 'ordinary', kind: 'ordinary' }, { key: 'toil_accrued', kind: 'toil' }]
const DAYS = []
for (let d = new Date('2026-11-30T00:00:00Z'); DAYS.length < 14; d.setUTCDate(d.getUTCDate() + 1)) DAYS.push(d.toISOString().slice(0, 10))
const worked = DAYS.filter((_, i) => i % 7 < 5).filter(d => d !== '2026-12-04' && d !== '2026-12-11')
const typed = { ordinary: Object.fromEntries(worked.map((d, i) => [d, i < 7 ? 8.9 : 8.7])) }
const atSubmit = toilOverflow({ entries: typed, categories: CATS, days: DAYS, contract: contractFor('mat@technomed.com.au'), leaveHours: 7.6 })
const record = status => ({ status, email: 'mat@technomed.com.au', days: DAYS, categories: CATS, entries: atSubmit.entries,
  toilOverflow: { excess: 2.6, moved: atSubmit.moved }, toilTaken: {},
  leave: { total: 7.6, rows: [], toil: { total: 7.6, byDay: { '2026-12-04': 7.6 }, inXero: true } } })
const live = { total: 14.2, rows: [], byDay: { '2026-12-04': 7.6, '2026-12-11': 6.6 },
  toil: { total: 14.2, byDay: { '2026-12-04': 7.6, '2026-12-11': 6.6 }, inXero: true } }

describe("Erin's card when leave changes after submitting", () => {
  it('before Approve: shows the split approval will send', () => {
    const { container } = render(<LeaveBlock record={record('submitted')} live={live} />)
    const t = container.querySelector('[data-toil-split]').textContent
    expect(t).toMatch(/Ordinary 61\.8h · TOIL Accrued 9\.2h/)
    expect(t).toMatch(/Submitted as Ordinary 68\.4h · TOIL Accrued 2\.6h/)
  })
  it('after approval: a red warning with the corrected split and the Xero change, until settled', () => {
    const { container } = render(<LeaveBlock record={record('approved')} live={live} onSettle={() => {}} />)
    const t = container.querySelector('[data-toil-after-approval]').textContent
    expect(t).toMatch(/Ordinary 61\.8h · TOIL Accrued 9\.2h/)
    expect(t).toMatch(/Ordinary Hours -6\.6h and TOIL Accrued \+6\.6h/)
    expect(t).toMatch(/add a 6\.6h TOIL accrual on the next pay run, or leave it as paid/)
    const settled = render(<LeaveBlock record={{ ...record('approved'), leaveChangeSettled: { by: 'Brent', note: 'Left as paid' } }} live={live} />)
    expect(settled.container.querySelector('[data-toil-after-approval]')).toBeNull()
  })
  it('nothing when the leave has not changed', () => {
    const { container } = render(<LeaveBlock record={record('submitted')} live={{ ...live, total: 7.6, byDay: { '2026-12-04': 7.6 }, toil: record('x').leave.toil }} />)
    expect(container.querySelector('[data-toil-split]')).toBeNull()
  })
})
