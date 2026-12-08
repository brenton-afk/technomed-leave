import React, { useEffect, useState } from 'react'
import { learnedSummary, PART_WORDS, MIN_CASES } from '../../usageParts.js'

// ─── Admin → Usage checks (Brent, 8 Dec 2026) ────────────────────────────────
// What the usage check has learned from earlier usages and from staff, "so you
// can see why it flags what it flags". Counts only — never a patient or case.

const pct = n => `${Math.round(n * 100)}%`

export default function UsageLearning({ user }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState('')

  useEffect(() => {
    fetch('/api/usage/agent?action=parts-learned', { headers: { Authorization: `Bearer ${user?.token || ''}` } })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Could not read what it has learned'); setData(d) })
      .catch(err => setError(err.message))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div style={{ padding: 16, color: '#b42318' }}>{error}</div>
  if (!data) return <div style={{ padding: 16, color: '#667085' }}>Loading…</div>
  const rows = learnedSummary(data.patterns, data.feedback)

  return (
    <div data-usage-learning style={{ padding: 16, maxWidth: 820 }}>
      <p style={{ fontSize: 14, color: '#344054', lineHeight: 1.5, marginTop: 0 }}>
        Every usage filed teaches the check what each system normally has. A part on at least 8 in 10 of
        {` ${MIN_CASES}`} or more earlier usages is <strong>usual</strong> — a usage without it is stopped until the
        form is scanned again or someone ticks that it is right. It judges by the same surgeon and kind of
        operation once there are enough of those. Each "it's right" softens a warning; each amendment that had
        to add the part makes it firmer. Relearned twice a day from the last 600 usages.
      </p>
      {rows.length === 0 && <div style={{ color: '#667085' }}>Nothing learned yet.</div>}
      {rows.map(r => (
        <div key={r.system} data-learned-system={r.system} style={{ border: '1px solid #e4e9ee', borderRadius: 12, marginBottom: 10, background: 'white' }}>
          <button type="button" onClick={() => setOpen(open === r.system ? '' : r.system)}
            style={{ width: '100%', textAlign: 'left', padding: '12px 14px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 700, color: '#042746' }}>
            {r.system} <span style={{ fontWeight: 400, color: '#667085', fontSize: 13 }}>· {r.cases} usage{r.cases === 1 ? '' : 's'}</span>
            {r.said.some(s => s.quiet) && <span style={{ marginLeft: 8, fontSize: 12, color: '#b45309' }}>softened</span>}
          </button>
          {open === r.system && (
            <div style={{ padding: '0 14px 12px' }}>
              {r.said.length > 0 && (
                <div data-learned-feedback style={{ fontSize: 13, color: '#344054', marginBottom: 10 }}>
                  {r.said.map(s => (
                    <div key={s.part}>
                      {PART_WORDS[s.part][1]}: staff said "it's right" {s.dismissed}×, amendments added them {s.confirmed}×
                      {s.quiet ? ' — now only a note' : ''}
                    </div>
                  ))}
                </div>
              )}
              {r.scopes.map(sc => (
                <div key={sc.key} style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: sc.enough ? '#042746' : '#98a2b3' }}>
                    {sc.words} · {sc.cases}{sc.enough ? '' : ' (not enough yet)'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {sc.parts.map(p => (
                      <span key={p.part} data-learned-part={p.part} style={{ fontSize: 12, padding: '3px 8px', borderRadius: 999,
                        background: p.usual ? '#e7f6f3' : '#f2f4f7', color: p.usual ? '#107569' : '#475467' }}>
                        {PART_WORDS[p.part][1]} {pct(p.share)}{p.usual ? ' ✓' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
