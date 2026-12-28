import { flagsFor, needsDecision, shownWarnings } from '../../timesheetFlags.js'
import { STAFF } from '../../staffConfig.js'
import Timesheets from '../Timesheets.jsx'
import { toilReconcile, contractFor, toilSplit } from '../../timesheetRules.js'
import React, { useState, useEffect, useMemo } from 'react'
import { useBackLayer } from '../../backButton.js'
import { Overlay } from '../../design/Shell.jsx'

const NAVY = '#042746'
const TEAL = '#189a85'
const AMBER = '#f59e0b'
const MUTED = '#6b7a8d'
const BORDER = 'rgba(26,43,74,0.12)'
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// ─── Dates people read ───────────────────────────────────────────────────────
// "It's not clear enough for me to tell which week and what dates Erin is
// submitting … the date format needs to be adjusted" — Brent, 4 Nov 2026.
// 2026-11-02 → "Mon 2 Nov". Read off the string, never through a Date in the
// device's zone, so no timezone can move a day.
const parts = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  return m ? { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) } : null
}
const weekdayOf = iso => {
  const p = parts(iso)
  if (!p) return ''
  return DAY_NAMES[(new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay() + 6) % 7]
}
export const dayLabel = iso => {
  const p = parts(iso)
  return p ? `${weekdayOf(iso)} ${p.d} ${MONTHS[p.mo - 1]}` : String(iso || '')
}
/** "Mon 2 Nov – Sun 15 Nov 2026" */
export const rangeLabel = (start, end) => {
  const e = parts(end)
  return start && end ? `${dayLabel(start)} – ${dayLabel(end)}${e ? ` ${e.y}` : ''}` : ''
}

const PURPLE = '#8e24aa'
const round2 = n => Math.round((Number(n) || 0) * 100) / 100
const sumOf = byDay => round2(Object.values(byDay || {}).reduce((a, b) => a + Number(b || 0), 0))
export const leaveTotalOf = record => round2(Number(record.leave?.total || 0) + sumOf(record.toilTaken) + sumOf(record.specialTaken))
const daysText = byDay => Object.keys(byDay || {}).sort().map(d => `${dayLabel(d)} ${byDay[d]}h`).join(' · ')

/**
 * Is Xero set up the way each person's contract says? (Brent, 14 Nov 2026:
 * "ensure it talks to Xero correctly and that the pay items are set up
 * properly".) Read-only — `action=payrollcheck`.
 */
