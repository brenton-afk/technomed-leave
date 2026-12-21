import React from 'react'
import { Overlay } from '../../design/Shell.jsx'
import { colour, text, space, radius, border, face } from '../../design/tokens.js'
import { useBackLayer } from '../../backButton.js'
import { looseLoanSets, traysAway } from '../../kit/loanSets.js'

// ─── Kit room settings (Brent, 21 Nov 2026, option C) ────────────────────────
// "Get rid of the two warnings/alerts at the top of the kit room page. Put
// them somewhere else." The stock-take progress and the hospital-email switch
// live here, behind the ⚙ on the kit room's band, with the courier numbers,
// reset, agreements and the movement history.

export default function KitSettings({ data, kits, busy, onClose, onEmails, onCouriers, onReset, onAgreements, onFill, onGoneBack, onBringBack, history }) {
  useBackLayer(true, onClose)
  const total = kits.length
  const checked = kits.filter(k => k.checkedAt).length
  const emailsOn = Boolean(data?.settings?.emailsOn)
  const anyAway = kits.some(k => k.away || Object.keys(k.trayAt || {}).length)
  // Loan sets still out (Brent, 13 Dec 2026: "check the kit room for loan
  // sets that haven't been tidied up"): every distributor loan set and TM
  // loan set away, the one whose case has passed marked.
  const loans = looseLoanSets(kits, data?.today || '').sort((a, b) => Number(b.stale) - Number(a.stale))
  // Trays gone on their own, to be brought back (Brent, 21 Dec 2026).
  const away = traysAway(kits, data?.today || '').sort((a, b) => Number(b.stale) - Number(a.stale))
  const PLACE = { CLV: 'Calvary', RHH: 'RHH', office: 'the office' }
  const fmt = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
  const row = { display: 'flex', alignItems: 'center', gap: space.sm, padding: `${space.md}px 0`, borderBottom: border.hairlineSoft }
  const btn = on => ({ ...text('caption'), fontWeight: 600, padding: '8px 12px', borderRadius: radius.pill, cursor: 'pointer', whiteSpace: 'nowrap', ...(on ? face.primary : face.secondary) })

  return (
    <Overlay>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,39,70,0.45)', zIndex: 3150, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <div role="dialog" aria-label="Kit room settings" className="tm-sheet" style={{
          background: colour.canvas, width: '100%', maxWidth: 520, borderRadius: `${radius.sheet}px ${radius.sheet}px 0 0`,
          display: 'flex', flexDirection: 'column', overflowX: 'hidden'
        }}>
          <div style={{ padding: space.md, borderBottom: border.hairline, display: 'flex', alignItems: 'baseline', gap: space.sm }}>
            <div style={{ flex: 1, ...text('heading'), color: colour.ink }}>Kit room settings</div>
            <button onClick={onClose} style={{ background: 'none', border: 'none', ...text('bodyStrong'), color: colour.inkFaint, cursor: 'pointer' }}>Close</button>
          </div>
          <div style={{ padding: `0 ${space.md}px ${space.md}px`, overflowY: 'auto', overflowX: 'hidden' }}>
            <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }} data-stocktake>
              <div style={{ ...text('bodyStrong'), color: colour.ink }}>Stock-take: {checked} of {total} hospital sets checked</div>
              <div style={{ height: 6, background: colour.lineSoft, borderRadius: radius.pill, overflow: 'hidden' }}>
                <div style={{ width: `${(checked / Math.max(total, 1)) * 100}%`, height: '100%', background: colour.accent }} />
              </div>
              <div style={{ ...text('caption'), color: colour.inkFaint }}>
                Open a system and tap <strong>It's here</strong> beside the trays you can see. A tray somewhere else: Move it to where it really is.
              </div>
            </div>
            <div style={{ ...row, flexWrap: 'wrap' }} data-hospital-emails>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ ...text('bodyStrong'), color: colour.ink }}>Hospital emails {emailsOn ? 'on' : 'off'}</div>
                <div style={{ ...text('caption'), color: colour.inkFaint }}>
                  {emailsOn ? 'Moves into a hospital email its loans team.'
                    : `Moves are recorded and show the email that would go, but nothing is sent${data?.isAdmin ? '. Turn them on once the stock-take is finished.' : ' until Brent or Erin turn them on.'}`}
                </div>
              </div>
              {data?.isAdmin && (emailsOn || checked === total) && (
                <button disabled={busy === 'emails'} onClick={() => onEmails(!emailsOn)} style={btn(!emailsOn)}>
                  {emailsOn ? 'Turn off' : 'Turn on'}
                </button>
              )}
            </div>
            {loans.length > 0 && (
              <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }} data-loan-sets-out>
                <div style={{ ...text('bodyStrong'), color: colour.ink }}>Loan sets out · {loans.length}</div>
                {loans.map(l => (
                  <div key={l.id} data-loan-set-out={l.id} data-stale={l.stale ? 'yes' : 'no'}
                    style={{ display: 'flex', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', padding: `${space.xs}px 0` }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ ...text('body'), color: colour.ink }}>{l.name} <span style={{ color: colour.inkMuted }}>at {PLACE[l.at] || l.at}</span></div>
                      <div style={{ ...text('caption'), color: l.stale ? colour.danger : colour.inkFaint, fontWeight: l.stale ? 600 : 400 }}>
                        {l.lastCase ? `${l.stale ? 'Its last case was' : 'Down for a case on'} ${fmt(l.lastCase)}` : 'No case on it'}{l.stale ? ' — has it gone back?' : ''}
                      </div>
                    </div>
                    {data?.canRemove && onGoneBack && (
                      <button data-loan-gone-back={l.id} disabled={busy === `gone:${l.id}`} onClick={() => onGoneBack(l)} style={btn(false)}>
                        {busy === `gone:${l.id}` ? '…' : l.kind === 'loan' ? 'Gone back — take it off' : 'Back at the office'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {away.length > 0 && (
              <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }} data-trays-away>
                <div style={{ ...text('bodyStrong'), color: colour.ink }}>Trays away from their set · {away.reduce((n, a) => n + a.trays.length, 0)}</div>
                {away.map(a => (
                  <div key={`${a.kitId}|${a.at}|${a.caseDate}|${a.surname}`} data-tray-away={a.kitId} data-stale={a.stale ? 'yes' : 'no'}
                    style={{ display: 'flex', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', padding: `${space.xs}px 0` }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ ...text('body'), color: colour.ink }}>
                        {a.system ? `${a.system} ` : ''}{a.trays.join(', ')} <span style={{ color: colour.inkMuted }}>at {PLACE[a.at] || a.at}</span>
                      </div>
                      <div style={{ ...text('caption'), color: colour.inkFaint }}>From the {a.kitName} set · lives at {PLACE[a.setAt] || a.setAt}</div>
                      <div style={{ ...text('caption'), color: a.stale ? colour.danger : colour.inkFaint, fontWeight: a.stale ? 600 : 400 }}>
                        {a.caseDate ? `${a.stale ? 'Its case was' : 'For a case on'} ${fmt(a.caseDate)}${a.surname ? ` · pt ${a.surname}` : ''}` : 'Not for a case'}{a.stale ? ' — needs to come back' : ''}
                      </div>
                    </div>
                    {onBringBack && (
                      <button data-bring-back={a.kitId} onClick={() => onBringBack(a)} style={btn(a.stale)}>Bring back</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {data?.canRemove && (
              <div style={{ ...row, flexWrap: 'wrap' }}>
                <button onClick={onCouriers} data-courier-numbers style={btn(false)}>Courier numbers</button>
                <button data-reset-all disabled={busy === 'reset' || !anyAway} onClick={onReset} style={btn(false)}>
                  {busy === 'reset' ? 'Resetting…' : 'Reset all trays to home'}
                </button>
                <button onClick={onAgreements} data-attach-agreements style={btn(false)}>Attach agreements from Dropbox</button>
                {onFill && <button onClick={onFill} data-fill-agreements style={btn(true)}>Fill from consignment agreements</button>}
              </div>
            )}
            {history}
          </div>
        </div>
      </div>
    </Overlay>
  )
}
