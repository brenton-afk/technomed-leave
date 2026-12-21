import React, { useState, useEffect, useCallback, useRef } from 'react'
import PinScreen from './pages/PinScreen.jsx'
import LockScreen from './pages/LockScreen.jsx'
import { trimCachedPlans } from './clinicalPlan/provider.js'
import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import Success from './pages/Success.jsx'
import Cases from './pages/Cases.jsx'
import { Screens, LazyScreen, prefetchScreens } from './lazyScreens.jsx'
// Loaded when opened rather than with the app — see lazyScreens.jsx.
const {
  LeaveForm, MyLeave, OnCall, Incidents, Policies, Meetings, KitRoom, Projects, TeamLeader, UsageScan, ScanTab, TheatreGuides, Chat, Timesheets,
  AdminPortal, FileBrowser, Resources, PatientHistory, Notifications
} = Screens
import FaceIdSetup from './pages/FaceIdSetup.jsx'
// Not in lazyScreens' list on purpose: that list is prefetched onto every
// signed-in phone, and the Treasury is one person's. Fetched only when opened.
const Treasury = React.lazy(() => import('./pages/treasury/Treasury.jsx'))
// Events (Brent, 25 Nov 2026): organisers in Me, guests at /e/{token} with no login.
const Events = React.lazy(() => import('./pages/events/Events.jsx'))
const LabelsPage = React.lazy(() => import('./labels/LabelsPage.jsx'))
// Case tracker (Brent, 10 Dec 2026): draft, gated by the server.
const CaseTracker = React.lazy(() => import('./pages/ledger/CaseTracker.jsx'))
const CaseBilling = React.lazy(() => import('./pages/billing/CaseBilling.jsx'))
const AdminHub = React.lazy(() => import('./pages/ledger/AdminHub.jsx'))
const OfficeInvoices = React.lazy(() => import('./pages/admin/OfficeInvoices.jsx'))
const OfficeBrainlab = React.lazy(() => import('./pages/admin/OfficeBrainlab.jsx'))
// The instrument projects sheet (Brent, 10 Dec 2026) — Brent and Ben only.
const InstrumentSheet = React.lazy(() => import('./pages/projects/InstrumentSheet.jsx'))
const GuestPage = React.lazy(() => import('./pages/events/GuestPage.jsx'))
const GUEST_TOKEN = typeof location !== 'undefined' ? (/^\/e\/([\w-]{16,40})\/?$/.exec(location.pathname) || [])[1] || null : null
const OPEN_ON_TREASURY = 'tm_open_treasury'
import { rememberUser } from './lastUser.js'
import { KitHub, MeHub, OfficeHub, ComingSoonSection } from './pages/Hubs.jsx'
import PromptBanner from './pages/PromptBanner.jsx'
import StockGate from './pages/stock/StockGate.jsx'
import RecordingBar from './pages/projects/RecordingBar.jsx'
import { colour, text, font, radius } from './design/tokens.js'
import { useIsDesktop } from './design/viewport.js'
import { isOfficeAdmin } from './officeAccess.js'
import {
  IconScan, IconCases, IconKit, IconMe, IconOffice, IconChat, IconTasks, IconFolder,
  IconStock, IconPayslip, IconLock, IconBack, IconFile, IconWallet
} from './design/icons.jsx'
import { useNewBuild, applyWhenSafe } from './appVersion.js'
import { useOnline } from './online.js'
import { useOfflineQueue, dismissChange } from './offlineQueue.js'
import NoticeSheet from './pages/cases/NoticeSheet.jsx'
import { isFrozenCopy, canonicalUrl } from './canonicalHost.js'
import { watchZoom, blockPinch } from './lockZoom.js'
import { weekdayName } from './clinicalPlan/week.js'
import { startBackButton, pushPage, replacePage, backTo } from './backButton.js'

// ─── Navigation ───────────────────────────────────────────────────────────────
// Five destinations, because a bottom bar stops being scannable past about five.
// The previous eight were each one tap away but none of them stood out, which is
// the failure mode this replaces.
//
// Depth is {tab, sub}: a tab shows its hub, a sub shows one screen with a back
// arrow. Still state rather than routes — the app has never had a router, and
// adding one for two levels would not earn its keep.

// Rows of their own in the computer's sidebar for Brent, Toni and Erin.
const SIDE_LINKS = [
  { sub: 'casetracker', label: 'Case tracker', Icon: IconFile },
  { sub: 'billing', label: 'Case billing', Icon: IconWallet }
]

