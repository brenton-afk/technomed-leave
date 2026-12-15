import React, { useEffect, useState } from 'react'
import { Page, Header, Body, NavCard, NavGroup, IconTile, SectionLabel, Banner } from '../design/Shell.jsx'
import { STAFF } from '../staffConfig.js'
import { isOfficeAdmin } from '../officeAccess.js'
import { useStockAccess } from '../stock/access.js'
import { colour, text, space, radius, border } from '../design/tokens.js'
import {
  IconKit, IconStock, IconFolder, IconTasks,
  IconClock, IconLeave, IconPayslip, IconLock, IconFile, IconLogout, IconAdmin, IconChart, IconChat, IconAlert, IconWallet
} from '../design/icons.jsx'

// ─── Section hubs ─────────────────────────────────────────────────────────────
// A hub is a list of cards, deliberately not a second tab bar. A tab bar inside
// a tab gives you two competing "where am I" signals, which is most of what
// makes an app feel cluttered.

export function KitHub({ user, onNavigate }) {
  // Kit is kit (Brent, 12 Nov 2026): Projects and Team leader moved to their
  // own homes. Resources came back here on 21 Nov 2026 (Brent).
  // Stock on hand (10 Dec 2026) is a draft: its card only when the server says so.
  const stock = useStockAccess(user)
  return (
    <Page>
      <Header eyebrow="Kit" title="Kit" subtitle="What's where, and what to bring" />
      <Body>
        <NavGroup first>
          <NavCard icon={IconKit} label="Kit Room" tint="teal"
            detail="What's where, across both hospitals"
            onClick={() => onNavigate({ tab: 'kit', sub: 'kitroom' })} />
          <NavCard icon={IconStock} label={stock ? 'Stock on hand' : 'Stock take'} tint="amber"
            detail={stock ? 'Implants on every tray, restock box and shelf — count, edit, see what moved' : 'Not set up yet'}
            onClick={() => onNavigate({ tab: 'kit', sub: 'stock' })} />
          <NavCard icon={IconFolder} label="Theatre guides" tint="ocean"
            detail="Field references and surgeon preference cards"
            onClick={() => onNavigate({ tab: 'kit', sub: 'guides' })} />
          <NavCard icon={IconFile} label="Resources" tint="grape"
            detail="ARTG, surgical techniques, rebate codes and tray lists per system"
            onClick={() => onNavigate({ tab: 'kit', sub: 'resources' })} />
        </NavGroup>
      </Body>
    </Page>
  )
}

// ─── Me (face lift, Brent 12 Nov 2026: "I don't like the blue band at the top
// with all the buttons … build some style into the whole portal, like we did
// with the front cases page") ────────────────────────────────────────────────
// The band carries who you are — your initials, name and role over the logo's
// tiles. The three things people open most sit under it as tiles; the rest is
// grouped into settings-style lists instead of a stack of separate boxes.

const initialsOf = name => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '·'

