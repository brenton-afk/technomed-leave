// ─── Office → Case billing (Brent, 10 Dec 2026) ──────────────────────────────
// "For the case billing for a usage, you have every price already listed in the
// price lists so you should be able to know every individual usage price from
// every single usage." Every line of every usage that went to a distributor,
// priced from the price lists the portal keeps (src/billing/model.js, served by
// api/guides.js?billing=). Brent alone while it is a draft: the row in Office
// shows only when the server answers 200. A line the list cannot price is amber
// with the reason — never guessed. The spreadsheet is made on the phone.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Body, Banner, Button, EmptyState, Skeleton, Card, Overlay, NavCard } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, elevation } from '../../design/tokens.js'
import { IconFile, IconWallet } from '../../design/icons.jsx'
import { useIsDesktop } from '../../design/viewport.js'
import { useBackLayer } from '../../backButton.js'
import { todayStr } from '../../clinicalPlan/week.js'
import { money, distributorName, spreadsheetRows } from '../../billing/model.js'
import BillingForecast from './BillingForecast.jsx'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthLabel = m => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
function stepMonth(m, n) {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}
const fmtDate = d => {
  if (!d) return 'No date'
  const x = new Date(`${d}T00:00:00Z`)
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)}`
}

async function fetchMonth(user, month, fresh) {
  const res = await fetch(`/api/guides?billing=month&month=${month}${fresh ? '&fresh=1' : ''}`, { headers: { Authorization: `Bearer ${user?.token || ''}` } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Case billing could not be reached')
  return json
}

export default function CaseBilling({ user, onBack, onOpenInvoices }) {
  const desktop = useIsDesktop()
  const [month, setMonth] = useState(() => todayStr().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')
  const [dist, setDist] = useState('')
  // Billed: the usage priced. Forecast: the bookings ahead (Brent, 18 Dec 2026).
  const [mode, setMode] = useState('billed')

  const load = useCallback(async (fresh = false) => {
    setError('')
    try { setData(await fetchMonth(user, month, fresh)) } catch (err) { setError(err.message) }
  }, [user?.token, month]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); setDist(''); load() }, [load])

  const cases = useMemo(() => (data?.cases || []).filter(c => !dist || c.byDistributor.some(d => d.key === dist)), [data, dist])

  async function download() {
    if (!data) return
    setBusy('xlsx')
    try {
      const ExcelJS = (await import('exceljs')).default
      const wb = new ExcelJS.Workbook()
      const { caseRows, lineRows } = spreadsheetRows(data)
      const sheet = (name, rows, moneyCols) => {
        const ws = wb.addWorksheet(name)
        const heads = Object.keys(rows[0] || { [name]: '' })
        ws.columns = heads.map(h => ({ header: h, key: h, width: /Description|Not priced/.test(h) ? 48 : /Procedure|Systems/.test(h) ? 30 : 15 }))
        rows.forEach(r => ws.addRow(r))
        for (const h of moneyCols) if (heads.includes(h)) ws.getColumn(h).numFmt = '$#,##0.00'
        ws.getRow(1).font = { bold: true }
        ws.views = [{ state: 'frozen', ySplit: 1 }]
      }
      sheet('Cases', caseRows, ['Amount', 'Our commission (est.)'])
      sheet('Lines', lineRows, ['Unit price', 'Amount'])
      const buf = await wb.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a')
      a.href = url; a.download = `Case billing ${monthLabel(month)}.xlsx`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (err) { setError(err.message || 'The spreadsheet could not be made') } finally { setBusy('') }
  }

  const t = data?.totals
  return (
    <Page className={desktop ? 'tm-wide' : ''}>
      <Header eyebrow="Business operations hub" title="Case billing" onBack={onBack} compact
        subtitle="Every usage line priced from the distributor price lists" />
      <Body>
        {/* Invoices, POs and quotes live with Case billing (Brent, 16 Dec 2026). */}
        {onOpenInvoices && (
          <div data-billing-invoices style={{ marginBottom: space.md }}>
            <NavCard icon={IconWallet} tint="teal" label="Invoices, POs and quotes"
              detail="Calvary POs to invoice, supplier quotes → PO, self-funding and instrument quotes, accounts@"
              onClick={onOpenInvoices} />
          </div>
        )}
        <div data-billing-mode role="tablist" style={{ display: 'flex', gap: space.xs, marginBottom: space.md }}>
          {[['billed', 'Billed from usage'], ['forecast', 'Forecast from bookings']].map(([id, words]) => (
            <button key={id} role="tab" aria-selected={mode === id} data-billing-mode-pick={id} onClick={() => setMode(id)}
              style={{ ...text('bodyStrong'), padding: '8px 14px', borderRadius: radius.pill, cursor: 'pointer',
                border: mode === id ? `1px solid ${colour.navy}` : border.hairline, background: mode === id ? colour.navy : colour.surface, color: mode === id ? colour.surface : colour.ink }}>
              {words}
            </button>
          ))}
        </div>
        {mode === 'forecast' && <BillingForecast user={user} desktop={desktop} />}
        {mode === 'billed' && <>
        <div data-billing-controls style={{ display: 'flex', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginBottom: space.md }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: space.xs }}>
            <button aria-label="Previous month" data-month-prev onClick={() => setMonth(m => stepMonth(m, -1))} style={arrow}>‹</button>
            <div data-month style={{ ...text('heading'), color: colour.ink, minWidth: 132, textAlign: 'center' }}>{monthLabel(month)}</div>
            <button aria-label="Next month" data-month-next onClick={() => setMonth(m => stepMonth(m, 1))} style={arrow}>›</button>
          </div>
          <span style={{ flex: '1 1 auto' }} />
          <Button variant="secondary" onClick={() => { setData(null); load(true) }} style={{ width: 'auto' }} data-billing-refresh>Work it out again</Button>
          <Button variant="secondary" onClick={download} disabled={!data?.cases?.length || !!busy} style={{ width: 'auto' }} data-billing-export>
            {busy === 'xlsx' ? 'Making it…' : 'Download as spreadsheet'}
          </Button>
        </div>

        {error && <Banner tone="danger">{error}</Banner>}
        {data?.noPriceBook && <Banner tone="warning">The price lists have not been read into the portal — Admin → Price lists → Read it again. Nothing can be priced until then.</Banner>}
        {!data && !error && <Card style={{ padding: space.lg }}><Skeleton width="60%" /><div style={{ height: 10 }} /><Skeleton /></Card>}

        {data && (
          <>
            <div data-billing-totals style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fit, minmax(240px, 1fr))' : '1fr', gap: space.sm, marginBottom: space.lg }}>
              <Card style={{ padding: space.md }}>
                <div style={label}>{monthLabel(month)}</div>
                <div data-billing-total style={{ ...text('display'), color: colour.ink }}>{money(t.amount)}</div>
                <div style={{ ...text('caption'), color: colour.inkFaint }}>
                  {t.cases} case{t.cases === 1 ? '' : 's'} · {t.priced} of {t.lines} lines priced
                  {t.unpriced ? <b style={{ color: colour.warning }}> · {t.unpriced} not priced</b> : ''}
                  {t.notSent ? ` · ${t.notSent} not sent yet` : ''}
                </div>
                {t.commission != null && (
                  <div data-billing-commission style={{ ...text('caption'), color: colour.accentDeep, marginTop: 4 }}>
                    Our commission (est.) {money(t.commission)} on {t.commissionLines} line{t.commissionLines === 1 ? '' : 's'} with a rate in the commission rules
                  </div>
                )}
              </Card>
              <Totals title="By distributor" list={data.byDistributor} selected={dist} onPick={k => setDist(d => (d === k ? '' : k))} attr="data-billing-by-dist" />
              <Totals title="By hospital" list={data.byHospital} attr="data-billing-by-hospital" />
            </div>

            {dist && (
              <div style={{ ...text('caption'), color: colour.inkMuted, marginBottom: space.sm }}>
                Only cases with {distributorName(dist)} · <button onClick={() => setDist('')} style={linkStyle}>show every case</button>
              </div>
            )}

            {cases.length === 0 && (
              <EmptyState icon={IconFile} title={`No usages in ${monthLabel(month)}`} detail="Nothing scanned and saved for this month yet." />
            )}
            {cases.length > 0 && (desktop ? <CaseTable cases={cases} onOpen={setOpen} /> : <CaseCards cases={cases} onOpen={setOpen} />)}

            <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: space.lg }}>
              Priced from {data.priceBook?.file || 'the price lists'}{data.priceBook?.readAt ? `, read ${new Date(data.priceBook.readAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Hobart' })}` : ''}.
              {' '}Only lines that went to a distributor are priced, as they stand after any amendment. KT is priced from its RHH list at the RHH and its private list elsewhere;
              a code priced per hospital takes that hospital's price. Commission is an estimate — TechnoMed's rate × list price — shown only where the commission rules give the rate.
            </div>
          </>
        )}
        </>}
      </Body>
      {open && <CaseLines c={open} onClose={() => setOpen(null)} />}
    </Page>
  )
}

