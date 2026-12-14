// ─── Case tracker → Sales reports (Brent, 14 Dec 2026) ───────────────────────
// A distributor's monthly sales report checked against every case still owed
// a bill — not only the report's own month. Admins only (it is money). The
// rules are api/_salesReconcile.js; the report is never stored. "Mark as
// invoiced" fills the distributor's "Comms INVOICED in month" cell on the
// cases the report paid cleanly, which is what carries a case off the owed
// list for next month's check.

import React, { useState } from 'react'
import { Banner, Button, Card, EmptyState } from '../../design/Shell.jsx'
import { colour, text, space, radius, border } from '../../design/tokens.js'
import { IconFile } from '../../design/icons.jsx'
import { dayMonth, monthLabel } from '../../ledger/model.js'

// What goes back to the distributor (api/_salesReconcile.js RAISE).
const RAISE = ['repeat', 'double', 'price', 'hospital', 'cancelled']

const money = n => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const when = d => (d ? dayMonth(d) : '')

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '')
    fr.onerror = () => reject(new Error('That file could not be read'))
    fr.readAsDataURL(file)
  })
}

const sectionHead = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: space.sm }
const listBox = { background: colour.surface, border: border.hairline, borderRadius: radius.card }
const rowStyle = n => ({ padding: `${space.sm}px ${space.md}px`, borderTop: n ? border.hairlineSoft : 'none' })