const TABS = [
  { id: 'cases', label: 'Cases', Icon: IconCases },
  // Named for what it does on the device you are on. A laptop cannot scan a
  // usage form and never will — it gets the filed ones instead, which is the
  // half somebody at a desk wants.
  { id: 'scan', label: 'Scan', desktopLabel: 'Usage', Icon: IconScan },
  // Messages earns a tab now that it can reach a phone. It spent its first
  // weeks three taps deep inside Kit, next to stock and resources, which is
  // nowhere to put the thing meant to replace the WhatsApp group — nobody goes
  // looking in a kit menu for a conversation.
  // Layout of 12 Nov 2026 (Brent): Projects gets its own tab, Kit is only kit
  // (Kit room, Stock take, Theatre guides), Resources gets its own tab, and
  // Messages leaves the bar for its own app — until then it is a card at the
  // top of Me, which carries the unread badge. Resources moved into Kit beside
  // the Kit room, Stock take and Theatre guides (Brent, 21 Nov 2026) — five tabs.
  { id: 'projects', label: 'Projects', Icon: IconTasks },
  { id: 'kit', label: 'Kit', Icon: IconKit },
  // Office (Brent, 1 Dec 2026, option B): policies, incidents, events and
  // Admin — the business's, not yours. Me is personal only.
  { id: 'office', label: 'Office', Icon: IconOffice },
  { id: 'me', label: 'Me', Icon: IconMe }
  // Admin is deliberately not here any more. Five is the limit a bottom bar
  // stays scannable at, an admin is one of two people, and Admin has a card at
  // the top of Me — whereas Messages is for all nine, several times a day.
]

// Matches the server-side session TTL in api/_auth.js.
// Screens built on the new Header draw their own back arrow. Everything else
// predates it and gets a floating control instead, which avoids rewriting six
// working pages just to add one button.
const SELF_BACK = new Set([
  'resources', 'guides', 'messages', 'stock', 'usagefiles', 'patient', 'security',
  'notifications', 'payslips',
  // Migrated to design/Shell.jsx's Header, so they draw their own.
  'kitroom', 'projects', 'teamlead', 'timesheets', 'leave', 'treasury', 'events',
  'myleave', 'oncall', 'policies', 'incidents', 'meetings', 'labels', 'casetracker', 'instruments', 'billing', 'adminhub', 'invoices', 'brainlab'
])

// Matches the server-side session TTL in api/_auth.js.
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

// How long the admin portal stays open once unlocked. Long enough to do a
// round of approvals without being asked again, short enough that a laptop
// left on a bench is not an open payroll screen an hour later.
const ADMIN_UNLOCK_MS = 15 * 60 * 1000

// ─── The step-up into the admin portal ───────────────────────────────────────
// Off, asked for on 5 October 2026: "get rid of the log in for the admin
// portal for now, it's really annoying."
//
// Worth being exact about what this does and does not change, because the
// name makes it sound larger than it is.
//
// It does NOT open the admin portal to the team. Who may read or change
// anything in there is decided by requireAdmin() in api/_auth.js, which
// re-reads isAdmin from the roster on every request and does not care what
// the browser believes. Somebody who is not an admin gets a 403 whether this
// is on or off, and the data never reaches their device.
//
// What it removes is the *second* prompt for the two people who already are
// admins. The remaining control for them is the device lock — the phone's
// passcode or Face ID, the laptop's password — which is the same control
// standing in front of the rest of the app since the sign-in on open was
// dropped. The exposure it leaves is an unlocked, signed-in device belonging
// to Brent or Erin, in somebody else's hands.
//
// One flag, and everything behind it — the LockScreen, the 15-minute window,
// the unlock state — is left in place, so turning it back on is this line.
const ADMIN_STEP_UP = false

// localStorage, not sessionStorage. sessionStorage is emptied when the app is
// closed, and iOS closes an installed web app whenever it wants the memory —
// so the one-hour expiry was never what people were hitting. Every open was a
// fresh sign-in, which is why the app felt like it demanded a password to look
// at a case list and people went back to the Google calendar instead.
const STORE = 'tm_user'
const STAMP = 'tm_login_time'

/**
 * Saves the sign-in, and makes room for it if the phone's storage is full.
 *
 * It used to be two bare setItem calls. When the saved weeks had filled the
 * few MB an installed app gets, they threw, the person was let in anyway for
 * that launch, and the next open asked for the PIN again — every time, with
 * nothing on screen to say why. The sign-in matters more than any cached
 * week, so those go first.
 */
export function saveSession(userData) {
  const write = () => {
    localStorage.setItem(STORE, JSON.stringify(userData))
    localStorage.setItem(STAMP, Date.now().toString())
  }
  try {
    write()
  } catch {
    trimCachedPlans(0)
    try { write() } catch { /* storage blocked entirely: signed in for this launch only */ }
  }
  // Ask the phone to keep this app's storage rather than clear it when space
  // is short. Granted or not, nothing else depends on the answer.
  try { navigator.storage?.persist?.() } catch { /* not offered here */ }
}

function loadStoredSession() {
  const saved = localStorage.getItem(STORE)
  const loginTime = parseInt(localStorage.getItem(STAMP) || '0', 10)
  if (!saved || !loginTime) return null
  if (Date.now() - loginTime > SESSION_MAX_AGE_MS) return null
  try { return JSON.parse(saved) } catch { return null }
}