const label = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', marginBottom: 2 }
const linkStyle = { ...text('caption'), background: 'none', border: 'none', padding: 0, color: colour.accentDeep, cursor: 'pointer', textDecoration: 'underline' }
const arrow = {
  ...text('heading'), width: 36, height: 36, borderRadius: radius.pill, border: border.hairline,
  background: colour.surface, color: colour.navy, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
}

function Totals({ title, list, selected, onPick, attr }) {
  return (
    <Card style={{ padding: space.md }} {...{ [attr]: true }}>
      <div style={label}>{title}</div>
      {!list.length && <div style={{ ...text('caption'), color: colour.inkFaint }}>Nothing priced yet.</div>}
      {list.map(x => {
        const Tag = onPick ? 'button' : 'div'
        return (
          <Tag key={x.key} onClick={onPick ? () => onPick(x.key) : undefined}
            style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: space.sm, padding: '3px 0', border: 'none', background: 'transparent',
              textAlign: 'left', font: 'inherit', cursor: onPick ? 'pointer' : 'default', color: colour.ink }}>
            <span style={{ ...text(selected === x.key ? 'bodyStrong' : 'body'), minWidth: 0, overflowWrap: 'anywhere' }}>
              {x.name} <span style={{ ...text('caption'), color: colour.inkFaint }}>· {x.cases} case{x.cases === 1 ? '' : 's'}{x.priced < x.lines ? ` · ${x.lines - x.priced} not priced` : ''}</span>
            </span>
            <span style={{ ...text('bodyStrong'), whiteSpace: 'nowrap' }}>{money(x.amount)}</span>
          </Tag>
        )
      })}
    </Card>
  )
}

