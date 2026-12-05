import React, { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'
import { colour, text, space, radius, border, font, card } from './tokens.js'
import { IconChevron, IconBack } from './icons.jsx'

// ─── Layout primitives ────────────────────────────────────────────────────────
// Hubs and sub-views are built from these, so a new screen inherits the right
// spacing and type without re-deciding either. Section pages are lists of cards
// on purpose: a second tab bar inside a tab is what makes an app feel clunky.

/** The dark page header. `onBack` turns it into a sub-view header. */
/**
 * A layer that covers the whole screen, rendered outside the app shell.
 *
 * The portal is the entire point, and it is not tidiness. `.tm-scroll` carries
 * `-webkit-overflow-scrolling: touch`, which on iOS makes it a stacking context
 * of its own — so a `position: fixed` child of it with `zIndex: 3100` is ranked
 * only against its siblings *inside* that region, and cannot be raised above the
 * tab bar by any number at all. The camera's Retake and Use page buttons ended up
 * behind the tab bar with the scan finished and no way to accept it.
 *
 * It worked until the tab bar stopped being `position: fixed`, which is what
 * makes this worth a component: nothing about the overlay changed, and no z-index
 * in it was wrong. A layer rendered on `document.body` has no ancestor that can
 * scope it, so this cannot come back the next time the shell is rearranged.
 *
 * The child keeps its own `position: fixed` and background — this only decides
 * where in the document it lands.
 */
export function Overlay({ children }) {
  if (typeof document === 'undefined') return null
  return createPortal(children, document.body)
}

/**
 * @param {boolean} [compact]  Tighter, for a screen whose content is the point.
 *
 * The week is the case for it: the navy block carried an eyebrow, a display
 * title, a subtitle, a week switcher, the arrows and the day strip, and on a
 * laptop that was most of the screen before the first booking appeared. The
 * header is scaffolding; the bookings are the work.
 */
// ─── The logo's tiles, as a field across the band (Brent, 6 Nov 2026) ────────
// "The big blue band is pretty empty… some artwork built from our logo."
// Approved as Header A: the mark's own squares, in its four colours, scattered
// over the right of the band and fading towards the title. Fixed by a seed, so
// the pattern is the same on every visit and never shifts while the page polls.
const LOGO_TILES = ['#4fc6f5', '#2b98da', '#1d9a85', '#0b6470']

export function logoTiles({ count = 90, seed = 7 } = {}) {
  let s = seed
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 }
  const tiles = []
  for (let i = 0; i < count; i++) {
    const x = Math.pow(rnd(), 0.6)            // 0 at the left edge of the field, 1 at the right
    const big = rnd() > 0.85
    tiles.push({
      left: x * 100, top: rnd() * 100,
      size: big ? 22 + Math.round(rnd() * 16) : 6 + Math.round(rnd() * 10),
      colour: LOGO_TILES[i % LOGO_TILES.length],
      opacity: Number((0.2 + 0.7 * x * rnd()).toFixed(2))
    })
  }
  return tiles
}
const TILES = logoTiles()
// The phone's: fewer, smaller and faint, across the whole band — texture
// behind the (solid) buttons rather than a picture (Brent, 6 Nov 2026).
// The phone's: a burst in the top-right corner on a tidy grid (Brent, 6 Nov
// 2026: "I don't like the tiles randomness, can you focus them at the top
// right"). Biggest and closest-packed in the corner, smaller and sparser
// outwards, like the mark itself. Seeded, so it never moves.
export function cornerTiles({ step = 14, reach = 150, seed = 23 } = {}) {
  let s = seed
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 }
  const tiles = []
  const taken = new Set()
  const rows = Math.ceil(reach / step)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < rows; col++) {
      if (taken.has(`${row},${col}`)) continue
      const d = Math.hypot(col + 0.5, (row + 0.5) * 1.7) * step / reach   // 0 in the corner, 1 at the edge
      if (d >= 1) continue
      const keep = rnd()
      if (keep > 1.3 - d * 1.15) continue
      // Sizes vary like the mark's: now and then a double tile near the
      // corner, otherwise a square somewhere between small and the full cell.
      const double = d < 0.5 && rnd() > 0.72
        && !taken.has(`${row},${col + 1}`) && !taken.has(`${row + 1},${col}`)
      if (double) ['0,1', '1,0', '1,1'].forEach(k => {
        const [r, c] = k.split(',').map(Number)
        taken.add(`${row + r},${col + c}`)
      })
      const cell = double ? step * 2 : step
      const size = double
        ? cell - 4
        : Math.max(4, Math.round((step - 3) * (1 - d * 0.55) * (0.5 + rnd() * 0.55)))
      const inset = (cell - size) / 2
      tiles.push({
        right: col * step + inset + 6, top: row * step + inset + 8, size,
        colour: LOGO_TILES[(row + col * 3 + Math.floor(rnd() * 2)) % LOGO_TILES.length],
        opacity: Number((0.95 - d * 0.6).toFixed(2))
      })
    }
  }
  return tiles
}
const CORNER_TILES = cornerTiles()

