import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { KeepForCase } from './SystemDetail.jsx'
import { todayStr, addCivilDays, parseDateStr, toDateStr } from '../../clinicalPlan/week.js'

const DAY = toDateStr(addCivilDays(parseDateStr(todayStr()), 2))

afterEach(() => vi.restoreAllMocks())

describe('Keep it here for another case (Brent, 30 Nov 2026)', () => {
  it('lists the cases at the hospital the set is at, and saves the chosen one', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ json: async () => ({ events: [
      { id: 'e2', source: 'bookings', summary: 'Testtwo L4/5 PLIF - Fowler', description: 'Hospital: RHH', start: { dateTime: `${DAY}T09:00:00+11:00` } }
    ] }) })
    const post = vi.fn(async () => ({ ok: true }))
    const onDone = vi.fn()
    render(<KeepForCase kit={{ id: 'k1', at: 'RHH', home: 'CLV', away: { at: 'RHH' } }} user={{ token: 't' }} post={post} onDone={onDone} onCancel={() => {}} />)
    const select = await screen.findByLabelText('Case this is for')
    await waitFor(() => expect(select.querySelectorAll('option').length).toBe(2))
    fireEvent.change(select, { target: { value: 'e2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep it here for this case' }))
    await waitFor(() => expect(post).toHaveBeenCalledWith('keep-for-case', expect.objectContaining({ kitId: 'k1', caseDate: DAY })))
    expect(onDone).toHaveBeenCalled()
  })
})