function PerDistributor({ c }) {
  if (!c.byDistributor.length) return <span style={{ ...text('caption'), color: colour.inkFaint }}>{c.notSent ? 'Not sent yet' : 'Nothing to bill'}</span>
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {c.byDistributor.map(d => (
        <span key={d.key} data-case-dist={d.key} style={{ ...text('caption'), padding: '1px 8px', borderRadius: radius.pill, whiteSpace: 'nowrap',
          background: d.priced < d.lines ? colour.warningSoft : colour.accentSoft, color: d.priced < d.lines ? colour.warning : colour.accentDeep,
          border: `1px solid ${d.priced < d.lines ? colour.warningLine : colour.accentSoft}` }}>
          {d.name} {money(d.amount)}{d.priced < d.lines ? ` · ${d.lines - d.priced} unpriced` : ''}
        </span>
      ))}
    </span>
  )
}

function CaseTable({ cases, onOpen }) {
  const th = { ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase', textAlign: 'left', padding: `${space.sm}px`, borderBottom: border.hairline, whiteSpace: 'nowrap', background: colour.surface }
  const td = { ...text('body'), padding: `${space.sm}px`, borderBottom: border.hairlineSoft, verticalAlign: 'top', overflowWrap: 'anywhere' }
  return (
    <div data-billing-table style={{ background: colour.surface, border: border.hairline, borderRadius: radius.card, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 900 }}>
        <colgroup>
          <col style={{ width: 96 }} /><col style={{ width: 130 }} /><col style={{ width: 110 }} /><col style={{ width: 80 }} />
          <col style={{ width: 160 }} /><col /><col style={{ width: 110 }} />
        </colgroup>
        <thead><tr>{['Date', 'Patient', 'Surgeon', 'Hospital', 'Systems', 'Per distributor', 'Total'].map(h => <th key={h} style={{ ...th, ...(h === 'Total' ? { textAlign: 'right' } : {}) }}>{h}</th>)}</tr></thead>
        <tbody>
          {cases.map(c => (
            <tr key={c.id} data-billing-case={c.id} onClick={() => onOpen(c)} style={{ cursor: 'pointer' }}>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(c.date)}</td>
              <td style={{ ...td, ...text('bodyStrong') }}>{c.patient || '—'}{c.amended && <span style={{ ...text('micro'), color: colour.inkFaint, marginLeft: 4 }}>AMENDED</span>}</td>
              <td style={td}>{c.surgeon || '—'}</td>
              <td style={td}>{c.hospitalName}</td>
              <td style={{ ...td, color: colour.inkMuted }}>{c.systems.join(', ') || c.procedure || '—'}</td>
              <td style={td}><PerDistributor c={c} /></td>
              <td style={{ ...td, ...text('bodyStrong'), textAlign: 'right', whiteSpace: 'nowrap' }}>{money(c.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CaseCards({ cases, onOpen }) {
  return (
    <div data-billing-cards style={{ display: 'grid', gap: space.sm }}>
      {cases.map(c => (
        <Card key={c.id} data-billing-case={c.id} onClick={() => onOpen(c)} style={{ padding: space.md, cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, alignItems: 'baseline' }}>
            <span style={{ ...text('bodyStrong'), color: colour.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{c.patient || 'No surname'} · {c.surgeon || 'surgeon?'}</span>
            <span style={{ ...text('heading'), color: colour.ink, whiteSpace: 'nowrap' }}>{money(c.total)}</span>
          </div>
          <div style={{ ...text('caption'), color: colour.inkMuted, marginTop: 2, overflowWrap: 'anywhere' }}>
            {[fmtDate(c.date), c.hospitalName, c.systems.join(', ') || c.procedure].filter(Boolean).join(' · ')}{c.amended ? ' · amended' : ''}
          </div>
          <div style={{ marginTop: space.sm }}><PerDistributor c={c} /></div>
        </Card>
      ))}
    </div>
  )
}

function CaseLines({ c, onClose }) {
  useBackLayer(true, onClose)
  const desktop = useIsDesktop()
  return (
    <Overlay>
      <div data-billing-sheet onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(4,39,70,0.32)', display: 'flex', alignItems: desktop ? 'center' : 'flex-end', justifyContent: 'center' }}>
        <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Case billing"
          style={{ background: colour.canvas, width: desktop ? 'min(920px, 94vw)' : '100%', maxHeight: '92dvh', overflowY: 'auto', overflowX: 'hidden',
            borderRadius: desktop ? radius.sheet : `${radius.sheet}px ${radius.sheet}px 0 0`, boxShadow: elevation.sheet, padding: space.lg, boxSizing: 'border-box',
            paddingBottom: `calc(${space.lg}px + env(safe-area-inset-bottom, 0px))` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.md, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...text('title'), color: colour.ink, overflowWrap: 'anywhere' }}>{c.patient || 'No surname'} · {c.surgeon || 'surgeon?'}</div>
              <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2, overflowWrap: 'anywhere' }}>
                {fmtDate(c.date)} {c.date.slice(0, 4)} · {c.hospitalName}{c.procedure ? ` · ${c.procedure}` : ''}{c.amended ? ' · priced as amended' : ''}
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" data-billing-close
              style={{ ...text('heading'), width: 40, height: 40, flexShrink: 0, borderRadius: radius.pill, border: border.hairline, background: colour.surface, color: colour.navy, cursor: 'pointer' }}>✕</button>
          </div>

          <div style={{ ...text('body'), color: colour.ink, marginTop: space.md }}>
            <b>{money(c.total)}</b> · {c.priced} of {c.used} lines priced
            {c.commission != null && <span style={{ color: colour.accentDeep }}> · our commission (est.) {money(c.commission)}</span>}
            {c.notSent ? <span style={{ color: colour.inkFaint }}> · {c.notSent} line{c.notSent === 1 ? '' : 's'} not sent to a distributor yet, not priced</span> : ''}
          </div>

          {c.byDistributor.map(d => (
            <section key={d.key} data-billing-dist={d.key} style={{ marginTop: space.lg }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm }}>
                <span style={{ ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase' }}>{d.name} · {d.priced} of {d.lines} priced</span>
                <span style={{ ...text('bodyStrong'), color: colour.ink }}>{money(d.amount)}</span>
              </div>
              <div style={{ display: 'grid', gap: space.xs }}>
                {c.lines.filter(l => l.distributorKey === d.key).map((l, i) => <Line key={i} l={l} />)}
              </div>
            </section>
          ))}

          <div style={{ marginTop: space.lg }}><Button variant="secondary" onClick={onClose}>Done</Button></div>
        </div>
      </div>
    </Overlay>
  )
}

function Line({ l }) {
  const ok = l.status === 'priced'
  return (
    <div data-billing-line={ok ? 'priced' : 'unpriced'}
      style={{ background: ok ? colour.surface : colour.warningSoft, border: `1px solid ${ok ? colour.line : colour.warningLine}`, borderRadius: radius.control, padding: `${space.sm}px ${space.md}px` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: space.sm }}>
        <span style={{ ...text('body'), color: colour.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{l.listDescription || l.description || 'No description'}{l.size ? ` · ${l.size}` : ''}</span>
        <span style={{ ...text('bodyStrong'), color: ok ? colour.ink : colour.warning, whiteSpace: 'nowrap' }}>{ok ? money(l.amount) : 'Not priced'}</span>
      </div>
      <div style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2, overflowWrap: 'anywhere' }}>
        {l.code || 'no code'}{l.codeAsRead ? ` (read as ${l.codeAsRead})` : ''} · qty {l.qty || '?'}
        {l.unit != null ? ` × ${money(l.unit)}` : ''}
        {l.listLabel ? ` · ${l.listLabel}${l.setting ? ` (${l.setting})` : ''}` : ''}
        {l.commission != null ? ` · commission ${Math.round(l.commissionRate * 1000) / 10}% ${money(l.commission)}` : ''}
      </div>
      {ok && l.included && <div data-included style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>In the cage's price — no charge of its own</div>}
      {ok && l.noCharge && <div data-no-charge style={{ ...text('caption'), color: colour.inkFaint, marginTop: 2 }}>No charge</div>}
      {!ok && <div data-unpriced-why style={{ ...text('caption'), color: colour.warning, marginTop: 2 }}>{l.why}</div>}
    </div>
  )
}