function Avatar({ name }) {
  return (
    <span aria-hidden="true" style={{
      width: 56, height: 56, borderRadius: radius.pill, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(145deg, #22b39b 0%, #0f7566 100%)', color: 'white', ...text('title'),
      boxShadow: '0 0 0 3px rgba(255,255,255,0.16), 0 4px 14px rgba(0,0,0,0.3)'
    }}>{initialsOf(name)}</span>
  )
}

function QuickTile({ icon, tint, label, badge, onClick }) {
  return (
    <button type="button" onClick={onClick} data-quick-tile={label} style={{
      position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: space.sm,
      padding: space.md, background: colour.surface, border: border.hairline, borderRadius: radius.card,
      boxShadow: '0 1px 2px rgba(4,39,70,0.04), 0 4px 14px rgba(4,39,70,0.05)', textAlign: 'left', minWidth: 0
    }}>
      <IconTile icon={icon} tint={tint} size={40} />
      <span style={{ ...text('bodyStrong'), color: colour.ink }}>{label}</span>
      {badge > 0 && (
        <span style={{ ...text('micro'), position: 'absolute', top: 10, right: 10, background: colour.danger, color: 'white', borderRadius: radius.pill, padding: '3px 8px' }}>
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  )
}

export function MeHub({ user, onNavigate, onLogout }) {
  // Me is personal only since 1 Dec 2026 (Brent, option B of the mock-ups):
  // your pay, your leave, your account. Events, policies, incidents and Admin
  // moved to the Office tab; Messages is gone ("we aren't using it"); patient
  // history and filed usage sheets went to Scan.
  const hasTimesheets = user?.staff?.hasTimesheets === true
  const me = STAFF.find(s => s.email === user?.email)
  const role = [user?.staff?.role || me?.role, me?.division].filter(Boolean).join(' · ') || 'Staff'
  const go = target => () => onNavigate(target)

  const first = hasTimesheets
    ? { icon: IconClock, tint: 'ocean', label: 'Timesheet', to: { tab: 'me', sub: 'timesheets' } }
    : { icon: IconPayslip, tint: 'slate', label: 'Payslips', to: { tab: 'me', sub: 'payslips' } }

  return (
    <Page>
      <Header lead={<Avatar name={user?.name} />} eyebrow={role} title={user?.name || 'You'} subtitle={user?.email} />
      <Body>
        <div data-quick-tiles style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: space.sm, marginBottom: space.lg, maxWidth: 560 }}>
          <QuickTile icon={first.icon} tint={first.tint} label={first.label} onClick={go(first.to)} />
          <QuickTile icon={IconLeave} tint="grape" label="My leave" onClick={go({ tab: 'me', sub: 'myleave' })} />
          <QuickTile icon={IconLeave} tint="teal" label="Apply" onClick={go({ tab: 'me', sub: 'leave' })} />
        </div>

        <NavGroup label="Pay and leave" first>
          {/* Only for the people who file one (Brent, 12 Nov 2026). */}
          {hasTimesheets && (
            <NavCard icon={IconClock} label="Timesheets" tint="ocean"
              detail="Fortnightly hours for payroll" onClick={go({ tab: 'me', sub: 'timesheets' })} />
          )}
          {/* Your leave coming up, from the portal and the Staff Leave calendar (Toni, 26 Nov 2026). */}
          <NavCard icon={IconLeave} label="My leave" tint="grape"
            detail="Your leave coming up — requested and approved" onClick={go({ tab: 'me', sub: 'myleave' })} />
          <NavCard icon={IconLeave} label="Apply for leave" tint="grape"
            detail="Annual, personal or TOIL" onClick={go({ tab: 'me', sub: 'leave' })} />
          {/* The weekend roster and swaps (Brent, 5 Dec 2026). */}
          <NavCard icon={IconClock} label="On-call swaps" tint="teal"
            detail="The weekend roster — swap or ask for cover" onClick={go({ tab: 'me', sub: 'oncall' })} />
          <NavCard icon={IconPayslip} label="Payslips" tint="slate"
            detail="Not set up yet" onClick={go({ tab: 'me', sub: 'payslips' })} />
        </NavGroup>

        <NavGroup label="Account">
          <NavCard icon={IconLock} label="Sign-in & Face ID" tint="navy"
            detail="Manage this device" onClick={go({ tab: 'me', sub: 'security' })} />
          <NavCard icon={IconLock} label="Notifications" tint="slate"
            detail="Alerts on your phone, on or off" onClick={go({ tab: 'me', sub: 'notifications' })} />
          <NavCard icon={IconLogout} label="Log out" tint="rose"
            detail={user?.email} onClick={onLogout} />
        </NavGroup>

        {/* Which version this phone is running; tapping reloads past any saved copy. */}
        <button type="button" onClick={() => { window.location.href = `/?r=${Date.now()}` }}
          style={{ display: 'block', width: '100%', marginTop: space.lg, background: 'none', border: 'none',
            cursor: 'pointer', textAlign: 'center', ...text('micro'), color: colour.inkFaint }}>
          Version {typeof __APP_COMMIT__ === 'undefined' ? 'dev' : __APP_COMMIT__}
          {typeof __APP_BUILT_AT__ === 'undefined' ? '' : ` · ${new Date(__APP_BUILT_AT__).toLocaleString('en-AU', {
            day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Hobart' })}`}
          {' · tap to refresh'}
        </button>
      </Body>
    </Page>
  )
}

/**
 * The Office tab (Brent, 1 Dec 2026, option B): what belongs to the business
 * rather than to you. Policies, incidents and events for everyone; Admin's
 * sections for admins, each one tap away; Treasury for whoever the server says.
 */
export function OfficeHub({ user, onNavigate, treasury = false, events = false }) {
  const go = target => () => onNavigate(target)
  const admin = user?.isAdmin === true
  // Office admin (Toni, 15 Dec 2026): the admin hub, tracker, billing and invoices only.
  const office = isOfficeAdmin(user?.email)
  const [pendingLeave, setPendingLeave] = useState(0)
  const [extras, setExtras] = useState({ commissions: false, stock: false })
  useEffect(() => {
    if (!admin) return
    const headers = { Authorization: `Bearer ${user?.token || ''}` }
    fetch('/api/admin/applications', { headers })
      .then(r => r.json()).then(d => setPendingLeave(Array.isArray(d?.pending) ? d.pending.length : 0)).catch(() => {})
    // Commissions and the stock preview only when the server says so (Brent alone).
    fetch('/api/xero/info?action=commission-access', { headers })
      .then(async r => {
        if (!r?.ok) return
        const j = await r.json().catch(() => ({}))
        setExtras({ commissions: true, stock: Boolean(j?.stock) })
      }).catch(() => {})
  }, [admin, user?.token])
  const [caseTracker, setCaseTracker] = useState(false)
  const [billing, setBilling] = useState(false)
  useEffect(() => {
    if (!user?.token) return
    fetch('/api/guides?ledger=access', { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => setCaseTracker(Boolean(r?.ok))).catch(() => {})
  }, [user?.token])
  // Case billing (Brent, 10 Dec 2026): only when the server answers 200.
  useEffect(() => {
    if (!office || !user?.token) return
    fetch('/api/guides?billing=access', { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => setBilling(Boolean(r?.ok))).catch(() => {})
  }, [office, user?.token])
  const section = id => go({ tab: 'admin', sub: id })

  return (
    <Page>
      <Header eyebrow="TechnoMed" title="Office" />
      <Body>
        {/* Grouped by job (Brent, 14 Dec 2026: Labels sat with the Case tracker
            under "For everyone" while Case billing was off in Money). Cases
            together, products together, money together; a group with nothing
            this person may see is left out. */}
        <NavGroup label="Team" first>
          {/* Meetings, their own section (Brent, 7 Dec 2026). */}
          <NavCard icon={IconChat} label="Meetings" tint="ocean"
            detail="Next agenda, start the meeting, past meetings and their actions" onClick={go({ tab: 'office', sub: 'meetings' })} />
          {/* Policies and procedures from Dropbox (Brent, 1 Dec 2026). */}
          <NavCard icon={IconFile} label="Policies & procedures" tint="navy"
            detail="Leave, WHS, accounts, EAP and more — read on your phone" onClick={go({ tab: 'office', sub: 'policies' })} />
          {/* Broken implants and instruments, kit problems, near misses (Brent, 1 Dec 2026). */}
          <NavCard icon={IconAlert} label="Incidents" tint="rose"
            detail="Report an incident — written up for the distributor" onClick={go({ tab: 'office', sub: 'incidents' })} />
          {/* Dinners, in-services and RSVPs (Brent, 25 Nov 2026). */}
          {events && (
            <NavCard icon={IconChat} label="Events" tint="teal"
              detail="Invitations, RSVPs, dietary and coffee orders, check-in" onClick={go({ tab: 'office', sub: 'events' })} />
          )}
        </NavGroup>

        {(caseTracker || billing || admin || office) && (
          <NavGroup label="Cases">
            {/* The Admin hub (Brent, 15 Dec 2026): cases, resupply, billing and Xero in one place. */}
            {office && (
              <NavCard icon={IconChart} label="Admin hub" tint="navy"
                detail="Resupply outstanding, commission owed, cases complete — and every admin tool" onClick={go({ tab: 'office', sub: 'adminhub' })} />
            )}
            {/* Case tracker (Brent, 10 Dec 2026): only when the server lets this person in. */}
            {caseTracker && (
              <NavCard icon={IconFile} label="Case tracker" tint="teal"
                detail="Every case, resupply and back order — Toni's booking sheet, live" onClick={go({ tab: 'office', sub: 'casetracker' })} />
            )}
            {/* Case billing (Brent, 10 Dec 2026): only when the server answers 200. */}
            {billing && (
              <NavCard icon={IconWallet} tint="amber" label="Case billing" detail="Every usage priced from the price lists — admins only" onClick={go({ tab: 'office', sub: 'billing' })} />
            )}
            {/* Invoices & POs for an office admin, who has no Admin section (Toni, 15 Dec 2026). */}
            {office && !admin && (
              <NavCard icon={IconWallet} tint="teal" label="Invoices, POs and quotes" detail="Xero drafts, Calvary POs, supplier quotes, accounts@" onClick={go({ tab: 'office', sub: 'invoices' })} />
            )}
            {admin && (
              <NavCard icon={IconChart} tint="slate" label="Usage checks" detail="What the portal has learned to expect on a usage" onClick={section('learning')} />
            )}
          </NavGroup>
        )}

        <NavGroup label="Products">
          {/* Label Studio for everyone (Brent, 10 Dec 2026). */}
          <NavCard icon={IconStock} label="Labels" tint="sky"
            detail="Implant labels — edit and print" onClick={go({ tab: 'office', sub: 'labels' })} />
          {extras.stock && (
            <NavCard icon={IconStock} tint="teal" label="Stock on hand (preview)" detail="The stock mock-ups to try — only you see this" onClick={section('stock')} />
          )}
        </NavGroup>

        {admin && (
          <div data-office-admin>
            <NavGroup label="Admin · approvals">
              <NavCard icon={IconLeave} tint="grape" label="Leave" detail="Applications to approve, decline, amend or cancel"
                badge={pendingLeave || undefined} onClick={section('leave')} />
              <NavCard icon={IconClock} tint="ocean" label="Timesheets" detail="Approve, try a timesheet as someone, check Xero setup" onClick={section('timesheets')} />
              <NavCard icon={IconClock} tint="teal" label="TOIL" detail="Balances and the ledger" onClick={section('toil')} />
            </NavGroup>
            <NavGroup label="Admin · money">
              <NavCard icon={IconWallet} tint="amber" label="Invoices & quotes" detail="POs, self-funding quotes, supplier quotes, sales reports" onClick={section('invoices')} />
              <NavCard icon={IconFile} tint="navy" label="Brainlab invoice" detail="Each month's AIRO and navigation cases" onClick={section('brainlab')} />
              <NavCard icon={IconFile} tint="teal" label="Price lists" detail="Every distributor's prices and rebate codes" onClick={section('prices')} />
              {extras.commissions && (
                <NavCard icon={IconChart} tint="navy" label="Commissions" detail="Worked out from Xero before the 1st" onClick={section('commissions')} />
              )}
            </NavGroup>
            <NavGroup label="Admin · email and system">
              <NavCard icon={IconChat} tint="sky" label="Supplier notices" detail="Who is told about bookings and loan sets" onClick={section('notices')} />
              <NavCard icon={IconFile} tint="slate" label="Sent email" detail="Every email the portal has sent" onClick={section('email')} />
              <NavCard icon={IconLock} tint="rose" label="Staff PINs" detail="Reset a PIN" onClick={section('pins')} />
              <NavCard icon={IconAdmin} tint="navy" label="System" detail="Xero, Dropbox and connections" onClick={section('system')} />
            </NavGroup>
          </div>
        )}

        {/* Only when the server has said this person may see it. */}
        {treasury && (
          <NavGroup label="Private">
            <NavCard icon={IconChart} label="Treasury" tint="amber"
              detail="Private · cash, ATO, Bitcoin and the trust" onClick={go({ tab: 'office', sub: 'treasury' })} />
          </NavGroup>
        )}
      </Body>
    </Page>
  )
}

/** A section that exists structurally but has nothing behind it yet. */
export function ComingSoonSection({ title, eyebrow, detail, icon: Icon, onBack }) {
  return (
    <Page>
      <Header eyebrow={eyebrow} title={title} onBack={onBack} />
      <Body>
        <div style={{ textAlign: 'center', padding: `${space.xxxl}px ${space.xl}px` }}>
          {Icon && (
            <span style={{ color: colour.inkFainter, display: 'inline-flex', marginBottom: space.md }}>
              <Icon size={34} />
            </span>
          )}
          <div style={{ ...text('heading'), color: colour.ink, marginBottom: 6 }}>Not set up yet</div>
          <div style={{ ...text('caption'), color: colour.inkFaint, lineHeight: 1.65, maxWidth: 320, margin: '0 auto' }}>
            {detail}
          </div>
        </div>
      </Body>
    </Page>
  )
}
