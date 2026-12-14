import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { LeaveBlock } from './TimesheetApprovals.jsx'

const toilNow = { total: 6.6, byDay: { '2026-12-11': 6.6 }, inXero: true }

describe("Erin's card — TOIL taken", () => {
  it('shows TOIL applied for in advance under TOIL taken, apart from annual leave', () => {
    const record = { status: 'submitted', entries: {}, toilTaken: {},
      leave: { total: 0, rows: [] } }
    const live = { total: 14.2, byDay: { '2026-12-04': 7.6, '2026-12-11': 6.6 },
      rows: [{ type: 'ANNUAL_LEAVE', label: 'Annual leave', total: 7.6, byDay: { '2026-12-04': 7.6 } }], toil: toilNow }
    const { container } = render(<LeaveBlock record={record} live={live} />)
    expect(container.querySelector('[data-toil-advance-line]').textContent).toMatch(/approved, in Xero/)
    expect(container.querySelector('[data-toil-taken-block]').textContent).toMatch(/6\.6h/)
    expect(container.querySelector('[data-leave-changed]').textContent).toMatch(/Annual leave 7\.6h · TOIL taken 6\.6h/)
  })

  it('warns when the same TOIL is typed and applied for, or a leave day has worked hours', () => {
    const record = { status: 'submitted', toilTaken: { '2026-12-11': 6.6 },
      entries: { ordinary: { '2026-12-04': 7.6 } },
      leave: { total: 14.2, rows: [], byDay: { '2026-12-04': 7.6, '2026-12-11': 6.6 }, toil: toilNow } }
    const { container } = render(<LeaveBlock record={record} />)
    expect(container.querySelector('[data-toil-twice]')).not.toBeNull()
    expect(container.querySelector('[data-leave-and-worked]').textContent).toMatch(/7\.6h worked \+ 7\.6h leave/)
  })
})
