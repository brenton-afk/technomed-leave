import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Page, Header, Body, Banner, EmptyState, Skeleton } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, card } from '../../design/tokens.js'
import { IconStock, IconSearch } from '../../design/icons.jsx'
import { useBackLayer } from '../../backButton.js'
import { useLiveRefresh } from '../../liveRefresh.js'
import { byCode, bySystem, sizeGrid, matchesStock, locName, hospitalOf, fieldOf, HOSPITALS } from '../../stock/model.js'
import { STATE, Sheet, QtyControl, AddStockSheet, LocOptions, PlaceDot, fieldStyle as fieldBase, labelStyle, btn, chip, when } from './parts.jsx'
// Every field 16px, so an iPhone never zooms (src/design/noZoom.test.js).
const fieldStyle = { ...fieldBase, fontSize: 16 }
import StockTake from './StockTake.jsx'

// ─── Kit → Stock on hand (Brent, 10 Dec 2026) ────────────────────────────────
// Built from the stock mock-ups (src/pages/admin/stock), on real data: every
// implant tray starts at its tray list, restock boxes / erectors / the office
// at what has been added. Everything is editable here, a usage or resupply
// changes it by itself, and a stocktake makes a count the truth. A draft —
// only those `mayUseDraft` lets in see it (the server answers 404 otherwise).
// The rules are in src/stock/model.js, the store in api/_stock.js.

const VIEWS = [['grid', 'Size grid'], ['list', 'List'], ['tray', 'By tray']]