function XeroSetupCheck({ authHeaders }) {
  const [state, setState] = useState(null)
  async function run() {
    setState({ busy: true })
    try {
      const res = await fetch('/api/timesheet/agent?action=payrollcheck', { headers: authHeaders })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      setState({ result: body })
    } catch (err) { setState({ error: err.message }) }
  }
  const result = state?.result
  return (
    <div data-xero-check style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: '11px 13px', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div style={{ fontSize: 13, color: NAVY, fontWeight: 700 }}>Xero pay setup</div>
        <button onClick={run} disabled={state?.busy}
          style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'white', color: NAVY, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          {state?.busy ? 'Checking…' : result ? 'Check again' : 'Check Xero setup'}
        </button>
      </div>
      {state?.error && <div style={{ fontSize: 12, color: '#c0392b', marginTop: 8 }}>{state.error}</div>}
      {result && (
        <div style={{ marginTop: 8 }}>
          {result.allClear && <div style={{ fontSize: 12.5, color: TEAL, fontWeight: 600 }}>✓ Every person's Xero pay template matches their contract.</div>}
          {result.people.map(p => (
            <div key={p.name} style={{ fontSize: 12, padding: '6px 0', borderTop: `1px solid ${BORDER}` }}>
              <strong style={{ color: NAVY }}>{p.name}</strong>
              <span style={{ color: MUTED }}> · sees {p.willSee.join(', ') || 'nothing'}</span>
              {p.problems.length === 0
                ? <span style={{ color: TEAL }}> ✓</span>
                : p.problems.map((x, i) => <div key={i} style={{ color: '#8a5a00', marginTop: 2 }}>· {x}</div>)}
            </div>
          ))}
          {result.earningsRates?.length > 0 && (
            <div data-earnings-rates style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12.5, color: NAVY, fontWeight: 700, marginBottom: 2 }}>Pay items as Xero has them</div>
              {result.earningsRates.filter(r => !r.archived).map(r => (
                <div key={r.name} data-earnings-rate={r.name} style={{ fontSize: 12, padding: '4px 0', borderTop: `1px solid ${BORDER}` }}>
                  <strong style={{ color: NAVY }}>{r.name}</strong>
                  <span style={{ color: MUTED }}>
                    {' · '}{rateWords(r)}
                  </span>
                  {r.onTimesheets === false && <span style={{ color: '#b42318', fontWeight: 600 }}> · not allowed on timesheets</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** "$250 per call-in · Allowance", "by the hour · Ordinary earnings" — how Xero has a pay item. */
export function rateWords(r) {
  const TYPES = { ORDINARYTIMEEARNINGS: 'ordinary earnings', OVERTIMEEARNINGS: 'overtime', ALLOWANCE: 'allowance', EMPLOYMENTTERMINATIONPAYMENT: 'termination', LUMPSUMA: 'lump sum', LUMPSUMB: 'lump sum', LUMPSUMD: 'lump sum', LUMPSUME: 'lump sum', BONUSESANDCOMMISSIONS: 'bonus / commission', DIRECTORSFEES: "director's fees" }
  const raw = String(r.earningsType || '')
  const type = TYPES[raw.toUpperCase()] || raw.replace(/_/g, ' ').toLowerCase()
  const unit = String(r.unit || '').toLowerCase()
  let how
  if (/fixed/i.test(r.rateType || '')) how = r.rate != null ? `fixed amount of $${r.rate}` : 'fixed amount'
  else if (r.rate != null) how = `$${r.rate} per ${unit || 'unit'}`
  else if (/hour/.test(unit)) how = 'by the hour'
  else how = unit ? `per ${unit}` : String(r.rateType || '').toLowerCase()
  return [how, type].filter(Boolean).join(' · ')
}

/**
 * What the last "Add to payslip" found (Brent, 14 Dec 2026: "Add to payslip
 * button doesn't actually do anything" — with no draft pay run it said the
 * same thing as before it was tapped).
 */
const addDaysIso = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

export function payslipStatusText(posted, r, carried = null, carryTo = null) {
  const span = `${dayLabel(r.periodStart)} – ${dayLabel(r.periodEnd)}`
  const when = posted?.at ? ` (checked ${new Date(posted.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Hobart' })})` : ''
  if (carried?.status === 'check') return { bad: true, text: `It may already be on the ${dayLabel(carried.to)} pay run — check that payslip in Xero, then tap Added by hand.` }
  if (carried?.status === 'sending') return { bad: true, text: `Being added to the ${dayLabel(carried.to)} pay run — if this stays, check that payslip in Xero.` }
  const st = posted?.status
  if (st === 'posted') return { bad: true, text: `The ${span} pay run is already posted in Xero.${when}` }
  if (st === 'unreadable') return { bad: true, text: `Xero could not be asked about the pay run: ${posted.error}.${when}` }
  if (st === 'not-on-payslip') return { bad: true, text: `${r.staffName.split(' ')[0]} is not on the draft pay run — add them in Xero, then tap Try now.${when}` }
  return { bad: false, text: 'Waiting for the draft pay run in Xero — the portal adds it when the draft is made.' }
}

/**
 * Before the pay run (Claude in Chrome's audit, 15 Nov 2026): Xero does not
 * add banked TOIL to the balance by itself, and a draft pay run made before a
 * timesheet was approved does not include it. Both are listed here for Erin.
 */
function PayRunChecklist({ approved: all, payingFrom, busy, onDone, onPost, onCheck, onExtrasPost, onExtrasDone }) {
  // Pay items Xero's API refused on the timesheet (29 Nov 2026: "Call in")
  // go onto the draft payslip at approval; listed only until they are there.
  // Only what needs a person (Brent, 14 Dec 2026: "Everything needs to be
  // resolved at the end of each timesheet approval process and there should
  // be no hangovers"). Waiting for the draft, or for a fortnight already paid,
  // resolves itself: the portal makes the draft pay run after the last
  // approval and puts these on it, carried ones included (carryForward).
  // Only the fortnight being paid now (Brent, 14 Dec 2026: "I can't
  // understand why you are making changes to an old pay run … it is closed").
  // A fortnight whose pay run is posted is finished and never shown again.
  const approved = (all || []).filter(r => !payingFrom || r.periodStart >= payingFrom)
  const needsPerson = x => Boolean(x.error) || ['unreadable', 'not-on-payslip'].includes(x.posted?.status)
    || ['check', 'sending'].includes(x.carried?.status)
  const extras = approved.filter(r => r.payslipExtras && !r.payslipExtras.done && needsPerson(r.payslipExtras))
  // Banked TOIL goes onto the draft payslip by itself (Brent, 15 Nov 2026);
  // this lists what is still to do: no draft pay run yet, a failure, or the
  // balance to read back once the pay run is posted.
  const accruals = approved.filter(r => r.toilAccrual && ((!r.toilAccrual.done && needsPerson(r.toilAccrual))
    // The pay run checks the balance by itself once posted; only a mismatch is shown.
    || (r.toilAccrual.posted?.status === 'added' && r.toilAccrual.balanceCheck?.status === 'mismatch' && !r.toilAccrual.doneBy)))
  const late = approved.filter(r => r.payRunDraft && !r.payRunDraft.dismissed)
  if (!accruals.length && !late.length && !extras.length) return null
  const small = { padding: '6px 10px', borderRadius: 8, border: 'none', background: TEAL, color: 'white', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }
  const plain = { ...small, background: 'white', color: NAVY, border: `1px solid ${BORDER}` }
  return (
    <div data-pay-run-checklist style={{ background: '#fff8e6', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 12, padding: '11px 13px', marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#8a5a00', marginBottom: 6 }}>Still to reach a payslip</div>
      {late.length > 0 && (
        <div style={{ fontSize: 12.5, color: '#8a5a00', lineHeight: 1.45, marginBottom: 8 }}>
          A draft pay run already existed when {late.map(r => r.staffName.split(' ')[0]).join(', ')}{late.length === 1 ? '\'s timesheet was' : '\'s timesheets were'} approved, so it won't include {late.length === 1 ? 'it' : 'them'}.
          In Xero, delete the draft pay run and create it again (or add the lines to the payslip by hand).
        </div>
      )}
      {extras.map(r => {
        const ex = r.payslipExtras
        const what = ex.items.map(i => `${i.units} × ${i.name}`).join(', ')
        const callInDays = Object.keys(r.entries?.call_in || {}).sort().map(d => `${dayLabel(d)}${r.entries.call_in[d] > 1 ? ` ×${r.entries.call_in[d]}` : ''}`)
        const where = payslipStatusText(ex.posted, r, ex.carried, ex.carryTo)
        return (
          <div key={`x-${r.email}-${r.periodStart}`} data-payslip-extras style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: NAVY, padding: '6px 0', borderTop: '1px solid rgba(245,158,11,0.25)', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 220px', lineHeight: 1.45 }}>
              <strong>{r.staffName}</strong>, {dayLabel(r.periodStart)} – {dayLabel(r.periodEnd)}: {what}{callInDays.length ? ` (${callInDays.join(', ')})` : ''} — approved. Xero won't take call-ins on a timesheet, so the portal puts them on the payslip.{' '}
              {ex.error ? <span style={{ color: '#b42318' }}>Could not add it to the payslip: {ex.error}</span>
                : <span data-payslip-status style={{ color: where.bad ? '#b42318' : '#8a5a00' }}>{where.text}</span>}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button data-extras-post onClick={() => onExtrasPost(r)} disabled={busy} style={small}>{busy ? 'Checking Xero…' : 'Try now'}</button>
              <button onClick={() => onExtrasDone(r)} disabled={busy} style={plain}>Added by hand ✓</button>
            </div>
          </div>
        )
      })}
      {accruals.map(r => {
        const acc = r.toilAccrual
        const what = acc.lines.map(l => `${l.hours}h (${l.leaveType})`).join(' and ')
        const st = acc.posted?.status
        const check = acc.balanceCheck
        let text, buttons
        if (acc.done && st === 'added') {
          text = check?.status === 'mismatch'
            ? <>On <strong>{r.staffName}</strong>'s payslip: {what}. <span style={{ color: '#b42318', fontWeight: 700 }}>After the pay run Xero's balance does not match — {check.mismatches.map(m => m.what === 'accrual' ? `${m.leaveType} accrual on the posted payslip ${m.actual ?? 'none'}h, the portal banked ${m.expected}h` : `${m.leaveType}: Xero ${m.actual ?? 'none'}h, expected ${m.expected}h`).join('; ')}.</span></>
            : <>Added to <strong>{r.staffName}</strong>'s draft payslip: {what}. Once the pay run is posted, check the balance.</>
          buttons = <>
            <button data-toil-check onClick={() => onCheck(r)} disabled={busy} style={small}>Check the balance</button>
            {check?.status === 'mismatch' && <button onClick={() => onDone(r)} disabled={busy} style={plain}>Sorted ✓</button>}
          </>
        } else {
          text = <><strong>{r.staffName}</strong> banked {what}. {
            acc.error ? <span style={{ color: '#b42318' }}>Could not add it to the payslip: {acc.error}</span>
              : (['posted', 'unreadable', 'no-draft', 'not-on-payslip'].includes(st) || acc.carried) ? <span style={{ color: payslipStatusText(acc.posted, r, acc.carried, acc.carryTo).bad ? '#b42318' : '#8a5a00' }}>{payslipStatusText(acc.posted, r, acc.carried, acc.carryTo).text}</span>
              : st === 'already' ? `A TOIL accrual is already on their payslip (${acc.posted.already.map(a => `${a.onPayslip}h ${a.leaveType}`).join(', ')}) — check it is right.`
              : 'It goes on their payslip as a leave accrual once the draft pay run is made in Xero.'
          }</>
          buttons = <>
            {st !== 'already' && <button data-toil-post onClick={() => onPost(r)} disabled={busy} style={small}>{busy ? 'Checking Xero…' : 'Try now'}</button>}
            <button onClick={() => onDone(r)} disabled={busy} style={plain}>Added by hand ✓</button>
          </>
        }
        return (
          <div key={`${r.email}-${r.periodStart}`} data-toil-accrual style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: NAVY, padding: '6px 0', borderTop: '1px solid rgba(245,158,11,0.25)', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 220px', lineHeight: 1.45 }}>{text}</div>
            <div style={{ display: 'flex', gap: 6 }}>{buttons}</div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Overtime claimed at double time (Brent, 14 Nov 2026): Erin approves it, or
 * banks the same hours as TOIL instead. Chosen before Approve.
 */
function OvertimeBlock({ record, choice, onChoose }) {
  const claim = record.overtimeClaim
  if (!claim) return null
  const btn = on => ({ flex: 1, padding: '10px 8px', borderRadius: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? TEAL : BORDER}`, background: on ? TEAL : 'white', color: on ? 'white' : NAVY })
  const when = (claim.moved || []).map(m => `${dayLabel(m.day)} ${m.hours}h`).join(' · ')
  return (
    <div data-overtime-claim style={{ background: '#fff8e6', borderRadius: 8, padding: 10, marginBottom: 10 }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: NAVY }}>Overtime claimed: {claim.hours}h at double time</div>
      <div style={{ fontSize: 12, color: MUTED, margin: '3px 0 8px', lineHeight: 1.45 }}>Over the {claim.limit}h fortnight · {when}</div>
      {claim.status === 'pending' ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" data-overtime-approve onClick={() => onChoose('approve')} style={btn(choice === 'approve')}>Pay as overtime</button>
          <button type="button" data-overtime-toil onClick={() => onChoose('toil')} style={btn(choice === 'toil')}>Bank as TOIL instead</button>
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: NAVY }}>{claim.status === 'banked' ? 'Banked as TOIL instead' : 'Paid as overtime'}</div>
      )}
    </div>
  )
}

/**
 * Leave and TOIL taken on a timesheet (Brent, 12 Nov 2026): as the staff
 * member saw it when they submitted, whether each part is in Xero, and any
 * leave added or changed since.
 */
export function LeaveBlock({ record, live, busy, onRetry, onSettle }) {
  const rows = record.leave?.rows || []
  const toil = record.toilTaken || {}
  const toilTotal = sumOf(toil)
  const special = record.specialTaken || {}
  const specialTotal = sumOf(special)
  // TOIL applied for and approved in advance (Brent, 14 Dec 2026): part of
  // TOIL taken, never a leave row. As it stands now where it has been read,
  // else as it was when submitted.
  const advance = (live ? live.toil : record.leave?.toil) || null
  const advanceTotal = round2(advance?.total || 0)
  const liveTotal = live ? round2(live.total) : null
  const changed = live && liveTotal !== round2(record.leave?.total || 0)
  // Leave on a day that also carries worked hours, or TOIL typed on a day
  // already taken in advance — either can pay the same time twice.
  const leaveByDay = (live ? live.byDay : record.leave?.byDay) || {}
  const workedOn = d => Object.entries(record.entries || {})
    .filter(([k]) => k.startsWith('ordinary')).reduce((t, [, v]) => t + Number(v?.[d] || 0), 0)
  const bothOn = Object.keys(leaveByDay).filter(d => leaveByDay[d] > 0 && workedOn(d) > 0).sort()
  const twice = Object.keys(toil).filter(d => advance?.byDay?.[d]).sort()
  const specialWorked = Object.keys(special).filter(d => workedOn(d) > 0).sort()
  if (!rows.length && !toilTotal && !specialTotal && !advanceTotal && !changed && !bothOn.length) return null
  // The Ordinary / TOIL Accrued split as approval sends it, against the leave
  // as it stands (Brent, 14 Dec 2026: Mat's 68.4 + 2.6 should have been
  // 61.8 + 9.2 once his 11 Dec TOIL was approved).
  const splitKinds = (record.categories || []).map(c => ({ ...c,
    kind: c.kind || (c.key.startsWith('ordinary') ? 'ordinary' : /^toil_(accrued|toni)/.test(c.key) ? 'toil' : undefined) }))
  const typedOnly = sumOf(Object.fromEntries(Object.entries(toil).filter(([d]) => !advance?.byDay?.[d])))
  const split = !record.overtimeClaim && record.days
    ? toilSplit({ entries: record.entries, moved: record.toilOverflow?.moved || [], categories: splitKinds, days: record.days,
        contract: contractFor(record.email), leaveHours: (live ? live.total : (record.leave?.total || 0)) + typedOnly + specialTotal })
    : null
  const splitMoves = split && (Math.abs(split.now.ordinary - split.was.ordinary) >= 0.01 || Math.abs(split.now.toil - split.was.toil) >= 0.01)
  const dOrd = split ? round2(split.now.ordinary - split.was.ordinary) : 0
  const dToil = split ? round2(split.now.toil - split.was.toil) : 0
  const signed = n => `${n > 0 ? '+' : ''}${n}h`
  // The fortnight's TOIL in one line (Brent, 14 Dec 2026: "reconcile this"):
  // Xero's balance now, banked, taken, and what is left after the pay run —
  // with the banking as approval will work it out from the leave as it stands.
  const kinds = (record.categories || []).map(c => ({ ...c,
    kind: c.kind || (c.key.startsWith('ordinary') ? 'ordinary' : /^toil_(accrued|toni)/.test(c.key) ? 'toil' : undefined) }))
  const room = live?.room
  const sum = room && room.balance !== null && room.balance !== undefined && !record.overtimeClaim
    ? toilReconcile({ entries: record.entries, moved: record.toilOverflow?.moved || [], categories: kinds,
        contract: contractFor(record.email), leaveTotal: (live ? live.total : (record.leave?.total || 0)) + specialTotal,
        typed: sumOf(Object.fromEntries(Object.entries(toil).filter(([d]) => !advance?.byDay?.[d]))),
        advance: advanceTotal, balance: room.balance })
    : null
  const bankedAtSubmit = round2(record.toilOverflow?.excess || 0)
  const line = { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12, marginBottom: 2 }
  return (
    <div data-leave-block style={{ background: '#f8f4fc', border: '1px solid rgba(142,36,170,0.2)', borderRadius: 8, padding: 10, marginBottom: 10 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: PURPLE, marginBottom: 6 }}>Leave — paid as leave, not on the Xero timesheet</div>
      {rows.filter(r => r.type !== 'TOIL' || !advance).map(r => (
        <div key={r.type} style={{ marginBottom: 6 }}>
          <div style={line}><strong style={{ color: NAVY }}>{r.label}</strong><span style={{ color: PURPLE, fontWeight: 700 }}>{r.total}h</span></div>
          <div style={{ fontSize: 11, color: MUTED }}>{daysText(r.byDay)}</div>
          <div style={{ fontSize: 11, color: r.inXero ? TEAL : '#c0392b' }}>
            {r.inXero ? 'In Xero ✓' : `Approved in the portal but not in Xero (${r.notInXero.map(dayLabel).join(', ')}) — add it in Xero`}
          </div>
        </div>
      ))}
      {(toilTotal > 0 || advanceTotal > 0) && (
        <div data-toil-taken-block style={{ marginBottom: 6 }}>
          <div style={line}><strong style={{ color: NAVY }}>TOIL taken</strong><span style={{ color: PURPLE, fontWeight: 700 }}>{round2(toilTotal + advanceTotal)}h</span></div>
          {advanceTotal > 0 && (
            <div data-toil-advance-line style={{ fontSize: 11, marginBottom: 3 }}>
              <span style={{ color: MUTED }}>Applied for in advance: {daysText(advance.byDay)} · </span>
              <span style={{ color: advance.inXero === false ? '#c0392b' : TEAL }}>
                {advance.inXero === false ? 'approved in the portal but not in Xero — add it in Xero' : 'approved, in Xero ✓'}
              </span>
            </div>
          )}
        </div>
      )}
      {toilTotal > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ fontSize: 11, color: MUTED }}>Typed on the timesheet: {daysText(toil)}</div>
          <div style={{ fontSize: 11, color: record.toilLeave?.ok === false ? '#c0392b' : record.toilLeave?.ok ? TEAL : MUTED }}>
            {record.status === 'approved'
              ? (record.toilLeave?.ok ? 'Sent to Xero as TOIL leave ✓' : `Not in Xero yet: ${record.toilLeave?.error || 'not sent'}`)
              : 'Sent to Xero as TOIL leave when you approve'}
          </div>
          {record.status === 'approved' && record.toilLeave?.ok === false && (
            <button onClick={onRetry} disabled={busy}
              style={{ marginTop: 4, padding: '6px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'white', fontSize: 12, fontWeight: 700, color: NAVY, cursor: 'pointer' }}>
              {busy ? 'Sending…' : 'Try again'}
            </button>
          )}
        </div>
      )}
      {specialTotal > 0 && (
        <div data-special-taken-block style={{ marginBottom: 6 }}>
          <div style={line}><strong style={{ color: NAVY }}>Special leave</strong><span style={{ color: PURPLE, fontWeight: 700 }}>{specialTotal}h</span></div>
          <div style={{ fontSize: 11, color: MUTED }}>Typed on the timesheet: {daysText(special)}</div>
          {specialWorked.length > 0 && <div style={{ fontSize: 11, color: '#8a5a00' }}>Worked hours on the same day too: {specialWorked.map(d => `${dayLabel(d)} ${round2(workedOn(d))}h`).join(' · ')} — check it is a part day.</div>}
          <div style={{ fontSize: 11, color: record.specialLeave?.ok === false ? '#c0392b' : record.specialLeave?.ok ? TEAL : MUTED }}>
            {record.status === 'approved'
              ? (record.specialLeave?.ok ? 'Sent to Xero as special leave ✓' : `Not in Xero yet: ${record.specialLeave?.error || 'not sent'}`)
              : 'Sent to Xero as special leave when you approve'}
          </div>
          {record.status === 'approved' && record.specialLeave?.ok === false && (
            <button onClick={onRetry} disabled={busy}
              style={{ marginTop: 4, padding: '6px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'white', fontSize: 12, fontWeight: 700, color: NAVY, cursor: 'pointer' }}>
              {busy ? 'Sending…' : 'Try again'}
            </button>
          )}
        </div>
      )}
      {(record.leave?.pending || []).length > 0 && (
        <div style={{ fontSize: 11, color: MUTED }}>Waiting for approval when submitted: {record.leave.pending.map(p => `${p.label} ${p.total}h`).join(' · ')}</div>
      )}
      {(record.leave?.notes || []).map((n, i) => <div key={i} style={{ fontSize: 11, color: MUTED }}>{n}</div>)}
      {record.leave?.xeroError && <div style={{ fontSize: 11, color: '#8a5a00' }}>{record.leave.xeroError}</div>}
      {sum && (sum.banked > 0 || sum.taken > 0) && record.status === 'submitted' && (
        <div data-toil-reconcile style={{ fontSize: 11.5, marginTop: 6, padding: '7px 9px', borderRadius: 7, background: 'white', border: '1px solid rgba(142,36,170,0.2)', color: NAVY, lineHeight: 1.5 }}>
          <strong>TOIL this fortnight:</strong> {sum.start}h in Xero now + {sum.banked}h banked − {sum.taken}h taken ={' '}
          <strong style={{ color: sum.end < 0 ? '#c0392b' : NAVY }}>{sum.end}h</strong> after this pay run.
          {Math.abs(sum.banked - bankedAtSubmit) >= 0.01 && (
            <div style={{ color: MUTED }}>Leave changed since submitting, so approving banks {sum.banked}h, not the {bankedAtSubmit}h worked out then.</div>
          )}
          {sum.end < 0 && <div style={{ color: '#c0392b' }}>More TOIL taken than there is — return it, or change some of it to annual leave.</div>}
        </div>
      )}
      {splitMoves && record.status === 'submitted' && (
        <div data-toil-split style={{ fontSize: 11.5, marginTop: 6, padding: '7px 9px', borderRadius: 7, background: 'white', border: '1px solid rgba(142,36,170,0.2)', color: NAVY, lineHeight: 1.5 }}>
          <strong>Approving sends to Xero:</strong> Ordinary {split.now.ordinary}h · TOIL Accrued {split.now.toil}h
          <div style={{ color: MUTED }}>Submitted as Ordinary {split.was.ordinary}h · TOIL Accrued {split.was.toil}h — worked out again from the leave as it stands ({split.limit}h of the fortnight left to work).</div>
        </div>
      )}
      {splitMoves && changed && record.status === 'approved' && !record.leaveChangeSettled && (
        <div data-toil-after-approval style={{ fontSize: 12, marginTop: 6, padding: '9px 10px', borderRadius: 8, background: '#fdecea', border: '1px solid rgba(192,57,43,0.3)', color: '#b42318', lineHeight: 1.5 }}>
          <strong>Leave changed after this was approved and sent to Xero</strong> — it was {round2(record.leave?.total || 0)}h, it is now {liveTotal}h.
          <div style={{ color: NAVY, marginTop: 4 }}>
            It should be Ordinary <strong>{split.now.ordinary}h</strong> · TOIL Accrued <strong>{split.now.toil}h</strong> (Xero has Ordinary {split.was.ordinary}h · TOIL Accrued {split.was.toil}h).
          </div>
          <div style={{ color: NAVY, marginTop: 4 }}>
            In Xero: on the timesheet, Ordinary Hours {signed(dOrd)} and TOIL Accrued {signed(dToil)}; on the payslip, the TOIL accrual {split.was.toil}h → {split.now.toil}h while the pay run is a draft.
            If the pay run is posted, {Math.abs(dOrd)}h {dOrd < 0 ? 'was paid as ordinary hours' : 'was not paid'}: {dToil > 0 ? `add a ${dToil}h TOIL accrual on the next pay run, or leave it as paid` : `take ${Math.abs(dToil)}h of TOIL off on the next pay run, or leave it`}.
          </div>
          {onSettle && <button data-toil-settle onClick={onSettle} disabled={busy}
            style={{ marginTop: 6, padding: '6px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'white', fontSize: 12, fontWeight: 700, color: NAVY, cursor: 'pointer' }}>
            Settled — leave it as it is
          </button>}
        </div>
      )}
      {record.leaveChangeSettled && (
        <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>Leave changed after approval — settled by {record.leaveChangeSettled.by}: {record.leaveChangeSettled.note}</div>
      )}
      {twice.length > 0 && (
        <div data-toil-twice style={{ fontSize: 11.5, color: '#c0392b', marginTop: 4 }}>
          TOIL on {twice.map(dayLabel).join(', ')} is typed on the timesheet and was also applied for in advance — return it so it is taken once.
        </div>
      )}
      {bothOn.length > 0 && (
        <div data-leave-and-worked style={{ fontSize: 11.5, color: '#8a5a00', marginTop: 4 }}>
          Worked hours and leave on the same day: {bothOn.map(d => `${dayLabel(d)} ${round2(workedOn(d))}h worked + ${leaveByDay[d]}h leave`).join(' · ')} — check it is a part day, not paid twice.
        </div>
      )}
      {changed && (
        <div data-leave-changed style={{ fontSize: 11.5, color: '#8a5a00', marginTop: 4 }}>
          Leave has changed since this was submitted — it is now {liveTotal}h
          {live.rows?.length || live.toil ? ` (${[...(live.rows || []).map(r => `${r.label} ${r.total}h`), ...(live.toil ? [`TOIL taken ${live.toil.total}h`] : [])].join(' · ')})` : ''}.
        </div>
      )}
    </div>
  )
}

/**
 * Leave changed after submitting, since 1 Nov 2026 (Brent, 14 Dec 2026: "Check
 * whether the same thing could have happened to anyone else"). Reads only.
 */
function ToilAudit({ authHeaders }) {
  const [state, setState] = useState(null)
  async function run() {
    setState({ busy: true })
    try {
      const res = await fetch('/api/timesheet/agent?action=toil-audit&from=2026-11-01', { headers: authHeaders })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      setState({ found: body.found })
    } catch (err) { setState({ error: err.message }) }
  }
  return (
    <div data-toil-audit style={{ marginTop: 12, fontSize: 12.5, color: NAVY }}>
      <button onClick={run} disabled={state?.busy}
        style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'white', fontSize: 12.5, fontWeight: 700, color: NAVY, cursor: 'pointer' }}>
        {state?.busy ? 'Checking Xero…' : 'Check earlier fortnights for leave changed after submitting'}
      </button>
      {state?.error && <div style={{ color: '#b42318', marginTop: 6 }}>{state.error}</div>}
      {state?.found && (
        <div style={{ marginTop: 6, lineHeight: 1.5 }}>
          {!state.found.length ? 'None since 1 Nov — every approved timesheet still matches its leave.'
            : state.found.map(f => (
              <div key={f.email + f.periodStart} data-toil-audit-row style={{ padding: '4px 0', borderTop: `1px solid ${BORDER}` }}>
                <strong>{f.name}</strong>, fortnight from {dayLabel(f.periodStart)}: {f.error ? `could not check — ${f.error}`
                  : <>leave {f.leaveWas}h at submit, {f.leaveNow}h now. {f.should ? `Sent Ordinary ${f.was.ordinary}h · TOIL Accrued ${f.was.toil}h; should be ${f.should.ordinary}h · ${f.should.toil}h.` : 'Overtime was claimed — check by hand.'}{f.settled ? ` Settled: ${f.settled.note}` : ''}</>}
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

export default function TimesheetApprovals({ user }) {
  const [data, setData] = useState({ submitted: [], approved: [], rejected: [], outstanding: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('submitted')
  const [open, setOpen] = useState(null)
  const [rejectFor, setRejectFor] = useState(null)
  useBackLayer(Boolean(rejectFor), () => setRejectFor(null))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  // Leave as it stands now, per opened timesheet, to show what changed since
  // it was submitted (Brent, 12 Nov 2026).
  const [liveLeave, setLiveLeave] = useState({})
  // Pay or bank, per timesheet with overtime claimed.
  const [otChoice, setOtChoice] = useState({})
  const [tryAs, setTryAs] = useState(null)
  // Tap a cell and change it (Brent, 27 Dec 2026): the timesheet being
  // corrected and its hours as typed so far.
  const [editKey, setEditKey] = useState(null)
  const [editEntries, setEditEntries] = useState({})
  useBackLayer(Boolean(tryAs), () => { setTryAs(null); load() })

  const authHeaders = useMemo(() => ({ Authorization: `Bearer ${user?.token || ''}` }), [user])

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true); setError('')
    try {
      const res = await fetch('/api/timesheet/agent?action=list', { headers: authHeaders })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      setData(body)
    } catch (err) { setError(err.message) }
    setLoading(false)
  }

  // Banked TOIL on the payslip: add it, mark it done by hand, or read the
  // balance back after the pay run is posted.
  async function accrualStep(action, record) {
    setBusy('accrual'); setError('')
    try {
      const res = await fetch(`/api/timesheet/agent?action=${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: record.email, periodStart: record.periodStart })
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      if (body.check?.status === 'not-posted') setError(`The pay run is not posted yet (${String(body.check.payRunStatus).toLowerCase()}) — check the balance after it is.`)
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  async function decide(record, decision, why = '') {
    setBusy(record.email + decision); setError('')
    try {
      const res = await fetch('/api/timesheet/agent?action=decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: record.email, periodStart: record.periodStart, decision, reason: why, overtime: otChoice[`${record.email}-${record.periodStart}`] })
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      if (body.emailError) setError(`Saved, but the notification email failed: ${body.emailError}`)
      setRejectFor(null); setReason(''); setOpen(null)
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  function startEdit(record) {
    setEditKey(`${record.email}-${record.periodStart}`)
    setEditEntries(JSON.parse(JSON.stringify(record.entries || {})))
  }

  function setCell(cat, day, value) {
    setEditEntries(prev => ({ ...prev, [cat]: { ...(prev[cat] || {}), [day]: value } }))
  }

  async function saveEdit(record) {
    setBusy(record.email + 'save'); setError('')
    try {
      const res = await fetch('/api/timesheet/agent?action=decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: record.email, periodStart: record.periodStart, decision: 'save', entries: editEntries })
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      setEditKey(null)
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  function clearRecord(record) {
    if (window.confirm(`Clear ${record.staffName}'s timesheet for ${rangeLabel(record.periodStart, record.periodEnd)} off this list? Nobody is emailed and Xero is not changed — use this only when it was dealt with outside the portal (paid already).`)) decide(record, 'clear', 'Dealt with outside the portal')
  }

  async function checkLeaveNow(record) {
    const k = `${record.email}-${record.periodStart}`
    if (liveLeave[k]) return
    try {
      const res = await fetch(`/api/timesheet/agent?action=leavedays&periodStart=${record.periodStart}&email=${encodeURIComponent(record.email)}`, { headers: authHeaders })
      const body = await res.json()
      if (!body.error) setLiveLeave(p => ({ ...p, [k]: body.leave ? { ...body.leave, room: body.toil || null } : null }))
    } catch { /* the snapshot still shows */ }
  }

  // Leave changed after approval, dealt with (or left as paid) by a person.
  async function settleLeaveChange(record) {
    const note = window.prompt('What was done about it? (e.g. "Left as paid", "6.6h TOIL accrual added on the next pay run")', 'Left as paid')
    if (note === null) return
    setBusy(record.email + 'toil'); setError('')
    try {
      const res = await fetch('/api/timesheet/agent?action=toil-settle', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: record.email, periodStart: record.periodStart, note })
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  async function retryToil(record) {
    setBusy(record.email + 'toil'); setError('')
    try {
      const res = await fetch('/api/timesheet/agent?action=toilretry', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: record.email, periodStart: record.periodStart })
      })
      const body = await res.json()
      if (body.error) throw new Error(body.error)
      await load()
    } catch (err) { setError(err.message) }
    setBusy('')
  }

  const tabs = [
    { id: 'submitted', label: 'Awaiting', count: data.submitted?.length || 0 },
    { id: 'approved', label: 'Approved', count: data.approved?.length || 0 },
    { id: 'rejected', label: 'Returned', count: data.rejected?.length || 0 }
  ]
  const list = data[tab] || []
  // Approve all (Brent, 14 Nov 2026): every timesheet waiting that needs no
  // decision — overtime claims are left to be opened.
  const clean = tab === 'submitted' ? list.filter(r => !needsDecision(r)) : []
  async function approveAll() {
    if (!clean.length || !window.confirm(`Approve ${clean.length} timesheet${clean.length === 1 ? '' : 's'}: ${clean.map(r => r.staffName).join(', ')}?`)) return
    setBusy('all'); setError('')
    const failed = []
    for (const record of clean) {
      try {
        const res = await fetch('/api/timesheet/agent?action=decide', {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ email: record.email, periodStart: record.periodStart, decision: 'approve' })
        })
        const body = await res.json()
        if (body.error) failed.push(`${record.staffName}: ${body.error}`)
      } catch (err) { failed.push(`${record.staffName}: ${err.message}`) }
    }
    if (failed.length) setError(failed.join(' · '))
    await load()
    setBusy('')
  }

  return (
    <div>
      {error && <div style={{ background: '#fdecea', color: '#c0392b', padding: 12, borderRadius: 10, fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {data.outstanding?.length > 0 && (
        <div style={{ background: '#fff8e6', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 10, padding: '11px 13px', marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#8a5a00', marginBottom: 3 }}>
            Not yet submitted for this fortnight, {rangeLabel(data.currentPeriod?.start, data.currentPeriod?.end)}
          </div>
          <div style={{ fontSize: 12, color: '#8a5a00' }}>{data.outstanding.map(s => s.name).join(', ')}</div>
        </div>
      )}

      <XeroSetupCheck authHeaders={authHeaders} />
      {/* Only problems a person must fix (Brent, 14 Dec 2026: "I don't like
          these warnings at the top of the page"). */}
      {tab === 'approved' && <ToilAudit authHeaders={authHeaders} />}
      {<PayRunChecklist approved={data.approved || []} payingFrom={data.currentPeriod?.start ? addDaysIso(data.currentPeriod.start, -14) : null} busy={busy === 'accrual'}
        onDone={record => accrualStep('toilaccrued', record)}
        onPost={record => accrualStep('toilaccrual-post', record)}
        onCheck={record => accrualStep('toilaccrual-check', record)}
        onExtrasPost={record => accrualStep('payslipextras-post', record)}
        onExtrasDone={record => accrualStep('payslipextras-done', record)} />}

      {/* "Try it as…" (Brent, 15 Nov 2026): open anyone's timesheet exactly as
          they see it — dry run, or file it for them. */}
      <div data-try-as style={{ background: 'white', border: `1px solid ${BORDER}`, borderRadius: 12, padding: '11px 13px', marginBottom: 12 }}>
        <div style={{ fontSize: 13, color: NAVY, fontWeight: 700, marginBottom: 7 }}>Try a timesheet as…</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {STAFF.filter(s => s.hasTimesheets).map(s => (
            <button key={s.email} data-try-as-person={s.email} onClick={() => setTryAs(s)}
              style={{ padding: '7px 12px', borderRadius: 18, border: `1px solid ${BORDER}`, background: 'white', color: NAVY, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              {s.firstName}
            </button>
          ))}
        </div>
      </div>
      {tryAs && (
        <Overlay>
          <div data-try-as-sheet style={{ position: 'fixed', inset: 0, background: '#f4f6f9', overflowY: 'auto', overflowX: 'hidden', zIndex: 1000 }}>
            <div style={{ background: AMBER, color: 'white', fontSize: 12.5, fontWeight: 700, padding: '7px 16px', paddingTop: 'calc(7px + env(safe-area-inset-top, 0px))', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span>Viewing as {tryAs.name} — nothing is saved unless you tap Submit for real</span>
              <button onClick={() => { setTryAs(null); load() }} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', color: 'white', borderRadius: 8, padding: '4px 10px', fontWeight: 700, cursor: 'pointer' }}>Close</button>
            </div>
            <Timesheets actAs={tryAs.email} onBack={() => { setTryAs(null); load() }}
              user={{ ...user, name: tryAs.name, email: tryAs.email, staff: { hasTimesheets: true } }} />
          </div>
        </Overlay>
      )}

      <div style={{ display: 'flex', gap: 7, marginBottom: 12 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{ flex: 1, padding: '8px 0', borderRadius: 20, border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 600, background: tab === t.id ? NAVY : 'rgba(4,39,70,0.07)', color: tab === t.id ? 'white' : MUTED }}>
            {t.label}{t.count ? ` (${t.count})` : ''}
          </button>
        ))}
      </div>

      {clean.length > 1 && (
        <button data-approve-all onClick={approveAll} disabled={busy === 'all'}
          style={{ width: '100%', padding: 12, marginBottom: 12, background: TEAL, color: 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: busy === 'all' ? 0.7 : 1 }}>
          {busy === 'all' ? 'Approving…' : `✓ Approve all ${clean.length}${clean.length < list.length ? ' without a decision to make' : ''}`}
        </button>
      )}
      {loading && <div style={{ textAlign: 'center', padding: 30, color: MUTED, fontSize: 14 }}>Loading…</div>}
      {!loading && list.length === 0 && (
        <div style={{ background: 'white', borderRadius: 12, padding: 32, textAlign: 'center', color: MUTED, fontSize: 14 }}>
          No {tab === 'submitted' ? 'timesheets awaiting approval' : `${tab} timesheets`}
        </div>
      )}

      {list.map(record => {
        const key = `${record.email}-${record.periodStart}`
        const isOpen = open === key
        return (
          <div key={key} style={{ background: 'white', borderRadius: 12, marginBottom: 10, border: `1px solid ${BORDER}`, overflow: 'hidden' }}>
            <div onClick={() => { setOpen(isOpen ? null : key); if (!isOpen) checkLeaveNow(record) }} style={{ padding: '13px 15px', cursor: 'pointer' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>{record.staffName}</div>
                  <div style={{ fontSize: 13, color: NAVY, marginTop: 3, fontWeight: 600 }}>
                    Fortnight {rangeLabel(record.periodStart, record.periodEnd)}
                    {record.periodStart === data.currentPeriod?.start && (
                      <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: TEAL, background: '#e3f4f1', borderRadius: 10, padding: '1px 7px' }}>This fortnight</span>
                    )}
                  </div>
                </div>
                {/* One total, worked plus leave (Brent, 29 Nov 2026), with the
                    split beneath — as the staff member's own fortnight bar. */}
                <div style={{ textAlign: 'right' }}>
                  <div data-approval-total style={{ fontSize: 16, fontWeight: 700, color: record.totals?.totalHours > 76 ? AMBER : NAVY }}>
                    {Math.round(((record.totals?.totalHours || 0) + leaveTotalOf(record)) * 100) / 100}h
                  </div>
                  {leaveTotalOf(record) > 0 ? (
                    <div data-leave-total style={{ fontSize: 11, color: MUTED }}>
                      {record.totals?.totalHours ?? 0}h worked + <span style={{ color: PURPLE, fontWeight: 700 }}>{leaveTotalOf(record)}h leave</span>
                    </div>
                  ) : (
                    <div style={{ fontSize: 11, color: MUTED }}>
                      {(record.totals?.weekHours || []).map((h, i) => `Week ${i + 1}: ${h}h`).join(' · ')}
                    </div>
                  )}
                </div>
              </div>
              {record.editedByAdmin && <div style={{ fontSize: 11, color: AMBER, marginTop: 5 }}>{record.status === 'submitted' ? 'Hours changed by an admin' : 'Edited before approval'}</div>}
              {record.rejectionReason && <div style={{ fontSize: 11.5, color: '#c0392b', marginTop: 5 }}>Returned: {record.rejectionReason}</div>}
              {record.status === 'submitted' && flagsFor(record).length > 0 && (
                <div data-flags style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                  {flagsFor(record).map((f, i) => (
                    <span key={i} data-flag={f.kind} style={{ fontSize: 11, fontWeight: 600, borderRadius: 10, padding: '2px 8px', lineHeight: 1.4,
                      background: f.tone === 'decide' ? AMBER : f.tone === 'warn' ? '#fff8e6' : 'rgba(4,39,70,0.06)',
                      color: f.tone === 'decide' ? 'white' : f.tone === 'warn' ? '#8a5a00' : NAVY }}>{f.text}</span>
                  ))}
                </div>
              )}
              {record.status === 'submitted' && flagsFor(record).length === 0 && (
                <div style={{ fontSize: 11, color: TEAL, marginTop: 5, fontWeight: 600 }}>✓ Nothing unusual</div>
              )}
              {/* On the card, not only inside it (Brent, 23 Nov 2026: "I can't see a clear button"). */}
              {record.status === 'submitted' && (
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" data-clear-card onClick={e => { e.stopPropagation(); clearRecord(record) }} disabled={busy === record.email + 'clear'}
                    style={{ fontSize: 12, fontWeight: 600, padding: '5px 12px', borderRadius: 999, background: 'white', color: MUTED, border: `1px solid ${BORDER}`, cursor: 'pointer' }}>
                    {busy === record.email + 'clear' ? 'Clearing…' : 'Clear — already dealt with'}
                  </button>
                </div>
              )}
            </div>

            {isOpen && (
              <div style={{ borderTop: `1px solid ${BORDER}`, padding: '12px 15px', background: '#fafbfd' }}>
                {record.status === 'submitted' && editKey !== key && (
                  <button data-edit-hours onClick={() => startEdit(record)}
                    style={{ width: '100%', padding: 10, marginBottom: 10, background: 'white', color: NAVY, border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                    ✎ Edit hours
                  </button>
                )}
                {editKey === key && (
                  <div data-editing-hours style={{ background: '#fff8e6', color: '#8a5a00', borderRadius: 8, padding: 10, fontSize: 12, lineHeight: 1.5, marginBottom: 10 }}>
                    Tap a day and type the right number (0 or blank to take it off). Save keeps the timesheet waiting for approval, with your changes noted on it.
                  </div>
                )}
                {(record.categories || []).filter(c => editKey === key || record.totals?.byCategory?.[c.key]).map(c => (
                  <div key={c.key} style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                      <strong style={{ color: NAVY }}>{c.label}</strong>
                      <span style={{ color: TEAL, fontWeight: 700 }}>{record.totals.byCategory[c.key]}{c.unit === 'count' ? '' : 'h'}</span>
                    </div>
                    {/* One labelled row per week, each day with its own date. It was
                        one row of Mon–Sun with two numbers stacked under each day
                        and nothing to say which week either belonged to. */}
                    {[0, 1].map(week => {
                      const days = (record.days || []).slice(week * 7, week * 7 + 7)
                      if (!days.length) return null
                      return (
                        <div key={week} style={{ marginBottom: 6 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 700, color: NAVY, margin: '2px 0 4px' }}>
                            Week {week + 1} · {dayLabel(days[0])} – {dayLabel(days[days.length - 1])}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 3 }}>
                            {days.map((d, i) => {
                              const v = record.entries?.[c.key]?.[d]
                              const weekend = i >= 5
                              if (editKey === key) {
                                const typed = editEntries[c.key]?.[d]
                                const changed = Number(typed || 0) !== Number(v || 0)
                                return (
                                  <label key={d} style={{
                                    textAlign: 'center', borderRadius: 6, padding: '4px 0',
                                    background: changed ? '#fff1cc' : weekend ? 'rgba(4,39,70,0.04)' : 'white',
                                    border: `1px solid ${changed ? AMBER : BORDER}`
                                  }}>
                                    <div style={{ color: MUTED, fontSize: 10.5 }}>{DAY_NAMES[i]}</div>
                                    <div style={{ color: MUTED, fontSize: 10.5 }}>{dayLabel(d).split(' ').slice(1).join(' ')}</div>
                                    <input data-edit-cell={`${c.key}:${d}`} inputMode="decimal" aria-label={`${c.label} ${dayLabel(d)}`}
                                      value={typed ?? ''} onChange={e => setCell(c.key, d, e.target.value.replace(/[^0-9.]/g, ''))}
                                      style={{ width: '100%', boxSizing: 'border-box', border: 'none', background: 'transparent', textAlign: 'center', fontSize: 16, fontWeight: 700, color: NAVY, padding: '2px 0' }} />
                                  </label>
                                )
                              }
                              return (
                                <div key={d} style={{
                                  textAlign: 'center', borderRadius: 6, padding: '4px 0',
                                  background: weekend ? 'rgba(4,39,70,0.04)' : 'white', border: `1px solid ${BORDER}`
                                }}>
                                  <div style={{ color: MUTED, fontSize: 10.5 }}>{DAY_NAMES[i]}</div>
                                  <div style={{ color: MUTED, fontSize: 10.5 }}>{dayLabel(d).split(' ').slice(1).join(' ')}</div>
                                  <div style={{ color: v ? NAVY : 'rgba(26,43,74,0.25)', fontWeight: v ? 700 : 400, fontSize: 13, marginTop: 2 }}>
                                    {v ? `${v}${c.unit === 'count' ? '' : 'h'}` : '–'}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ))}

                <OvertimeBlock record={record} choice={otChoice[key]} onChoose={c => setOtChoice(prev => ({ ...prev, [key]: c }))} />
                <LeaveBlock record={record} live={liveLeave[key]} busy={busy === record.email + 'toil'} onRetry={() => retryToil(record)} onSettle={() => settleLeaveChange(record)} />

                {shownWarnings(record).length > 0 && (
                  <div style={{ background: '#fff8e6', color: '#8a5a00', borderRadius: 8, padding: 10, fontSize: 11.5, lineHeight: 1.5, marginBottom: 10 }}>
                    {shownWarnings(record).map((w, i) => <div key={i}>· {w}</div>)}
                  </div>
                )}

                {record.xero?.timesheetID && (
                  <div style={{ fontSize: 11, color: MUTED, marginBottom: 10 }}>
                    Xero timesheet {record.xero.timesheetID} · {record.xero.status}
                  </div>
                )}

                {editKey === key && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                    <button data-save-hours onClick={() => saveEdit(record)} disabled={busy === record.email + 'save'}
                      style={{ flex: 2, padding: 12, background: NAVY, color: 'white', border: 'none', borderRadius: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', opacity: busy === record.email + 'save' ? 0.7 : 1 }}>
                      {busy === record.email + 'save' ? 'Saving…' : 'Save changes'}
                    </button>
                    <button data-cancel-edit onClick={() => setEditKey(null)}
                      style={{ flex: 1, padding: 12, background: 'white', color: MUTED, border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>
                      Cancel
                    </button>
                  </div>
                )}

                {record.status === 'submitted' && editKey !== key && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => decide(record, 'approve')} disabled={busy === record.email + 'approve' || (record.overtimeClaim?.status === 'pending' && !otChoice[key])}
                      style={{ flex: 2, padding: 12, background: TEAL, color: 'white', border: 'none', borderRadius: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', opacity: busy === record.email + 'approve' ? 0.7 : 1 }}>
                      {busy === record.email + 'approve' ? 'Approving…' : '✓ Approve'}
                    </button>
                    <button onClick={() => setRejectFor(record)}
                      style={{ flex: 1, padding: 12, background: '#fdecea', color: '#c0392b', border: '1px solid rgba(192,57,43,0.2)', borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>
                      Return
                    </button>
                    <button data-clear-timesheet onClick={() => clearRecord(record)} disabled={busy === record.email + 'clear'}
                      style={{ flex: 1, padding: 12, background: 'white', color: MUTED, border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>
                      {busy === record.email + 'clear' ? 'Clearing…' : 'Clear'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}

      <button onClick={load} style={{ width: '100%', padding: 12, background: 'transparent', border: `1px solid ${BORDER}`, borderRadius: 8, fontSize: 13, color: MUTED, cursor: 'pointer', marginTop: 6 }}>
        Refresh
      </button>

      {rejectFor && (
        <Overlay>
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 1000 }}>
          <div style={{ background: 'white', borderRadius: 16, padding: 22, width: '100%', maxWidth: 400 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: NAVY, marginBottom: 6 }}>Return this timesheet</div>
            <div style={{ fontSize: 13, color: MUTED, marginBottom: 14 }}>
              {rejectFor.staffName} will be emailed the reason and can resubmit.
            </div>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3}
              placeholder="e.g. Thursday overtime should be ordinary hours"
              style={{ width: '100%', padding: '11px 13px', border: `1px solid ${BORDER}`, borderRadius: 10, fontSize: 16, resize: 'none', outline: 'none', boxSizing: 'border-box', marginBottom: 14, fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => { setRejectFor(null); setReason('') }}
                style={{ flex: 1, padding: 12, background: '#f0f3f7', border: 'none', borderRadius: 8, fontSize: 14, color: MUTED, cursor: 'pointer' }}>Cancel</button>
              <button onClick={() => decide(rejectFor, 'reject', reason)} disabled={!reason.trim() || busy}
                style={{ flex: 2, padding: 12, background: reason.trim() ? '#c0392b' : '#d9c3c0', color: 'white', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: reason.trim() ? 'pointer' : 'default' }}>
                Return timesheet
              </button>
            </div>
          </div>
        </div>
        </Overlay>
      )}
    </div>
  )
}