export default function SalesReports({ call, onMarked }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [out, setOut] = useState(null)
  const [name, setName] = useState('')
  const [marked, setMarked] = useState(null)
  const [showMatched, setShowMatched] = useState(false)

  async function choose(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('read'); setError(''); setOut(null); setMarked(null); setName(file.name)
    try {
      const b64 = await readBase64(file)
      setOut(await call('sales-report', { method: 'POST', body: { file: b64 } }))
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  async function mark() {
    if (!out?.markable?.length) return
    if (!window.confirm(`Write "${out.invoicedAs}" in the commission month of ${out.markable.length} case${out.markable.length === 1 ? '' : 's'} this report paid? Only blank cells are filled.`)) return
    setBusy('mark'); setError('')
    try {
      const r = await call('mark-invoiced', { method: 'POST', body: { picks: out.markable, value: out.invoicedAs } })
      setMarked(r)
      onMarked?.()
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  return (
    <div data-sales-reports style={{ display: 'grid', gap: space.lg }}>
      <Card style={{ padding: space.lg, display: 'grid', gap: space.sm }}>
        <div style={{ ...text('heading'), color: colour.ink }}>Check a distributor's sales report</div>
        <div style={{ ...text('body'), color: colour.inkMuted }}>
          Every line is matched to its case, and the report is checked against <b>every case still owed a bill</b> by that
          distributor — earlier months too — every price against our price lists, the hospital, and what the usage
          had that nobody has billed yet. A case is owed until a report bills it or its "Comms INVOICED in month" cell is filled.
        </div>
        <label style={{ display: 'inline-flex' }}>
          <input type="file" accept=".xlsx" data-sales-report-file onChange={choose} disabled={!!busy} style={{ ...text('field'), display: 'none' }} />
          <span style={{ ...text('bodyStrong'), padding: `${space.sm}px ${space.lg}px`, borderRadius: radius.pill, background: colour.navy, color: colour.surface, cursor: busy ? 'default' : 'pointer' }}>
            {busy === 'read' ? 'Checking… up to a minute' : out ? 'Check another report' : 'Choose the report (.xlsx)'}
          </span>
        </label>
        {name && !busy && <div style={{ ...text('caption'), color: colour.inkFaint }}>{name}</div>}
      </Card>

      {error && <Banner tone="danger">{error}</Banner>}
      {out && !out.family && <Banner tone="warning">Whose report this is could not be told from its products.</Banner>}

      {out && out.family && (
        <>
          <div data-sales-summary style={{ ...text('body'), color: colour.ink }}>
            <b>{out.dists.map(d => d[0].toUpperCase() + d.slice(1)).join(' + ')}</b> · {out.monthLabel} · {out.totals.invoices} invoices, {money(out.totals.sales)}.
            {' '}{out.totals.matched} matched to a case.
          </div>
          <div data-sales-checked style={{ ...text('caption'), color: colour.inkFaint }}>
            {out.priced
              ? `Every line priced against our price lists${out.totals.unpriced ? ` (${out.totals.unpriced} not on a list — not checked)` : ''}. `
              : 'The price lists could not be read — prices not checked. '}
            {out.earlierReports?.length
              ? `Checked against the ${out.earlierReports.map(m => monthLabel(m)).join(', ')} report${out.earlierReports.length > 1 ? 's' : ''} for repeats.`
              : 'No earlier report checked here yet — check last few months\' reports once, oldest first, so repeats and cases already paid are caught.'}
          </div>

          <section data-sales-raise>
            <div style={sectionHead}>Take off or query · {out.raise.length}{out.raise.length ? ` · ${money(out.totals.raiseValue)}` : ''}</div>
            {out.raise.length ? (
              <div style={listBox}>
                {out.raise.map((i, n) => (
                  <div key={i.invoice} data-sales-flag={i.invoice} style={rowStyle(n)}>
                    <div style={{ ...text('bodyStrong'), color: colour.ink }}>
                      {i.case?.patient || i.patient} · {when(i.case?.date)} · {i.case?.hospital || i.hospital} · doc {i.invoice} · {money(i.sales)}
                    </div>
                    {i.flags.filter(f => RAISE.includes(f.kind)).map((f, k) => (
                      <div key={k} style={{ ...text('body'), color: colour.danger, overflowWrap: 'anywhere' }}>{f.text}</div>
                    ))}
                  </div>
                ))}
              </div>
            ) : <div style={{ ...text('body'), color: colour.inkMuted }}>No repeats, doubles, wrong prices or wrong hospitals found.</div>}
          </section>

          {out.partly?.length > 0 && (
            <section data-sales-partly>
              <div style={sectionHead}>Used but not billed yet · {out.partly.length}</div>
              <div style={listBox}>
                {out.partly.map((p, n) => (
                  <div key={p.key} data-sales-partly-row={p.patient} style={rowStyle(n)}>
                    <div style={{ ...text('bodyStrong'), color: colour.ink }}>{p.patient} · {when(p.date)} · {p.hospital} · {p.surgeon} · doc {p.invoices.join(', ')}</div>
                    <div style={{ ...text('body'), color: colour.warning, overflowWrap: 'anywhere' }}>{p.short.map(x => `${x.qty} × ${x.code}`).join(', ')}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {out.unidentified.length > 0 && (
            <section data-sales-unidentified>
              <div style={sectionHead}>No patient on the line — ask them who · {out.unidentified.length}</div>
              <div style={listBox}>
                {out.unidentified.map((u, n) => (
                  <div key={u.invoice} style={rowStyle(n)}>
                    <div style={{ ...text('bodyStrong'), color: colour.ink }}>
                      Doc {u.invoice} · {u.customer || u.hospital} · {when(u.invoiceDate)} · {money(u.sales)}
                    </div>
                    <div style={{ ...text('body'), color: colour.inkMuted }}>{u.parts.map(p => `${p.qty} × ${p.product || p.code}`).join(', ')}</div>
                    {u.maybe.length > 0 && (
                      <div style={{ ...text('caption'), color: colour.accentDeep }}>
                        Could be: {u.maybe.map(m => `${m.patient} (${when(m.date)}, ${m.surgeon})`).join('; ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section data-sales-owed>
            <div style={sectionHead}>
              Still owed a bill · {out.owed.length}{out.totals.earlier ? ` · ${out.totals.earlier} from before ${out.monthLabel}` : ''}
            </div>
            {out.owed.length ? (
              <div style={listBox}>
                {out.owed.map((o, n) => (
                  <div key={`${o.key}-${o.dist}`} data-sales-owed-row={o.patient} style={{ ...rowStyle(n), display: 'flex', gap: space.sm, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <span style={{ ...text('body'), color: colour.ink, minWidth: 0, overflowWrap: 'anywhere' }}>
                      {o.patient} · {when(o.date)} · {o.hospital} · {o.surgeon} · {o.distName}{o.system ? ` (${o.system})` : ''}
                    </span>
                    <span style={{ ...text('caption'), fontWeight: 700, whiteSpace: 'nowrap', color: o.earlier ? colour.danger : colour.inkFaint }}>
                      {o.usageSent ? 'usage sent' : 'no usage in the portal'} · {o.days} days
                    </span>
                  </div>
                ))}
              </div>
            ) : <div style={{ ...text('body'), color: colour.inkMuted }}>Every case is billed.</div>}
          </section>

          <section data-sales-matched>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              <div style={sectionHead}>Matched · {out.totals.matched}</div>
              <Button variant="quiet" style={{ width: 'auto' }} onClick={() => setShowMatched(s => !s)}>{showMatched ? 'Hide' : 'Show'}</Button>
            </div>
            {showMatched && (
              <div style={listBox}>
                {out.invoices.map((i, n) => (
                  <div key={i.invoice} style={rowStyle(n)}>
                    <div style={{ ...text('body'), color: colour.ink }}>
                      Doc {i.invoice} · {i.case ? `${i.case.patient} · ${when(i.case.date)} · ${i.case.hospital}` : (i.patient || 'no patient')} · {money(i.sales)}
                    </div>
                    {i.flags.filter(f => f.kind === 'nocase' || f.kind === 'notused').map((f, k) => (
                      <div key={k} style={{ ...text('caption'), color: colour.warning }}>{f.text}</div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>

          {out.markable.length > 0 && !marked && (
            <Card style={{ padding: space.lg, display: 'grid', gap: space.sm }}>
              <div style={{ ...text('body'), color: colour.ink }}>
                {out.markable.length} case{out.markable.length === 1 ? '' : 's'} this report paid with nothing to query. Mark them invoiced in {out.invoicedAs} so they come off the owed list.
              </div>
              <Button onClick={mark} disabled={!!busy} data-sales-mark style={{ width: 'auto' }}>
                {busy === 'mark' ? 'Marking…' : `Mark ${out.markable.length} as invoiced in ${out.invoicedAs}`}
              </Button>
            </Card>
          )}
          {marked && <Banner tone="info">Marked {marked.marked} case{marked.marked === 1 ? '' : 's'} invoiced in {out.invoicedAs}{marked.skipped ? ` · ${marked.skipped} already had a month` : ''}.</Banner>}
        </>
      )}

      {!out && !busy && !error && (
        <EmptyState icon={IconFile} title="No report checked yet" detail="Signus, Device (with Boost), E4, KT, Globus and DTBV reports can all be checked." />
      )}
    </div>
  )
}