function useApi(user) {
  return useCallback(async (what, body, query = '') => {
    const res = await fetch(`/api/guides?stock=${what}${query}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${user?.token || ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    let data = {}
    try { data = await res.json() } catch { data = {} }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Stock could not be reached — try again'), { status: res.status, current: data.current })
    return data
  }, [user?.token])
}

function StateChip({ state, children }) {
  const s = STATE[state] || STATE.ok
  return <span style={{ ...text('caption'), fontWeight: 600, color: s.ink, background: s.bg, border: `1px solid ${s.line}`, borderRadius: radius.pill, padding: '2px 8px', whiteSpace: 'nowrap' }}>{children}</span>
}

export default function StockOnHand({ user, onBack, fallback = null }) {
  const api = useApi(user)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false)
  const [system, setSystem] = useState(null)
  const [view, setView] = useState('grid')
  const [place, setPlace] = useState('all')
  const [q, setQ] = useState('')
  const [screen, setScreen] = useState(null) // 'moves' | 'unmatched'
  const [cell, setCell] = useState(null) // { title, keys }
  const [adding, setAdding] = useState(null)
  const [taking, setTaking] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await api('overview'))
      setError('')
    } catch (err) {
      if (err.status === 404) setDenied(true)
      else setError(err.message)
    }
  }, [api])
  useEffect(() => { load() }, [load])
  useLiveRefresh(load, [load])
  useBackLayer(!!system, () => setSystem(null))
  // A system, a list or the overview opens at its top, not where the last one was scrolled.
  useEffect(() => { document.querySelector('.tm-scroll')?.scrollTo?.(0, 0) }, [system, screen])
  useBackLayer(!!screen, () => setScreen(null))

  const patchRow = useCallback(row => {
    setData(d => {
      if (!d) return d
      const f = fieldOf(row.loc, row.key)
      const has = d.rows.some(r => fieldOf(r.loc, r.key) === f)
      return { ...d, rows: has ? d.rows.map(r => (fieldOf(r.loc, r.key) === f ? { ...r, ...row } : r)) : [...d.rows, { par: 0, ...row }] }
    })
  }, [])

  const derived = useMemo(() => {
    if (!data) return null
    const inPlace = r => {
      if (place === 'all') return true
      if (place.startsWith('trays:')) return r.loc.startsWith('tray:') && hospitalOf(r.loc, data.trays, data.places) === place.slice(6)
      return r.loc === place
    }
    const rows = data.rows.filter(inPlace)
    const codes = byCode(rows)
    const systems = bySystem(rows, data.items)
    const all = byCode(data.rows)
    const total = Object.values(all).reduce((n, c) => n + c.total, 0)
    const low = Object.values(all).filter(c => c.par > 0 && c.state !== 'ok').length
    return { rows, codes, systems, total, low }
  }, [data, place])

  if (denied) return fallback
  const title = system || (screen === 'moves' ? 'Movements' : screen === 'unmatched' ? 'Used, not found in stock' : 'Stock on hand')
  const back = system ? () => setSystem(null) : screen ? () => setScreen(null) : onBack

  const placeChips = data ? [
    ['all', 'All places'],
    ...['CLV', 'RHH', 'office'].filter(h => data.trays.some(t => t.at === h)).map(h => [`trays:${h}`, `${HOSPITALS[h]} trays`]),
    ...data.places.map(p => [`place:${p.id}`, p.name])
  ] : []
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)

  return (
    <Page>
      <Header eyebrow={system || screen ? 'Stock on hand' : 'Kit · draft'} title={title} onBack={back} compact={!!(system || screen)}
        subtitle={data && !system && !screen ? `${derived.total} implants on trays, restock and shelves · ${derived.low} lines below par${data.unmatched.length ? ` · ${data.unmatched.length} used, not found` : ''}` : undefined} />
      <Body>
        {error && <Banner tone="danger">{error}</Banner>}
        {!data && !error && <><Skeleton height={44} /><Skeleton height={120} /><Skeleton height={120} /></>}
        {data && screen === 'moves' && <Movements api={api} data={data} />}
        {data && screen === 'unmatched' && <Unmatched api={api} data={data} onDone={load} />}
        {data && !screen && (
          <>
            {!system && data.unmatched.length > 0 && (
              <Banner tone="warning" action={<button type="button" data-open-unmatched onClick={() => setScreen('unmatched')} style={btn(false)}>Sort them out</button>}>
                {data.unmatched.length} line{data.unmatched.length === 1 ? '' : 's'} from usages or resupplies the stock could not place.
              </Banner>
            )}
            <div style={{ display: 'flex', gap: space.sm, flexWrap: 'wrap', marginBottom: space.md }}>
              <button type="button" data-start-stocktake onClick={() => setTaking(true)} style={btn(true, { flex: '1 1 140px' })}>Start a stocktake</button>
              <button type="button" data-add-stock onClick={() => setAdding({})} style={btn(false, { flex: '1 1 110px' })}>Add stock</button>
              <button type="button" data-open-moves onClick={() => setScreen('moves')} style={btn(false, { flex: '1 1 110px' })}>Movements</button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: space.sm, ...card(), padding: '0 12px', marginBottom: space.sm }}>
              <span style={{ color: colour.inkFaint, display: 'inline-flex' }}><IconSearch size={18} /></span>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search code, description, system, size" aria-label="Search stock"
                style={{ ...fieldStyle, border: 0, padding: '11px 0', flex: 1, minWidth: 0 }} />
            </label>
            <div role="group" aria-label="Place" data-place-filter style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 4, marginBottom: space.md, WebkitOverflowScrolling: 'touch' }}>
              {placeChips.map(([id, label]) => <button type="button" key={id} aria-pressed={place === id} onClick={() => setPlace(id)} style={chip(place === id)}>{label}</button>)}
            </div>

            {words.length > 0 ? (
              <CodeList data={data} codes={Object.values(derived.codes).filter(c => matchesStock(words, data.items[c.key] || { code: c.key }, c.rows.map(r => locName(r.loc, data.trays, data.places)).join(' ')))}
                onOpen={c => setCell({ title: data.items[c.key]?.description || c.key, keys: [c.key] })} withSystem />
            ) : system ? (
              <SystemView data={data} system={system} codes={Object.values(derived.codes).filter(c => (data.items[c.key]?.system || 'Other') === system)}
                rows={derived.rows} view={view} setView={setView} onCell={setCell} />
            ) : (
              <Overview systems={derived.systems} onOpen={setSystem} />
            )}
          </>
        )}
      </Body>
      {cell && data && <CellSheet data={data} cell={cell} api={api} onSaved={patchRow} onClose={() => setCell(null)}
        onAdd={key => { setCell(null); setAdding({ key }) }} />}
      {adding && data && <AddStockSheet data={data} api={api} start={adding} onClose={() => setAdding(null)} onDone={load} />}
      {taking && data && <StockTake data={data} api={api} onClose={() => setTaking(false)} onDone={load} />}
    </Page>
  )
}

function Overview({ systems, onOpen }) {
  if (!systems.length) {
    return <EmptyState icon={IconStock} title="No implant stock yet" detail="Stock starts from the implant lines on the kit room's tray lists. Add stock to a restock box, erector or the office with Add stock." />
  }
  return (
    <div data-stock-systems style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))', gap: space.sm }}>
      {systems.map(s => (
        <button type="button" key={s.system} data-stock-system={s.system} onClick={() => onOpen(s.system)}
          style={{ ...card(), padding: space.md, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, font: 'inherit' }}>
          <span style={{ ...text('heading'), color: colour.ink, overflowWrap: 'anywhere' }}>{s.system}</span>
          <span style={{ ...text('caption'), color: colour.inkFaint }}>{s.total} on hand · par {s.par} · {s.lines} codes</span>
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {s.low > 0 && <StateChip state="low">{s.low} below par</StateChip>}
            {s.out > 0 && <StateChip state="out">{s.out} out</StateChip>}
            {!s.low && !s.out && <StateChip state="ok">All at par</StateChip>}
          </span>
        </button>
      ))}
    </div>
  )
}

function SystemView({ data, system, codes, rows, view, setView, onCell }) {
  const grid = useMemo(() => sizeGrid(codes, data.items), [codes, data.items])
  const hasGrid = grid.diameters.length > 0
  const shown = view === 'grid' && !hasGrid ? 'list' : view
  const others = codes.filter(c => { const m = data.items[c.key]; return !(m?.part === 'screw' && m.diameter != null && m.length != null) })
  return (
    <>
      <div role="group" aria-label="View" style={{ display: 'flex', background: colour.lineSoft, borderRadius: radius.control, padding: 3, marginBottom: space.md }}>
        {VIEWS.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={shown === id} disabled={id === 'grid' && !hasGrid} onClick={() => setView(id)}
            style={{ flex: 1, ...text('caption'), fontWeight: 600, minHeight: 36, border: 0, borderRadius: radius.control - 2, cursor: 'pointer', background: shown === id ? colour.surface : 'transparent', color: id === 'grid' && !hasGrid ? colour.inkFainter : colour.ink }}>{label}</button>
        ))}
      </div>
      {!codes.length && <EmptyState icon={IconStock} title="Nothing here" detail="No stock of this system at the place chosen." />}
      {shown === 'grid' && hasGrid && (
        <>
          <div style={{ ...card(), padding: space.md, overflowX: 'auto', marginBottom: space.md }} data-size-grid>
            <div style={{ display: 'grid', gridTemplateColumns: `44px repeat(${grid.lengths.length}, minmax(48px, 1fr))`, gap: 5, minWidth: 44 + grid.lengths.length * 53 }}>
              <div style={{ ...text('micro'), color: colour.inkFaint, alignSelf: 'end' }}>Ø \ L</div>
              {grid.lengths.map(l => <div key={l} style={{ ...text('caption'), fontWeight: 600, color: colour.inkFaint, textAlign: 'center' }}>{l}</div>)}
              {grid.diameters.map(d => (
                <React.Fragment key={d}>
                  <div style={{ ...text('bodyStrong'), display: 'flex', alignItems: 'center' }}>{d}</div>
                  {grid.lengths.map(l => {
                    const c = grid.cells[`${d}x${l}`]
                    if (!c) return <div key={l} />
                    const s = STATE[c.state]
                    return (
                      <button type="button" key={l} data-grid-cell={`${d}x${l}`} onClick={() => onCell({ title: `${system} ${d} × ${l}`, keys: c.codes.map(x => x.key) })}
                        aria-label={`${d} by ${l}: ${c.total} on hand, par ${c.par}`}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, padding: '8px 2px', borderRadius: radius.control, background: s.bg, border: `1px solid ${s.line}`, color: s.ink, cursor: 'pointer', font: 'inherit' }}>
                        <span style={{ ...text('heading') }}>{c.total}</span>
                        <span style={{ ...text('caption') }}>par {c.par}</span>
                      </button>
                    )
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: space.md, flexWrap: 'wrap', ...text('caption'), color: colour.inkFaint, marginBottom: space.md }}>
            {Object.entries(STATE).map(([k, s]) => <span key={k} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 3, background: s.bg, border: `1px solid ${s.line}` }} />{s.word}</span>)}
          </div>
          {others.length > 0 && <><div style={labelStyle}>Everything else</div><CodeList data={data} codes={others} onOpen={c => onCell({ title: data.items[c.key]?.description || c.key, keys: [c.key] })} /></>}
        </>
      )}
      {shown === 'list' && <CodeList data={data} codes={codes} onOpen={c => onCell({ title: data.items[c.key]?.description || c.key, keys: [c.key] })} />}
      {shown === 'tray' && <ByTray data={data} rows={rows.filter(r => (data.items[r.key]?.system || 'Other') === system)} onOpen={key => onCell({ title: data.items[key]?.description || key, keys: [key] })} />}
    </>
  )
}

function CodeList({ data, codes, onOpen, withSystem }) {
  const sorted = [...codes].sort((a, b) => {
    const ma = data.items[a.key] || {}; const mb = data.items[b.key] || {}
    return (withSystem ? String(ma.system).localeCompare(String(mb.system)) : 0) || (ma.diameter ?? 0) - (mb.diameter ?? 0) || (ma.length ?? 0) - (mb.length ?? 0) || String(ma.description).localeCompare(String(mb.description))
  }).slice(0, 300)
  if (!sorted.length) return <EmptyState icon={IconSearch} title="Nothing matches" />
  return (
    <div style={{ ...card(), overflow: 'hidden' }} data-code-list>
      {sorted.map((c, i) => {
        const m = data.items[c.key] || { code: c.key }
        return (
          <button type="button" key={c.key} data-code-row={c.key} onClick={() => onOpen(c)}
            style={{ display: 'flex', alignItems: 'center', gap: space.sm, width: '100%', padding: `${space.sm + 2}px ${space.md}px`, border: 0, borderTop: i ? border.hairlineSoft : 0, background: colour.surface, textAlign: 'left', cursor: 'pointer', font: 'inherit', minWidth: 0 }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', ...text('bodyStrong'), color: colour.ink, overflowWrap: 'anywhere' }}>{m.description || m.code}</span>
              <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>{m.code}{withSystem && m.system ? ` · ${m.system}` : ''} · {c.rows.length} place{c.rows.length === 1 ? '' : 's'}</span>
            </span>
            <span style={{ textAlign: 'right', flexShrink: 0 }}>
              <span style={{ display: 'block', ...text('heading'), color: STATE[c.state].ink }}>{c.total}</span>
              <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint }}>{c.par ? `par ${c.par}` : 'no par'}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function ByTray({ data, rows, onOpen }) {
  const groups = new Map()
  for (const r of rows) { if (!groups.has(r.loc)) groups.set(r.loc, []); groups.get(r.loc).push(r) }
  if (!groups.size) return <EmptyState icon={IconStock} title="Nothing here" />
  return [...groups.entries()].map(([loc, list]) => {
    const tray = data.trays.find(t => t.loc === loc)
    const counted = data.counted?.[loc]
    return (
      <div key={loc} data-by-tray={loc} style={{ ...card(), marginBottom: space.sm, overflow: 'hidden' }}>
        <div style={{ padding: `${space.sm}px ${space.md}px`, background: colour.lineSoft, display: 'flex', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
          <PlaceDot hospital={hospitalOf(loc, data.trays, data.places)} />
          <span style={{ ...text('bodyStrong'), flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{locName(loc, data.trays, data.places)}{tray ? ` · ${tray.kitName}` : ''}</span>
          <span style={{ ...text('caption'), color: colour.inkFaint }}>{counted ? `Counted ${when(counted.at)} · ${counted.by}` : 'Not counted yet'}</span>
        </div>
        {list.map(r => {
          const m = data.items[r.key] || { code: r.key }
          const st = r.qty <= 0 ? 'out' : r.qty < r.par ? 'low' : 'ok'
          return (
            <button type="button" key={r.key} onClick={() => onOpen(r.key)}
              style={{ display: 'flex', gap: space.sm, alignItems: 'center', width: '100%', padding: `${space.sm}px ${space.md}px`, border: 0, borderTop: border.hairlineSoft, background: colour.surface, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
              <span style={{ flex: 1, minWidth: 0, ...text('body'), overflowWrap: 'anywhere' }}>{m.description || m.code} <span style={{ color: colour.inkFaint }}>· {m.code}</span></span>
              <span style={{ ...text('bodyStrong'), color: STATE[st].ink, flexShrink: 0 }}>{r.qty}{r.par ? ` / ${r.par}` : ''}</span>
            </button>
          )
        })}
      </div>
    )
  })
}

/** Where a code (or a grid cell's codes) is, each place editable. */
function CellSheet({ data, cell, api, onSaved, onClose, onAdd }) {
  return (
    <Sheet title={cell.title} onClose={onClose} label="Where they are">
      {cell.keys.map(key => {
        const m = data.items[key] || { code: key }
        const here = data.rows.filter(r => r.key === key)
        const total = here.reduce((n, r) => n + r.qty, 0)
        const par = here.reduce((n, r) => n + r.par, 0)
        return (
          <div key={key} data-cell-code={key} style={{ marginBottom: space.lg }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap', marginBottom: space.sm }}>
              <span style={{ ...text('bodyStrong'), flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{m.description || m.code}</span>
              <span style={{ ...text('caption'), color: colour.inkFaint }}>{m.code} · {total} on hand{par ? ` · par ${par}` : ''}</span>
            </div>
            <div style={{ ...card(), overflow: 'hidden' }}>
              {here.map((r, i) => (
                <div key={r.loc} data-cell-row={r.loc} style={{ display: 'flex', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', padding: `${space.sm}px ${space.md}px`, borderTop: i ? border.hairlineSoft : 0 }}>
                  <span style={{ flex: '1 1 140px', minWidth: 0 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, ...text('body'), color: colour.ink, overflowWrap: 'anywhere' }}><PlaceDot hospital={hospitalOf(r.loc, data.trays, data.places)} />{locName(r.loc, data.trays, data.places)}</span>
                    <span style={{ display: 'block', ...text('caption'), color: colour.inkFaint }}>{r.par ? `par ${r.par}` : 'no par'}{r.by ? ` · ${r.by} ${when(r.at)}` : ''}</span>
                  </span>
                  <QtyControl row={r} api={api} onSaved={onSaved} />
                </div>
              ))}
            </div>
            <button type="button" onClick={() => onAdd(key)} style={{ ...btn(false), marginTop: space.sm, width: '100%' }}>Add some to another place</button>
          </div>
        )
      })}
    </Sheet>
  )
}

const KIND_WORD = { set: 'Changed', add: 'Added', usage: 'Used', resupply: 'Resupplied', take: 'Stocktake', unmatched: 'Used, not found', ignored: 'Left alone' }

function Movements({ api, data }) {
  const [system, setSystem] = useState('')
  const [loc, setLoc] = useState('')
  const [entries, setEntries] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setEntries(null)
    api('log', null, `${system ? `&system=${encodeURIComponent(system)}` : ''}${loc ? `&loc=${encodeURIComponent(loc)}` : ''}`)
      .then(d => { if (live) setEntries(d.entries || []) })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [api, system, loc])
  const systems = [...new Set(Object.values(data.items).map(i => i.system).filter(Boolean))].sort()
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: space.sm, marginBottom: space.md }}>
        <select value={system} onChange={e => setSystem(e.target.value)} aria-label="System" style={fieldStyle}>
          <option value="">Every system</option>
          {systems.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={loc} onChange={e => setLoc(e.target.value)} aria-label="Place" style={fieldStyle}>
          <option value="">Every place</option>
          <LocOptions data={data} />
        </select>
      </div>
      {error && <Banner tone="danger">{error}</Banner>}
      {!entries && !error && <Skeleton height={60} />}
      {entries && !entries.length && <EmptyState icon={IconStock} title="Nothing has changed yet" />}
      {entries && entries.length > 0 && (
        <div style={{ ...card(), overflow: 'hidden' }} data-movements>
          {entries.map((e, i) => (
            <div key={i} style={{ padding: `${space.sm}px ${space.md}px`, borderTop: i ? border.hairlineSoft : 0 }}>
              <div style={{ display: 'flex', gap: space.sm, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ ...text('bodyStrong'), flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{e.description || e.code}</span>
                <span style={{ ...text('bodyStrong'), color: e.to != null && e.from != null && e.to < e.from ? colour.danger : colour.accentDeep }}>
                  {e.from != null && e.to != null ? `${e.from} → ${e.to}` : e.qty ? `${e.qty}` : ''}
                </span>
              </div>
              <div style={{ ...text('caption'), color: colour.inkFaint, overflowWrap: 'anywhere' }}>
                {KIND_WORD[e.kind] || e.kind} · {e.place || ''}{e.code ? ` · ${e.code}` : ''} · {e.by} {when(e.at)}
                {e.why ? ` · ${e.why}` : ''}{e.surname ? ` (pt ${e.surname})` : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Unmatched({ api, data, onDone }) {
  const [picked, setPicked] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function act(u, op) {
    setBusy(u.id); setError('')
    try {
      await api('unmatched', { id: u.id, op, loc: picked[u.id] || '' })
      await onDone()
    } catch (err) { setError(err.message) }
    setBusy('')
  }
  if (!data.unmatched.length) return <EmptyState icon={IconStock} title="Nothing to sort out" detail="Every usage and resupply has found its place in the stock." />
  return (
    <>
      {error && <Banner tone="danger">{error}</Banner>}
      <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.md }}>
        A usage took something the stock did not hold there, or a resupply had nowhere to go. Say where it came from (or went), or leave it alone.
      </div>
      {data.unmatched.map(u => (
        <div key={u.id} data-unmatched={u.id} style={{ ...card(), padding: space.md, marginBottom: space.sm }}>
          <div style={{ display: 'flex', gap: space.sm, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span style={{ ...text('bodyStrong'), flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{u.description || u.code}</span>
            <span style={{ ...text('heading'), color: u.kind === 'resupply' ? colour.accentDeep : colour.danger }}>{u.kind === 'resupply' ? '+' : '−'}{u.qty}</span>
          </div>
          <div style={{ ...text('caption'), color: colour.inkFaint, marginBottom: space.sm }}>
            {u.code} · {u.kind === 'resupply' ? 'Resupply' : 'Usage'}{u.hospital ? ` at ${HOSPITALS[u.hospital] || u.hospital}` : ''}{u.surname ? ` · pt ${u.surname}` : ''} · {when(u.at)}
          </div>
          <select value={picked[u.id] || ''} onChange={e => setPicked(p => ({ ...p, [u.id]: e.target.value }))} aria-label={u.kind === 'resupply' ? 'Where it went' : 'Where it came from'} style={fieldStyle}>
            <option value="">{u.kind === 'resupply' ? 'Where it went…' : 'Where it came from…'}</option>
            <LocOptions data={data} />
          </select>
          <div style={{ display: 'flex', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
            <button type="button" disabled={!picked[u.id] || busy === u.id} onClick={() => act(u, 'place')} style={btn(true, { flex: '2 1 160px', opacity: picked[u.id] ? 1 : 0.5 })}>{u.kind === 'resupply' ? 'Put it there' : 'Take it from there'}</button>
            <button type="button" disabled={busy === u.id} onClick={() => act(u, 'ignore')} style={btn(false, { flex: '1 1 100px' })}>Leave it</button>
          </div>
        </div>
      ))}
    </>
  )
}