// Pressed tin (Brent, 6 Nov 2026: "a little more visible … sort of embossed").
// Each tile is the navy itself, raised: lit from the top left, a bright edge
// there and a dark one bottom right, a soft shadow under it, and only a breath
// of the logo's colour — relief rather than paint, so it stays texture.
const EMBOSS = {
  boxShadow: [
    'inset 1px 1px 0 rgba(255,255,255,0.28)',
    'inset -1px -1px 0 rgba(0,0,0,0.45)',
    '1px 1.5px 2px rgba(0,0,0,0.45)',
    '-0.5px -0.5px 0 rgba(255,255,255,0.08)'
  ].join(', '),
  borderRadius: 2
}
const tinFace = hex => `linear-gradient(135deg, ${hex} 0%, ${hex}bb 60%, ${hex}88 100%)`

function BandArt({ subtle }) {
  if (subtle) {
    return (
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        {CORNER_TILES.map((t, i) => (
          <span key={i} style={{
            position: 'absolute', right: t.right, width: t.size, height: t.size,
            // Below the phone's status bar: the band runs up under the clock,
            // which hid the top rows on a real phone.
            top: `calc(env(safe-area-inset-top, 0px) + ${t.top}px)`,
            opacity: t.opacity, background: tinFace(t.colour), ...EMBOSS
          }} />
        ))}
      </div>
    )
  }
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '62%' }}>
        {TILES.map((t, i) => (
          <span key={i} style={{
            position: 'absolute', left: `${t.left}%`, top: `${t.top}%`, width: t.size, height: t.size,
            background: t.colour, opacity: t.opacity
          }} />
        ))}
      </div>
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(90deg, ${colour.navy} 0%, ${colour.navy} 36%, rgba(4,39,70,0) 78%)` }} />
    </div>
  )
}

/** Just the tile mark — the phone's band (Brent, 6 Nov 2026: the scattered tiles were too busy there). */
export function BandMark({ size = 40 }) {
  return <img src="/logo-mark.png" alt="TechnoMed" width={size} height={size} style={{ display: 'block' }} />
}

/** The wordmark, for a band that carries the brand (Cases). */
export function BandLogo({ height = 34 }) {
  return <img src="/logo-band.png" alt="TechnoMed — Surgical Solutions & Support" style={{ height, width: 'auto', display: 'block' }} />
}

// The band's face lift (Brent, 12 Nov 2026: "build some style into the whole
// portal, like we did with the front cases page"): every header gets the
// Cases band's treatment — a deep navy gradient and the logo's tiles pressed
// into the top-right corner. `art={false}` keeps a band plain.
export const BAND_GRADIENT = `linear-gradient(160deg, ${colour.navySoft} 0%, ${colour.navy} 48%, ${colour.navyDeep} 100%)`

// A control on the band: solid and raised, never see-through over the tiles.
export const BAND_RAISED = {
  background: colour.navySoft, color: 'white', border: '1px solid rgba(255,255,255,0.14)',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 2px 6px rgba(0,0,0,0.25)'
}

export function Header({ eyebrow, title, subtitle, onBack, right, children, compact, sticky, art: artGiven, logo, lead }) {
  const art = artGiven === undefined ? 'subtle' : artGiven
  return (
    // `tm-bleed` on the navy, `tm-measure` on what is written on it. On a wide
    // screen the bar reaches both edges of the window while the title lines up
    // with the content below it — a header inset from the edges reads as a
    // floating panel, and a title that drifts away from the column under it
    // reads as two pages.
    <div className="tm-bleed" style={{
      background: BAND_GRADIENT,
      ...(art ? { position: sticky ? 'sticky' : 'relative', overflow: 'hidden' } : {}),
      // Pinned to the top of the scrolling page where asked (the Cases week:
      // "if you scroll down on the desktop version, you don't lose the ability
      // to scroll the weeks"). One set of arrows that never leaves the screen,
      // rather than a second floating set.
      ...(sticky ? { position: 'sticky', top: 0, zIndex: 30 } : {}),
      // The inset first, then the normal spacing on top of it, so the eyebrow
      // always sits a clear 20px below the clock rather than at the very top of
      // the screen. The fallback is 0, not a guess at a notch: where env() is
      // unsupported there is no notch to avoid, and a guess would put a band of
      // empty navy across every desktop browser.
      padding: compact
        ? `calc(env(safe-area-inset-top, 0px) + ${space.md}px) ${space.lg}px ${space.sm}px`
        : `calc(env(safe-area-inset-top, 0px) + ${space.xl}px) ${space.lg}px ${space.lg}px`
    }}>
      {art && <BandArt subtle={art === 'subtle'} />}
      {logo && <div className="tm-measure" style={{ position: 'relative', marginBottom: space.sm }}>{logo}</div>}
      <div className="tm-measure" style={{ display: 'flex', alignItems: 'flex-start', gap: space.md, ...(art ? { position: 'relative' } : {}) }}>
        {onBack && (
          <button onClick={onBack} aria-label="Back"
            style={{
              width: 36, height: 36, marginTop: 2, flexShrink: 0,
              borderRadius: radius.pill, ...BAND_RAISED,
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
            }}>
            <IconBack size={18} />
          </button>
        )}
        {lead}
        <div style={{ minWidth: 0, flex: 1 }}>
          {eyebrow && (
            <div style={{ ...text('micro'), color: 'rgba(255,255,255,0.42)', textTransform: 'uppercase', marginBottom: 5 }}>
              {eyebrow}
            </div>
          )}
          <h1 style={{ ...text(compact ? 'title' : 'display'), color: 'white', margin: 0 }}>{title}</h1>
          {subtitle && (
            <div style={{ ...text('caption'), color: 'rgba(255,255,255,0.55)', marginTop: 5 }}>{subtitle}</div>
          )}
        </div>
        {right}
      </div>
      {children && (
        <div className="tm-measure" style={{ marginTop: compact ? space.sm : space.lg, ...(art ? { position: 'relative' } : {}) }}>
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * A screen.
 *
 * `className="tm-wide"` turns off the reading measure for screens that
 * genuinely want the whole window — a week laid out in columns needs every
 * pixel, and capping it leaves exactly the bands either side that the measure
 * was introduced to remove on screens of prose.
 */
export function Page({ children, style, className = '' }) {
  return (
    // `tm-page` is min-height:100%, not 100vh. #root is already exactly the
    // visible height, and measuring against the viewport a second time makes
    // every screen taller than the phone.
    <div className={`tm-page ${className}`.trim()}
      style={{ background: colour.canvas, fontFamily: font, ...style }}>
      {children}
    </div>
  )
}

export function Body({ children, style }) {
  return (
    <div className="tm-measure" style={{ padding: space.lg, ...style }}>{children}</div>
  )
}

/** Small uppercase label that separates groups of cards. */
export function SectionLabel({ children, style }) {
  return (
    <div style={{
      ...text('micro'), color: colour.inkFaint, textTransform: 'uppercase',
      margin: `${space.xl}px 0 ${space.sm}px`, ...style
    }}>
      {children}
    </div>
  )
}

// Icon tiles, one colour per kind of thing — the logo's own blues and teals,
// plus the grape leave already uses and an amber for money. A gradient and a
// soft inner light, like the case cards, rather than a flat pastel square.
export const ICON_TINTS = {
  teal: ['#22b39b', '#0f7566'],
  navy: ['#1d5a8c', '#042746'],
  sky: ['#4fc6f5', '#2b98da'],
  ocean: ['#2b98da', '#0b6470'],
  grape: ['#a24bbd', '#6f1d8a'],
  amber: ['#f0a43a', '#c46a12'],
  rose: ['#ef6b6b', '#c0392b'],
  slate: ['#8395a8', '#4a5d72']
}
export function IconTile({ icon: Icon, tint = 'teal', size = 38 }) {
  const [a, b] = ICON_TINTS[tint] || ICON_TINTS.teal
  return (
    <span aria-hidden="true" style={{
      width: size, height: size, borderRadius: Math.round(size * 0.3), flexShrink: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white',
      background: `linear-gradient(145deg, ${a} 0%, ${b} 100%)`,
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 6px rgba(4,39,70,0.18)'
    }}>
      {/* No icon is a blank tile, never a crashed screen (Events, 25 Nov 2026). */}
      {Icon && <Icon size={Math.round(size * 0.52)} />}
    </span>
  )
}

/**
 * A group of hub rows in one card, divided by hairlines — the way a settings
 * screen reads — instead of a stack of separate boxes (Brent, 12 Nov 2026).
 */
const InGroup = createContext(false)
export function NavGroup({ label, children, first }) {
  const rows = React.Children.toArray(children).filter(Boolean)
  if (!rows.length) return null
  return (
    <section style={{ marginTop: first ? 0 : space.lg }}>
      {label && <SectionLabel style={{ margin: `0 0 ${space.sm}px ${space.xs}px` }}>{label}</SectionLabel>}
      <div style={{ ...card(), overflow: 'hidden', boxShadow: elevationSoft }}>
        <InGroup.Provider value={true}>
          {rows.map((row, i) => (
            <React.Fragment key={row.key ?? i}>
              {i > 0 && <div aria-hidden="true" style={{ height: 1, background: colour.lineSoft, marginLeft: 70 }} />}
              {row}
            </React.Fragment>
          ))}
        </InGroup.Provider>
      </div>
    </section>
  )
}
const elevationSoft = '0 1px 2px rgba(4,39,70,0.04), 0 4px 14px rgba(4,39,70,0.05)'

/**
 * The building block of every hub: an icon, a label, a line of context, and a
 * chevron. Large enough to hit reliably in a corridor. Inside a NavGroup it is
 * a row of that card; on its own, a card of its own.
 */
export function NavCard({ icon: Icon, label, detail, badge, onClick, disabled, tone = 'default', tint }) {
  const grouped = useContext(InGroup)
  const t = tint || (tone === 'accent' ? 'teal' : 'slate')
  return (
    <button onClick={disabled ? undefined : onClick} disabled={disabled}
      style={{
        ...(grouped ? { background: colour.surface, border: 'none', borderRadius: 0 } : { ...card(), boxShadow: elevationSoft, marginBottom: space.sm }),
        width: '100%', display: 'flex', alignItems: 'center', gap: space.md,
        padding: `${space.md}px ${space.md}px`,
        textAlign: 'left', cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.55 : 1, font: 'inherit'
      }}>
      <IconTile icon={Icon} tint={t} />
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ ...text('bodyStrong'), color: colour.ink, display: 'block' }}>{label}</span>
        {detail && (
          <span style={{ ...text('caption'), color: colour.inkFaint, display: 'block', marginTop: 1 }}>{detail}</span>
        )}
      </span>
      {badge != null && badge !== 0 && (
        <span style={{
          ...text('micro'), background: colour.accent, color: 'white',
          borderRadius: radius.pill, padding: '3px 8px', flexShrink: 0
        }}>
          {badge}
        </span>
      )}
      <span style={{ color: colour.inkFainter, flexShrink: 0, display: 'flex' }}><IconChevron size={18} /></span>
    </button>
  )
}

/** A plain content card, for anything that isn't navigation. */
export function Card({ children, style, onClick, ...rest }) {
  const interactive = Boolean(onClick)
  return (
    <div {...rest} onClick={onClick} role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={interactive ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } : undefined}
      style={{
        ...card(), padding: space.md + 2, marginBottom: space.sm,
        cursor: interactive ? 'pointer' : 'default', ...style
      }}>
      {children}
    </div>
  )
}

// The names people reach for. Every Banner in the usage scanner asked for
// "error" or "warn", which are not tones — so an unknown name fell through to
// `info` and a failed distributor email was drawn as a friendly teal notice, in
// the same colour as the tips beside it. A silent fallback to the mildest
// possible styling is the wrong default for a component whose whole job is to
// say how much something matters, so the words are accepted instead.
const TONE_ALIASES = { warn: 'warning', error: 'danger', success: 'info' }

export function Banner({ tone = 'info', children, action }) {
  const tones = {
    info: { bg: colour.accentSoft, fg: colour.accentDeep, line: 'rgba(24,154,133,0.28)' },
    warning: { bg: colour.warningSoft, fg: colour.warning, line: colour.warningLine },
    danger: { bg: colour.dangerSoft, fg: colour.danger, line: colour.dangerLine }
  }
  const t = tones[tone] || tones[TONE_ALIASES[tone]] || tones.info
  return (
    <div style={{
      background: t.bg, border: `1px solid ${t.line}`, color: t.fg,
      borderRadius: radius.control, padding: `${space.md}px ${space.md}px`,
      marginBottom: space.md, ...text('caption')
    }}>
      {children}
      {action && <div style={{ marginTop: space.sm }}>{action}</div>}
    </div>
  )
}

export function Button({ children, onClick, variant = 'primary', disabled, style, ...rest }) {
  const variants = {
    primary: { background: `linear-gradient(180deg, #1fae97 0%, ${colour.accent} 55%, ${colour.accentDeep} 100%)`, color: 'white', border: 'none',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), 0 2px 8px rgba(15,117,102,0.28)' },
    secondary: { background: colour.surface, color: colour.navy, border: border.hairline, boxShadow: '0 1px 2px rgba(4,39,70,0.06)' },
    quiet: { background: 'transparent', color: colour.inkFaint, border: border.hairline },
    danger: { background: colour.dangerSoft, color: colour.danger, border: `1px solid ${colour.dangerLine}` }
  }
  return (
    <button {...rest} onClick={onClick} disabled={disabled}
      style={{
        ...variants[variant], ...text('bodyStrong'),
        width: '100%', padding: `${space.md + 1}px ${space.lg}px`,
        borderRadius: radius.control + 2, cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1, font: 'inherit', ...style
      }}>
      {children}
    </button>
  )
}

export function EmptyState({ icon: Icon, title, detail, action }) {
  return (
    <div style={{ ...card(), padding: `${space.xxxl}px ${space.xl}px`, textAlign: 'center' }}>
      {Icon && (
        <span style={{ color: colour.inkFainter, display: 'inline-flex', marginBottom: space.md }}>
          <Icon size={30} />
        </span>
      )}
      <div style={{ ...text('heading'), color: colour.ink, marginBottom: 4 }}>{title}</div>
      {detail && <div style={{ ...text('caption'), color: colour.inkFaint, lineHeight: 1.6 }}>{detail}</div>}
      {action && <div style={{ marginTop: space.lg }}>{action}</div>}
    </div>
  )
}

/** Skeleton line, for loading states that mirror the layout beneath them. */
export function Skeleton({ width = '100%', height = 12, style }) {
  return (
    <div style={{
      width, height, borderRadius: 5, background: colour.lineSoft,
      marginBottom: space.sm, ...style
    }} />
  )
}
