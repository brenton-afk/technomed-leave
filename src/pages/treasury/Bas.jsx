import React, { useEffect, useState } from 'react'
import { Page, Header, Body, Card, SectionLabel, Button, Banner } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { aud } from '../../treasury/logic.js'
import { quarterLabel, monthAdd, quarterOf, FLAG_TEXT } from '../../treasury/bas.js'
import { todayStr } from '../../clinicalPlan/week.js'
import { useTreasury, treasuryCall, Locked, Field, fieldBox, Note, Problem, SmallButton, Segmented, when } from './ui.jsx'

const inputStyle = { ...fieldBox, ...text('field') }

// ─── BAS ─────────────────────────────────────────────────────────────────────
// The quarter's activity statements, label by label, worked out from Xero's
// ledger: every figure is the number to type into the same label on the ATO
// portal (or to check against Xero's own activity statement). What to look at
// before lodging is listed first, because a BAS is only as right as the
// coding underneath it. Nothing here lodges — that stays a person's act.

const short = d => d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
const dollars = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-AU')
const TONE = { stop: colour.danger, check: colour.warning, info: colour.inkFaint }
const WORD = { stop: 'Fix first', check: 'Check', info: 'Note' }

function copy(value) {
  try { navigator.clipboard?.writeText(String(value)) } catch { /* nothing to do */ }
}