export default function App() {
  // Called here, above the early returns for the login and the success screens,
  // because a hook that runs on some renders and not others is not a hook.
  const desktop = useIsDesktop()
  // Whether a newer build has shipped since this tab was opened. Same reason for
  // being up here: the login screen is exactly where a stale tab tends to sit.
  const newBuild = useNewBuild()
  // A newer build is applied, not only offered — see applyWhenSafe.
  useEffect(() => (newBuild ? applyWhenSafe() : undefined), [newBuild])
  const online = useOnline()
  const [user, setUser] = useState(null)
  // Booking changes made with no signal, waiting to go. See offlineQueue.js.
  const pending = useOfflineQueue(user)
  // A session read back from the device, not yet unlocked on this launch.
  // When the admin portal was last unlocked on this device. Everything else
  // opens straight away; this is the one place worth a check, because it holds
  // everybody's pay, everybody's PINs and the system settings.
  const [adminUnlockedAt, setAdminUnlockedAt] = useState(0)
  const [unlockingAdmin, setUnlockingAdmin] = useState(false)
  // The number on the Messages tab. Below the state it reads and above every
  // early return, which is the only place both rules are satisfied.
  // Whether to show the Treasury card. Asked of the server, which answers 404
  // for everyone not on TREASURY_USERS — so for them nothing appears.
  const [treasuryAllowed, setTreasuryAllowed] = useState(false)
  useEffect(() => {
    setTreasuryAllowed(false)
    if (!user?.token) return
    let live = true
    fetch('/api/treasury?action=access', { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => { if (live) setTreasuryAllowed(r.ok) })
      .catch(() => {})
    return () => { live = false }
  }, [user?.token])
  // Whether to offer Events: admins and anyone organising an event.
  const [eventsAllowed, setEventsAllowed] = useState(false)
  useEffect(() => {
    setEventsAllowed(false)
    if (!user?.token) return
    let live = true
    fetch('/api/guides?events=access', { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => { if (live) setEventsAllowed(r.ok) })
      .catch(() => {})
    return () => { live = false }
  }, [user?.token])
  // "/?go=approvals" — the link in the leave email and notification — opens
  // Admin at its Leave section (Admin opens on a hub since 15 Nov 2026). Read once and then taken
  // off the address, so a reload does not keep landing there.
  const [nav, setNav] = useState(() => {
    try {
      const go = new URLSearchParams(window.location.search).get('go')
      if (go === 'approvals') {
        window.history.replaceState(null, '', window.location.pathname)
        return { tab: 'admin', sub: 'leave' }
      }
      // "/?go=oncall" — the link in every on-call swap notification and email.
      if (go === 'oncall') {
        window.history.replaceState(null, '', window.location.pathname)
        return { tab: 'me', sub: 'oncall' }
      }
      // The Treasury: "/?go=treasury", back from Xero ("?treasury=…"), or this
      // device set to open there. The server decides whether there is anything
      // to see; for anybody else the screen says so and offers the way back.
      const params = new URLSearchParams(window.location.search)
      // The address is tidied in an effect below, not here: an initialiser
      // runs twice under StrictMode, and the second run must still see it.
      if (go === 'treasury' || params.get('treasury')) {
        return { tab: 'office', sub: 'treasury', notice: params.get('treasury') || null }
      }
      try { if (localStorage.getItem(OPEN_ON_TREASURY) === '1') return { tab: 'office', sub: 'treasury' } } catch { /* storage blocked */ }
      // Back from Dropbox: the admin portal opens on System with the result.
      // The address keeps ?dropbox= until System has read it.
      if (new URLSearchParams(window.location.search).get('dropbox')) return { tab: 'admin', sub: null }
    } catch { /* no window in tests that do not need one */ }
    return { tab: 'cases', sub: null }
  })

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      if (params.get('go') === 'treasury' || params.get('treasury')) {
        window.history.replaceState(null, '', window.location.pathname)
      }
    } catch { /* no window */ }
  }, [])

  // ── The microphone ──
  //
  // "I want a voice option... like a speak function that says 'Hey TM Portal,
  // I want to add a booking'."
  //
  // On every screen, because the point of speaking a command is not having to
  // navigate to the right place first — a mic you have to find defeats itself.
  // It routes rather than acts: a booking and a list order need the week, so
  // they are handed to the Cases tab, which is already holding it. A reminder
  // and a task list item are self-contained and go straight out from here.
  const [micOpen, setMicOpen] = useState(false)
  const [spoken, setSpoken] = useState(null)
  const [said, setSaid] = useState('')
  const [submitted, setSubmitted] = useState(null)

  // An accidental pinch is remembered by an installed app across a relaunch,
  // so the morning starts slightly zoomed in with the right-hand controls off
  // the edge. Pinch stays available — this only straightens the page up on
  // the way back into it. See lockZoom.js.
  useEffect(() => watchZoom(), [])
  // And no pinch while in use, except on [data-zoomable] (Brent, 6 Nov 2026).
  useEffect(() => blockPinch(), [])

  useEffect(() => {
    // A phone that filled up before the cap existed gets its room back here.
    trimCachedPlans()
    const restored = loadStoredSession()
    if (!restored) { clearSession(); return }
    setUser(restored)
    // Straight in. No prompt.
    //
    // This used to ask for Face ID on every cold open, which is the thing
    // Brent kept reporting as "it makes me log in every time" — and he was
    // right that it buys nothing. The phone or laptop is already locked by
    // the operating system; a second check to look at a case list is a tax on
    // the ninety-nine opens where nothing is wrong.
    //
    // The session is still a session. Every endpoint still requires it, it
    // still expires, and it can still be revoked. What has gone is the local
    // prompt in front of it, which was never the thing protecting anything.
    //
    // The admin portal is different and still asks — see below. Step up where
    // the stakes are, rather than taxing every screen equally.
  }, [])

  // Every other screen, fetched in the background once somebody is signed in,
  // so the service worker has it before the next dead spot. See lazyScreens.jsx.
  useEffect(() => { if (user) prefetchScreens() }, [user])

  // Bookings@ read into Cases → Inbox in the background on opening (Brent,
  // 6 Nov 2026: "add the bookings so Mat can just log in and check them").
  // Cards only, waiting for a tap; the server skips it if anyone checked in
  // the last ten minutes, and a failure here is silent — the Inbox checks again.
  useEffect(() => {
    if (!user?.token || typeof fetch !== 'function') return
    fetch('/api/calendar/today?action=ingest&background=1', {
      method: 'POST', headers: { Authorization: `Bearer ${user.token}` }
    }).catch(() => {})
  }, [user?.token])

  // The stored login time is checked, not just written, so a session really does
  // expire after its hour.
  useEffect(() => {
    if (!user) return
    const timer = setInterval(() => { if (!loadStoredSession()) handleLogout() }, 60 * 1000)
    return () => clearInterval(timer)
  }, [user])

  function clearSession() {
    localStorage.removeItem(STORE)
    localStorage.removeItem(STAMP)
  }

  function handleLogin(userData) {
    setUser(userData)
    // Every route in — PIN, first-time setup, passkey — arrives here, so this is
    // the one place the device's person is recorded.
    rememberUser(userData.email)
    saveSession(userData)
    replacePage({ tab: 'cases', sub: null })
    setNav({ tab: 'cases', sub: null })
  }

  function handleLogout() {
    const token = user?.token
    setUser(null)
    replacePage({ tab: 'cases', sub: null })
    setNav({ tab: 'cases', sub: null })
    clearSession()
    if (token) {
      fetch('/api/auth/pin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout', token })
      }).catch(() => {})
    }
  }

  /** Opening the admin portal asks for Face ID, unless it did so recently. */
  const openAdmin = useCallback(() => {
    // Turned off for now — see ADMIN_STEP_UP. The server still refuses a
    // non-admin; this was the second ask for the two people who are.
    if (!ADMIN_STEP_UP) return true
    if (Date.now() - adminUnlockedAt < ADMIN_UNLOCK_MS) return true
    setUnlockingAdmin(true)
    return false
  }, [adminUnlockedAt])

  const navigate = useCallback(target => {
    // Going anywhere clears the leave confirmation. Without this it shows in
    // place of whatever tab you tapped, which is the trapped screen again
    // wearing a different hat.
    setSubmitted(null)
    const next = movedTarget(typeof target === 'string' ? { tab: target, sub: null } : { sub: null, ...target })
    // Asked for on the way in rather than inside, so the portal never renders
    // behind the prompt.
    if (next.tab === 'admin' && !openAdmin()) return
    pushPage(next)
    setNav(next)
    window.scrollTo?.(0, 0)
  }, [openAdmin])

  // The phone's back button walks back through the pages (src/backButton.js).
  useEffect(() => startBackButton(nav, page => { setSubmitted(null); setNav(page) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [])

  const navRef = useRef(nav)
  navRef.current = nav
  const back = useCallback(() => {
    // A screen opened from the Admin hub goes back to the hub, not to Office
    // (Brent, 16 Dec 2026: "its not laid out well").
    const from = navRef.current.from
    const hub = from === 'adminhub' ? { tab: 'office', sub: 'adminhub' }
      : from === 'billing' ? { tab: 'office', sub: 'billing', from: 'adminhub' }
        : { tab: navRef.current.tab, sub: null }
    if (!backTo(hub)) setNav(hub)
  }, [])

  // A guest's invitation link opens the guest page, signed in or not.
  if (GUEST_TOKEN) return <React.Suspense fallback={null}><GuestPage token={GUEST_TOKEN} /></React.Suspense>
  if (!user) return <PinScreen onLogin={handleLogin} />

  // The administration side, and only it. Face ID or the PIN, once, and then
  // it stays open for a while — a check on every tap inside the portal would
  // be the same mistake one level down.
  if (unlockingAdmin) {
    return (
      <LockScreen
        user={user}
        reason="The admin portal holds everybody's pay and PINs."
        onUnlock={() => { setAdminUnlockedAt(Date.now()); setUnlockingAdmin(false) }}
        // Dismiss, not sign out.
        //
        // This used to call handleLogout(), and that is the whole reason the
        // admin prompt was reported as "really annoying" and as "it's still
        // asking for a passcode" after the prompt itself was turned off. The
        // button offering an alternative to Face ID destroyed the session
        // instead: tap it, and the thirty-day sign-in was gone, the app
        // dropped to the PIN screen, and the PIN screen auto-fires the passkey
        // — which is the iOS passcode sheet. Every reach for the gentler
        // option cost a full sign-in.
        //
        // Unreachable today with ADMIN_STEP_UP off, and fixed anyway: a trap
        // left behind a flag is a trap waiting for whoever flips it back.
        onUsePin={() => setUnlockingAdmin(false)}
        onCancel={() => { setUnlockingAdmin(false); navigate({ tab: 'cases' }) }} />
    )
  }

  const tabs = TABS.filter(t => !t.adminOnly || user.isAdmin)
  const sideLinks = isOfficeAdmin(user.email) ? SIDE_LINKS : []

  /**
   * A command somebody has read and tapped.
   *
   * Two of the four are self-contained and go straight out from here. The other
   * two need the week — which booking is "we're second tomorrow" about — so
   * they are handed to the Cases tab, which already has it loaded.
   */
  async function actOnSpoken(heard) {
    const command = heard?.command
    setMicOpen(false)
    if (!command) return

    const auth = {
      'Content-Type': 'application/json',
      ...(user?.token ? { Authorization: `Bearer ${user.token}` } : {})
    }

    if (command.intent === 'booking' || command.intent === 'listOrder') {
      setSpoken(heard)
      navigate({ tab: 'cases' })
      return
    }

    try {
      if (command.intent === 'reminder') {
        const res = await fetch('/api/calendar/today?action=task', {
          method: 'POST', headers: auth, body: JSON.stringify(command.reminder)
        })
        const body = await res.json()
        if (body.error) throw new Error(body.error)
        setSaid('Task added to the day.')
      }

      if (command.intent === 'todo') {
        const res = await fetch('/api/meetings/agent?action=add-task', {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ ...command.todo, addedByEmail: user?.email || null })
        })
        const body = await res.json()
        if (body.error) throw new Error(body.error)
        setSaid('Added to the task list.')
      }
    } catch (err) {
      setSaid(err.message || 'That did not go through.')
    }
  }

  function renderContent() {
    // Shown in place of whatever tab you were on, rather than above the whole
    // shell. It used to be an early return, which took the bottom navigation
    // off the screen with it — so after filing a week's leave the only way
    // out was one button, and that button was mislabelled. The tabs are the
    // way out of everything else in the app; there is no reason for this to
    // be the exception.
    if (submitted) {
      return (
        <Success
          form={submitted}
          onDone={() => { setSubmitted(null); navigate({ tab: 'me' }) }}
          onAnother={() => { setSubmitted(null); navigate({ tab: 'me', sub: 'leave' }) }} />
      )
    }

    const { tab, sub } = renderTarget(nav, user)

    // Team leader lives with the cases it is about (Brent, 12 Nov 2026).
    if (tab === 'cases' && sub === 'teamlead') return <TeamLeader user={user} onBack={back} />

    if (tab === 'cases') {
      // Both readings of the bookings calendar, and the switch between them.
      // The calendar view used to sit in the Kit tab, which is neither where
      // anyone looked for it nor anything to do with kit.
      return (
        <>
          <FaceIdSetup user={user} />
          <Cases user={user} promptBanner={<PromptBanner user={user} onNavigate={navigate} />}
            spoken={spoken} onSpokenDone={() => setSpoken(null)} onNavigate={navigate} />
        </>
      )
    }

    if (tab === 'scan') {
      // Patient history and filed usage sheets, moved from Me (Brent, 1 Dec 2026).
      if (sub === 'usagefiles') return <FileBrowser user={user} root="usage" eyebrow="Scan" title="Filed usage" onBack={back} />
      if (sub === 'patient') return <PatientHistory user={user} onBack={back} />
      return <ScanTab user={user} onNavigate={navigate} />
    }

    if (tab === 'projects') {
      if (sub === 'instruments') return <React.Suspense fallback={null}><InstrumentSheet user={user} onBack={back} /></React.Suspense>
      return <Projects user={user} onNavigate={navigate} />
    }

    if (tab === 'kit') {
      switch (sub) {
        case 'kitroom': return <KitRoom user={user} onBack={back} openKit={nav.kit} openFocus={nav.focus} />
        case 'guides':
          return <TheatreGuides user={user} onBack={back} />
        // One card per system: ARTG, technique, rebate codes, tray list — in
        // Kit since 21 Nov 2026 (Brent), its own tab before.
        case 'resources':
          return <Resources user={user} onBack={back} onOpenKit={id => navigate({ tab: 'kit', sub: 'kitroom', kit: id, focus: 'trays' })} />
        // Stock on hand (a draft — src/pages/stock/StockGate.jsx decides who sees it).
        case 'stock':
          return <StockGate user={user} onBack={back} />
        default: return <KitHub user={user} onNavigate={navigate} />
      }
    }

    if (tab === 'office') {
      switch (sub) {
        // Report an incident (Brent, 1 Dec 2026).
        case 'incidents': return <Incidents user={user} onBack={back} />
        // Label Studio, for everyone (Brent, 10 Dec 2026).
        case 'labels': return <LabelsPage user={user} onBack={back} />
        // Case tracker, Toni's booking spreadsheet live (Brent, 10 Dec 2026).
        case 'casetracker': return <CaseTracker key={nav.view || ''} user={user} onBack={back} startTab={nav.view || 'cases'} />
        // The Admin hub and Invoices for admins and office admins (Brent, 15 Dec 2026).
        case 'adminhub': return <AdminHub user={user} onBack={back} onNavigate={navigate} />
        case 'invoices': return <OfficeInvoices user={user} onBack={back} />
        case 'brainlab': return <OfficeBrainlab user={user} onBack={back} />
        // Case billing, every usage line priced from the price lists (Brent, 10 Dec 2026).
        case 'billing': return <CaseBilling user={user} onBack={back}
          onOpenInvoices={() => navigate({ tab: 'office', sub: 'invoices', from: 'billing' })} />
        // Policies and procedures from Dropbox (Brent, 1 Dec 2026).
        case 'policies': return <Policies user={user} onBack={back} />
        // Meetings, out of Projects into a section of their own (Brent, 7 Dec 2026).
        case 'meetings': return <Meetings key={nav.meeting || ''} user={user} onBack={back} openMeeting={nav.meeting || ''} />
        case 'treasury':
          return <Treasury user={user} notice={nav.notice} onBack={back} />
        case 'events':
          return <Events user={user} onBack={back} />
        default: return <OfficeHub user={user} onNavigate={navigate} treasury={treasuryAllowed} events={eventsAllowed} />
      }
    }

    if (tab === 'me') {
      switch (sub) {
        case 'timesheets': return <Timesheets user={user} onBack={back} />
        case 'leave': return <LeaveForm user={user} onSuccess={setSubmitted} onBack={back} />
        // Your leave coming up, requested and approved (Toni, 26 Nov 2026).
        case 'oncall': return <OnCall user={user} onBack={back} />
        case 'myleave': return <MyLeave user={user} onBack={back} onApply={() => navigate({ tab: 'me', sub: 'leave' })} />
        case 'notifications':
          return <Notifications user={user} onBack={back} />
        case 'security':
          return <ComingSoonSection eyebrow="Account" title="Sign-in & Face ID" icon={IconLock} onBack={back}
            detail="Face ID is offered on the case plan the first time you sign in on a device. Managing enrolled devices from here is next." />
        case 'payslips':
          return <ComingSoonSection eyebrow="Pay" title="Payslips" icon={IconPayslip} onBack={back}
            detail="Pay run history appears here once Xero payslip access is enabled." />
        default: return <MeHub user={user} onNavigate={navigate} onLogout={handleLogout} />
      }
    }

    if (tab === 'admin') return <AdminPortal user={user} section={nav.sub} onExit={() => { const hub = nav.from === 'adminhub' ? { tab: 'office', sub: 'adminhub' } : { tab: 'office', sub: null }; if (!backTo(hub)) setNav(hub) }} />

    return null
  }

  return (
    <div className="tm-shell" style={{ background: colour.canvas, fontFamily: font }}>
      <ShellOn />
      <div className="tm-status-cover" aria-hidden="true" data-status-cover />
      {/* Every Admin section draws its own back arrow in its Header (Brent, 10 Dec 2026: two circles on Price lists). */}
      {nav.sub && nav.tab !== 'admin' && !SELF_BACK.has(nav.sub) && (
        <button onClick={back} aria-label="Back"
          style={{
            position: 'fixed', top: 'calc(14px + env(safe-area-inset-top, 0px))', left: 14, zIndex: 120,
            width: 36, height: 36, borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.14)',
            color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', backdropFilter: 'blur(6px)'
          }}>
          <IconBack size={19} />
        </button>
      )}

      {/* A build shipped while this tab was open. Said here, and applied by
          itself a minute later (or on coming back to the tab) unless somebody
          is typing. See applyWhenSafe in appVersion.js. */}
      {/* A deployment URL keeps working and never updates. It is
          indistinguishable from the real app until somebody notices a feature
          is missing, which is how one person could see a rep's name on a case
          and another could not. Said once, plainly, with the way out. */}
      {isFrozenCopy() && (
        <a href={canonicalUrl()}
          style={{
            position: 'fixed', zIndex: 140, left: 0, right: 0,
            top: 'env(safe-area-inset-top, 0px)',
            display: 'block', textAlign: 'center', textDecoration: 'none',
            padding: '10px 16px', background: colour.warning, color: 'white',
            fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700
          }}>
          This is an old copy of the app — tap to open the current one
        </a>
      )}

      {newBuild && (
        <button onClick={() => window.location.reload()}
          style={{
            position: 'fixed', zIndex: 130, left: '50%', transform: 'translateX(-50%)',
            top: 'calc(10px + env(safe-area-inset-top, 0px))',
            display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
            padding: '8px 16px', minHeight: 40, borderRadius: 999,
            border: 'none', background: colour.accent, color: 'white',
            boxShadow: '0 4px 16px rgba(0,0,0,0.22)',
            fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700
          }}>
          Portal updated — reloading in a moment (tap to reload now)
        </button>
      )}

      {/* What a spoken command did, said once and then gone. */}
      {said && (
        <button onClick={() => setSaid('')}
          style={{
            position: 'fixed', zIndex: 140, left: '50%', transform: 'translateX(-50%)',
            top: 'calc(10px + env(safe-area-inset-top, 0px))',
            padding: '8px 16px', minHeight: 40, borderRadius: 999,
            border: 'none', background: colour.navy, color: 'white',
            boxShadow: '0 4px 16px rgba(0,0,0,0.22)',
            fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, cursor: 'pointer'
          }}>
          {said}
        </button>
      )}

      {/* The one scrolling region. The tab bar is a sibling below it rather than
          something this has to leave room for, so there is no clearance to keep
          in step with the bar's height. */}
      {/* Says what will not work, not that something is broken. What is on
          screen stays readable; saving needs the network. */}
      {user && pending.filter(c => !c.email || c.email === user.email).map(change => (
        <div key={change.id} role="status" style={{
          flexShrink: 0, padding: '6px 16px', display: 'flex', gap: 8, alignItems: 'center',
          ...text('caption'),
          background: change.status === 'waiting' ? colour.warningSoft : colour.dangerSoft,
          color: change.status === 'waiting' ? colour.warning : colour.danger,
          borderBottom: `1px solid ${change.status === 'waiting' ? colour.warningLine : colour.dangerLine}`
        }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>{change.label}</strong>
            {change.status === 'waiting'
              ? ' — change saved on this phone, waiting for signal to send.'
              : ` — ${change.error}`}
          </span>
          {change.status !== 'waiting' && (
            <button onClick={() => dismissChange(change.id)} style={{
              background: 'none', border: 'none', cursor: 'pointer', color: 'inherit',
              ...text('caption'), fontWeight: 700, padding: 4
            }}>OK</button>
          )}
        </div>
      ))}
            {user && !online && (
        <div role="status" style={{
          flexShrink: 0, padding: '6px 16px', textAlign: 'center',
          ...text('caption'), fontWeight: 700,
          background: colour.warningSoft, color: colour.warning,
          borderBottom: `1px solid ${colour.warningLine}`
        }}>
          Offline — showing what has loaded. Booking edits are kept on this phone and sent when you are back in range.
        </div>
      )}
      {user && <NoticeSheet user={user} />}
      {/* The meeting recorder keeps going on every page (Brent, 12 Nov 2026). */}
      {user && <RecordingBar user={user} />}
      <div className="tm-scroll">
        <LazyScreen screenKey={`${nav.tab}/${nav.sub || ''}`}>{renderContent()}</LazyScreen>
      </div>

      {/* The floating "ask the portal" microphone is gone (Brent, 6 Nov 2026:
          "the team are not using it … ditch it"). Finding anything is the
          search glass in the Cases header, which now searches the whole portal
          (cases/CaseSearch.jsx). */}

      {/* Not `position: fixed`. It is the last child of a column that is exactly
          the height of the viewport, so it is pinned by the layout itself — which
          nothing can scroll away and no ancestor can reparent. The blur can stay
          because there is no longer anything passing underneath it. */}
      <nav aria-label="Main"
        style={desktop ? {
          // The border and the safe-area padding are inline, so the stylesheet
          // cannot override them — an inline style always wins. Everything the
          // desktop needs differently has to be decided here too.
          flexShrink: 0, background: colour.surface,
          display: 'flex', zIndex: 100
        } : {
          flexShrink: 0,
          // Both through variables that src/appHeight.js can turn: on an
          // iPhone whose viewport stops short of the glass the strip below is
          // the canvas, painted this same white, so the bar is solid and its
          // home-indicator padding is already that strip.
          background: 'var(--tm-bar-bg, rgba(255,255,255,0.92))',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          borderTop: `1px solid ${colour.line}`, display: 'flex', zIndex: 100,
          paddingBottom: 'var(--tm-bottom-inset, env(safe-area-inset-bottom, 0px))'
        }}>

        {/* The column needs a head, or it reads as five buttons floating in a
            margin. A phone has the app's name in the header of every screen and
            no room to spare; a sidebar has the room and needs the anchor. */}
        {desktop && (
          <div style={{ padding: `4px 14px 14px`, borderBottom: `1px solid ${colour.line}`, marginBottom: 8 }}>
            <div style={{ ...text('bodyStrong'), color: colour.navy }}>TechnoMed</div>
            <div style={{ ...text('caption'), color: colour.inkFaint }}>
              {user.name?.split(' ')[0] || 'Staff portal'}
            </div>
          </div>
        )}
        {/* On a phone these are five equal columns along the bottom. On a
            desktop the same buttons become rows down a sidebar: icon beside
            label, left-aligned, with the active one filled rather than only
            coloured — a tint reads as a hover state when the pointer is a
            mouse, and the row needs to say which page you are on without it.

            Done here rather than in CSS because these styles are inline, and an
            inline style cannot be overridden by a media query. */}
        {tabs.map(({ id, label, desktopLabel, Icon }) => {
          // Admin's sections are opened from Office, so Office stays lit there
          // — but not on a screen that has its own row in the sidebar.
          const own = desktop && sideLinks.some(l => l.sub === nav.sub && nav.tab === 'office')
          const active = !own && (nav.tab === id || (id === 'office' && nav.tab === 'admin'))
          return (
            <button key={id} onClick={() => navigate({ tab: id })}
              aria-current={active ? 'page' : undefined}
              style={desktop ? {
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '11px 14px', borderRadius: radius.control,
                background: active ? colour.accentSoft : 'transparent',
                border: 'none', cursor: 'pointer', textAlign: 'left',
                color: active ? colour.accentDeep : colour.inkMuted, font: 'inherit'
              } : {
                flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
                // Tight (Brent, 8 Nov 2026: "it doesn't need to be that high").
                // On an installed iPhone the strip iOS leaves below the page is
                // already white under the bar, so the bar itself carries no
                // padding it does not need.
                justifyContent: 'center', gap: 2, padding: '5px 2px 2px',
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: active ? colour.accent : colour.inkFainter, font: 'inherit'
              }}>
              {/* Weight, not fill, marks the active tab — it keeps the set
                  looking like one family instead of two icon styles. */}
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <Icon size={desktop ? 20 : 22} strokeWidth={active ? 2.1 : 1.6} />
              </span>
              <span style={{
                ...text(desktop ? 'bodyStrong' : 'micro'),
                letterSpacing: '0.1px', textTransform: 'none',
                fontWeight: active ? 700 : desktop ? 500 : 500
              }}>
                {(desktop && desktopLabel) || label}
              </span>
            </button>
          )
        })}
        {/* Case tracker and Case billing have their own rows on a computer
            (Brent, 21 Dec 2026: "move the case tracker and Case billing to the
            left hand menu for Brent, Toni and Erin. So it's not inside the
            business operations hub"). A phone keeps them in the hub. */}
        {desktop && sideLinks.length > 0 && (
          <div data-side-links style={{ borderTop: `1px solid ${colour.line}`, marginTop: 8, paddingTop: 8, display: 'flex', flexDirection: 'column' }}>
            {sideLinks.map(({ sub, label, Icon }) => {
              const active = nav.tab === 'office' && nav.sub === sub
              return (
                <button key={sub} data-side-link={sub} onClick={() => navigate({ tab: 'office', sub })}
                  aria-current={active ? 'page' : undefined}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    padding: '11px 14px', borderRadius: radius.control,
                    background: active ? colour.accentSoft : 'transparent',
                    border: 'none', cursor: 'pointer', textAlign: 'left',
                    color: active ? colour.accentDeep : colour.inkMuted, font: 'inherit'
                  }}>
                  <span style={{ display: 'inline-flex' }}><Icon size={20} strokeWidth={active ? 2.1 : 1.6} /></span>
                  <span style={{ ...text('bodyStrong'), letterSpacing: '0.1px', fontWeight: active ? 700 : 500 }}>{label}</span>
                </button>
              )
            })}
          </div>
        )}
      </nav>
    </div>
  )
}