function Statement({ st, lodged, onLodge, onUndo, busy }) {
  const [ref, setRef] = useState('')
  const [open, setOpen] = useState(false)
  const total = st.total
  return (
    <Card style={{ marginBottom: space.md }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, alignItems: 'baseline' }}>
        <div style={{ ...text('heading'), color: colour.ink }}>{st.title}</div>
        <div style={{ ...text('caption'), color: colour.inkFaint, whiteSpace: 'nowrap' }}>Due {short(st.due)}</div>
      </div>
      {st.agentDue && st.agentDue !== st.due && <Note>A tax agent's lodgement program would make it {short(st.agentDue)}.</Note>}
      {!st.synced && <Banner tone="warning">Not every month of this period has been read from Xero yet.</Banner>}
      <table style={{ width: '100%', borderCollapse: 'collapse', ...text('body'), marginTop: space.sm }}>
        <tbody>
          {st.fields.map(f => {
            const strong = ['1A', '1B', 'W2', '5A', '9', '4'].includes(f.code)
            return (
              <tr key={f.code} style={{ borderTop: border.hairlineSoft }}>
                <td style={{ padding: '6px 6px 6px 0', width: 44, ...text('bodyStrong'), color: colour.navy, verticalAlign: 'top' }}>{f.code}</td>
                <td style={{ padding: '6px 0', color: colour.inkMuted, verticalAlign: 'top' }}>
                  {f.label}{f.note && <div style={{ ...text('caption'), color: colour.inkFainter }}>{f.note}</div>}
                </td>
                <td style={{ padding: '6px 0 6px 8px', textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top', ...(strong ? text('bodyStrong') : {}), color: colour.ink }}>
                  {f.unit === '%' ? `${f.value}%` : dollars(f.value)}
                </td>
                <td style={{ padding: '4px 0 4px 6px', width: 1, verticalAlign: 'top' }}>
                  {f.unit !== '%' && <button aria-label={`Copy ${f.code}`} onClick={() => copy(f.value)} style={{ ...text('caption'), border: border.hairline, background: colour.surface, color: colour.navy, borderRadius: radius.pill, padding: '2px 8px', cursor: 'pointer' }}>Copy</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div style={{ ...text('bodyStrong'), color: total > 0 ? colour.ink : colour.success, marginTop: space.sm }}>
        {total >= 0 ? `To pay: ${aud(total)}` : `Refund: ${aud(-total)}`}
      </div>

      {lodged ? (
        <div style={{ marginTop: space.sm }}>
          <Note>Marked lodged {when(lodged.lodgedAt)}{lodged.reference ? ` · ref ${lodged.reference}` : ''}. Figures recorded as lodged: {aud(lodged.total)}.</Note>
          <SmallButton onClick={() => onUndo(st.id)} disabled={busy}>Undo lodged</SmallButton>
        </div>
      ) : open ? (
        <div style={{ marginTop: space.md }}>
          <Field label="Receipt or reference (optional)" hint="From the ATO portal or Xero once it is lodged.">
            <input style={inputStyle} value={ref} onChange={e => setRef(e.target.value)} maxLength={60} />
          </Field>
          <Button disabled={busy} onClick={() => onLodge(st.id, ref)}>I've lodged it — record these figures</Button>
          <Note>Records what was lodged, and puts {total > 0 ? `the ${aud(total)} payment` : 'it'} on the ATO schedule for the cash forecast. If Xero changes afterwards, this screen will say so.</Note>
          <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      ) : (
        <div style={{ marginTop: space.sm }}><SmallButton onClick={() => setOpen(true)}>Mark as lodged</SmallButton></div>
      )}
    </Card>
  )
}

function Instalment({ quarter, data, onSave, busy }) {
  const prev = data.settings.instalments?.[monthAdd(quarter, -3)]
  const cur = data.settings.instalments?.[quarter]
  const [form, setForm] = useState(() => ({ method: 'amount', amount: '', rate: '', ...(cur || {}) }))
  useEffect(() => { setForm({ method: 'amount', amount: '', rate: '', ...(cur || {}) }) }, [quarter]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card style={{ marginBottom: space.md }}>
      <div style={{ ...text('bodyStrong'), color: colour.ink, marginBottom: space.sm }}>PAYG income tax instalment</div>
      <Segmented value={form.method} onChange={m => setForm({ ...form, method: m })}
        options={[{ id: 'amount', label: 'ATO amount' }, { id: 'rate', label: 'Rate' }, { id: 'none', label: 'None' }]} />
      <div style={{ height: space.md }} />
      {form.method === 'amount' && (
        <Field label="Instalment amount (A$)" hint={prev?.amount != null ? `Last quarter: ${aud(prev.amount)}. Use the figure pre-printed on this quarter's statement.` : 'The figure pre-printed on the ATO\'s statement for this quarter.'}>
          <input style={inputStyle} inputMode="decimal" value={form.amount ?? ''} onChange={e => setForm({ ...form, amount: e.target.value })} />
        </Field>
      )}
      {form.method === 'rate' && (
        <Field label="Instalment rate (%)" hint={`Applied to this quarter's income from Xero (${aud(data.statements.find(s => s.kind === 'BAS')?.income)} ex GST).`}>
          <input style={inputStyle} inputMode="decimal" value={form.rate ?? ''} onChange={e => setForm({ ...form, rate: e.target.value })} />
        </Field>
      )}
      <Button disabled={busy} onClick={() => onSave({ instalment: form })}>Save instalment</Button>
    </Card>
  )
}

function Accounts({ data, onSave, busy }) {
  const s = data.settings
  const [f, setF] = useState(() => ({
    basis: s.basis, paygwMonthly: s.paygwMonthly, gstAccount: s.gstAccount, paygwAccount: s.paygwAccount,
    superPayableAccount: s.superPayableAccount, wagesPayableAccount: s.wagesPayableAccount,
    wagesAccounts: s.wagesAccounts.join(', '), noGstAccounts: s.noGstAccounts.join(', ')
  }))
  const input = (k, label, hint) => (
    <Field label={label} hint={hint}><input style={inputStyle} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></Field>
  )
  return (
    <Card style={{ marginBottom: space.md }}>
      <Field label="GST basis" hint={`Xero says: ${data.sync.basis || 'not read yet'}.`}>
        <select style={inputStyle} value={f.basis} onChange={e => setF({ ...f, basis: e.target.value })}>
          <option value="auto">As set in Xero</option><option value="accrual">Accrual (invoices)</option><option value="cash">Cash (payments)</option>
        </select>
      </Field>
      <Field label="PAYG withholding">
        <select style={inputStyle} value={f.paygwMonthly ? 'm' : 'q'} onChange={e => setF({ ...f, paygwMonthly: e.target.value === 'm' })}>
          <option value="m">Monthly (IAS each month, third month on the BAS)</option><option value="q">Quarterly, on the BAS</option>
        </select>
      </Field>
      {input('gstAccount', 'GST account')}
      {input('paygwAccount', 'PAYG withholdings payable')}
      {input('wagesPayableAccount', 'Wages payable')}
      {input('superPayableAccount', 'Super payable')}
      {input('wagesAccounts', 'Wages expense accounts (W1)', 'Comma-separated codes.')}
      {input('noGstAccounts', 'Accounts that never carry GST', 'A tax amount on any of these is flagged.')}
      <Button disabled={busy} onClick={() => onSave(f)}>Save accounts</Button>
      <Note>Changing an account or the basis reads the ledger again from the start.</Note>
    </Card>
  )
}

export default function Bas({ user, onBack, onLocked }) {
  const [quarter, setQuarter] = useState(null)
  const { data, error, busy, reload } = useTreasury(user, 'bas', { onLocked, page: 'bas', query: quarter ? { quarter } : {} })
  const [msg, setMsg] = useState(null)
  const [working, setWorking] = useState(false)
  const [showAccounts, setShowAccounts] = useState(false)
  const [open, setOpen] = useState({})
  const q = quarter || data?.quarter
  const thisQuarter = quarterOf(todayStr())

  async function post(action, body) {
    setWorking(true); setMsg(null)
    try { return await treasuryCall(user, action, { method: 'POST', body }) } catch (err) {
      if (err instanceof Locked) onLocked(); else setMsg(err.message)
      return null
    } finally { setWorking(false) }
  }

  async function sync(reset = false) {
    let total = 0
    for (let i = 0; i < 25; i++) {
      setMsg(`Reading Xero… ${total.toLocaleString('en-AU')} journals so far`)
      const r = await post('bas-sync', reset && i === 0 ? { reset: true } : {})
      if (!r) return
      total += r.read || 0
      if (r.problem) { setMsg(r.problem); break }
      if (!r.more) { setMsg(`Up to date — ${total.toLocaleString('en-AU')} new journal${total === 1 ? '' : 's'} read.`); break }
    }
    reload()
  }

  async function saveSettings(settings) {
    const r = await post('bas-settings', { settings, quarter: q })
    if (!r) return
    if (r.needsResync) await sync(true); else { setMsg('Saved.'); reload() }
  }

  const stops = (data?.checks || []).filter(c => c.severity === 'stop').length

  return (
    <Page>
      <Header eyebrow="Treasury" title="BAS" onBack={onBack}
        subtitle={q ? quarterLabel(q) : 'Loading…'}
        right={<SmallButton onClick={() => sync(false)} disabled={working}>Read Xero</SmallButton>} />
      <Body>
        <Problem>{error && 'Could not load this just now.'}</Problem>
        {q && (
          <div style={{ display: 'flex', gap: space.sm, marginBottom: space.md, flexWrap: 'wrap' }}>
            <SmallButton onClick={() => setQuarter(monthAdd(q, -3))}>‹ Earlier</SmallButton>
            <SmallButton onClick={() => setQuarter(monthAdd(q, 3))} disabled={monthAdd(q, 3) > thisQuarter}>Later ›</SmallButton>
            {busy && <span style={{ ...text('caption'), color: colour.inkFaint, alignSelf: 'center' }}>Loading…</span>}
          </div>
        )}
        {msg && <Note>{msg}</Note>}
        {data && Object.keys(data.sync.streams || {}).length === 0 && (
          <Banner tone="warning" action={<SmallButton onClick={() => sync(true)} disabled={working}>Read Xero</SmallButton>}>
            The ledger has not been read yet. The first read takes a minute — it covers two financial years.
          </Banner>
        )}

        {data && (
          <>
            <SectionLabel style={{ marginTop: 0 }}>Before you lodge{stops ? ` · ${stops} to fix` : ''}</SectionLabel>
            {data.checks.map((c, i) => (
              <Card key={i} style={{ marginBottom: space.sm }} onClick={c.items ? () => setOpen({ ...open, [i]: !open[i] }) : undefined}>
                <div style={{ ...text('micro'), color: TONE[c.severity], textTransform: 'uppercase' }}>{WORD[c.severity]}</div>
                <div style={{ ...text('body'), color: colour.ink }}>{c.text}</div>
                {c.items && <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>{open[i] ? 'Hide' : `Show ${c.items.length}`}</div>}
                {open[i] && c.items && (
                  <div style={{ marginTop: space.sm }}>
                    {c.items.map((it, j) => (
                      <div key={j} style={{ ...text('caption'), color: colour.inkMuted, borderTop: border.hairlineSoft, padding: '4px 0' }}>
                        {short(it.date)} · journal {it.journal} · account {it.account}{it.taxType ? ` · ${it.taxType}` : ''} · {aud(it.amount, { cents: true })}
                        {it.kind && FLAG_TEXT[it.kind] ? ` · ${FLAG_TEXT[it.kind]}` : ''}
                      </div>
                    ))}
                    <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 4 }}>Find these in Xero under Accounting → Reports → Journal Report, by journal number.</div>
                  </div>
                )}
              </Card>
            ))}

            <SectionLabel>Statements</SectionLabel>
            <Note>GST on {data.basis === 'cash' ? 'a cash' : 'an accrual'} basis. Whole dollars, cents dropped, as the ATO asks. Type each figure into the same label on the ATO portal, or compare with Xero's own activity statement before lodging there.</Note>
            {data.statements.map(st => (
              <Statement key={st.id} st={st} busy={working} lodged={data.lodged.find(l => l.id === st.id)}
                onLodge={async (id, reference) => { if (await post('bas-lodged', { quarter: q, id, reference })) { setMsg('Recorded as lodged, and added to the ATO schedule.'); reload() } }}
                onUndo={async id => { if (window.confirm('Remove the lodged record? The ATO schedule entry stays.') && await post('bas-lodged', { quarter: q, id, undo: true })) reload() }} />
            ))}

            <SectionLabel>This quarter's settings</SectionLabel>
            <Instalment quarter={q} data={data} busy={working} onSave={saveSettings} />
            {showAccounts
              ? <Accounts data={data} busy={working} onSave={saveSettings} />
              : <SmallButton onClick={() => setShowAccounts(true)}>Accounts and basis</SmallButton>}
            <Note>
              Last read from Xero: {Object.entries(data.sync.streams || {}).map(([k, v]) => `${k === 'acc' ? 'ledger' : 'cash journals'} ${when(v.at)}${v.done ? '' : ' (more to read)'}`).join(' · ') || 'never'}.
              Xero is read-only from here: nothing is ever posted back.
            </Note>
          </>
        )}
      </Body>
    </Page>
  )
}