// A non-admin who somehow lands on the admin tab falls back to Today rather
// than a blank screen.
export function renderTarget(nav, user) {
  if (nav.tab === 'admin' && !user.isAdmin) return { tab: 'cases', sub: null }
  return movedTarget(nav)
}

/**
 * Where a screen lives since the layout of 12 Nov 2026, for links written to
 * the old places (search, the feed, prompts, a saved tab).
 */
export function movedTarget(nav) {
  if (nav?.tab === 'kit' && nav.sub === 'projects') return { ...nav, tab: 'projects', sub: null }
  if (nav?.tab === 'resources') return { ...nav, tab: 'kit', sub: 'resources' }
  if (nav?.tab === 'kit' && nav.sub === 'teamlead') return { ...nav, tab: 'cases', sub: 'teamlead' }
  // Messages is gone for now (Brent, 1 Dec 2026: "we aren't using it").
  if (nav?.tab === 'messages' || (nav?.tab === 'me' && nav.sub === 'messages')) return { ...nav, tab: 'me', sub: null }
  // Option B of 1 Dec 2026 (Brent): the business's things to Office, files to Scan.
  if (nav?.tab === 'me' && ['incidents', 'policies', 'events', 'treasury'].includes(nav.sub)) return { ...nav, tab: 'office' }
  if (nav?.tab === 'me' && ['patient', 'usagefiles'].includes(nav.sub)) return { ...nav, tab: 'scan' }
  // Meetings left Projects for Office (Brent, 7 Dec 2026).
  if (nav?.tab === 'projects' && ['meeting', 'meetings', 'capture'].includes(nav.sub)) return { ...nav, tab: 'office', sub: 'meetings' }
  return nav
}

/** Marks <html> while the signed-in shell is up — see `.tm-shell-on` in index.css. */
function ShellOn() {
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('tm-shell-on')
    return () => root.classList.remove('tm-shell-on')
  }, [])
  return null
}
