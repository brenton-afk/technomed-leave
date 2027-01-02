# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Vite dev server (frontend only — /api calls proxy to localhost:3000)
vercel dev       # Full stack incl. serverless functions on :3000 — needed to exercise /api
npm run build    # Production build to dist/
npm run preview  # Serve the built dist/
```

There is no test runner, linter, or formatter configured. Deployment is Vercel (production: **`technomed-leave.vercel.app`** — `leave.technomed.com.au` has never resolved; set it up in Vercel + DNS and then set `PORTAL_URL`, which every email link uses); pushing to `main` deploys.

**Brent's standing instruction (1 Nov 2026): deploy without asking.** Once a change
passes `npx vitest run`, `npm run build` and the `api/` import check below, commit it
and push straight to `main` (which deploys). Do not open a pull request or wait for
approval for routine fixes. Still stop and ask first for anything that changes how
staff use the portal, touches patient data, sends real emails, or changes real
calendar events.

## Architecture

A mobile-first PWA staff portal for TechnoMed (a Tasmanian surgical device distributor). React 18 + Vite SPA, with Vercel serverless functions under `api/`. **Functions run in Sydney** (`"regions": ["syd1"]` in `vercel.json`, Brent 11 Nov 2026 — they had defaulted to Washington, so every tap crossed the Pacific); Upstash is in Sydney too (ap-southeast-2, Global). It is on **Pay as You Go** (confirmed by Brent 17 Dec 2026, both databases; ~927K commands, $1.86 for November) — there is no monthly command cap to run into, but every command is billed, so still keep Redis calls per request low. (It was on the free tier's 500K/month until November.) No database — **Upstash Redis (REST API) is the only persistence layer**, accessed by hand-rolled `fetch` calls to the REST endpoint rather than a client library.

### Navigation is state, not routes

`src/App.jsx` holds `{tab, sub}` in state — no router, and `react-router-dom` is no longer imported. **Six tabs since 1 Dec 2026 (Brent, option B of `claude.ai/artifact/SGjJvaWEdao7tJzRmiNvAy`): Cases · Scan · Projects · Kit · Office · Me.** **Office** (`OfficeHub` in `Hubs.jsx`, `IconOffice`) holds what belongs to the business: **Meetings** (since 7 Dec 2026, see below), Policies & procedures, Incidents, **Labels** and Events (`{tab:'office', sub}`) for everyone, and for admins every Admin section as its own row (`{tab:'admin', sub: section}` — leave with the pending count; Commissions and the stock preview only when `commission-access` says so); opened on a section, AdminPortal's back goes to Office (`onExit`). Treasury is there too. **Me is personal only**: timesheets, My leave, Apply for leave, payslips, sign-in, notifications, log out. **Messages is gone** (the card, the tile and the unread badge; `useUnread` no longer polls — the Chat code remains, unreachable). Patient history and Filed usage sheets are under Past scans on **Scan** (`{tab:'scan', sub:'patient'|'usagefiles'}`). `movedTarget` sends the old Me links on. Checked in a real 360px render: six tabs at 60px, no label clipped. The older layout notes follow. **Five tabs since 21 Nov 2026 (Brent): Cases · Scan · Projects · Kit · Me.** Projects has its own tab; **Kit** is Kit room, Stock take, Theatre guides and **Resources** (`{tab:'kit', sub:'resources'}` — its own tab 12–21 Nov; `movedTarget` sends `tab: 'resources'` there); **Team leader is under Cases** (`{tab:'cases', sub:'teamlead'}`, opened from the "who's leading" sheet — `onOpenGuide` on `TeamLeaderStrip`); **Messages is a card at the top of Me** (`{tab:'me', sub:'messages'}`, the unread badge on the Me tab) until it has its own app. `movedTarget` sends links written to the old places to the new ones (applied in `navigate` and `renderTarget`). Checked in a real 360px render: six tabs, 60px each, no label clipped. **The sidebar shows from 760px on a computer with a mouse or trackpad** (`DESKTOP_QUERY` in `design/viewport.js` and the same `@media` in `index.css` — keep them in step; Brent, 12 Nov 2026: Erin's laptop, display scaling put it under 1024 CSS px and the tabs went to the bottom); a touch screen still needs 1024. Admin is reached from Me. A tab with no `sub` renders its **hub**; a `sub` renders one screen.

**The phone's back button walks back through the portal** (Brent, 18 Nov
2026: "it exits the entire app"). `src/backButton.js`: every page change
(`navigate` → `pushPage`) is a history entry carrying `{tmNav, tmSeq}`, and
`popstate` sets the page back. Anything opened on top of a page calls
`useBackLayer(open, onClose)` — Edit booking, New booking, both task sheets,
search, a kit and its move sheet, DocViewer, FileViewer, an open chat, an
Admin section — so back closes it first; closed by its own ✕ it takes its
step back off, and one left behind by a navigation is skipped. A deep link
(`?go=approvals`) gets Cases put underneath. The on-screen back arrow
(`backTo`) is the same step when the page behind is the hub. A new overlay
should call `useBackLayer` too.
**Every overlay, not only the first few** (Brent, 19 Nov 2026: back from
Meetings → agenda went to Cases): the agenda, live meeting, meeting report,
a project's board and Capture a meeting (in `Projects.jsx`), Add a task, list
place, Inbox, team leader sheet, guides and preference cards (`GuideView`),
Attach agreements, Amend leave, the Resources Change sheet, the timesheet
keypad, split and "Try a timesheet as…", Return a timesheet, and the camera.
**Closing one overlay and opening another in the same tap now works**
(Brent, 20 Nov 2026: Move in a kit "nothing happens"). A real browser's
`history.back()` is queued, and a `pushState` before it runs does not cancel
it — it landed on the step before and popped the new overlay. So a layer
closed by its ✕ no longer goes back at once: `stepOff` waits a turn, and a
layer or page pushed meanwhile takes over the closed layer's entry
(`takeOver`, a replaceState); anything pushed while our own back is on its
way waits for it (`afterBack` / `goBack`, 500ms fallback), and the page that
back lands on is not applied over a page queued behind it. jsdom cancels the
queued back on pushState and cannot show any of this: **`npm run check:back`**
(`scripts/back-button-race.mjs`) runs the real module in Chromium — the old
code fails 4 of its 9 scenarios. Live cases it fixed: CaseWeek's search →
booking / task / Inbox, and Edit booking → Preferences. The kit room still
keeps the system open under the move sheet (`systemRoom.test.jsx`); that is
fine, and so is closing first now.
`backButton.test.jsx` fails on any `position: 'fixed', inset: 0` screen in
`src/pages` or `src/kit` without `useBackLayer` (three named exemptions).

Hubs (`src/pages/Hubs.jsx`) are lists of `NavCard`s, deliberately **not** nested tab bars — two competing "where am I" signals is most of what made the old eight-tab bar feel cluttered. Adding a screen means adding a `NavCard` to a hub plus a `case` in the relevant `switch`.

Screens built on `design/Shell.jsx`'s `Header` draw their own back arrow; older pages predate it and get a floating one, listed in `SELF_BACK`. If you migrate a page to `Header`, add its key to that set or it will show two.

### The app shell is a fixed frame

`#root` is exactly the height of the visible viewport with its overflow hidden,
`.tm-shell` is a flex column inside it, and `.tm-scroll` is the **only** scrolling
region. The bottom tab bar is the last child of that column, in normal flow.

It used to be `position: fixed; bottom: 0` and it scrolled away with the case
list. Fixed was not enough, and it is worth knowing why: a fixed element is
positioned against its containing block, and *any* ancestor with a `transform`,
`filter`, `backdrop-filter` or `contain` silently becomes that block — at which
point "fixed" scrolls. On iOS a collapsing toolbar moves it as well. A bar that
is simply the last row of a viewport-height column cannot be moved by either.

Three details are load-bearing:

- **`min-height: 0` on `.tm-scroll`.** A flex item's default minimum is its
  content size, so without it the middle grows to fit the case list and pushes the
  bar off the bottom of the screen instead of scrolling. That one line *is* the fix.
- **`height: 100dvh`, with a `100vh` line before it as the fallback.** On iOS
  `100vh` is the large viewport — taller than what is actually on screen — which
  is why fixed elements appeared to shift under momentum scrolling.
- **An installed iPhone draws nothing below a short viewport — so the frame
  never goes there** (`src/appHeight.js`). With the black-translucent status
  bar, iOS sizes the viewport a status bar (~59pt) short of the glass and
  paints only the canvas colour below it. Pinning to `bottom: 0` and sizing
  the frame to the screen were both tried (Brent, 6 Nov 2026) and both failed:
  the edge is short, and anything placed past it is cut off — the tab bar's
  labels vanished. Now: the frame stays `100dvh`; when installed and short,
  `tm-short-viewport` on `<html>` turns the canvas white (inline too — index.html
  sets an inline navy on `<html>` for the first paint) and sets `--tm-bar-bg`
  white and `--tm-bottom-inset: 0px`, which the tab bar reads, so the strip
  below is part of a solid white bar. Never size anything past the viewport.
- **Trying to close the strip** (Brent, 22 Dec 2026: "Look at the cricket
  australia app"): in standalone, `html` gets `min-height: min(100lvh,
  calc(100% + env(safe-area-inset-top)))` with html and body `overflow:
  hidden` (index.css) — a document taller than the short viewport makes iOS
  grow it to the screen (WebKit 301108, the frappe-ui fix). Not checked on a
  device; if iOS does not grow it nothing changes, and `tm-short-viewport`
  falls away by itself once `innerHeight` reaches the screen. **It worked, and the bar then sat on the home indicator** (Brent, 27 Dec 2026):
  iOS grew the frame to the glass while `innerHeight` still read short, so the
  class kept the bar's padding at 0. `drawnHeight` in `appHeight.js` takes the
  tallest of `innerHeight`, the visual viewport and `#root`'s height, re-checked
  at 250ms, 1s and 3s and on a visual-viewport resize.
- **The clock and the strip below the bar** (Brent, 6 Nov 2026, second
  report). A navy `.tm-status-cover` (height `env(safe-area-inset-top)`, over
  the top of the shell) stops scrolled content showing under the clock. And
  while the signed-in shell is up, `tm-shell-on` on `<html>` makes html *and
  body* white on a phone — the canvas alone had not been enough, because body
  was still navy and that was what showed below the tab bar.
- **A `@media print` block undoing all of it.** A viewport-height frame with
  hidden overflow clips a printout to one screen, and the case plan has `@page A4`
  rules and gets printed.

No screen inside the shell may set `minHeight: 100vh` — the region is already the
viewport minus the header and the bar, so a child demanding a full viewport makes
every screen scroll by the height of that chrome. `PinScreen` and `Success` render
before the shell and are the exceptions. `design/safeArea.test.js` asserts all of
this.

### Zoom (Brent, 6 Nov 2026)

The page holds 1:1. After repeated "page not holding size so you have to zoom
out with your fingers", the viewport has `maximum-scale=1` (stops focus-zoom
everywhere, pinch on Android) and `blockPinch` in `src/lockZoom.js` refuses
iOS pinch gestures and two-finger moves — except inside `[data-zoomable]`,
which is the scanner's "Check the detail" view, kept pinchable for reading
sticker lot numbers. `watchZoom` still straightens a stuck zoom on return.
This reverses the earlier "never block pinch" rule; the tests now assert it.

### Design system

`src/design/` is the single source for appearance and must be used by new screens:

- **`tokens.js`** — one accent (teal `#189a85`); everything else is brand navy, neutral, or semantic (warning/danger/success). The type scale is **closed**: seven tokens, used via `text('body')`. A test asserts both, because the app had grown eleven font sizes and five competing accents, and that inconsistency was most of why it read as unpolished.
- **`icons.jsx`** — hand-drawn, stroke-only, 24 grid, 1.7 stroke, round caps. The active tab is marked by stroke *weight*, not a filled variant, so the set stays one family. All are `aria-hidden` because each sits beside a text label.
- **`Shell.jsx`** — `Page`, `Header`, `Body`, `NavCard`, `Card`, `Banner`, `Button`, `EmptyState`, `Skeleton`. Hairline borders over drop shadows; `elevation` is only for things that genuinely float.

All six pages behind the hubs are migrated onto `Header`/`Page` and the token scale. Two deliberate exemptions, asserted by `src/design/consistency.test.js` rather than left implicit:

- **`clinical/PlanBlocks.jsx` and `ClinicalPlan.jsx`'s document body** keep their own palette and sizes. They exist to replicate the emailed Word document, snapshot tests lock that, and pulling them onto the app scale would break the thing they copy. Only the plan's *chrome* uses `Header`.
- **`admin/*`** still carries its own styling. The consistency test names it as outstanding rather than ignoring it.

That test also fails the build if an off-scale font size or a hardcoded brand hex reappears in a migrated page — the drift it guards against is invisible in review, because each screen looks fine on its own.

`src/pages/Cases.jsx` is the Cases tab: two readings of the bookings calendar and
a switch between them — **Calendar** (`TodayView.jsx`, day or week, everything the
calendar holds) and **Case plan** (`ClinicalPlan.jsx`, the week as a briefing).
The calendar view used to live under Kit, which is neither where anyone looked for
it nor anything to do with kit, and it meant the two views of the same week were
two tabs apart with nothing to say they were the same data.

Each keeps its own period control. That is deliberate: the switch chooses *how* to
read the week, the control inside chooses *which part*. Collapsing them into one
three-way toggle would put "Week" and "Plan" side by side as though they were
alternatives of the same kind.

The **Team leader** screen (`TeamLeader.jsx`, Kit → Team leader — moved out of
the Cases header on 4 Nov 2026, so Cases has no mode switch) is the Clinical Team Leader
field guide, ported from the co-written "TM Team Leader" artifact
(`claude.ai/code/artifact/799bedc0-…`). Three rules there:

- **`src/teamLeader/guide.js` is generated, never hand-edited.** Re-sync with
  `scripts/extract-team-leader-guide.py` and read the diff; a hand-edit is lost
  on the next sync. `guide.source.txt` holds every phrase of the artifact and
  `guide.source.test.js` asserts each one survives into the module — the guide is
  an operating procedure, and a phrase dropped in transit is a duty nobody does.
- **Inline emphasis is structured runs, never HTML.** The artifact is shared with
  the organisation and co-written, so rendering its markup would turn an edit to
  a shared document into script running in the portal.
- **The day's run-sheet is shared; the new-booking checklist is not.** The
  run-sheet is a duty rotation the team can see the state of, stored per day in
  Redis. The booking checklist is a definition of done for *one* booking, several
  of which run through it before lunch, so it is scratch state.

**All three screens poll via `useLiveRefresh` in `src/liveRefresh.js`** — a minute while
visible, nothing while hidden, and an immediate recheck on becoming visible or
regaining focus. The calendar view previously fetched once on mount and never
again, which is how the app came to be showing a case that had been cancelled for
the next day. A test asserts both use the hook and that neither sets its own
interval.

**The app must never say something the calendar does not** — by omission or by
invention. Both failure modes have happened and both were reported from the
live calendar:

- The attending rep, written into the title as `(Mat)` by `markAttendance`, was
  swallowed by the surgeon matcher (which accepts a surname buried in a longer
  string, so `Fowler (Mat)` matched Fowler and took the rep with it) and never
  displayed. `extractRep` now takes it off the title before anything else reads
  it, matching roster first names only — `(RHH)` is not a person.
- `>` was not a separator, so a title in the team's own documented convention,
  `Pt>SYSTEM>Surgeon>(REP)`, split on nothing and rendered completely blank.
- A live case was struck through as cancelled because a note *mentioned* a
  cancellation. See `isCancelled` below.

The general rule, and `leftoverOf` in `parse.js` enforces it: **the title is not
silently discarded.** Whatever no field claimed is shown as typed. It is gated to
free-text bookings — where the description carries labels, that is the record and
the title is often a placeholder like "Booking" — and both sides are tokenised by
the same function, because splitting them differently reported `C4/5` as unread
while it was on screen, and a check that cries wolf gets ignored.

**The title follows the kit** (Toni, 7 Dec 2026: "changes come across to
the description field, but the title of the event remains incorrect"). Edit
booking's second save already swapped a system that left the kit for the one
that came (`kitTitle` in `EditBooking.jsx`); now, when nothing the title names
left (`kitTitleNothingLeaving`), a system added beside one it names is added
after it ("DIPLOMAT / MARINER MIS", never the Outrigger on standby), an old
kit line the title carried as typed is replaced by the new one, and a title
with only a surname before the dash gets the kit put in. Anything else is
left alone. `cases/kitTitle.test.js`.
**Every edit path reads plain notes** (Brent, 11 Nov 2026: Edit booking
opened with "Gupta<br>Patient: …<br>Date: …" in the surgeon box and the rest
blank). Google stores a description as HTML once it is touched in its web
page or Outlook; the cards read it through `plainDescription`, but Edit
booking's fields came from the raw text. `getCalendarEvent` now returns the
description through `plainDescription` (links kept as `text (url)`), so the
form fills and a save writes plain lines back.

**The patient's surname is stored on the event, not only inferred.** The
portal writes it to `extendedProperties.private.tmPatient` on create and on any
save that edits the surname, and `readBooking(..., { knownPatient })` uses it to
decide how many words of the title or `Pt` line are the surname. A two-word
surname without a particle ("Testa Rossa") cannot be told apart from a first
name or an operation by any rule, so it was being cut to its first word. It is
honoured only while the title or label still starts with it — a booking retyped
in Google wins. Other fields are not duplicated there: the labelled description
is already their structured record, and a second copy would drift from it.

Anything added to a case must also go into `planSignature` in `provider.js`. The
plan is only replaced when that string changes, so a field left out of it can
change in Google and never reach the screen — and the rep is added to a booking
*after* the case, which is exactly a mid-poll edit.

A cancellation reaches the app two ways. Deleting the booking needs nothing —
`singleEvents=true` means Google stops returning it. A **rename** is the common
one, because deleting leaves no record that the theatre time was held: `isCancelled`
in `parse.js` spots it — **from the title, not from a loose scan of the
description**, which is what marked a live case cancelled over a note reading
"moved from Tuesday, that list was cancelled". The title asserts what a booking
is; the description is commentary about it. A description can still mark a case
off, but only on a line of its own. Erring towards showing a cancelled case as
live is the safer failure: the case stays on the list and the team reconciles
against Google anyway. The case is kept and struck through rather than dropped,
its colour goes grey, and it is excluded from the case count. `readBooking` strips
the marker first — a title reads `{Patient} {procedure} - {Surgeon}`, so "CANCELLED
- Streets ACDF" otherwise produced a patient called Cancelled.

`src/clinicalPlan/itemKind.js` classifies what is *not* a case — leave, hours,
meeting, reminder — so the calendar can label it. Grape settles leave before any
wording does, since that is the colour this app's own approval path writes it in.
Delineation is by **hierarchy, not hue**: a case is a white card with a 5px
coloured bar, everything else sits on the page ground with a 3px one and a kind
chip. Giving each kind its own colour would put five new hues against the surgeon
colours, which are the ones carrying real meaning.

`src/pages/TodayFeed.jsx` is the home screen: a scrolling feed, not a dashboard. It surfaces today's cases, the day's flags, the signed-in user's action items and an unsubmitted-timesheet prompt. Every item is a pointer into a section — the feed never becomes a place to do work.

**Rebate codes from the price list** (Brent, 21 Nov 2026: "When I uploaded all
the rebate codes and prices the other day … add them to the resources under each
system"): each card has a **Rebate codes** chip (`data-resource-slot="codes"`,
"123 codes from the price list") opening `pages/RebateCodes.jsx` —
`resources=codes&system=` on `api/guides.js`, `codesForSystem` / `codeCounts`
in `api/_resourcePrices.js` (pure): the price store's lines given to a system
by the workbook's Product range (`RANGE_RULES`; Global BMD split by "ALIF" in
the description into Catenary ALIF and Global BMD PLIF; Mariner apart from its
Outrigger; X-CORE → Nuvasive, FORTIFY/ACP → Globus), description, code, type
and rebate code with a search; KT's Private and RHH lists are a switch.
**Prices only for admins**, as the price store has always been — the server
leaves `price` off for anyone else. **The "Rebate document" file slot is gone
from the cards** (Brent, 23 Nov 2026: "what is the rebate tab for? There's
already a section for rebate codes and prices") — `SLOT_LABELS` in
`Resources.jsx` is ARTG and Surgical technique; the server still classifies
rebate files, it just shows none.
**ARTG certificates Brent sent** (23 Nov 2026): `RESOURCE_ADDITIONS` /
`applyResourceAdditions` in `api/_resources.js`, run from `resources=list`,
each once (`resources:applied`, under a 60s lock): ARTG 323520 (Global
Biomedica lumbar cages incl. standalone — already in Dropbox, E4 Surgical /
E4 Global ALIF) chosen for Catenary ALIF and Global BMD PLIF; ARTG 287906
(Precision Spine Reform POCT and Slim HP — not in Dropbox) filed beside Reform
Cervical's references as "Reform Cervical ARTG 287906 - POCT and Slim HP.pdf"
(`_resourceSeedReformArtg.js`, the PDF as base64) and chosen for Reform
Cervical. `api/resourceAdditions.test.js`.
**Resources is one card per system we carry** (Brent, 12 Nov 2026: "ARTG
certificates, the full surgical techniques, the rebate codes and prices and a
tray list"; chose by system, systems we carry). `pages/Resources.jsx`, served by
`api/guides.js?resources=` (list, files, open, pick) from `api/_resources.js`:
the reference files are found by name (`slotOf`: ARTG / technique / rebate) in
each distributor's Dropbox folder (`DISTRIBUTOR_FOLDERS`, plus TGA and
Instrument Production for TechnoMed's own) and linked where they are, never
copied; a file goes to the system whose words it names most precisely
(`systemsForFile`), newest first. Anyone signed in can **Change** a slot to
another file of that distributor, or say there is none — shared in Redis
`resources:picks`. The catalogue is cached (see below) (`resources:catalogue`,
"Look in Dropbox again" refreshes). **Tray list** opens the system's kit in the
Kit room at its trays (`KitRoom openKit/openFocus`). Only catalogued paths open.
`src/pages/FileBrowser.jsx` now serves only filed usage sheets.
**The gap hunt** (Brent, 30 Nov 2026: "Check the resources page for gaps. Hunt
relentlessly through my email and Dropbox … then online"). `slotOf` now reads
"OpTech", "Op Tech", "TechGuide" and a bare "Tech" word as a technique
("Device Tech" excepted — the distributor), and never an IFU
("Reform_Ti_STG_RevA IFU"); `systemsForFile` keeps a lumbar file off a
cervical system and takes `SYSTEM_ALIASES` (Globus: ACP, Archon, Helix,
Fortify — their files sit in the NuVasive folders). The ARTGs and techniques
found in email and on the makers' sites were filed through the Claude Inbox
(`_dropboxInbox.js`: `ALLOWED` now `/Distributors/` too; a `url` source from
`URL_HOSTS` only — orthofix.com, thespinemarketgroup.com — SHA-256 checked).
Still to ask for: KT's ARTGs (Lonestar, Firebird, Forza XP), current Diplomat
and MOBIS techniques (Signus), a Catenary technique (E4 sent only quick
reference cards), and whether 275794 covers the Mariner Outrigger.
**Poseidon ST** (Brent, 30 Nov 2026: "add Poseidon to resources"): Signus's
expandable VBR is on the tab through `RESOURCE_ONLY_SYSTEMS` in
`_resources.js` — not in `inventory.js`, so booking it is unchanged. Its
technique (Signus's "Product Information" booklet, `POSEIDON ST_PI_GB_2023-01-02`,
the technique from page 14) was filed from Laura Zengerle's launch email to
`/Distributors/Signus/POSEIDON/` named "… Surgical Technique …" so `slotOf`
reads it; rebate codes by range `poseidon` (`RANGE_RULES`).
**Upload into a slot** (Aimee, 17 Nov 2026: "it doesn't allow you to upload a
document … uploaded the Shoreline one to the distributor folder but it didn't
appear"): the Change sheet has **Upload a file** (`resources=upload`; ≤2.8 MB
in the request, larger through the Kit room's `kitdocs/` Blob handshake). It is
filed with `keep` in the system's shallowest folder of that distributor (else
`{distributor folder}/{system}`), renamed `{system} {ARTG|Surgical Technique|
Rebate Codes} - {name}` unless its name already says both (`uploadPathFor`),
and picked for the slot for everyone. The choices list reads Dropbox **fresh**
(`resources=files`, that distributor's folders only). "Surgical_Tech" names
count as techniques. **Big files go straight to Dropbox in pieces** (Aimee,
30 Nov 2026: "upload a file doesn't seem to be working today, no progress on
uploading and cancel not working very well" — over 2.8 MB went through Vercel
Blob, which hangs, with no time limit). Now `resources=upload-part`: 2 MB pieces
(`pieces` / `PART` in `Resources.jsx`) into a Dropbox upload session
(`uploadSessionStart` / `Append` / `Finish` in `_dropbox.js`), the path worked
out on the last piece, never sent; each piece 60s and one retry; a progress bar
(`data-upload-progress`, "Uploading … 40%"); Cancel (`data-resource-cancel`,
"Stop the upload" while one runs) and the phone's back abort
it. `api/uploadPieces.test.js`. **Fast to open** (Brent, 18 Nov 2026: "The resources
page takes AGES to load" — the catalogue had been cut to 30 minutes, so the
next visitor waited while all eight folders were read one after another): the
catalogue is kept until rebuilt (8 days) and rebuilt in the nightly cron,
by "Look in Dropbox again", and per distributor (`resourceCatalogue({ fresh,
distributor })`) on Choose a file and upload; folders are read in parallel;
the phone draws its last list (`tm_resources_v1`) at once and swaps in the
fresh one.


Session lives in `localStorage` under `tm_user` (includes the session `token`) and `tm_login_time`. `loadStoredSession()` enforces a 30-day age limit (`SESSION_MAX_AGE_MS`) on restore and re-checks every minute, matching `SESSION_TTL_SECONDS` in `api/_auth.js` — keep the two constants in step.

### Every open copy runs the newest build (Brent, 8 Nov 2026)

"There cannot be discrepancies between the two versions of the portal" — a
desktop tab left open was still running days-old code, so the phone and the
desktop disagreed about the leader. `useNewBuild` in `src/appVersion.js`
already noticed a deploy (the hashed bundle name changes); it used to only
*offer* a reload. `applyWhenSafe` now applies it: at once when the tab comes
back into view, otherwise a minute after the bar appears, put off while a
field has focus so nobody's typing is lost. The **team leader** is polled like the week
(`useLiveRefresh(loadLeader)` in `CaseWeek.jsx` — every minute in view and on
return); it used to be fetched once per week shown, so a change made on one
device never reached another that had the week open. Phone and desktop read
the same `action=leader` (`byDay`) and the same plan; layout is the only
difference allowed between them.

### Speed and battery (Brent, 11 Nov 2026)

- **One shared copy of the week**: `handleWeek` keeps the answer per window in
  the instance's memory for 10s (`WEEK_SHARE_MS`) while `cal:version` is
  unchanged; every portal write to Google bumps it (`calendarChanged` in
  `_googleCalendar.js` — add it to any new write). An edit made in Google
  itself shows within 10s. The phone sends `seen` (the `hash` it holds) and
  gets `{unchanged}` instead of the week (`fetchWeekPlan`). Off under vitest
  unless `WEEK_SHARE=on`.
- **Edit booking opens at once**: `prefetchBooking` starts the read on
  `pointerdown` over any `[data-case-id]`; the sheet draws the phone's last
  copy and replaces it with the fresh one unless something has been typed
  (then Save's version check settles it). Off in tests unless
  `globalThis.__keepBookings`.
- **One minute tick**: `useLiveRefresh` and the unread badge share one timer
  (`onLiveTick` in `liveRefresh.js`), so the radio wakes once a minute.
  **The week itself every 15s** (Brent, 1 Dec 2026: "I need the changes to
  refresh faster"): `useLiveRefresh(..., { every: WEEK_POLL_MS })` on the
  week load in `CaseWeek.jsx` only; an unchanged week is `{unchanged}` and one
  Redis GET. With the 10s share, an edit made in Google shows within ~25s.
- **Background downloads wait for Wi-Fi** where the phone says
  (`onMobileData`: cellular or data saver); an iPhone does not say.

### Weak signal and offline

`public/sw.js` now has a fetch handler, under narrow rules written at the top of
the file: the page is **network first** (the saved copy only on failure or a 5s
stall, so a deploy is never hidden), content-hashed `/assets/` are cache first,
`/api/` is **never** intercepted, and `/vendor/` is left to the HTTP cache. The
shell is saved at install, because the first visit loads before the worker is in
control. Saved files are matched with `ignoreVary` — the server sends
`Vary: Origin` and a module request carries an Origin the install fetch did not.

**The Cases tab only ever draws the week on screen** (Brent, 6 Nov 2026:
"says nothing booked when there is"). `weekPlan` in `CaseWeek.jsx` uses the
fetched plan only when its `weekStart` is the window's, else the saved copy of
that week, else nothing — "Loading…", or "could not be loaded" with Try
again. It used to keep drawing the last week's plan until the new one came,
so every day read "Nothing booked" on hospital 5G.

Offline, the Cases tab draws from the week plan `provider.js` already keeps in
`localStorage`, with "Offline — showing data from <time>". Screens other than
Cases are split out (`src/lazyScreens.jsx`) and prefetched in the background once
signed in, so they are cached before the next dead spot. `index.html` carries a
boot message inside `#root` that offers a retry after 8s.

**Booking edits made offline are queued** (`src/offlineQueue.js`, in
`localStorage` under `tm_pending_changes`) and sent when the phone is back
online, by the person who made them, with the version marker from when they
were made — so a booking changed in Google meanwhile is refused (409) and shown
as "make the change again", never overwritten. Only Edit booking saves are
queued. Nothing that emails a distributor is ever queued.

**Bookings@ is read into Cases → Inbox by itself** (Brent, 6 Nov 2026):
`ingestBookings` in `api/calendar/today.js` runs from the Inbox, from both
daily cron jobs, and in the background whenever a signed-in person opens the
app (`action=ingest&background=1`, skipped if any check ran in the last ten
minutes — `bookings:ingest:recent`). Cards only; nothing reaches the calendar
without Accept.
**Cancellations are read too** (Brent, 9 Nov 2026: "pt Nichols on 17/11/26 has
been cancelled but the portal can't see it"). The reader returns `cancelled`
per case; `queueCancellation` turns it into a red **Cancellation** card
(`kind: 'cancel'`, id `cancel-…`, `cancels: {eventId, date, summary}`) instead
of "already on the calendar". **Cancel the booking** runs `cancelEvent` — the
same as the Cancel button: kept, CANCELLED, grey, supplier notices offered;
**Leave it booked** dismisses. A pending booking card for the same case is
dismissed; a booking already off settles the card; `reconcileQueue` settles it
once the booking is off however that happened. Seen records are `rule: 3`;
older ones that found a booking are re-read once if subject or snippet match
`CANCEL_WORDS`.
**A CANCELLED booking is read as cancelled** (Brent, 9 Nov 2026: cards for
last week's cases already CANCELLED). `bookingsOnCalendar` set `cancelled`
from `readBooking`, which has no such field, so every booking read as live;
it now uses `isCancelled`, as the week does. A cancellation card for a day
already gone is never shown: `queueCancellation` files it as `day passed`,
and `reconcileQueue` settles any still pending.

**Every bookings@ email is accounted for** (Brent, 11 Nov 2026: "Pt Bal is
in the bookings email untouched and unbooked … the portal tells me nothing
outstanding. These mistakes cannot happen"). The check reads the whole
fortnight (paged, `INBOX_SPAN_MAX` 300; it was capped at 60), and an email
from an unknown sender or a distributor is read whenever its subject or
opening words look like a case (`looksLikeBooking`, read as `OTHER_SENDER` /
`DISTRIBUTOR_REQUEST`); records set aside before this (`rule` < 4) are looked
at once more. Seen records now keep from, subject, receivedAt and a `reason`.
Under the cards, `cases/SetAsideEmails.jsx` (`action=setaside`,
`setAsideReason`) lists every email of the fortnight that did not become a
card — not read yet, unreadable, read with nothing found, distributor, not a
booking sender — likely bookings first, the rest folded, each with **Read it
as a booking** (`action=ingest` with `force: [id]`, `outcomes` says what came
of it), **Not a booking** (POST `setaside`, `reviewed`) and Open in Gmail;
then "Already on the calendar (N)" with the entry each case matched, so a
wrong match shows.
**Find an email in bookings@** (Brent, same day, Pt Bal still missing): a
search box at the top of that list (`listBookingEmails({ q })`, four months)
shows every matching email with what became of it (cards and their status) or
why it was set aside. The span is `INBOX_SPAN_DAYS` (35); a booking that
matches a case someone dismissed is no longer counted as dealt with
(`dismissed-before`). Claude's read key (`api/agent.js`) gains
`bookings-find`, `bookings-email` and `bookings-read` (a dry run of the
reader) — read-only, logged — once `TM_PORTAL_AGENT_KEY` is in the cloud
environment.
**A person's "already on the calendar" is re-checked** (Pt Bal, same day:
Calvary's email for Gupta on 2 Dec, nothing on the calendar that day, never
shown again). `reconcileQueue` now brings such a card back (`returned.was:
'onCalendar'`, `by`) when the surgeon has **nothing at all** on that day —
while the surgeon has any case that day it is left alone, since a misspelt
surname is why people say it. An email whose cards were all dismissed is
listed as `dismissed-card`, and **Read it as a booking** on it revives the
dismissed card. Find shows who marked a card and how.
Then (Brent: "always check … whether that case is already booked by back
checking with the portal itself"): a card marked **Not a booking** that is a
whole case (patient, surgeon, day ahead) is checked the same way. Either kind
comes back **once** (`checkedBack`) with a note on the card saying who marked
it and that the surgeon has nothing that day; dismissed again, it stays.
**Search** is the magnifying glass in the Cases header (`cases/CaseSearch.jsx`,
`action=search` in `api/calendar/today.js`): Google's own full-text search over
2020 to a year ahead, each hit read through `readBooking`, cases only.
**It searches the whole portal** (Brent, 6 Nov 2026: "search literally
anything"): screens to jump to (`SCREENS` / `matchScreens`, admin only for
admins), then the calendar (`action=search`), then `action=find` —
`api/_portalSearch.js`: usage scans down to a product code or lot number
(letters and digits only, so "LOT 778" finds "LOT778…"), resupplies, kits and
where they are, every tray-list line, preference cards and the Inbox. Every
word must match; a kit name alone is the kit, not its lines. Tapping goes
where the thing lives (`onOpenPortal` in `CaseWeek.jsx`). **A usage opens the usage** (Brent, 11 Dec
2026: it went to the scanner): `cases/UsageView.jsx` (`data-usage-view`,
`action=record`) — case details, the filed documents (`CaseFiles`, opened in
the portal's viewer) and the items; a resupply with its case opens that case. **View shows the file** (same day: "when you hit view, nothing happens"): `FileViewer` in `Chat.jsx` drew at zIndex 1000, under the usage page (3000) and an open chat (3100); it is 4100 now, with DocViewer (`fileViewerAbove.test.js`). **The floating
microphone is gone** ("the team are not using it"); the voice code remains,
unreachable.

**Surnames from every reader go through `surnameFromField` in `parse.js`** —
emails, dictation, the RHH list and usage forms. It keeps a surname field whole
and drops a given name after a comma or in lower case after a capitalised
surname. Titles typed by hand use `handTypedSurnameLength` plus title/Pt-line
agreement. Never go back to "first word" (or, for usage forms, "last word").

### Messages (Brent, 6 Nov 2026: "like WhatsApp … adopt the advantages of Slack")

`api/chat.js` + `src/pages/Chat.jsx`. Channels (General, Spine, Logistics,
Theatre lists, **Portal feedback** — read by the overnight improvement agent)
and a thread per booking. A channel refreshes every 8s while open (was 2.5s — battery, Brent 11 Nov 2026; push
notifications otherwise). Messages carry `files` (photos — shrunk, GIFs kept
as GIFs — video, PDF, Office, text; `FILE_TYPES`, 100 MB, only this app's blob
URLs accepted by `readFiles`), `replyTo` (a snapshot), `reactions`
(`REACTIONS`, toggled under a per-message lock, `updateMessage`), `mentions`
(`@Mat`, `@all`), and `deleted` (author only, kept as "This message was
deleted"). Typing (`chat:typing:{channel}`), "Seen by" (`chat:seen:{channel}`,
written with every read mark) and a running count per channel
(`chat:count:{channel}`, `seq` on each message — the list is trimmed at 500,
so its length is not a count). Reads use one MGET. **Search** across every
channel (`api/_chatSearch.js`, every word in text, author or file name), also
in the portal-wide search glass. **Looks like WhatsApp** (Brent, 7 Nov
2026: "more slick … icons for the chats"): each chat has a round icon
(`ChatAvatar`; an emoji from `ICON_CHOICES` or a photo through the same Blob
upload, anyone may change it — `action=icon`, Redis `chat:icons`, only this
app's blob URLs; defaults on `CHANNELS`), the list shows the last message
(`lastLine` / `lastMessages`) with time and unread badge, messages are
bubbles (yours right in `accentSoft`, unnamed, ✓✓ teal once seen; others
left with a per-person name colour, `nameInk`), a dotted wallpaper, date
chips, and a pill message bar with round attach and send (aria-labels
"Send" / "Check"). **Attachments always get through** (Brent, 8 Nov 2026: "the
portal MUST be able to accept attachments"): any file type (`FILE_TYPES` /
`fileTypeOf` in `src/chat/fileTypes.js`, shared with the server; unknown →
`application/octet-stream`, shown as a file card), a picture the browser
cannot draw is sent as it is, a screenshot can be **pasted** into the message
box and files **dropped** on the conversation, and `uploadFile` tries Blob
direct first and falls back to `action=upload` (through the function, ≤3 MB,
`put` server-side) — a failure says why. **Since 9 Nov 2026 files up to 3 MB
go through the portal first and are kept in Dropbox** (`api/_chatFiles.js`:
`/Admin/Chat Files/{YYYY-MM}/{uuid}-{name}`, served by `action=file`, a 302 to
a temporary link, answered without a session — the random id is the guard, and
only that path shape is opened). Toni's test picture had failed both ways
because Blob storage itself was hanging; Blob is now only the second route,
and for files over 3 MB. Every route has a time limit (`withTimeout`). **Attachments preview in the portal** (Brent, 9 Nov 2026: "clicking on the
image enlarges the image, rather than instantly downloading it"): a photo, PDF
or text file opens `FileViewer` (full screen, photo pinchable via
`data-zoomable`, Download its own button, ✕/Esc/tap outside closes); Word,
Excel and the rest still download. Kept files are shown from `action=file&view=1`,
streamed with `Content-Disposition: inline` only for `previewable` types —
never HTML or SVG — because Dropbox's temporary links always download. **Names and UR numbers are allowed** (Brent:
health data needed to run the business, stored safely); only a date of birth
is queried (`chatWarning`). **Archived nightly** to Dropbox
(`api/_chatArchive.js`, `job=nightly` cron at 15:27 UTC ≈ 2:30am Hobart):
`/Admin/Chat Archive/{YYYY}/{MM}/{date}/{channel}.txt` plus every attachment
under `files/`.

### Decisions — trial on Brent's login (7 Nov 2026)

**Now suggested to-dos, not a page** (Brent, 8 Nov 2026: "drag to-do lists
into the portal My To Do … I don't know who is being cc'd"). The Decisions
page and its Me card are gone; what it finds is drawn by
`pages/projects/Suggested.jsx` at the top of Kit → Projects (My To Do on a
phone), still only for `DECISIONS_USERS` (a 404 draws nothing). **Add to To
Do** makes an ordinary task (`add-task`) for the owner where that is a person
(Brent, Toni, Erin), else whoever accepts it, due today / +3 days by urgency,
the email link in its notes; **Open email** opens the thread in Gmail;
**Later** / **Not needed** as before. **Yours and theirs** (Brent, same day:
"these are all jobs for Toni … that will encroach on someone else's task"):
`mine` from the server (`ownersFor`: your own name, plus Team leader on a day
`leaderEmailOn` says you lead) gets those buttons as "For you"; everyone
else's is folded under "In other people's inboxes", grouped by owner, with
only Open email and **Not mine** (`wrong-person`: off your list, no lesson) —
nothing there puts a task on anyone's list. The portal never drafts or sends a
reply — replies are written in Gmail, where To and Cc are visible. The
description below is the engine behind it.

"I need to see this functioning before we build it and fold it into the
portal." Me → **Decisions**, shown only to `DECISIONS_USERS` (default
brenton@ alone; everyone else gets a 404 from `api/decisions.js`, like the
Treasury). One list of what is waiting on someone, each with an owner (Brent,
Toni, Erin, Team leader, Clinical team): **unanswered emails** in
`DECISIONS_MAILBOXES` (default brenton@; bookings@ — cases and loan sets →
team leader; accounts@ — invoices, sales reports, payments → Toni; admin@ —
POs, resupply, stock follow-up → Toni; purposes in `MAILBOX_PURPOSE`, given
to the review), read with the existing `gmail.readonly` grant — a thread whose last
message is from outside, from a person (`isAutomated`), 20h+ old
(`waitingOnUs`), judged by Claude with an owner, an ask, urgency and a draft
reply; verdicts cached per last message (`decisions:triage:*`), so a thread
is judged once until someone writes again. Plus **usage not sent** (last three
working days) and **bookings waiting in the
Inbox** (resupply owed was a source until 10 Nov 2026; removed with the
Still owed list). Read-only throughout: a draft is copied, never sent. Done / Later (3
days) / Not needed / Wrong person per person (`decisions:state:{email}`),
logged (`decisions:log`); "Not needed" on an email becomes a lesson
(`decisions:lessons`) given to the next review — the start of the learned
preferences. Inboxes are re-read when the screen opens and the last read is
30+ minutes old, or on Check now. Not yet: other people's queues, a cron,
POs/quotes held, Erin's or Toni's own inboxes (domain-wide delegation and
their agreement first).

### Away: paid, but not available for cases (Brent, 24 Nov 2026)

"Mat is at a training day. He's not on leave as he'll be paid for his time
there, but he is also not available for cases"; "Leave the colour of the away
as the same colour as leave"; "That can also cover RDOs". **+ Away** on the
Cases action row — **replaced 25 Nov 2026 by Add status on the who's-where
strip** (below), open to everyone — who,
why (Training day / RDO / Conference / Course / typed), all day over a run of
days or set hours on one day, a note; and **Coming up** with Remove.
`action=away` on `api/calendar/today.js` (GET list, POST, DELETE `id`;
`api/_away.js`, record `away:entries`) writes to the Staff Leave calendar via
`leaveCalendarRequest` (as bookings@, else the service account, else the
bookings calendar) — **Grape, like leave**, titled "Mat — Away · Training day"
or "Mat — RDO" (`awayTitle` / `readAwayTitle`), "Not leave …" in the
description. **Nothing goes to Xero**; the person fills in their timesheet as
a normal day. `classifyItem` reads it as kind `leave` with label Away/RDO, so
everything that treats leave as "not here" does the same; `whoIsAway` carries
`why` per day and the team leader chip and sheet say "Away" / "RDO" instead of
"On leave". **A timed status entry is never a case** (Brent, 28 Nov 2026:
"Brent — Away · Appointment 12:45–1:30pm" was read as a patient called Brent
with Fowler from the Grape colour): `PORTAL_STATUS` in `parse.js`
(`isNotACase`) — "Name — Away / RDO / Training / Leave …" is never read as a
booking, timed or all day. Brent's own appointments go on the Staff Leave
calendar as "Brent — Away · Appointment {time}" — the time only, never what.
**Never a second entry for the same day** (Brent, 30 Nov 2026: "There is a
double up in the portal and calendar for my RDO this Friday"). His RDO had
been on Staff Leave since March as "Brent - RDO"; adding it in the portal wrote
"Brent — RDO" again — and onto the bookings calendar, because the write to
Staff Leave was refused and `leaveCalendarRequest` fell back. `addAway` now
reads both calendars first (`alreadyOnCalendar`, GETs that no longer bump
`cal:version`) and `sameStatusEvent` in `away.js` (pure) finds an all-day entry
for that first name, any dash, saying the same status over those days; if
there is one the portal keeps it and only records it (`adopted: true`) — Remove
still takes it off. The duplicate was deleted by hand. `clinicalPlan/away.test.js`, `cases/AwaySheet.test.jsx`.
**Away for part of a day is not away for the day** (Brent, 11 Dec 2026: "We
have a meeting from 12-2.30pm but the away tag makes it look like we are away
all day and put mat on leave"). A timed entry on the Staff Leave calendar keeps
its hours (`hours[date]` on `plan.away`, from `whoIsAway`; an all-day entry that
day wins, and `oncePerPerson` never lets a timed entry hide an all-day one). The
leader chip and its sheet do not say Away for it — "Lead Mat · out
11:30am–2:30pm" (`data-leader-part-away`); the who's-where row gives the hours
as `when`, and an Office status saved in the portal still wins.
**…and the strip never says Away for it** (Brent, 13 Dec 2026: "It says Brent and
Mat are 'away' … but we're not actually away"). A timed away (calendar `hours`,
or a portal entry with `allDay: false`) is left out when working out where they
are (`rowOf(…, { ignoreOff })`), then `withBusy` adds "Meeting 12:00pm–2:30pm —
not available for cases" to the row's note; with nothing else known the row is
kind **busy** (tag MEETING or BUSY, `statusTint.busy`, its own "Busy part of the
day" group). An all-day Away is still Away.
`clinicalPlan/partDayAway.test.jsx`.

### Cases is just cases — the Team button (option B, Brent 25 Nov 2026)

"Have a cases page that is literally just cases", built from his pick of the
mock-ups (`claude.ai/artifact/VfpWNEpBq7q3FLNaXYtYZi`, B). A **Team** button
(`cases/TeamSheet.jsx`, `TeamButton`, `data-team-button`) — up to four faces
of people with a status that day and a count of kit jobs + Inbox bookings
(`data-team-waiting`) — sits beside the band's mark on a phone (the title row
has no room at 360px; checked in a real render) and beside search on a
computer. It opens the **Team sheet** (`data-team-sheet`, `useBackLayer`): the
who's-where strip, the day's kit jobs (CaseWeek's own `TaskRow`, carried-over
ones included; `data-team-jobs`), **+ Task** and **Inbox**. The day view draws
no strip and no kit jobs (`DayPanel hideKitJobs`); **+ Booking** is on the
day's line (`AddBooking inline`), and above the week in week view. The
ActionRow is gone. The phone week list and desktop columns keep their jobs.
**+ Booking asks how** (Brent, 25 Nov 2026: "open and give you the option to
add by writing it in, speaking it OR checking the inbox"): `cases/BookingChooser.jsx`
(`data-booking-chooser`, `data-add-via` type | speak | inbox, the Inbox count
on its row) → NewBooking (`start="speak"` opens with the recorder up) or the
Inbox. **+ Task is gone** from the Team sheet ("most of these will be derived
from our activity … mostly automatically from kit movement"); NewTask stays for
the dispatch suggestions and the task sheet. The team leader sheet has a
**Close** (`data-leader-close`) — it could only be left by tapping outside.
**And the day's other items** (Brent, same day: "Why are the items still listed
down the bottom. Toni tm office, list orders and Aimee in Melbourne?"): the
"Also on" list is not drawn on the day view (`DayPanel hideOthers`); it is
**Also on today** in the Team sheet (`data-team-also`, leave left out — the
strip says it). A calendar note about a person — "Toni - TM office", "Aimee -
Brainlab Training MELB" — now sets their who's-where status (`noteStatus` in
`whosWhere.js`: first name, a dash, office words → Office, training / course /
conference / a city → Training with the rest as where; after leave and away and
a status added in the portal, before theatre from the bookings). Then (same day: "The team tap page should have killed those things"):
**Hours and on-call notes** (Brent, 27 Nov 2026: "Put the Ben late start
and Ben on call into the teams page"): day flags of kind `recurringStaffing`
and `onCall` (`teamNotes` in `CaseWeek.jsx`) are not drawn above the day's
cases; they are **Hours and on call** at the top of the Team sheet
(`data-team-notes`). Clinical alerts and kit tasks stay on Cases.
**The week view says the same** (Brent, 27 Nov 2026: "why hasn't the desktop
version been updated with the team location updates?"). The desktop's week
columns and the phone's week list no longer draw leave / away / training chips,
hours or on-call notes, or the "Also on" list: each day has the who's-where
faces under its leader chip (`TeamFaces` in `cases/TeamSheet.jsx`,
`data-team-faces`, a pill per person with a status plus "N notes"), tapping
opening the Team sheet **for that day** (`teamOpen` holds the date). **Every day has it**
(Brent, 28 Nov 2026: "on desktop there's no way to edit the team entries on a
specific day"): a day with nobody on it still draws the pill row with **+ Team**
(`data-team-faces-edit`; **Edit** when there are faces), so any day's Team sheet
— its strip, + Add and Plan days — opens from the week. Clinical
alerts, kit tasks and kit jobs stay on the week.
**The desktop week, option B** (Brent, 29 Nov 2026: "This page is so busy and
messy now"; picked from `claude.ai/artifact/4XvHfwQhRyjrVCvQVfQrdt`): who's
where is said **once, over the columns** — `WeekTeam` in `cases/TeamSheet.jsx`
(`data-week-team`): a column per day, a row per person with a status on any
day that week (same order every day), "Ben Leave" / "Aimee Melbourne" tinted
cells, "N notes", "+ Team" on an empty day; each column is a
`data-team-faces` button opening that day's Team sheet. The case columns no
longer carry the face pills (the phone's week list still does). Both share
`weekColumns(days)` in `CaseWeek.jsx` (`data-week-grid`): an empty weekend day
is half width. The week card's list-order button is the icon only — the place
is already on the card. **Checked in a real render** (Brent, same day: "it
doesn't look as good as your preview"): names once down the strip's left
column (`TEAM_LABEL_WIDTH`), cells say only where ("RHH", "Office"), "—" for
nobody and "+ Team" in an empty day's first cell; the case grid sits in a flex
row behind a gutter of the same width so every column lines up under its day,
and **+ Booking** is a stacked tile in that gutter (`AddBooking stacked`,
`data-add-booking-gutter`) instead of a row of its own.
Also on today lists only what who's where does not already say —
`otherItemsWorthListing` drops notes about a person, leave, and the daily List
Order call.

### Who's where (option B, Brent 25 Nov 2026)

From the "Cases page redesign" canvas (`claude.ai/artifact/UMUjMpRmSQsEEiDSbU7Tgr`)
Brent chose B: a **who's-where strip** under the day's heading on Cases
(`cases/WhosWhere.jsx`, `data-whos-where`; day view only) — an avatar per
person (`WHO_PEOPLE`: files a timesheet or is on the clinical team) with a
ring in the status colour (`statusTint` in `tokens.js`), first name and a short
tag, **+ Add**, and **Whole team ›** (a page grouped Theatre / Office /
Training / Away & leave / No entry, stepping through the week's days). Tapping
a person shows where, when and why, with Remove for an entry. It **replaces
the leave and away chips on the day** (`DayPanel hideAway`); the phone week
list and desktop columns keep theirs. The rules are pure, in
`src/clinicalPlan/whosWhere.js`: Leave > Away / RDO > Training (from the Staff
Leave calendar, via `plan.away`'s `why`) > a status someone added > **Theatre
from the bookings — attended or planned rep** (cancelled / not-required cases
ignored) > **Office by default for Erin and Toni** > nothing.
**…only on a day they work** (Brent, 28 Nov 2026: "how have you managed to put
Erin in the office every single day next week"): `worksThatDay` in
`whosWhere.js` — Toni on her fixed days (Mon, Wed, Thu, `workPattern`), never
for a flexible pattern (Erin: her days vary, so nothing shows until a status is
added), never on a weekend or public holiday. **Leave shows as
"Leave" only.** Away and Leave share the leave purple ("flags it in the same
way"). **Add status** (`cases/StatusSheet.jsx`, replacing the + Away sheet and
button of 24 Nov) is one form for Theatre, Office, Training / travel (where),
Away (why) and Leave, **open to everyone on the staff list** (`mayAddAway`;
`AWAY_EDITORS` narrows it). Training, Away and Leave go on the Staff Leave
calendar in Grape as before (`Aimee — Training · Melbourne`, `Mat — Leave`,
read back by `readAwayTitle`); Theatre and Office are kept only in
`away:entries` (`kind`, `where`). `action=away` GET takes `from`/`to` for the
week (`awayBetween`), polled with the week. `whosWhere.test.js`,
`WhosWhere.test.jsx`, `StatusSheet.test.jsx`.
**A change made in the portal is the answer for that day** (Brent, 27 Nov
2026: "The portal is not saving our locations in the team tabs when we change
them"). They were saved — but a Training / Away / RDO day read from the
calendar always beat a status added in the portal, so the strip kept the old
answer. Now the **newest status saved for that day** (any kind, by `at`)
wins (`addedRow` / `calendarKindRow` in `whosWhere.js`); a Leave / Training /
Away saved in the portal shows at once, before the calendar is read again. The
one exception: **Leave on the calendar with no portal record** (approved
through the leave form) is never hidden by an added status. The calendar
entry itself is left as it is — the other days of a week's training stay
training. Tests in `whosWhere.test.js` ("a change made in the portal …").
**Not working** (Brent, 26 Nov 2026: "we need the ability to have an option
which is just 'not working'"): a sixth status (`notworking` in `STATUS_KINDS`,
grey `statusTint.notworking`, tag OFF) for a day someone does not work — not
leave, not away. Kept in `away:entries` only (`calendar: false`), so nothing
reaches the Staff Leave calendar or Xero; it ranks with the other statuses
added in the portal, so it takes the place of Erin's and Toni's office default
and of theatre read off the bookings, and the whole-team page lists it under
its own **Not working** group.

**Working from home** (Brent, 27 Nov 2026: "a work from home office day
option"): a seventh status (`wfh` in `STATUS_KINDS`, `statusTint.wfh` a lighter
office blue, tag WFH) — an office day worked from home. Portal only
(`calendar: false`), ranked with the other added statuses; its own group on
the whole-team page; a calendar note "Toni - WFH" / "working from home" sets it
(`noteStatus`).

**Erin's days come from her own calendar notes** (Brent, 28 Nov 2026: "The
calendar has information about her days, so make sure you pull from there
and then let her update"). Erin writes all-day "Erin - office" entries on the
bookings calendar; `noteStatus` reads them (a time after it — "office - 1pm
start", "office 10-2" — is the row's note, the place stays TechnoMed office),
and a status she adds in the portal still wins.
**Plan days** (Brent, same day: "bulk update their days with a calendar style
editor instead of having to open each day"): `cases/PlanDays.jsx`
(`data-plan-days` beside Whole team ›, `data-plan-days-sheet`): who, a status
(or Clear), a five-week Mon–Sun grid (‹ › four weeks), tap days, **Set N days
to …** — each run of days in a row is one entry (`dayRuns` in
`whosWhere.js`), POSTed one after another to `action=away` (never in
parallel — the list is one key); Clear deletes the person's entries touching
the chosen days (a longer entry comes off whole, asked first). Each cell shows
the portal status already saved (`plannedOn`). Calendar notes and leave are
not edited here. **Ben's boys week** (same day: "the week he has his boys and
has late starts and early finishes"): status `boysweek` (`STATUS_KINDS`,
`onlyFor` Ben — `kindsFor(email)`, refused for anyone else by `cleanAway`;
portal only). It never replaces where he is: `whosWhere` works his row out
without it and adds "Boys week — late start, early finish" to the note
(`boysWeek: true`); with nothing else known the row is Boys week itself (tag
BOYS WK, `statusTint.boysweek`). `PlanDays.test.jsx`.

### On-call roster and swaps (Brent, 5 Dec 2026)

"An on call swap platform in the portal, where a staff member can apply to swap
their on call weekend … know what the on call roster is for 2027 … the first 6
months of 2027, with a review to be planned in June/July … suggest a weekend to
swap … the two staff to communicate via the app via notifications and
accept/refuse … notify Erin of the swap … notify the rest of the clinical team
… (by email). The on call person for a weekend should appear in the cases page."
- **The roster** is `ROSTER_2027` in `src/clinicalPlan/onCallRoster.js` (pure,
  `onCallRoster.test.js`): the "Final on call" column of Brent's
  2027_Weekend_On_Call_Roster.xlsx, Fri 8 Jan – Fri 25 Jun 2027 (`ROSTER_UNTIL`),
  Ben, Aimee, Brent and Mat, a weekend being 5pm Friday to 7:30am Monday keyed by
  its Friday. Stored once as `oncall:roster` (`{weekends: {friday: email},
  version}`), changed only by an accepted swap. From `REVIEW_FROM` (1 Jun 2027)
  the screen asks for the review; July onwards is not entered.
- **Swap or cover** (Brent's choice): a swap trades two weekends, a cover gives
  one away with nothing back. Me → **On-call swaps** (`pages/OnCall.jsx`, sub
  `oncall`, `/?go=oncall`): your weekends with **Swap or cover** → suggestions
  (`suggest`: that person's weekends within `SUGGEST_WEEKS` 10 of yours, nearest
  first, that both can do — never someone on leave / away / training / not
  working (portal leave, `away:entries`, the Staff Leave calendar; Brent is on
  leave until 11 Jan 2027), never Ben on a weekend he has the boys (every 14 days
  from `BOYS_ANCHOR` 8 Jan 2027 — shown to others only as "a family weekend"),
  never three weekends in a row); their other weekends listed with why not, still
  choosable, since they agreed it in person. A note, then **Ask {name}**.
- **The flow** (`api/_onCallSwaps.js`, `onCallStore(deps)`, on
  `api/calendar/today.js?action=oncall`, GET / POST `op` request | respond |
  cancel; `oncall:swaps`, written under `oncall:lock`): a request pushes and
  emails the other person (label "On-call swap"); only they can Accept or Refuse
  (with a reply); accepting re-checks the roster (`checkChange` — a weekend no
  longer theirs fails it, "Not made"), changes it, retitles both weekends'
  calendar entries, pushes the asker and Erin (`swapApprovers`, the leave
  approvers), and emails Erin and the two people with the rest of the clinical
  team copied. A refusal tells the asker. The asker can **Take back** a waiting
  request; an admin can clear one.
- **The calendar** is still what everything reads (timesheets, call-ins, the
  Cases chip). Brent approved, once, on the first open of the screen
  (`setUpCalendar`, `oncall:setup`): every old repeating on-call series is ended
  on 31 Dec 2026 (`endRule`, `UNTIL=20261231`, `sendUpdates=none` — no guest is
  emailed) and the roster written as one all-day entry per weekend, Fri to Tue
  exclusive, "{Name} on Call 5:00pm Fri - 7:30am Mon", grey, free, marked
  `extendedProperties.private.tmOnCall = {friday}`; a swap PATCHes that entry
  (`onCallCalendar.setWeekend`). The Christmas cover entries (22 Dec – 4 Jan)
  are not repeating and are left alone. A calendar that refuses leaves the swap
  made and says "fix it in Google".
- **On the Cases page** (`day.onCall`, `onCallOn` in `buildWeekPlan.js`, in
  `planSignature`): an **On call: Aimee** chip (`data-on-call-chip`) beside the
  team leader on the phone's day line, each day of the phone week list and each
  desktop week column — Friday to Sunday, weekends included (an entry whose
  last day is a Monday is left off that Monday; the team's older Fri–Mon
  exclusive entries end on the Sunday and show it — Sunday was missing at first), and
  on the Lists view (`data-lists-on-call`: the day's on a phone, the week's on a
  desktop — Brent, 7 Dec 2026) — tapping opens On-call swaps. The chip wraps the name under "On call:" in a half-width weekend column, never cut off (Brent, 9 Dec 2026). A cover breaks between the people ("Mat ·" / "Brent 10–4", each kept whole) so it stays inside the column too (Brent, 10 Dec 2026). Read from any on-call
  calendar entry, so the old 2026 ones and the Christmas cover show too.
  **Part of a weekend covered** (Brent, 9 Dec 2026: covering Mat 10–4 on a
  Saturday — "a note on the portal … Mat's hours should drop"): a **timed**
  on-call entry ("Brent on Call 10:00am - 4:00pm (cover)") is a cover, never a
  weekend. The chip reads "Mat · Brent 10–4" (`onCallOn`, `shortHours`), and
  `onCallHoursFor` takes its hours off whoever holds that day (and gives them
  to the coverer when they are paid on-call); `periodEvents` now carries each
  entry's `start` / `end`. `clinicalPlan/onCallCover.test.js`.
  **A handover day shows who took over** (Brent, 31 Dec 2026: "Mat commenced
  today at 0700" — Ben's Christmas block ends 0700 Thursday, Mat's starts then,
  and the chip read Ben). `onCallOn` gives the day to whichever all-day entry
  holds more of it (`blockHours`); pay already splits it (Ben 7h, Mat 17h).
  `clinicalPlan/onCallHandover.test.js`.
  `api/onCallSwaps.test.js`.

### Events and RSVPs (Brent, 25 Nov 2026)

"An RSVP portal within our Technomed portal for dinners etc … as good as
RSVPify", built from the approved mock-ups (`claude.ai/artifact/X68K93QyWJY2vbDohfijhg`).
**Me → Events** (Administration group, `events=access` 200 — admins and anyone
named organiser on an event): `pages/events/Events.jsx` (new event by kind,
Contacts, coming up / past), `EventPage.jsx` (Guests · Invite and details ·
Reply form · Venue and costs · Check-in), `Contacts.jsx` (also the "Add guests"
picker). Guests open **`/e/{token}`** with no login (`GuestPage.jsx`, matched
in `App.jsx` before the PIN screen as `GUEST_TOKEN`): the uploaded invite (or a
TechnoMed design), details, Yes / Maybe / Can't make it, the event's own
questions, a confirmation with Add to calendar and Change my reply; `?stop=1`
unsubscribes. Served from `api/guides.js` — `rsvp=` (view, reply, stop,
invite → 302 to a Dropbox link, ics) **before the session check**, the token
the whole of the access; `events=` for organisers. Logic in `api/_events.js`,
pure rules in `src/events/model.js` (question library, `cleanAnswers` — only
what the form asks, in its shapes — `summarise`, `parseVcf`,
`matchPhoneContacts`, `parseContactList`, `icsFor`). Redis: `events:contacts`,
`events:index`, `event:{id}` (guests inside), `rsvp:{token}`; writes under
`{key}:lock`. Only admins start or delete an event; organisers are chosen per
event. **Contacts come from email first** (Brent: "Choose contacts that cross
reference with my email first … forget others") — a phone `.vcf` only fills
mobiles for people already in the list, never adds anyone by itself.
**Phone matching, second pass** (Brent, same day: "a lot of the phone numbers
haven't matched"): the list's names carry titles and brackets ("Dr Matthew
(Matt) Belford") and the phone has "Matt Belford", so a full-name match found
51 of 281. `nameForms` in `src/events/model.js` gives every "first surname" a
contact could be saved under — titles off, a bracketed nickname or second
surname, a middle name gone by ("P. Scott Mackie"), short and long first names
(`NICKNAMES`, both ways) — against the card's first and last word; a name two
people could share is never guessed, a role ("RHH DMI Chief Radiographer") is
not a person (`NOT_A_PERSON`), and "+61 0438 …" now reads as a mobile. On his
phone: 62 matched. The rest of the gap is people who are only in the phone:
`matchPhoneContacts` also returns `work` — unmatched cards with a mobile whose
org or title says a hospital, role or distributor (`WORK`; a name only when it
is a role, `NAME_WORK`), each with a group (`phoneGroup`) and hospital — and
Contacts shows them under **Only in your phone** (`data-phone-only`), clinical
staff ticked, reps and the unclear not, **Add N to contacts** (tag "From
phone"). Nothing is added without that tap. `importContacts` treats the same
mobile as the same person when there is no email, so adding twice adds once. Import a list takes
CSV (a `Keep?` column's No rows skipped) or the email sweep's JSON. **Sending**
(`sendToGuests`): email as the organiser (`sendEventEmail`, letterhead label
Invitation / Reminder, each guest's own link, an unsubscribe line) and SMS
through a **ClickSend sub-account** (`api/_clicksend.js`:
`CLICKSEND_USERNAME`, `CLICKSEND_API_KEY`, `CLICKSEND_FROM` the dedicated
number; "Reply STOP to opt out"; "not set up" until the keys exist). Opted-out
contacts are skipped (Spam Act). Invite, remind those who haven't replied,
remind those coming — each a person's tap, asked once; nothing is automatic
yet. A yes past `capacity` (a partner is a seat) goes on the waitlist. Venue
sheet and MTAA hospitality record (cost, share, per head, healthcare
professionals) download as CSV. The invite (picture or PDF ≤ 3 MB) is filed at
`/Admin/Events/{id}/`. Not yet: automatic reminders, QR check-in (check-in is
by name), SMS replies coming back. `api/events.test.js`, `src/events/model.test.js`.
**Photos on the Events page** (Brent, 26 Nov 2026: "search some photos on
Dropbox from our team and include these in the Events page … from the ten year
anniversary party and other labs"). Me → Events opens on a photo hero moving
through the best of them, a picture card per kind of event to start one, events
as cards with a date badge, a countdown and a coming / invited bar, past events
in a strip, and a **Memories** gallery with a full-screen viewer
(`pages/events/photos.jsx`); each event opens on its own photo hero with the
replies at a glance and its sections as pills (`EventPage.jsx`). The photos are
hand-picked Dropbox files listed in `api/_eventPhotos.js` (`ALBUMS`, `PHOTOS`;
the page gets ids and captions, never paths — `gallery()`) and served by
`events=photo&id=` on `api/guides.js` as Dropbox thumbnails (`thumbnail()` in
`_dropbox.js`, `size=large` for the viewer), to people with Events access only;
only listed ids are opened. **They are never copied into this repo, which is
public.** Lab photos are of the team and the room, never a specimen or an
operative field. `api/eventPhotos.test.js`.

### Incident reports (Brent, 1 Dec 2026, option A)

"An incident reporting feature which is a similar set up to the booking of a
case with tabs and buttons you can choose to explain the situation/story";
he chose A of `claude.ai/artifact/D7cc5b326br3z3w8FVQUbH` (three steps). Me →
**Safety → Incidents** (`pages/incidents/Incidents.jsx`: every report, Draft /
Sent; **Report an incident**) → `pages/incidents/ReportIncident.jsx`
(`useBackLayer`): **1 What happened** — the case found from the usage scans
(`resupply-find`), or "Not about a patient's case"; the kind (`KINDS`: implant,
instrument, kit, sterility, patient harm, near miss, courier, other); the
items from that usage, ticked. **2 Tell the story** — chip groups per kind
(`STORY`), tapped once (happened), twice (looked for, not seen → "No evidence
of …"), a third tap clears; whose product (`INCIDENT_DISTRIBUTORS`, from the
items by `distributorFromItems` — Boost → Device, DTBV → KT); photos (shrunk on
the phone, filed in Dropbox at `/Admin/Incidents/{YYYY}/{id}/`, ≤6, 2.5 MB);
a note. **3 Check and send** — `draftReport` writes the title and text from
the taps, every word editable ("Write it again from my taps"); attached:
the photos, the usage scan the portal filed, and a usage sheet of that
distributor's lines (`buildUsageWorkbook`); who hears: the distributor's
`incident_*` contact (Admin → Supplier notices; Device is Mike Hand, the rest from
our usual contacts — correction `incidents-2026-12-01`), optionally RHH CSD /
Calvary CSSD (`rhh_repairs` / `calvary_repairs`), and always Brent (incident
log) and the clinical team copied; nobody outside ticked → to Brent only.
**Save only** or **Send report** (asked once). Pure rules in
`src/incidents/model.js` (`cleanIncident` — only these fields; `model.test.js`);
store and send in `api/_incidents.js` on `api/usage/agent.js?action=incidents`
(`op` list | get | case | save | send; no new function): `incident:{id}`,
`incidents:index`; recipients only from the server (`recipientsFor`); sent as
the reporter (`sendIncidentEmail`, letterhead label "Incident report"), once
(`incident:sending:{id}`, 409 after, `again` to resend); a sent report cannot
be changed; only its starter or an admin edits or sends; anyone signed in reads.
The subject names the case like a usage email; the email log label does not.
`api/incidents.test.js`. Not yet: a TGA report (Brent decides), an incident
from Edit booking.

### Policies and procedures (Brent, 1 Dec 2026)

"A resources section in the portal to store documents like policies and
procedures so they are easily accessible and centralised in one place … a bit
like the resources page in the kit tab." Me → **Policies and safety →
Policies & procedures** (`pages/Policies.jsx`, sub `policies`; also in the
portal search). It reads Dropbox **/Admin/Policies and Procedures** where the
office keeps them — linked where they are, never copied: `api/_policies.js`
(`arrangePolicies`, pure): a section per top folder (loose files under
General, last), **Superseded / Archive / MASTER TEMPLATES folders left out**,
a PDF and a Word copy of the same name shown once as the PDF (`also`), `~$`
lock files ignored. Cached 30 min (`policies:catalogue`, written through the
body); **Look in Dropbox again** reads it fresh. Opened in DocViewer (kept on
the phone by `rev`), only paths the list offers (`openable`). **Admins add a
document** (Brent: "Admins only") into a section or a new one
(`policies=upload` / `upload-part` on `api/guides.js`, the Resources piece
upload; `uploadPath`, `keep` — never overwrites). What staff see is whatever
Brent files in that folder (he files what Erin sends). `api/policies.test.js`.

### Supplier booking notices (Tasks 8/9)

`api/_bookingNotices.js` holds the rules and contacts (Redis `notices:settings`,
seeded from `DEFAULT_CONTACTS`/`DEFAULT_RULES`, edited in Admin → Notices). Every
booking route in `api/calendar/today.js` (create, save, move, cancel, delete,
accept) calls `prepareNotices`, which returns previews held in Redis for a day;
the client shows them in `cases/NoticeSheet.jsx` and confirms by id
(`action=notify`). Each draft can be unticked (not sent) or opened and its
subject and wording edited — `edits: {id: {subject, text}}` on `notify`, the
html rebuilt from the edited text through `escapeHtml`. **Recipients are never
taken from the client**; they stay as the server wrote them. A rule may be set to send
on its own. **Every confirm-to-send acts once**: `takeNotice` is a GETDEL (a failed
send is put back by `restoreNotice`), Inbox Accept claims
`bookingcand:accepting:{id}`, leave approve/decline `leave:acting:{id}`, meeting
minutes `meeting:finalizing:{id}` — each let go only if the action failed
before writing. Device Technologies are on no rule: they asked not to get booking
notices. **Asher has left Device — everything that went to him goes to Mike
Hand** (Brent, 28 Dec 2026): loan set requests copy Mike, incident reports go
to Mike ("Hi Mike"); corrections `device-mike-2026-12-28` and
`device-asher-left-2026-12-28` (a `replace` of his address in every saved
contact, plus `greetings`) for the copy saved in Redis. Notices for an edit made offline and sent later are not offered.

**Send the supplier booking emails again** (Brent, 26 Nov 2026: "Ben
booked the case but accidentally chose not to send the email"). A button in
Edit booking (`data-resend-notices`, above Call this case off) →
`action=renotify` (`handleRenotify`): the booking as it now stands is offered
as a new booking through `prepareNotices` and the ordinary notice sheet —
each email shown, editable, sent only on confirm; recipients from the rules.
Nothing on the calendar changes; a called-off booking is refused (409).

**An edit offers a booking notice only when the case moves** (Brent, 11 Nov
2026: "the portal will automatically draft emails at the drop of a hat … the
only reasons … moves dates, is cancelled, or … a change of set … that
involves a loan set"). `noticesFor` returns nothing for a changed/moved
booking unless its date or hospital changed; a new booking and a
cancellation still offer as before, and loan-set emails keep their own rules
(new set, set changed, date/hospital changed, no longer needed).
**…except a supplier the edit brings onto the case** (Brent, 15 Dec 2026: an
RHH ACDF changed to Lonestar "didn't ask me to notify KT medical"): a rule
that did not match the booking before and does now (its hospital the booking's
hospital now) is offered a **New booking** notice, whatever else changed
(`newlyOn` in `noticesFor`). `api/bookingNoticesNewSupplier.test.js`.

**Every notice lists the case in one order** (Brent, 18 Nov 2026):
Patient, Surgeon, Date, Hospital, Procedure, then Kit (booking notices,
`NOTICE_ORDER`) or Loan set (loan set requests and hospital loan notices).

**A supplier is judged on the booking as it now stands** (the hospital, before
or after): a case switched from Diplomat to Mariner offers Signus nothing — Brent
does not want them told about a case that is no longer theirs — and Device gets
the loan request. A cancellation is judged on the booking as it was.
**Loan-set emails are offered only for a set new to the booking** (Brent,
4 Nov 2026): on first placement, or when an edit adds that set (Diplomat →
Mariner). A list-order change, date tweak or note on a booking whose loan was
requested by hand offers nothing (`newToBooking`). Updates and cancellations
still follow requests the portal itself sent.
**…or arranged by hand, when the case moves** (Brent, 1 Dec 2026: Berwick's
X-Core and Citadel were asked of Globus and Calvary loans by email; moving the
case to the next day offered nobody anything). `arrangedBefore` in
`_bookingNotices.js`: when the booking already carried the loan sets and its
date or hospital changes, with no portal record of a request, the loan is
taken as arranged for the old day and `loanRequestsFor` and
`hospitalLoanNoticesFor` offer an **update** ("Date: 2/12/2026 → 3/12/2026").
A list-order or note change still offers nothing. `bookingNotices.test.js`.
**The hospital's loans team is told about loan sets** (`hospitalLoanNoticesFor`,
`DEFAULT_HOSPITAL_LOAN_NOTICES`: Calvary on, RHH off): ordered, changed (set or
date), no longer coming — tracked per booking as `loanreq:{event}:hosp-CLV` so
it is said once. The auto-add card and Edit booking choose systems by button
(`cases/KitPicker.jsx`), writing the same kit line the notices read. Mariner is
offered as **Mariner MIS** and **Mariner Open** (`SYSTEM_BUTTONS`, `variantOf`
in `inventory.js`) — one Mariner said precisely; tapping either replaces a plain
"Mariner" and keeps its supply.

**A booking email is offered as a move** (`movedOnCalendar` in
`bookingSources.js`) only for the same surname and surgeon on another day
within four weeks, one such entry — and never (Toni, 5 Nov 2026, two Oakleys):
when the email is a redo / revision / return to theatre / washout (a new
operation, `NEW_OPERATION`); when the entry's day has already passed and the
email is later; or when both name spinal levels (`levelsIn`) and none are
shared. `bookingsOnCalendar` carries `procedure` for this.

### Bookings say where their kit comes from, and a pasted message books itself (Brent, 16 Nov 2026)

"Choose the system and confirm it in the booking when added, rather than
having consignment? in the field … You know what systems exist at each
hospital, so you need to start booking accordingly." `kitWithDaySupplies` in
`src/clinicalPlan/kitSupply.js` (pure, `kitDaySupplies.test.js`) gives every
system on a booking with no supply one, by the day: `suggestSupplyOnDay` with
`nth` = 1 + the non-cancelled bookings at that hospital that day drawing on
the same system's shelf set (a loan case brings its own). A supply written by
a person is never changed; unknown systems and navigation are left alone.
Applied in `writeBooking` (Add booking, Inbox Accept, a pasted message) and in
`handleSave` whenever an edit touches hospital, procedure or kit (the day's
other bookings, this one left out). `bookingsOnCalendar` now carries each
case's `hospital` and `supplies` for it. The "?" on a card stays only for
bookings typed in Google.

**Paste a message** (Brent: a registrar's WhatsApp — "add it straight in to the
bookings for the day"; "Don't need the UR number"). Add booking → **💬 Paste**
(`cases/PasteMessage.jsx`) → `action=book-message` (`handleBookMessage` in
`api/calendar/today.js`): `readMessageBooking` in `api/_readDictatedBooking.js`
(the dictation prompt with `{ message: true }`; "Boss Gupta" is the surgeon;
clinical context — mechanism, ICU — into notes; the surname from the word in
capitals, `capitalsSurname`; never a given name or UR, `stripIdentifiers`
after). No kit named → the surgeon's usual for that operation (`assumedKit`,
system only — `writeBooking` sets the supply for the day); AIRO on an RHH
pedicle-screw case as always. Written straight to the calendar, attributed
"(from a message)", supplier notices offered as for any new booking. The
message not saying the hospital or day → `needs` and the screen asks (RHH /
Calvary buttons, a day); no patient or surgeon → **Fill in the form** with what
was read. The same surname with the same surgeon already booked that day is
refused (409), so pasting twice books once.

**After-hours call-in beside the attending rep** (Brent, same day: "for when
staff attend a case out of hours that they were called from home for").
Edit booking, under Rep attended, for a case today or past: a button per
rep who is paid call-ins, ticked or not (tapping one on ticks them as attended
too — Brent's screenshot showed nobody ticked, so nothing appeared) (`paidCallIns`: Ben, Aimee, Mat, April —
not Brent) → `action=case-callin` on `api/timesheet/agent.js`
(`setCaseCallIn`): one call-in on that day in their draft, keyed by the
booking id — the same id the automatic logging uses, so never two; off takes
it away and is remembered (`offCallIns`) so the automatic logging does not put
it back; refused (409) once that fortnight is submitted. Anyone signed in may
tap it for the person who went; who tapped is kept (`callInsTappedBy`).

### System suggestions and Brainlab billing (Brent, 3 Nov 2026)

`src/clinicalPlan/systemSuggestions.js` holds Brent's operation → system rules
(`SYSTEM_GROUPS`) and surgeon defaults (`SURGEON_SYSTEMS`): a thoracolumbar
fixation offers pedicle screw systems only, ACDF offers cervical cages, ALIF is
Catenary only, and so on. It narrows the buttons, never forbids — everything
stays behind "All systems". **Add booking** (`NewBooking.jsx`) shows the
suggested systems as buttons once a procedure is typed, and on a hand-entered
booking pre-ticks the surgeon's usual (`picks`), as Brent approved on 4 Nov.
A booking read from an email follows what the email asks for: systems it names
are applied first, so nothing is ticked over them. Northstar (Device) and
REline (Nuvasive/Globus) are in the inventory as loan-only (`mainlandOnly`).
Two filters on top (Brent, 4 Nov 2026): **Firebird and Forza XP are offered only
for JPW, and Atallah at RHH** (`ONLY_FOR`); **TM Screw Removal only when the
procedure says extension, revision or removal, and the Mariner Outrigger only
for an extension** (`ONLY_WHEN`). A revision is an add-on to its fusion, never
pre-ticked; only a booking that is nothing but a removal leads with the kit.
**Bookings from email assume the kit from the same rules** (Brent, 6 Nov 2026):
`assumedKit` falls back to `suggestSystems` when `SURGEON_PREFERENCES` has no
row — one operation and one pick only, otherwise it asks. Fowler and Atallah
at RHH: Dakota for ACDF, Reform Cervical for posterior cervical. A cervical
range with posterior screws/fusion and nothing anterior is posterior cervical,
not pedicle screws. `NewBooking` passes `fromRules: false` (its own picks).
**A system written in the booking beats the surgeon's usual** (Brent, 18 Dec
2026: Toby's RHH list wrote "Trauma ACDF Shoreline" for JPW and the portal
booked Lonestar). The RHH list's UR number had sat between the kit cell and
the patient and was read as the kit: `parseTheatreList` now never takes a
number-only cell, prefers a cell naming a system, and failing the left takes a
system written elsewhere on the row (the procedure). And `assumedKit` takes
one system written in the operation or notes (`writtenSystems` in
`deduceKit.js` — what is in situ, existing or being removed left out) over the
surgeon's preference, "written in the booking". `clinicalPlan/writtenKit.test.js`.
**Patients are names, kits are systems** (Brent, 18 Dec 2026, the same email: "Only actual kit names should be included as kit. The portal should not confuse patient names or other details as kits"). Toby had put the UR before the name in the patient cell, so `readPatientCell` skipped it and read "ACDF C4/5" as a patient called Acdf — the booking went out to KT as patient Acdf, with the real patient's name in the kit. Now a leading number is taken off the patient cell; a cell with a spinal level or an operation word, or a capitalised acronym (`NOT_A_SURNAME`: ACDF, VNS, PLIF …), is never a patient; a "Surname, Given" name in ordinary case is (it had been missed). `kitNamesOnly` in `systems.js` keeps only the systems named (with Open / MIS, and navigation only where written) on the kit line and puts the cell as written in the note — used by `parseTheatreList` and `cleanCase` in `_readBookingDocument.js` ("Kit as written: …"). `clinicalPlan/writtenKit.test.js`.
**Loan implants — an implant bank beside the instruments** (Brent, 18 Dec 2026: "Occasionally we require an implant bank of implants only (without instruments) … Some cases we might use consignment instruments and loan implants"). Not a sixth supply but an add-on in the same bracket: "Global BMD PLIF (Consignment + loan implants)", or "(Loan implants)" alone (`saysLoanImplants` / `LOAN_IMPLANTS_SOURCE` in `systems.js`, `loanImplants` on a `parseKitSupplies` entry, `setLoanImplants` in `kitSupply.js`; `matchSupply` never reads it as a bare Loan, so the instruments still draw on the shelf). A **+ Loan implants** toggle under each system's supply buttons (`cases/LoanImplants.jsx`, `data-loan-implants-toggle`) on Add booking, Edit booking and the kit picker, hidden on a whole Distributor Loan set; the cards add "+ loan implants" (`data-loan-implants`; in `planSignature`). The distributor gets the ordinary loan request for "{system} implants only (no instruments)" (`IMPLANTS_ONLY` in `describeBooking`), worded "Please send a loan bank of implants only — no instruments", and a Mariner implant bank never asks for the navigation instruments. An email saying "loan implants" / "implant bank" after a system is read the same (`kitNamesOnly`, the reader's prompt). `clinicalPlan/loanImplants.test.js`, `api/loanImplantsNotice.test.js`, `cases/loanImplantsToggle.test.jsx`.
**Brainlab is not written onto a booking from an email** (Brent, same day: "stop including spinal Brainlab in bookings … It's not needed when adding bookings. The only purpose of it is to inform the billing"). `kitNamesOnly` drops navigation words and a lone "Spinal" / "Cranial" from the kit line (`withoutNavigationWords`; Varioguide stays — it is listed like a system), `brainlabFromKit` no longer adds BRAINLAB (No F2F is kept, so a Toby list case is "Patient (No F2F) - Dubey"), the reader's note loses sentences only about navigation (`onlyAboutNavigation`), and Inbox Accept no longer writes "Navigation: …". The Brainlab billing rules read the operation as before (`brainlabService`); the Brainlab billing row in Edit booking still writes its line when someone chooses one. Bookings already on the calendar are left as they are.
**The pedicle screw system is listed first** (Brent, 18 Dec 2026: a PLIF booked from the buttons wrote "Global BMD PLIF + Diplomat" and the title read "… GLOBAL BMD PLIF - Dubey" — "The pedicle screw system should always be listed first"). `kitScrewSystemFirst` in `systems.js` moves Diplomat, Mariner (not the Outrigger), Firebird, Northstar, REline and Reform to the front of the kit line — split only outside brackets, each part kept as written — in `writeBooking` (so the title names it) and in `handleSave` whenever the kit is touched; `screwSystemsFirst` orders the card chips the same way (`suppliesFor`). Bookings already on the calendar keep their title until edited. `clinicalPlan/screwFirst.test.js`.
**A cervicothoracic ACDF is an ACDF** (Brent, 22 Dec 2026: Dubey's "C7/T1 ACDF" was ticked Northstar — "Northstar is for lateral mass cases"): a C–T range reads as posterior cervical only when nothing says ACDF, ACCF, anterior or a disc replacement (`GROUP_TESTS` in `systemSuggestions.js`). **Add booking counts the day** (same day: a second Shoreline at RHH said "nothing to order" while RHH's one set was with another case): `supplyFor` in `NewBooking.jsx` uses `suggestSupplyOnDay` with the day's cases on that shelf (the server's rule), and the system's box says "{hospital}'s set is already booked that day — in use for pt …" (`data-day-set-in-use`) instead of "nothing to order". `cases/newBookingDaySupply.test.jsx`.
**Tasmin means Global BMD PLIF** (Brent, 28 Dec 2026: Dubey wrote "Mariner + Tasmin" on Calvary's booking for 8 Jan — "an obsolete Signus PLIF cage that doesn't get used. He should be writing E4 Global BMD"). `TASMIN` / `withoutTasmin` in `systems.js`: a `SYSTEM_ALIASES` row (so `resolveKit` reads it everywhere) and applied first in `kitNamesOnly` (so an email's "Tasmin" is not dropped into the note); the booking reader's prompt says the same. Not limited to Dubey — nobody books Tasmin. A Dubey PLIF / TLIF with no cage already gets Global BMD PLIF (`cageFor` default). `clinicalPlan/tasmin.test.js`.
**KT is the distributor, never a system** (Brent, 6 Nov 2026): `resolveKit`
drops "KT"/"KT Medical" from a kit line, so "KT Lonestar" is Lonestar and a
kit of only "KT" is empty — and a JPW ACDF then assumes Lonestar.

**CYLOX is one name** (Brent, 2 Dec 2026: "Get rid of the inconsistency of
CYLOX and CYLOX ST. Drop the ST from all bookings irrespective of if it appears
in the original booking info"): a `SYSTEM_ALIASES` row in `systems.js` turns
"Cylox", "Cylox ST" and "CYLOX-ST" into **CYLOX** wherever `resolveKit` runs —
reading a booking back, the Inbox card and every write. The three bookings
written "Cylox ST" (Forward 9 Dec, Holmes and Cairns 7 Oct) were corrected in
Google the same day. `clinicalPlan/cyloxName.test.js`.

Brainlab / AIRO is navigation, not an implant system. At **RHH** TechnoMed runs
the navigation and AIRO and **bills Brainlab per case: $300 with AIRO, $250 for
navigation without AIRO** (mostly stereotactic needle biopsies and complex
cranial). At **Calvary** we do not support navigation and do not bill. Bookings
are meant to become the single source of truth on the front end (e.g. to
populate the Brainlab invoice) and usages on the back end (resupply).

**AIRO is booked by itself on RHH pedicle-screw and lateral-mass cases**
(Brent, 11 Nov 2026: "should have auto AIRO booked and not rely on someone
tapping it" — October's invoice had five such cases with nothing on the
booking). `kitWithAutoAiro` / `needsAutoAiro` / `isPedicleOrLateralMass` in
`src/clinicalPlan/brainlab.js`: pedicle, lateral mass, PSF, PLIF, TLIF, S2AI,
posterior … fixation/fusion/screws, or a level range with fixation/screws when
nothing says anterior — never an SIJ screw, posterior fossa crani, ACDF,
corpectomy or a removal alone. Applied in `writeBooking` (Add booking and
Inbox Accept) and in `handleSave` whenever an edit touches hospital, procedure
or kit; Add booking shows the AIRO + Curve button pressed (attendance
required) with "AIRO added automatically" until someone changes it. Kit gains
`BRAINLAB AIRO & CURVE` once; any navigation already there is kept. "No AIRO"
/ "Brainlab not required" in the notes leaves it off.
**Replaced 20 Nov 2026 — AIRO is a label, never a system or a button**
(Brent: "Airo spin is not an implant … I think the AIRO buttons are a waste
of space … All I want is for AIRO to be labelled on all cases involving
screws and for max fax post op spins and the SIJ cases for orthopaedics, or
where it is otherwise written in the booking. It shouldn't be included as a
system"). `writeBooking` and `handleSave` no longer call `kitWithAutoAiro`
(left in `brainlab.js`, unused); Add booking and the Inbox card lost the
AIRO + Curve / Curve only / Other buttons — Add booking keeps one **No F2F**
toggle (whether anybody from TechnoMed is needed), and an email's AIRO goes
into the notes as "Navigation: AIRO + Curve" instead of the kit. The label is
`findNavigation` in `systems.js` (`navigation` on the case, shown in Edit
booking and the desktop week card), now also for the SI joint (SIJ, SI joint,
sacroiliac, iFuse, Rialto) and screws anywhere in the spine or pelvis (a
level, sacrum, ilium, iliosacral, pelvis, pars or percutaneous beside
"screw"); an anterior-only case (ACDF, ALIF, corpectomy, Dakota, Lonestar,
Shoreline, CYLOX, Catenary — plate screws) is labelled only where AIRO is
written. "Airo-Spin", "post-op spin", "scan" and "CT" are navigation filler
(`NAVIGATION_FILLER`), so such a kit entry never gets supply buttons.
**A booked service is not a kit either** (Brent, 25 Nov 2026: "Neurophysiologist
is not a system/kit. It is a service that is booked for some cases. No need for
it to be on booking tabs"): `isServiceOnly` / `isNotAKit` in `systems.js`
(neurophys / neurophysiologist / neuromonitoring / IONM) — no chip on the
cards (`suppliesFor`) and no supply buttons (`systemsToSupply`,
`kitWithDaySupplies`). The kit line in Google is left as typed.
`serviceNotKit.test.js`.
**Booked but not used** (Brent, 30 Nov 2026: "When we don't use AIRO or Nav.
Even when it was booked, we need the ability to say not used"): the Navigation
row in Edit booking has **Not used** (`data-nav-not-used`), which writes
"Navigation not used" into the notes (`notesWithNavigationNotUsed` /
`navigationNotUsed` in `systems.js`; "AIRO not used" typed by hand reads the
same) and tapped again takes it out. The case keeps its `navigation` and gains
`navigationNotUsed` (in `planSignature`); the week card shows it struck
through, "· not used"; `brainlabService` bills nothing for it unless the
booking's own Brainlab billing line says otherwise.
`clinicalPlan/navigationNotUsed.test.js`.
**No implants used** (Brent, 1 Dec 2026: "When you click No usage; it should
appear on the case tab … instead of still listing the system … we did do an
AIRO spin so it needs to be billed as an AIRO case, but there was no implants").
Edit booking's **No usage** button, besides the Redis mark that stops the 6pm
reminder, now writes "No implants used" into the notes (`notesWithNoImplants`
/ `noImplantsUsed` in `systems.js`, a line of its own; "No usage" typed by hand
reads the same) — on the booking once Save is tapped. The case gains
`noImplantsUsed` (in `planSignature`) and `suppliesFor` shows one "No implants
used" chip in place of the booked systems; the kit line is left as booked.
Brainlab billing is unchanged — an AIRO spin is still an AIRO case.
**It reaches the card** (Brent, same day: Switala still showed Mariner Open):
`buildWeekPlan` had never copied `noImplantsUsed` or `navigationNotUsed` onto
the case; it does now, and the chip row is "No implants used" plus an AIRO
chip when navigation was used. **Signus and KT are told** (same day: "When no
implants are used for Signus cases they need to be notified please, same for
KT medical"): tapping No usage on returns `noImplantsNoticesFor` in
`_bookingNotices.js` (pure; `NO_IMPLANTS_NOTIFY` = signus, kt; the booking
kit's distributors, the same contacts as booking notices) through the
ordinary notice sheet — "No implants used — {surname} {date} {hospital}",
"nothing to resupply", sent only on confirm.
`clinicalPlan/noImplantsUsed.test.js`.

### Brainlab billing, and the invoice from the bookings (Brent, 22 Nov 2026)

"I want the portal to be tracking our case attendances from a Brainlab point
of view … build a fool proof system where by when the bookings are entered
into the portal with the relevant navigation, the portal can auto generate
the Brainlab invoice." The rules (his): **RHH** — an attended AIRO case $300,
an attended navigation case (Curve, Varioguide, EM for ENT) $250, No F2F
tracked not billed; **Calvary** — nothing (the theatre techs run the
navigation) except the **Varioguide stereotactic needle biopsies**, $250.
**Toni keeps her booking document and invoices as before for now** (Brent,
22 Nov 2026: "I just want to be able to do it automatically via the portal to
know that it's accurate and possible") — the portal's month runs alongside.
`src/clinicalPlan/brainlabBilling.js` (pure, `brainlabBilling.test.js`):
`brainlabService` — the booking's own **`Brainlab billing:`** line first
(`AIRO` / `Navigation` / `Not billed`; two words so "Spinal Brainlab - AIRO" on
a Calvary email is never read as one; `brainlab` in `LABELS`, read as
`brainlab` on the case, in `planSignature`), then AIRO written, Curve /
Varioguide written, a removal alone → none, posterior screws / pelvis → AIRO,
VP shunts → AIRO **only under Ibbett**, else nav (Brent, 22 Nov 2026), max
fax → AIRO, **ENT → AIRO at $300** (Brent, same day: "if ENT has historically
been billed at $300 I'm happy with that" — through 2025 it was; the two 2026
FESS lines went at $250), cranial → nav, **anterior-only (ACDF,
ALIF, corpectomy) → none**, other spine → AIRO. `sortMonth` puts every case
with a service in one list: `bill` (a roster person on the booking —
`whoAttended`, so "(no attendance)" / "(TM not required)" are not people — or
"we attended" answered), `noF2F`, `ask` (nobody marked attended)
and `notBilled`; `invoiceLine` / `invoiceReference` write exactly what the
invoices have since 2024 ("Surgeon / Patient / Surgery Date d.m.yy / Surgery …
(AIRO|CURVE) / Hospital", reference "{MONTH} {YYYY} Clinical Support", item
**BLCS**, GST exclusive). **Edit booking** has a Brainlab row
(`cases/BrainlabBilling.jsx`, `data-brainlab-billing`): AIRO / Navigation /
Not billed, the rules' suggestion and what it waits on — **never an amount**
(Brent, 22 Nov 2026: billing is for the admin team, not the clinical team;
the rates show only on Admin → Brainlab invoice);
`fields.brainlab` on save writes or removes the line. **Admin → Brainlab
invoice** (`admin/BrainlabInvoice.jsx`; `brainlab-month` / `brainlab-decide`
/ `brainlab-invoice` on `api/xero/info.js`, admins; `api/_brainlabMonth.js`):
the month's bookings read the way the week reads them, answers kept in
`brainlab:month:{YYYY-MM}`, totals ex/inc GST, and **Draft the invoice in
Xero** only once nothing is left to answer — a DRAFT to Brainlab Australia
(`BRAINLAB_CONTACT`, `BRAINLAB_ITEM_CODE`), refused if Xero already holds that
reference. **Checked against the real thing**: every Brainlab invoice since
June 2024 and Toni's booking document (817 of 853 cases agree; the rest are VP
shunts billed both ways, ENT billed $300 against the $250 rule, a microscope
calibration call-out and the Dubey Calvary request), and the live calendar
for Aug–Oct 2026: **October 9 cases $2,700 and September 19 cases $5,550,
exactly the invoices**; August one more than invoiced (Ibbett T6/7 PSF, 11 Aug,
Brent attending — on neither the invoice nor the document). Also: a
**Varioguide is navigation**, not a kit (`NAVIGATION_FILLER` takes version
numbers, `kitSupply` NAVIGATION knows Varioguide — no supply buttons), and a
biopsy / shunt / craniotomy / sinus operation folds the system buttons away
behind **+ Add a system** (`noImplantSystem`, `KitPicker` `data-no-implant`).
**…and the card shows it like a system** (Brent, 23 Nov 2026: "VARIOGUIDE
2.0 should be listed like a system"): `suppliesFor` in `CaseWeek.jsx` keeps a
Varioguide entry as a chip (named Varioguide 2.0, no supply) and adds one for a
Calvary needle biopsy whose booking has no kit line yet (`isCalvaryVarioguide`);
other navigation stays off the chips. `pages/varioguideChip.test.jsx`.
**RHH needle biopsies get Varioguide 1.0** (Brent, 23 Nov 2026: "at RHH it
is Varioguide 1.0 and at Calvary it is Varioguide 2.0 … recognised for both
hospitals automatically"): `varioguideFor` / `VARIOGUIDE_AT` in
`brainlabBilling.js` — the word Varioguide anywhere, or a biopsy (in the
procedure) that says stereotactic, needle or burr hole — gives the hospital's
version; `kitWithVarioguide` and the card chip use it at both hospitals
(`isCalvaryVarioguide` remains for Calvary-only questions). A plain
"Varioguide" on an RHH kit line is shown as 1.0.
**Calvary needle biopsies get Varioguide 2.0 on the kit** (Brent, same day):
`kitWithVarioguide` / `isCalvaryVarioguide` — in `writeBooking`, in
`handleSave` when an edit touches hospital, procedure or kit, and filled into
Edit booking's Kit box on opening (written on Save); no supply, it is
navigation.

### The portal face lift, direction A (Brent, 12 Nov 2026)

"Overhaul the look … the buttons are all pretty basic … build some style into
the whole portal, like we did with the front cases page." Five directions were
mocked up (`claude.ai/artifact/48Cz2d3MqybeQKP9PnSAq1`); Brent chose **A**:
- **Every `Header`** is the Cases band: `BAND_GRADIENT` (navySoft → navy →
  navyDeep) with the logo tiles pressed into the top-right corner — `art`
  now defaults to `'subtle'`; `art={false}` keeps one plain. The back button is
  raised (`BAND_RAISED`). `lead` puts something before the title (Me's avatar).
- **Hubs are settings-style groups**: `NavGroup` (one card, rows divided by a
  hairline) holding `NavCard`s, each with an `IconTile` — a gradient square in
  one of `ICON_TINTS` (teal, navy, sky, ocean, grape, amber, rose, slate).
  Outside a group a NavCard is its own card, softly raised.
- **Me**: avatar (initials) + name + role · division on the band, three quick
  tiles (Messages with the unread badge, Leave, then Timesheets / Admin /
  Patient history), then Administration, Pay and time, Your files, Account.
- **Buttons**: `face.primary` / `face.secondary` / `face.navy` in `tokens.js`
  — spread into a button's style; `Button` uses the same. Global CSS gives
  every button an eased transition, a press and hover response, and a teal
  focus ring; every `<select>` gets the portal's chevron and a rounded face.

### The top band (Brent, 6 Nov 2026)

"The big blue band is pretty empty." From the mock-ups he picked: `Header`
takes `art` (the logo's own tiles — `logoTiles()` in `Shell.jsx`, seeded so
the pattern never moves — scattered over the right of the band and fading
towards the title) and `logo` (`BandLogo`, `public/logo-band.png`: the
wordmark with its navy made transparent). Cases uses both; on a desktop the
eyebrow is the greeting and date (Header A), on a phone three tiles give the
week at a glance — cases this week, the day picked in the strip ("today"
on today, else e.g. "Tue 22"), who leads that day (Header C,
`data-glance`; tests look past it for cards and the leader chip).
**Since 25 Nov 2026 there is no glance on the band at all** (Brent: "too
big. Reduce it down", then "The Team leader is written twice. The date is
written twice"): the strip says the day, and on a phone the day's line under
it is the count and the leader chip only — no date (the desktop keeps it). On a phone the leader and on-call chips are a row of
their own under the count (`data-day-chips`, Brent, 7 Dec 2026: beside it the
count broke one word a line).
The who's-where avatars are a wrapping grid of even columns
(`data-whos-where-grid`), never a sideways scroll, and the home screen's
"N actions assigned to you" prompt is gone (`PromptBanner.jsx`). An Away / Training entry in the portal's
own title form (`Mat — Away · Conference`) is "not here" whatever colour it
is in (`classifyItem`), so the who's-where strip shows it. Leave and away are
never day alerts (`isAway` in `buildWeekPlan` skips the flag rules — the word
Conference had made it a travel banner too), and `whoIsAway` carries each
day's `reason`, so the strip reads "Away · Conference" / CONFERENCE even
without a portal record.
Revised the same day: on a phone the band has **just the tile mark**
(`BandMark`, `public/logo-mark.png`) and no scattered tiles ("too busy");
the header's search, span toggle and week arrows are **solid** (`navySoft` /
`navyDeep`), never see-through over the tiles; the **Mine** button is gone
("I don't think it helps" — `onlyMine` stays for the projects' use only).
Then (same day, after several rounds): the phone band's tiles are a
**burst in the top-right corner** on a tidy grid (`cornerTiles` in
`Shell.jsx`, `art="subtle"`) — "I don't like the tiles randomness" — embossed
like pressed tin (`EMBOSS`, `tinFace`) in the logo's colours, clear of the
controls, sizes varied like the mark (an occasional double tile near the
corner), and placed below `env(safe-area-inset-top)` — on an iPhone the band
runs up under the clock, which hid the top rows. "Overhaul it to make it look slick": every control on the band is
solid and raised (`RAISED` in `CaseWeek.jsx` — hairline highlight, soft
shadow, no see-through fills); the glance cards are solid `navySoft` with teal
labels; the chosen day in the strip is a solid teal tile, not a tint and an
underline. Check the band in a real browser render, not a mock.

**Case cards, face lift** (Brent, 6 Nov 2026: "a bit basic … make it look
nice and slick"): the surgeon's colour still fills the card (`backgroundColor:
fill` — the parity tests hold it) under a white sheen and a soft shadow
(`CARD_SHEEN`, `CARD_SHADOW`, radius 18). The patient leads at `title` size
with the surgeon as an uppercase tag on the right; the operation is one line
at body/600; each system is a chip (`chipOn(ink)`) with its supply; the list
place is an outlined badge; the rep or planned rep shares the footer row with
the list-order and copy icons (so it sits outside the card's tap target —
tests find the card by `data-case-card`).
**Nothing in a card is absolutely positioned** — a visually-hidden span did
that once, escaped the frame, made the document taller than the screen, and
iOS scrolled the page itself, pushing the tab bar's labels off the bottom
("the options on the tab are hidden"). `wash.test.js` guards it; check
`document.documentElement.scrollHeight === innerHeight` in a real render.
**Compact cards** (Brent, 9 Nov 2026: "still pretty busy … could the tiles
be any smaller?", approved from a before/after mock-up): about 110px a case
instead of 160–190. The patient is `heading` size; the list place
(`shortPlace`: "2nd · AM"), ETBS and In situ? are pills on the footer row
with the rep and the icons, not a row of their own; supplies read
"Diplomat · Cons" (`cardSupply` shortens only Consignment); radius 14,
6px between cards, icon buttons 40×34. The week column is unchanged.

### Cases layout (Brent, 4 Nov 2026)

Calmer page, as approved from a mock-up: the header is pinned (`Header sticky`)
so the week arrows never scroll away — one set of arrows, not a second
floating set; no summary line under the title; on a desktop week the blue date
strip is gone because the column headings are the dates (clicking one picks
the day + Booking adds to); **+ Booking / + Task / Inbox** are one row
(`ActionRow`); card actions are one row of icons (★ preferences, ⇅ list order,
⧉ copy).

**Within a hospital, each surgeon's cases are kept together** (`bySurgeon` in
`buildWeekPlan.js`), surgeons in the order their first case starts, each list
in its own clock/running order — two theatres running at once (JPW and Ibbett
at Calvary) are two lists, not one interleaved by time.

**One numbered list is drawn in its order** (Aimee via Brent, 21 Dec 2026: Fowler 1st, Dubey 2nd (ETBS), Fowler 3rd at the RHH were drawn Fowler, Fowler, Dubey — "would be nice if it reordered where they sit on the page related to list order"). `byList` in `buildWeekPlan.js`: when two or more surgeons have places and none claims a place another holds (`placesCollide` / `listsOf` in `listPlace.js`), the hospital's day is one list, drawn by session and place; two surgeons both with a 1st are two theatres, kept apart by surgeon as before.
**The running order follows the usage scans** (Brent, same day: "The list order must follow the update to when case usages are put in. So if a different case is scanned first, the portal must learn that this case was done first"). After `action=save`, a usage scanned on its case day (Hobart) runs `learnListOrder` (`api/_listFromUsage.js`): that hospital's usages scanned on the day (`scannedOnTheDay`, `getUsageRecordsBulk(150)`) and its bookings are read, and `orderFromUsage` (pure, `listPlace.js`) gives each list's places out again — the scanned cases first, in scan order, then the rest in their present order; only cases with a place take part, a surname twice on a list is left alone, two theatres learn apart. Only the List line of a booking that moves is rewritten (`withListPlace`). A usage scanned on a later day changes nothing. Never fatal; `listOrder` (count moved) on the save's answer. `clinicalPlan/listFromUsage.test.js`.
**A day's chip says "On leave" only on the days that person is away** (Toni,
8 Nov 2026: Ben read as on leave Tue 3, Wed 4 and Fri 13 because his leave ran
Thu 5 – Mon 9; `isAway` in `TeamLeaderStrip` now checks `away[].days`). Leave
comes from the Staff Leave calendar (`STAFF_LEAVE_CALENDAR_ID`), read with the
bookings calendar.
**The team leader is per day, under each weekday's date** (`TeamLeaderStrip`
with `day`). The chip's sheet changes **this day only** unless "Their whole
turn" is chosen. Day overrides are `teamLeader:day:{date}` (`getDayLeaders` /
`setDayLeader`), set by POSTing with `&day=`.

**A turn runs Friday to Thursday** (Brent, 5 Nov 2026: the handover is on the
Friday so the new leader can get their head around the following week's
cases). `turnOf(date)` is the Friday a turn starts; turns are stored under it
(`teamLeader:{friday}`) — the old Monday keys are no longer read. Ben's turn
**Roster set by Brent, 8 Nov 2026:** Brent Fri 6 – Thu 12 Nov (`COVERS`), **Mat
from Fri 13 Nov** (`ROTATION = [mat, ben]`, `ROTATION_ANCHOR` 2026-11-13), then
Ben, alternating. Over the Christmas shutdown the on-call person leads
(`HOLIDAY_LEADS`: Aimee 23–26 Dec, Ben 27–30 Dec, Mat 31 Dec – 3 Jan), applied
per day in `leadersOn`. **One-day covers** (Brent, 8 Dec 2026: "Brent covering Team
leader this Friday"): `DAY_COVERS` in `teamLeader.js`, read by `holidayLeader`
the same way — Brent on Fri 11 Dec 2026 only; a day changed in the portal still wins. Turns or days saved in the portal **before**
`ROSTER_SET_AT` (from 6 Nov on) no longer override this (`savedStillStands`);
anything saved after does, so swaps still work.
**The band's "leading" tile is tappable** (Brent, 7 Nov 2026): it opens the
same sheet as a day's chip (`TeamLeaderStrip sheetOnly`) for the day on show,
weekends included — `action=leader` returns `byDay` for all seven days and
accepts a one-day change on any of them, so a weekend follows its own turn,
never Monday's. `api/_leaders.js` is the one answer to "who leads on this day" — day change,
then the turn's saved entry, then `COVERS`, then the rota — used by
`?action=leader` (returns `byDay` for Mon–Fri, each with its `turnLeader`,
because a Monday-to-Friday week spans two turns), by `canAllocate`, and by the
morning unsent-usage escalation (`leaderEmailFor`). A whole-turn POST carries
`from` (the day whose chip was tapped) to say which turn.

### Case summary (Toni, 4 Nov 2026)

`src/clinicalPlan/caseSummary.js` turns a case into the labelled lines of a
booking description (Patient, Date, Hospital, Surgeon, Procedure, Kit, List,
Brainlab, Planned reps, Attended, Notes), for pasting into an email or chat.
It sits behind the **Copy** icon on every week and day card, which adds the
hospital and day the card leaves out. The summary card that was on Edit booking
was removed (Brent, 4 Nov 2026). **What is copied is exactly Patient, Date,
Hospital, Procedure, Surgeon, Kit** (`COPIED`) — no reps, notes, list order,
status or Brainlab/AIRO, which is enabling technology and never under Kit.
It includes the patient surname — that is what it is for.

Edit booking's top is two compact rows — Date | Hospital, Patient | Surgeon
(`TOP_FIELDS`) — under a title of "Patient · Surgeon", so procedure and kit are
on a phone's first screen.

### Registrar text (Brent, 4 Nov 2026)

After filing a usage, **Send to the registrar** is a small form
(`scan/RegistrarText.jsx`) that writes a plain text — Patient, Consultant,
System, one line per screw (`T12 Left: 6.5 x 45mm`), Rods, Cross connector,
Bone graft, Cages — and **never** reference codes or lot numbers
(`registrarDraft` / `registrarMessage` in `src/usageText.js`). The levels come
from the booking: `markAttendance` now also returns the matched booking's
procedure and kit (`booking`), and `levelsFrom` expands "T12-L2" to T12, L1,
L2. A blank side is left out. Rods, graft, cages and a cross connector are
pre-filled from the scanned items, sizes only. **Screw lines are for screw
fixation only** (Brent, 9 Nov 2026: pedicles and lateral masses, "NOT for ACDF
or ALIF"): `isScrewFixation` — posterior screw words win (pedicle, lateral
mass, PSF, PLIF, TLIF, posterior, S2AI, percutaneous, extension), an anterior
operation alone (ACDF, ALIF, corpectomy…) gets no level rows even when its
booking says "fixation" for the plate; "+ Add screw levels" brings them back. **An ACDF / ALIF reads by disc level**
(Aimee, 7 Dec 2026: "copy over the screws used in the usage form and then we
can just match them to levels ie C3/4 … L/R doesn't apply"): `discLevelsFrom`
gives the booking's disc levels ("C3-5" → C3/4, C4/5; "C7/T1"), each a row
with one box (`data-disc-level`) and the usage's screws and cages, sizes and
counts only, as taps (`data-add-part`, `parts` / `atLevel` in the draft); with
one level its screws are put there to start with. The text reads "C5/6: …". **RHH cases only**
(Brent, 24 Nov 2026: "we don't need a registrar text message for calvary
bookings, only for RHH") — `isRhhCase` in `UsageScan.jsx` gates it on the
Done screen; `registrarRhhOnly.test.jsx`. Consultant titles are guessed
only where known (`SURGEON_TITLES`).
**Read my screw card** (Brent, 15 Dec 2026: "track the positions of screws as
we go … staff write them down on a piece of card … take a photo … upload that
to the registrar text"; RHH only, the photo not kept). A button on the
registrar text (`data-read-screw-card`, a camera input) shrinks the photo and
POSTs it to `action=screw-card` on `api/usage/agent.js` → `readScrewCard` in
`api/_screwCard.js` (one vision call, nothing stored or logged) →
`cleanCard` in `src/screwCard.js` (pure): levels in spine order, "3.5x16" →
"3.5 x 16mm", an X → no screw. The form takes the card's levels
(`cardLevelText`, "C3-T2") and fills each Left / Right box (`cardScrews`),
every box still editable; `cardVsUsage` compares sizes with the usage's bone
screws (set screws / caps left out) and shows **The card and the usage don't
match** (`data-screw-card-mismatch`) size by size. `src/screwCard.test.js`,
`api/screwCard.test.js`, `scan/screwCardButton.test.jsx`. Still a draft for the phone's messaging
app, never a send.

### A usage line must carry its code and size (Brent, 9 Nov 2026)

"The portal should have picked up the missing size of the rods before he sent
it" — a case's rods were added in Amend as "Diplomat curved rods · 105" with
no code (Amend's add form had no code box), and Signus could not resupply from
it. `itemGaps` in `src/usageItemCheck.js` (shared) works from **`LINE_RULES`**,
one row per kind of item, first match wins (Brent, same day: "there is no size
per se for a tulip, so I don't want the usage stopped for these items"). Every
line wants a **product code** (flagged, but always sendable — "Resolve without
a code"). Only screws (incl. "w/o tulip"), rods, plates and cages are
**stopped** for a size, and only when there is no code either — a code already
says the size. Tulips, set screws/caps/nuts, cross links, K-wires and grafts
never need a size; anything matching no row needs a code only. Add a kind by
adding a row, specific before general. On a scan `normaliseItem` adds them to
`reviewReasons`, so the line goes to review; the review card says "Still
missing …", a rod/screw with no size cannot be resolved, and a line with no
code resolves only as **"Resolve without a code"**. Amend has a **Product
code** box; lines the amendment adds or changes are checked (`amendGaps`), the
preview lists them, Send correction is disabled, and the server answers 409
`gaps` unless `confirmGaps` ("Send without them"). `suggestedCode` offers the
Signus Diplomat titanium rod code from shape and length — AB0955-00{len}
curved, AB0855-00{len} straight — as a button, never filled in by itself.

**No quantity on the form, no usage** (Brent, 7 Dec 2026: a usage went with
no quantities — "The usage cannot be sent from portal unless the qtys are on the
usage form. The portal must stop staff from sending and alert them that they
forgot to put qtys"). A blank quantity used to read as 1 and only go to review,
where it could be resolved. Now the reader returns the quantity exactly as
written and `quantityWritten`; `normaliseItem` sets `quantityMissing` (blank, or
`quantityWritten` false — not for excluded lines), and `quantityGaps` /
`quantityGapMessage` in `src/usageItemCheck.js` are the one test: the review
shows a red **You forgot the quantities** (`data-qty-missing`) naming the items,
Confirm and Test send are off, and the only way on is **Scan the form again**
(`data-qty-rescan`) — typing a number in the portal does not clear it, because
the form is the record. `action=save` refuses it (400, `quantityMissing`) before
anything is filed or emailed. `api/usageQuantity.test.js`.
**…or entered in the portal, and marked** (Aimee via Brent, 7 Dec 2026:
"no written usage should trigger us to need to rescan"; "build your
suggestions"): each item in that banner has a box and **Use**
(`QuantityEntry`, `data-qty-entry` / `data-qty-use`) — the line gets the
number, `quantityMissing: false`, `quantityEntered: true`; Scan the form again
stays beside it. **Everything changed in the portal goes on the filed form**
(Aimee: "any changes made in the 'resolve' area … updated on the saved dropbox
form as well for billing"): `src/usageCorrections.js` (pure,
`usageCorrections.test.js`) — `snapshotAsRead` keeps what was read (header and
each item's name, code, size, lot, quantity as `asRead`) at the end of
`action=scan`; `portalCorrections` lists every difference at save (a header
field, a line's field, a code put right from the price list, a quantity
entered, a line left out, a line added), kept as `corrections` on the record,
and `buildScanPdf(pages, { corrections })` adds a last page **Corrections made
in the portal** to the filed scan and to the scan emailed to distributors (none
when nothing changed). **An unsigned allograft form stops the usage** (Brent,
same day: "Don't let the usage be sent if the Boost allograft form, or the DTBV
allograft form is not signed"): the reader gives `formSigned` per page
(`boostFormSigned` / `dtbvFormSigned` on a whole read), `unsignedForms` lists
the Boost / DTBV pages read as unsigned into `caseRecord.unsignedForms`, the
review shows a red **The allograft form is not signed** (`data-form-unsigned`)
with Scan the form again only, and `action=save` refuses it (400,
`unsignedForm`). Only a page read as unsigned stops it — no answer does not.
**Only the DTBV form** (Brent, 8 Dec 2026: "The form doesn't need to be
signed" — the Boost tracking form): `unsignedForms` checks DTBV pages only, and
`mustSign` drops any Boost entry a record already carries, on the review and at
save.
**…but it must be scanned** (Brent, 8 Dec 2026: "the usage to be stopped if
a boost form wasn't scanned at all, for cases when the portal has seen a boost
usage … It doesn't need to be signed"): `boostFormMissing` in
`src/usageCorrections.js` — a Boost line (`device_boost`, not excluded), no
`boostPages` and no `boost_tracking` already sent — shows a red **Scan the
Boost tracking form** (`data-boost-form-missing`) with **Add the tracking form**
(back to the pages, which are kept), Confirm is off, and `action=save` refuses
it (400, `boostFormMissing`). **The DTBV form likewise, and unsigned is fine**
(Brent, 9 Dec 2026: "No signing needed for DTBV … the usage should not go
unless the DTBV allograft form is scanned as part of the usage"): `mustSign`
returns nothing now (no form must be signed), and `dtbvFormMissing` — a DTBV
line, no `dtbvPages`, no `emailsSent.dtbv` — shows **Scan the DTBV allograft
form** (`data-dtbv-form-missing`, **Add the allograft form**) and
`action=save` refuses it (400, `dtbvFormMissing`). The review's folder line now uses the same `procedureLabel` as the server
(`src/usageProcedure.js`), so it reads `…_ACDF+Fixation_CLV`, not the whole
operation.

**Parts missing from a usage** (Brent, 8 Dec 2026: a usage went with screws
and no set screws — "The portal should have flagged that"; then "look at
previous usages and check for anomalies … if a staff member forgot tulips on a
Diplomat usage"). `src/usageParts.js` (pure, `usageParts.test.js`) looks at the
usage as a whole: `partOf` (screw, set screw, tulip, rod, cross link, cage,
plate, graft), `partsBySystem` (a line naming no system goes to the usage's
only system). **Rule**: screws on a screw-and-rod system (`SCREW_ROD_SYSTEMS`:
Diplomat, Mariner, Reform, Firebird — or a KT line saying only Orthofix — Northstar, REline; never plate screws)
and no set screw, cap or closure anywhere → stopped; fewer set screws than
screws → said only (`data-parts-count`). **Learned**: `learnPatterns` counts,
per system, how many earlier usages had each part — from the portal's own
records (`getUsageRecordsBulk(600)`, never Dropbox), cached 12h in Redis
`usage:patterns` (`api/_usagePatterns.js`); a part on at least 80% of at least
8 earlier usages of that system (`USUAL_SHARE`, `MIN_CASES`) and missing here
→ stopped ("No tulips on this Diplomat usage — 23 of the last 24 Diplomat
usages had them"). The scan carries `partPatterns` (this usage's systems
only); the review shows **Something looks missing** (`data-parts-missing`)
with **Scan the form again** or **I've checked the form — it's right**
(`data-parts-checked` → `partsChecked`); `action=save` refuses without one
(400, `partsMissing`). Amend is not checked. `api/usageParts.test.js`.
**It keeps learning** (Brent, same day: "The portal needs to continually learn
… Every time we feed it information, we want it to improve"). Patterns are
counted per **scope** — `scopeKeys`: system + surgeon + operation kind
(`operationKind`: revision / extension / removal → revision, else primary),
system + surgeon, system + operation, system — and a usage is judged by the
narrowest with `MIN_CASES` ("18 of Thani's last 19 Diplomat (not revision)
usages"); cache key `usage:patterns:v2`. **Staff teach it**: the hash
`usage:parts:feedback` (`api/_usagePatterns.js`) counts
`{system}|{part}|dismissed` — each "I've checked the form — it's right" on a
learned warning, once per case (`partsDismissed` on the record) — and
`{system}|{part}|confirmed` — each real amendment that added a part the usage
lacked (`partsAdded`, in `action=amend`). `quietened` (≥ `QUIET_AFTER` 5
dismissals and 4× the confirmations + 1) turns that warning into an amber note;
any confirmation lowers its bar to `CONFIRMED_SHARE` 0.65. The set-screw rule
is never softened. The scan carries `partFeedback`; save re-reads it.
**Admin → Usage checks** (`admin/UsageLearning.jsx`, `action=parts-learned`,
admins; `learnedSummary`): every system, its scopes with each part's share
(✓ usual), and what staff have said — counts only.

### Amending a sent usage (Aimee and Brent, 4 Nov 2026)

**Amend** on each past usage (`scan/AmendUsage.jsx`) edits the items — change a
quantity, remove one, add one that was missed — then `action=amend`:
`preview: true` returns per-distributor change lines (`changesByDistributor`
in `api/_usageAmend.js`); without it the corrected record is saved with an
`amendments` entry, the corrected internal sheet is filed in Dropbox **beside**
the original (`…_amended_{n}.xlsx`, never over it), and a correction goes **only
to the distributors whose items changed** — subject "CORRECTION – {case}", body
"Correction — this replaces the usage sent on {date}. Added: …", corrected
sheet attached. Known items keep what the scan read; new items go through
`normaliseItem` like a scanned one, unless the rep picks the distributor.
`testOnly` sends to the signed-in person only and saves nothing.
**Scan the corrected form again** (Brent, 2 Dec 2026: "Mat needs to be able to
rescan the new form in amend" — a correction had gone with the sheet and no
form). Amend has **The corrected form** (`data-amend-scan`): **Scan the form
again** (`data-amend-rescan`, the usual `CameraSheet`) or Upload, the pages in
`ScanPages` (no Read button — `onRead` is optional now, `readyNote`). Sent as
`pages` with the send (never the preview), checked by `validatePages`, made one
PDF, **written over the case's own `{folder}_Usage_Scan.pdf`** (Brent, same
day: "should also overwrite the incorrect file in the Dropbox folder"; Dropbox
keeps the old version in its history; Send now and Past scans then open the
corrected one) and attached to every correction as
`{case}_Usage_Scan_corrected.pdf`; the email says "The corrected usage sheet
and the corrected form are attached." The amendment records `rescanned`. No
rescan → the correction goes as before, sheet only. **A rescan alone is a correction** (Mat, same
day: "won't let me save once I have scanned" — no item had changed, so Check
changes said "Nothing has changed" and Send never appeared): with pages (the
preview sends `rescan: true`) and no item changes, the distributors the **last
real correction went to** get "No change to the items — a new scan of the
form" (`formOnly`) — Brent, same day: a Mariner quantity is Device's, so E4 is
not told; with no earlier correction, everyone who had the usage and still has
items on it. Changing the pages clears the preview.
`api/amendRescan.test.js`.
**Read the new form** (Brent, 15 Dec 2026, Tulip: the team removed the
duplicate, deleted the Dropbox files by hand, rescanned, sent a test to
themselves and forwarded it so DTBV did not get its form twice). In Amend,
once pages are taken, **Read the new form** (`data-amend-read`) →
`action=amend-read` (`handleAmendRead`): read like a scan (`readForm`,
`normaliseCase`, `splitNotOurs`, the price check), then `mergeReread` in
`api/_usageReread.js` (pure, `usageReread.test.js`) lays it over the usage as
it went — matched by code, then lot, then name and size; matched lines keep
their id and take the new quantity / size / code, lines gone from the form are
taken off, new ones added. Nothing saved or sent; Check changes then shows
each distributor's lines. The Boost / DTBV form pages it finds (`formPages`)
are left out of the pages sent with the correction, so they never replace the
usage scan or go again. A rescan with no item change no longer goes to DTBV
unless their last correction did. **Resend to…** in Past scans
(`data-resend-open`, `resendable` in `UsageScan.jsx`): one distributor the
usage really went to, `action=email` with `only` and `confirmRepeat`, no
pages — the filed scan, and for DTBV the filed allograft form
(`dtbvFiledForm`), never marked TEST. **Remove duplicate deletes its Dropbox
files** (`filesToDelete` in `api/_usageRemoveFiles.js`: the record's
`filesSaved` in its folder, never a path another live record lists; to
Dropbox's deleted files). **Not ours is left off** (same day: "if the codes do
not exist in the price list they are not ours and should be excluded"):
`splitNotOurs` in `src/usagePriceCheck.js` — a line no distributor was found
for whose code is on no list (exactly, or one near code) is dropped from the
scan (`caseRecord.notOurs`); a code on a list gives the line that distributor.
**Every code put right or not on its list is asked** (`codesToConfirm`): the
amber box asks "Yes — X is right" / "No — keep Y" or "The code is right", and
Confirm and `action=save` (400 `codesUnchecked`) wait for every answer.
**The filed scan is marked AMENDED** (Brent, 15 Dec 2026: "it needs an
amended mark on the scanned form in Dropbox"). Once a real correction has gone
(not a test), `markAmended` in `api/_usagePdf.js` draws a red boxed "AMENDED
15 Dec 2026 / BY AV - SEE END OF FORM" on page 1 (a second amendment's under
the first, "AMENDED (2)") and adds a last page "Amendment n - day" listing each
distributor's changed lines, who and when; the form stays readable. Without a
rescan the filed `{folder}_Usage_Scan.pdf` is read (`downloadFile`,
`portalFiled`), marked and written back over itself (Dropbox keeps the
unmarked version); with a rescan the new scan is marked before it is filed (the
copy emailed to distributors is not). Never fatal; `scanMarked` on the answer,
said on Amend's done screen (`data-amend-marked`). `api/usageAmendedMark.test.js`.

### Neurophys, a draggable Edit booking, and kit moves for a case (Toni, 4 Nov 2026)

- **Neurophys** is offered (shown first, never auto-sent) on any **Dubey posterior
  spine case at Calvary**: rule `neurophys-dubey-clv` in `api/_bookingNotices.js`.
  A rule may now match by `surgeon` (+ `posterior`, via `isPosteriorSpine`)
  instead of `distributor`, and carry an `ask` line for a new booking. Added to
  saved settings by the `neurophys-dubey-2026-11-04` correction (`addRules`).
- **Edit booking on a desktop** (`useIsDesktop`) is a floating panel over an
  undimmed, still-usable week, dragged by its title bar. A phone keeps the sheet.
- **Move a kit** offers the week's upcoming cases using that kit
  (`casesUsingKit` in `tasks.js`); picking one sets To to its hospital, pulls
  the day back to the case's day if later, writes `Case: Gupta · Calvary · Wed
  11 Nov` (never the patient) and stores the booking id as
  `extendedProperties.private.tmCaseId`.

### Projects workspace (Brent, 4 Nov 2026)

`pages/projects/Workspace.jsx` replaced the Projects / Mine tabs (tabs are now
**Projects and tasks** and **Capture a meeting**). From the approved mock-up:
four numbers that are filters (my open, overdue, next 7 days, unassigned),
division chips, Only my tasks, Show done, a project rail with progress rings
(sticky left on desktop, a strip on a phone, "Board" opens a project's own
board), and three views — **List** (default, by project), Board (by state),
People (each person's load). Your rows have a teal edge and "You"; others show
initials in their division's colour (`DIVISION_TINT`). Projects carry a
`division` (`DIVISIONS` in `projects/model.js`, set on New project and in the
board header); a task's division is its project's, else its assignee's
(`divisionOf`). **Revised 6 Nov 2026** (Brent: spine tasks were filed under
CMF because Mat owns them): a task's own words decide first —
`divisionFromText` / `DIVISION_SIGNS` in `projects/model.js` read spine
systems (from `INVENTORY`), spine distributors, surgeons by service
(`SURGEON_SERVICES`) and operations; Stryker / KLS / CMF / max-fax words; ortho
words (`\bortho\b`, so Orthofix stays Spine). One area named wins over the
project; two named is left to the project. The assignee is used last, and
never for somebody with `acrossDivisions` in `staffConfig.js` (Mat). The one-line add takes `@Name`, and `add-task` now honours
`projectId` (it was dropped, so tasks typed on a board landed in General).
View, division and Only-mine are remembered per browser (`tm_projects_view`).
**From the 6 Nov mock-ups Brent picked** (Projects & To Do canvas): on a
phone the page opens on **My To Do** (`projects/MyToDo.jsx`, `phoneTab` in
the same prefs) — your open tasks as Overdue / Today / This week / Later /
No date, then Done today (from `doneAt`), one-tap check-boxes (`tick`), a ring
for today; tapping a to-do opens the task sheet, where its notes are. The
Projects tab beside it is the workspace as before. On a desktop the List view
is the **Table** (Desktop A): a column header per project group, the status
as a full coloured cell, priority, notes count, and the group's done/under-way
bar.
**Add a to-do by voice** (Brent, 11 Nov 2026): a microphone at the front
of the quick-add (`projects/VoiceTask.jsx`, shown only where `MediaRecorder`
exists). Tap, speak, tap again (30s cap); the recording goes to the existing
`action=voice` reader, and a `todo` reply (else the words said, `voiceDraft`)
fills the box, who and due date, with "Heard: …" beneath. Nothing is added
until Add is tapped.
**The next meeting's agenda** (Brent, 11 Nov 2026: "a live document that
anyone can see at any moment … in the projects page"; "Just Erin to edit").
A card on the Meeting tab opens `projects/Agenda.jsx`: everyone reads it,
refreshed every minute; only `AGENDA_EDITORS` (default erin@) edit, save
(`action=agenda` PUT, version-checked — 409 with the current one), import
and draft. Shape follows Erin's own Word agenda (header — date, time,
location, chair, attendees, apologies — over numbered items with discussion
points and a lead; `cleanAgenda` in `api/_agenda.js`). **Import past
agendas** (`agenda-import`) reads the `.docx` agendas Erin emailed Brent
(`AGENDA_MAILBOX` brenton@, `AGENDA_QUERY`, read-only Gmail grant) into
`agenda:past:{id}` as text. **Draft it for me** (`agenda-draft`) gives Claude
the six newest past agendas and `meetingReport` since the last sent meeting
(private-board tasks left out — the agenda is read by all) and returns a
draft into the editor; nothing is saved until Erin taps Save. Copy and
Download Word for everyone.

**The agenda is built by tapping — the Claude chat is gone** (Brent, 12 Nov
2026: "Completed actions should not be on the agenda, that's the point";
"Welcome and apologies, general business at the top, next meeting at the
bottom"; then, after the chat failed to make changes, "Get rid of the bot and
give us an alternative way to edit easily"). `projects/Agenda.jsx`: Erin's
editor on the left and the agenda as it prints on the right (a phone: Edit |
Agenda tabs). **The meeting**: a date picker — on an agenda whose meeting has
passed it starts a new one (`action=agenda-setup`: only the three standing
items carry over, attendees kept, apologies cleared, the old agenda kept at
`agenda:previous`) — time buttons (`TIMES`) and a location box. **Who is
coming**: staff buttons (tap: attending → apology → clear, `cycleAttendance`),
Everyone, a box for a guest. **Tap to add** (`suggestions` from
`action=agenda`, `agendaSuggestions` in `src/projects/agendaSuggest.js`, Erin
only): each project with open work (not private, not archived) with its open
tasks as points, overdue first, owner as lead; and the last agenda's own
items. **Items**: every wording edited in place (saved on blur), + Point, a
Lead dropdown, ↑ ↓ and ✕ for her items (`editItems`, pure — the standing items
never move or go). Every change saves at once through one queue against the
newest version (PUT returns fresh `actions`/`suggestions`); Undo last change.
**Only what is not done goes on it**: `agendaActions` → `notDone` (overdue
first) from `meetingReport`, recomputed on every read (`agendaExtras`, private
board left out), shown as item 3, **Actions not yet completed**. **Order is
fixed** by `orderedItems` (`src/projects/agendaOrder.js`). Word, Print
(`[data-no-print]` hidden) and Copy for everyone; only `AGENDA_EDITORS`
(erin@) change it. The chat, Claude draft and past-agenda import
(`agenda-chat`, `agenda-draft`, `agenda-import`) were removed with it.

**Saved agendas** (Brent, 19 Nov 2026: "a save button for meeting agendas …
they stay in the meetings tab as saved agendas … then Erin should have a
blank slate to build the next agenda from the projects list"). Erin's
**Save agenda** (top of her editor, asked once more before it acts) →
`action=agenda-save` (version-checked, 409 if changed elsewhere):
`freezeAgenda` in `api/_agenda.js` writes the live task points (hidden ones
left out) and the actions not yet completed in as text, so the record never
changes as tasks are ticked later; kept at `agenda:saved:{id}`, newest first
on `agenda:saved` (last 200); then `blankAfter` — the three standing items,
same time, place, chair and attendees, no date, no apologies — and the old
one becomes `agenda:previous` (its items offered as taps). Meeting tab →
**Saved agendas** (`projects/SavedAgendas.jsx`, `action=agendas`, `&id=` for
one; everyone signed in, read-only) with Word, Print and Copy.

**The agenda follows the tasks** (Brent, 18 Nov 2026: "if we update a task
in our own tasks, we want it to auto update the agenda in the meeting"). A
project item is linked (`projectId`, kept by `cleanAgenda`) and its task
points are worked out on every read (`liveAgenda` in
`src/projects/agendaLive.js`, applied in `agendaExtras`): open tasks of that
project as `live` (`{id, text}`, never stored) — done or archived off, new
ones on, wording / owner / overdue as now. Erin's typed points stay in
`points`; a task point she ✕s goes in `hidden`. `itemPoints` joins them for
the screen, Word and Copy. Items tapped on before this are linked by project
name on read and their copied task lines dropped. Private-board projects are
never linked.
**Tick tasks off on the agenda** (Brent, same day: "Can I also tick them off
on the agenda itself?"): every live task point and every "Actions not yet
completed" row (`brief` now carries the task `id`) has a round tick
(`TickBox`), for anyone signed in. It is the projects page's own tick —
PATCH `action=task` with `{id, done}` (doneAt, calendar copies) — shown
struck through at once, tapped again to undo, gone on the next read.

**The Word export copies Erin's own agenda document** (Brent, 12 Nov 2026:
"the formatting is very poor … This is what we want the format to look
like"). `agendaWordDoc` in `projects/Agenda.jsx`, colours in `WORD`: A4 with
her margins, Montserrat 9pt grey, a "TechnoMed · Surgical Solutions & Support"
header ruled in teal, the address footer with page number, the details table
with grey label cells, the agenda table (#, Item, Discussion points, Lead) under
a navy heading row with a teal "Staff meeting" band and teal round bullets,
and an empty **Actions arising** table. `agendaWord.test.js` checks it;
render with `AGENDA_DOCX_OUT=…` and LibreOffice to look at it.

**The live meeting** (Brent, 11 Nov 2026: "a real time live meeting, where
you automatically update the projects page"). Meeting tab → **Live meeting**
(`projects/LiveMeeting.jsx`). One phone records; every 40s the stretch goes to
`action=live-say` (AssemblyAI via `transcribe`, then Claude with the open
tasks — `src/projects/liveMeeting.js`, `api/_liveMeeting.js`) and comes back
as cards — **new task / mark done / change who or date** — on every phone with
the panel open (polled every 5s). A typed note does the same. **Nothing
reaches the board until Accept** (`action=live-act`, claimed once per
suggestion); a done is ticked like any other (doneAt, calendar copies). One
meeting at a time in `meeting:live`, changed under `meeting:live:lock`; audio
is never stored. Private-board tasks are never in the open-task list (the panel
is seen by all). **End** files it as a `sent` meeting (`live: true`, accepted
new tasks as its action items) so the meeting report counts it; **no email is
sent**. Anyone signed in can start, accept or end.

**The whole meeting, read at the end** (Brent, 12 Nov 2026: "record the
transcript and then have the transcript and discussion feed back into the
projects page … put the recorder on and still navigate the pages"; built 1–4).
- **The recorder lives above every screen**: `src/projects/meetingRecorder.js`
  (module-level; `startRecorder`/`stopRecorder`/`onRecorder`). Two
  MediaRecorders on one microphone — 40s pieces for the live cards, and one
  running the whole meeting (10s slices joined at the end). Screen Wake Lock
  on a phone; `warning` when the microphone stops (screen locked, app left);
  a leave-page warning. Closing the panel no longer stops it.
  `pages/projects/RecordingBar.jsx` (in `App.jsx`, above `.tm-scroll`): a strip
  on a phone, a pill top right on a computer (the shell is a row there),
  "Recording the meeting · 12:34 · Open meeting".
- **End the meeting and read it** uploads the whole recording once (Blob,
  `meetings/…`, `isOurBlob`) → `action=live-final` → AssemblyAI with
  `speaker_labels` and the vocabulary (`VOCABULARY` + staff) → any screen's
  `action=live` GET moves it on (`advanceFinal`, one reader at a time under
  `meeting:live:reviewing`; the audio is deleted once it is words) → Claude
  reads the whole transcript against every open task (`reviewPrompt`,
  `MEETING_REVIEW_MODEL`, default `claude-opus-5-5` at medium effort) →
  `status: 'review'` with a summary and one list (`phase: 'review'`): new,
  done, change, and **note** (a progress note written onto the task as a
  comment). **Accept all** or one by one, then **File the meeting** (its
  summary and the full transcript go on the filed meeting, so the report
  counts it). A failed transcription falls back to what the live pieces heard;
  a failed read keeps the transcript with Try again.
- **Recorded somewhere else** (Jamie, a Word/PDF/.txt file through
  `read-file`): pasted on the panel → `live-final {transcript}` — the same
  review. A meeting being read or reviewed is never overwritten by a new one.
- **Minutes from Jamie and Claude** (Brent, 29 Nov 2026: "Erin produces a
  meeting minutes … Jamie as the meeting recorder and then she puts it into
  claude … feed that back into Projects so that the data from this minutes
  updates the action items and continues to populate the projects page").
  Meeting tab → **Import meeting minutes** (`data-open-import-minutes`,
  `LiveMeeting startOn="import"`): name, **meeting date**
  (`data-live-import-date`; `meetingDay` in `_liveMeeting.js` — not in the
  future, else today) and the minutes pasted or as a file. Read with
  `reviewPrompt({ minutes: true })` — an action item in the minutes is agreed,
  first names match staff, dates worked out from the meeting's day (`live.date`,
  which the filed meeting and its tasks' `sourceMeetingDate` carry). **A new
  task goes on its project**: the reader gets every project that is not
  private or archived (`readMeetingProjects`, kept as `live.projects`) and
  returns `projectId`; `projectOf` keeps only one of those; each New task card
  has a Project picker (`data-live-project`, General first), and `live-act`
  saves `projectId` only for a project the meeting offered — never the
  private board. Recordings and the live meeting use the same project rule.

**Meetings, their own section** (Brent, 7 Dec 2026: "complete the projects and
meetings overhaul"; mock-ups 1, 2, 3 and 5 of
`claude.ai/artifact/b5c407b5-5f10-477f-b88d-76ac6857d85f`, placed in Office so
there is no seventh tab). **Office → Meetings** (`pages/meetings/Meetings.jsx`,
sub `meetings`, `{tab:'office', sub:'meetings', meeting: id}` opens one;
`movedTarget` sends `projects/meeting|meetings|capture` there): the next
meeting's card (`data-next-meeting` — date badge, time · place · chair, the
agenda in a few lines with the outstanding actions' overdue count,
`agendaPreview`; **Open agenda** = the Agenda overlay, **Start the meeting** =
Live meeting), **Past meetings** (`action=meetings`, each with "N of M actions
done" from the tasks carrying its `sourceMeetingId`, `actionsOf`;
**Import minutes**), and two tiles — actions still open from all meetings (the
report) and Saved agendas. A held meeting is its own page (`MeetingPage`,
`data-meeting-page`): **Agenda** (the saved agenda of that day,
`savedAgendaFor`, drawn by `SavedOne`), **Minutes** (`action=meeting&id=` —
summary, transcript behind a button), **Actions** (default; open and done,
ticked through `action=task` PATCH like everywhere, project chip; **+ Add an
action** — `add-task` with `meetingId`, which stamps `sourceMeeting*` from a
sent meeting) and **Report** (`meetingReport` totals, the full report via
`MeetingReport initialId`). On a computer the list and the meeting sit side by
side (`data-meetings-desktop`), the next meeting showing its whole agenda.
Pure rules in `src/meetings/model.js` (`model.test.js`). **Projects lost its
Meeting tab** — a phone has My To Do · Projects, a computer's band has
**Meetings ›**; a task from a meeting shows "From the 24 Nov meeting" in My
To Do (`data-from-meeting`, the speech-bubble opens the meeting) and in the
task sheet (`data-open-meeting`); a project on the next agenda says "On 8 Dec
agenda ✓" (`data-on-agenda`) and Erin (`canEdit` from `action=agenda`) has
**+ Next agenda** (`data-add-to-agenda`: the same item as tapping its
suggestion on the agenda, PUT against the agenda's version). The old
record-and-review capture screen in `Projects.jsx` is unreachable (Live
meeting and Import minutes replaced it) and its test went with it.

**A phone's Projects tab, simplified again** (Brent, 10 Dec 2026: "This is
so messy and busy … Make it easier to navigate"). The tab is the projects by
division and nothing else on top: no division chips, no List/Board/People
switch, no task list. Every project's tasks (with the Filter, the views and
the quick-add) fold behind one **All tasks** row (`data-all-tasks`,
`allTasksOpen` in `Workspace.jsx`). Suggested emails are one slim
"✉ N suggested from your email" row (`Suggested compact`, `data-suggested-row`),
closed until tapped; each suggestion shows Add to my To Do and Open email with
the rest behind **More…** (`data-suggestion-more`); other people's inboxes only
once it is open. The instrument sheet is a row inside the Engineering group
(`onOpenInstruments`), not a card of its own. A computer is unchanged. The
project board's head on a phone (same day): the name on its own line, the
Division / Make private / Archive controls in one even row under it
(`data-board-head`, `BOARD_CONTROL`), and each card's ‹ › beside its words
(`data-move-arrows`), not a row of their own.

**A board reads on a computer** (Brent, 18 Dec 2026: "this layout is no good. It's disorganised and hard to navigate" — the instrument board's seven columns were squeezed into the screen, one word a line, the arrows in the middle of the text). In `projects/ProjectBoard.jsx` each column is at least `COLUMN_WIDTH` (250px, at most 340) and the columns scroll sideways in their own box (`data-board-columns`); a card's words take its whole width, with who has it (first names) and the ‹ › arrows on one line under them; the Done column is a slim strip with its count (`data-done-folded`) until opened (Hide folds it again). A phone is unchanged.

**Suggested emails have "✓ Already done"** (Brent, 12 Nov 2026: "we need a
'done' option or already sorted") — `done`, reason "already sorted", and
**done is shared** (`decisions:state:shared` in `api/_decisions.js`): an email
dealt with comes off everyone's list. The other choices stay per person.

**Engineering — instrument projects** (Brent, 29 Nov 2026: "an
engineering/instruments section into the projects page that includes the MAC
Surgical projects we discussed with Ben and put into an excel spreadsheet").
`Engineering` is a fifth division (`DIVISIONS`, moss tint) — its chip, lane
and filter come with it; on an Engineering project the project decides the
division (`divisionOf`), so a CYLOX or Diplomat instrument job stays there.
`api/_projectSeeds.js` (`applyProjectSeeds`, run from `action=board`, once per
seed under `projects:seeded`, never over an existing project; off under vitest
unless `PROJECT_SEEDS=on`) adds **Instrument projects (MAC Surgical & others)**
(`prj-instruments`, owner Ben) with an instrument pipeline
(`ENGINEERING_COLUMNS`: To scope · In design (in-house) · Waiting on maker ·
Waiting on customer · In production · Confirm closed · Done) and the 20 Nov
2026 Instrument Projects Register Brent sent projects@ as 28 tasks — 15 active
(lead, others, priority, next action and history in the notes), the 10 older
MAC jobs in Confirm closed for Ben to settle, 3 completed. **No prices and no
outside phone numbers or emails** in the seed (public repo; quote and PO
numbers kept) — `api/projectSeeds.test.js` checks. From then on it is an
ordinary project.

**More than one person on a task** (Brent, 29 Nov 2026: "assign a task in
projects to more than one person"). `assignee` stays the lead — everything that
reads one name (calendar copies, agenda lead, report, division) is unchanged —
and `alsoAssigned` lists the others (`othersOn` / `peopleOn` / `isAssignedTo` /
`whoShort` in `projects/model.js`, `alsoAssigned.test.js`). The task sheet has
**Also on it** chips under Who has it (`data-also-assigned`, tap to add or take
off); PATCH `action=task` takes `alsoAssigned` (staff names only, never the
lead, dropped when emptied or when the lead changes to one of them). Anyone on
it gets it in My To Do, Mine, the person filter and the People view; rows read
"Erin + Mat", "You + 2"; a board card lists every name.

**Filter by staff member and distributor** (Brent, 12 Nov 2026): Workspace
`person` (a name, or Unassigned) and `dist` (a `DISTRIBUTORS` key, or none —
a task naming two shows under both), remembered in `tm_projects_view`; in the
desktop toolbar and the phone's Filter. **A ticked task stays on screen**,
ticked, until the page is left (`justTicked`; Brent: "the item seems to
disappear?!"), so a wrong tap is undone by tapping again.

**Group by distributor** (Brent, 11 Nov 2026: "separated by distributor …
use the information you already know about product names"): the List/Table
view has Group by Project | Distributor (remembered in `tm_projects_view`).
`src/projects/distributors.js` reads each task's words for a distributor or
one of its products — every `INVENTORY` system under its distributor, plus
the usage reader's names (Boost, CBM, BMD, Orthofix …) and Stryker, KLS,
Arthrex, Brainlab, TM kits; two named → "More than one distributor", none →
"No distributor". Each row then shows its project.

**A private board for Brent and Erin** (Brent, 11 Nov 2026: "cannot be
viewed by other staff"). A project with `private: true` (a tick on New
project, or Make private on its board, offered only to them) and every task
on it are served only to `PRIVATE_BOARD_USERS` (default brenton@, erin@) —
`api/_privateBoard.js` (`visibleTo`, `hiddenProjectIdsFor`), applied to
`action=board`, `action=worklist`, every task/project/column read and edit
(404, as if not there), add-task, the meeting repeat check and Cases search;
calendar ticks never close a private task. If the projects cannot be read,
every task on a project is held back (fail closed).

**Meeting report** (Brent, 11 Nov 2026: Erin "needs to be able to produce
a report of all of the items that were completed and all of the items that
are still outstanding"): a card at the top of the Meeting tab opens
`projects/MeetingReport.jsx`. Pick the meeting (sent minutes only,
`action=meetings` on `api/meetings/agent.js`) and a To day; `meetingReport`
in `src/projects/report.js` (pure, tested) splits that meeting's action items
(`sourceMeetingId`) into done (`doneAt`, `doneBy`) and outstanding (overdue
marked), plus earlier meetings' still-open items, other tasks finished in the
period and items archived undone. Copy (text, `reportText`), Download Word
(`docx`) and Print (the overlay prints alone — `@media print` in index.css).
Every way of ticking a task now stamps `doneAt`: the old worklist PATCH and
calendar ticks (`settleTask`) did not.
**A phone's Projects page, de-cluttered** (Brent, 6 Nov 2026: "way too
busy"): a compact band (no eyebrow or subtitle); one row of three tabs in
`Projects.jsx` — My To Do · Projects · Meeting — replacing the two nested rows
(it owns `phoneTab` and passes it to `Workspace`); on the Projects tab the
four counts, the division chips, Only mine and Show done fold behind one
**Filter** button, and the quick-add shows its who/when/Add only once
something is typed. Tests open the filter with `openFilters()`.

**Projects overhaul from the 12 Nov mock-ups** (Brent: "the massive boxes at
the top are unnecessary"; "proceed with your project layout"). No big tiles
anywhere. The header is one slim band: a summary line (open · overdue · due
this week · yours) and, on a desktop, a **Tasks | Meeting** switch on the
right. A phone's three tabs are underline tabs. **Desktop**: a left rail —
Views (All tasks, Mine, Overdue, Due this week, Unassigned, with counts) and
Projects (dot, open count, › opens its board, + New project) — then the
quick-add and **one toolbar** (Division, Group, Show done, views List · By
division · Board · People). **By division** is new: one lane per division.
**Phone**: division chips always shown, the projects listed by division with
a ring and done/total (tap opens the board), the counts behind Filter. The
Meeting tab is one compact list (Live meeting, Next meeting agenda, Report
since a meeting — `data-meeting-links`). The Suggested box draws nothing when
nothing is waiting.

**Admin is a hub** (Brent, 15 Nov 2026: "admin button at the top right and
admin portal as another option … all the little buttons … stuck at the top").
Me has one way in — the **Admin** row under Administration, never a quick
tile. `AdminPortal` opens on grouped `NavGroup`s (Approvals: Leave with the
pending count, Timesheets, TOIL · Money: Invoices & quotes, Commissions ·
Email: Supplier notices, Sent email · People and system: Staff PINs, System);
a section has Shell's `Header` with a back arrow to the hub, the hub's goes
back to Me (`onExit`). `/?go=approvals` lands on Leave (`sub: 'leave'` →
`section`); Dropbox's return lands on System. The chip row is gone.

**Timesheets on Me only for people who file one** (Brent, 12 Nov 2026: "I
don't need it") — `hasTimesheets` in `staffConfig.js`; admins approve them in
Admin as before.

**Cases page, less in the way** (Brent, 6 Nov 2026): a ticked task or a done
project item is no longer drawn on the Cases page at all (`openTasks` /
`undoneDue` in `CaseWeek.jsx`) — "done and gone"; the record stays on the
event and the task sheet. The day heading stacks date over the count with the
leader chip beside it, so the chip no longer wraps to a row of its own.
**A case put in a place on a list moves the rest down** (Brent, 8 Nov 2026: a
trauma add-on booked 1st on Fowler's RHH list; the others stayed 1st and 2nd).
`makeRoomOnList` in `api/calendar/today.js` runs on a new booking, on Edit
booking when the place (or day) changes, and on the list-order control: same
day, same surgeon, same hospital, and the same session unless one has none —
whoever holds the place goes down one, and on until the first gap
(`makeRoomFor` in `listPlace.js`). Each move rewrites that booking's List line.
**A case moving within its own list reorders it** (Brent, 9 Nov 2026: two
cases, the 1st set to 2nd pushed the other to 3rd). When the case was already
on that list (same day and session), `moveWithinList` moves only the cases
between its old and new place one step towards the gap — so the other comes
up to 1st. A new arrival, or a move from another day or session, still uses
`makeRoomFor`.
**ETBS on an RHH case** (Brent, 8 Nov 2026: "just extra information I want
to show on the case tab like the list order arrows" — not a Brainlab choice,
not billed). An "ETBS: Yes" line in the description (`etbs` label,
`src/clinicalPlan/etbs.js`), set by an ETBS button on New booking and Edit
booking when the hospital is RHH, read by `readBooking` as `etbs`, in
`planSignature`, and drawn beside the list place on both cards.
**What is in situ is flagged** (Brent, 9 Nov 2026: "extension or connection
to existing construct … flag this so that the team leader searches for the
previous booking in Dropbox … will be automated once the Dropbox files are
fully redacted"). `inSituReason` in `priorImplants.js` (extension, connection
to existing, existing construct/hardware, revision, removal / R/O, adjacent
segment, in situ — not "previous"/"prior" alone, which notes use about days)
reads the title, operation and notes; the case carries `inSitu`, the day gets
a red boxed flag ("Check what is in situ — … team leader to find the previous
usage in Dropbox"), and both cards an **In situ?** tag. Not for cancelled or
not-required cases. The automatic lookup (`priorImplantsFor`) stays behind the
usage-read lock.
**What is in situ is looked up, in one sentence** (Brent, 17 Nov 2026: "It
just places an In situ? marking … That's not helpful … hunt through Dropbox
to find previous usages, read those usages and tell us in one sentence what is
in situ … no usage in Dropbox. Rep needs to confirm and that alert needs to be
sent to the team leader that is on shift one week before the case").
`api/_inSitu.js` + `src/clinicalPlan/inSituSummary.js` (pure): earlier usages
under the surname, before the case — the portal's own records
(`getUsageRecordsBulk`, MGET) with their items read (`implantsLine`: screws,
rods, cross links, connectors, hooks, plates, cages, disc replacements; never
set screws, caps, tulips or graft), then the Dropbox usage tree
(`searchUsage` → `readFiledCase`, folder name only) **only when
`DROPBOX_USAGE_READS=on`** — until the redaction lifts the lock a case with
nothing in the portal says "Dropbox not searched yet", never "No usage in
Dropbox", which is said only after a real search. The sentence never names the
patient: "Last usage (Thani, Calvary, 12 Mar 2025): Diplomat — 6 screws, 2
rods, 1 cross link." Stored per booking (`insitu:{id}`, 12h fresh), fetched
for the week in one call (`action=insitu`, up to three looked up per call,
the rest "pending" and asked again shortly). The day's red flag
(`cases/InSitu.jsx`, `InSituFlag` via `InSituProvider` around CaseWeek;
`inSituCase` on the flag from `buildWeekPlan`) shows it with **Same patient**
/ **Not this patient**, or **I've checked** when nothing was found
(`action=insitu-confirm`, `insitu:ok:{id}`, kept against that surname and
day); the card's tag reads In situ? / In situ: confirm / In situ ✓ / No usage
found. **A week out** the morning cron (`inSituAlerts`) emails the team
leader on shift that day (`leaderEmailOn(today)`) for each in-situ case seven
days ahead (`casesOn` now carries `inSitu`): surgeon, operation, hospital, day,
the sentence and whether a rep confirmed — never the patient
(`sendInSituAlert`); once per case (`insitu:alerted:{id}`, let go if the
send fails).
**Only on the booking for now** (Brent, 17 Nov 2026: "too much going on at
the top of the page … The Insitu note is not needed … leave it in the booking
until we can set up the Dropbox search"): the day's in-situ box is not drawn
(`shownFlags` in `CaseWeek.jsx` drops `kind: 'inSitu'`; the flag still rides in
the plan so `InSituProvider` can look the tag up), the card's tag carries it
(not-checked reads "In situ?"), and `inSituAlerts` emails nobody until
`DROPBOX_USAGE_READS=on` (`ready`). **Only kit jobs on the Cases page** (same
day: "The jobs aren't being ticked off … only show things that are related to
kit movements … Things that are projects should stay in the my to do list"):
`kitJobs` / `isKitTask` — move, tray back, restock, dispatch suggestions, or a
task naming a kit; project items (`undoneDue`) are no longer drawn on Cases.
**A "Something else" job shows only when it moves something** (Brent, 25 Nov
2026: Ben's "Look at new drill guide and reengineering the fixed drill" sat on
everyone's Cases page as overdue — "an ongoing project … does not need to be
visible to everyone"). Its words are in `thing`, so naming a kit had been
enough; now `isKitTask` needs a moving word (`MOVES_SOMETHING`: move, transfer,
send, take, drop off, pick up, collect, courier, deliver, bring, return, get …
back). Move / tray back / restock jobs and dispatch suggestions are unchanged.
**Not when the booking already says what is in there** (Brent, 9 Nov 2026):
`inSituNoted` — one line of the operation or notes that says it is already in
(in situ, existing, old/previous construct …) *and* names a system or maker
("Existing System - Diplomat as per …", "Stryker Tritanium cages in situ") —
and there is no day flag and no tag. The kit line never counts: it is what we
are bringing.
**Any sign of hardware already in** (Brent, 18 Nov 2026: "extension,
revision, connection, connecting existing constructs, removal cases. Any
keyword that indicates the patient might have preexisting hardware"):
`IN_SITU` in `priorImplants.js` now also catches extend up/down/the construct,
connecting onto/with existing, existing/previous/retained + any hardware word
(`HARDWARE`), previous/post + a fusing operation (`FUSED_OP`), previously
fused, revise/redo/re-operation/return to theatre/RTT/take back/rod exchange,
ROMW/retrieval/extraction of hardware, hardware failure (broken, loose,
loosening, pull-out, pseudarthrosis, non-union) and adjacent level/ASD/PJK/DJK.
"Previous"/"prior" alone and "prior to …" never count; tests list both sides.
**…but what it says is on the card** (Brent, 18 Nov 2026: "pull the note
out onto the case tab and put a comment 'diplomat in situ' or similar as a
flag for clinical staff"). `inSituNote` in `priorImplants.js` reads the same
line `inSituNoted` accepts and returns the systems it names, else the makers
— "Diplomat in situ", "Medtronic in situ" — as `inSituNote` on the case (in
`planSignature`), drawn as the in-situ pill on the phone card's footer
(`data-in-situ-note`) and on the week card's list line.
**Set by hand in Edit booking** (Brent, 3 Dec 2026: "Need to be able to
adjust Insitu in the booking somewhere"): an **In situ** row
(`cases/InSituPicker.jsx`, `data-in-situ-edit`) shows what the card says and
**Change** opens system / maker buttons, a typed box, **Nothing in situ** and
Clear. It writes one notes line — "In situ: Diplomat" or "Nothing in situ"
(`notesWithInSitu` / `inSituSet` in `priorImplants.js`), saved with the
booking. "In situ: X" makes the card's pill "X in situ" whatever X is;
"Nothing in situ" stops `inSituReason` giving the In situ? tag.
`clinicalPlan/inSituSet.test.js`.
**A removal answers it from its own kit** (Brent, 4 Dec 2026: "How can the
portal ask what's in situ, when the case is booked as removal of Mariner and the
system is booked as Mariner"): `removalInSitu` — an operation that is only a
removal (nothing new: no extension, revision, fusion, cage …) whose kit names a
system gives "Mariner in situ" and no In situ? tag; our own kits, the Outrigger
and the screw removal set never count. `inSituFor({ title, operation, notes,
kit })` is the one answer (hand-set line, then written note, then the removal's
kit), used by `buildWeekPlan`, `_usageReminders.js` and Edit booking's row.
**…and only there** (Brent, 23 Nov 2026: "This extra info re: list doesn't
need to appear here. It is fine to just be in the list tab"): the case card
no longer prints what is ahead ("Pt …, then a laminectomy …") under the kit —
the place pill ("5th · AM") stays on the footer, the rest is in the ⇅ list view.
**Another surgeon's list ahead, numbered** (Brent, 1 Dec 2026: Berwick 1st
for Thani "following after Ankush's list … 1. transphenoidal, 2. PLIF, 3.
ACDF, 4. Discectomy" — the view showed none of it). `casesAhead` reads a
numbered running order as one case per number (`numberedCases`; it had read
"4. Discectomy" as four discectomies), knows Transphenoidal / pituitary, and
keeps PLIF / TLIF / ALIF as written. A case 1st on its own list whose words
name cases ahead gets them drawn above it, numbered 1. 2. … under
"Ankush's list first" (`listBefore`, `data-list-before`). **…and on that surgeon's own list** (same day: "on Gupta's list … nothing at
4."): `toldListOf` / `toldLists` (in `ListOrder.jsx`, per hospital and day)
gather a numbered running order told on any booking, `normaliseSurgeon` maps
"Ankush" to Gupta (alias in `parse.js`), and `rowsFor(cases, { told })` adds
the told cases past our last place (and names a gap our own booking left
unexplained). Our cases keep their own places. **The list view names every case ahead of ours it knows** (`rowsFor` in
`ListOrder.jsx`): from the List line's words, else a note starting "After …"
(`aheadWords`). Fewer named than the gap: the named ones numbered, then "N
more not ours"; more named than the hospital's number allows: listed
unnumbered. Only words nothing recognises fall back to a count, with the words
beside it — two craniotomies and two carpal tunnels are very different waits.

### RHH trauma kits are asked for, never taken (Brent, 10 Dec 2026)

"The portal has auto booked the RHH Mariner kit for the second case. We need
a rule set to not pull the RHH kit unless we ask … we don't really want to pull
the RHH Mariner or Reform kits out for Calvary bookings as they are trauma
kits" (Gupta's two L4/5 PLIFs at Calvary, Fri 8 Jan 2027: the second was given
"Mariner (RHH Loan)" by itself). `traumaKit: { RHH: true }` on Mariner and
Reform Cervical in `inventory.js`; `traumaKitElsewhere` / `askBeforeBorrowing`
there decide it. A Calvary case past Calvary's own sets that day (or with none
— Reform, Mariner Open) gets **no supply**: `suggestSupply`,
`suggestSupplyOnDay`, so `kitWithDaySupplies` (writeBooking, handleSave, Inbox,
a pasted message), `withDaySupplies`, `tmLoanDispatches` (no transfer task),
`turnAround` and the inferred loan in `describeBooking` all leave it alone.
`loanNeed` says `need: 'ask'` with `question` — **"Do you want to book a
Distributor loan kit, or borrow the RHH kit?"** (`BORROW_QUESTION`) — and
`choices` Distributor Loan / RHH Loan (the Mariner Open add-on path carries the
same); `dayShortfall` says `ask` instead of "borrow one from RHH". Asked as two
buttons (`cases/BorrowChoice.jsx`, `data-borrow-question`, `data-borrow-choice`)
on Add booking (the system's verdict and the day's shortfall box; `supplyFor`
leaves it blank), the Inbox card (`KitBorrowQuestions`, outside "Change the
system", with the card's `nth`), KitPicker (the question over the supply
buttons) and Edit booking. RHH cases are unchanged (a second RHH Mariner still
borrows Calvary's). A supply a person picked is never changed.
**Bookings already on the RHH kit** (`src/clinicalPlan/traumaKits.js`, pure):
`rhhKitUndecided` — a live Calvary booking, today or later, with Mariner or
Reform on "RHH Loan" and no "Mariner: RHH kit confirmed" notes line, or one the
week marked `ask` (no supply, past the shelf). `withDaySupplies` puts it on the
case as `rhhKitAsk` (in `planSignature`); both cards draw an amber **RHH kit?
Ask** (`data-rhh-kit-ask`). Edit booking (`rhhKitQuestions`, the day's cases
counted, `data-rhh-kit-question`) asks the question: **Book a Distributor loan**
(`kitWithSupplyFor` — on Save the loan request is offered through the notice
sheet, the set being new) or **Keep the RHH kit** (`notesWithRhhKitConfirmed`).
Nothing on the calendar changes until Save. **The Mariner loan request names
the navigation kit**: `LOAN_EXTRAS` / `loanExtrasFor` in `_bookingNotices.js`
— every request or update to Device with a Mariner set (MIS or Open, not the
Outrigger) says "Please include the Brainlab navigation instruments and
navigation adapters with the set." and has an "Also needed" row; another
system's extras are another row. `clinicalPlan/traumaKits.test.js`.

### Why a loan, and moving back to the shelf set (Toni, 17 Dec 2026)

"Does the portal ALSO know to prompt a cancellation of the distributor loan set
if the earlier Consignment booking gets cancelled? … include details about WHY
a loan set has been booked." `src/clinicalPlan/loanReason.js` (pure,
`loanReason.test.js`). **Why**: whenever a booking newly has a system on a
loan supply — set by the portal (`writeBooking`) or chosen by a person (the
"distributor loan or borrow the RHH kit?" question, saved through
`handleSave`) — `loanReasonLines` writes a notes line "Why a loan: Mariner MIS
— Calvary's consignment set is in use for pt … that day" (or "Calvary has no
Mariner Open set of its own"); none when the shelf set was free and a person
chose a loan anyway. One line per system (`notesWithLoanReasons`). Internal
only — never in a supplier email (it names another patient). **The reverse**:
a cancel, a delete, or a save that moves a case's day, hospital or kit returns
`shelfFreed` (`shelfFreedOn` → `freedShelfOffers`: live cases left that day at
that hospital on any loan of a system whose consigned set — variant included —
is now free, one case per free set). The notice sheet (`notices.js` `freed`,
`NoticeSheet` `data-shelf-freed`) asks "Calvary's consignment Mariner MIS set
is free now … Move pt … to consignment?" (`data-shelf-move`) or **Keep the loan
set** (`data-shelf-keep`). Yes → `action=shelf-move` (`handleShelfMove`): read
fresh, checked free again (409 if not), the kit put on Consignment, the reason
line replaced by "Mariner MIS: moved onto Calvary's consignment set — it came
free (Name, date)", version-checked; then the ordinary notices — the loan's
"Loan set no longer needed" to the distributor (and Calvary loans) when the
portal sent the request, each shown and sent only on confirm. A loan asked for
by email or phone has no record: the sheet says to tell the supplier.
`pages/cases/shelfFreed.test.jsx`.

### The Mariner Outrigger on standby (Brent, 19 Nov 2026)

"Extension, revision and connecting cases get an automatic allocation of
Mariner outrigger as a DNO (Do not open) tray … At Calvary it lives on shelf
as a consignment. If the extension case is at RHH … transferred from Calvary
to RHH." `kitWithAutoOutrigger` / `needsOutrigger` in
`src/clinicalPlan/outrigger.js` add `Mariner Outrigger (DNO)` to the kit line
in `writeBooking` (Add booking, Inbox Accept, a pasted message) and in
`handleSave` whenever hospital, operation or kit change — beside AIRO. The
rule: extension / extend, revision / revise / redo, connecting to or with an
existing construct; **not** a removal alone, a case naming only cervical
levels, or an anterior-only case (an ACDF or ALIF revision) — the Outrigger
connects to a posterior construct. "No Outrigger" in the notes leaves it off;
a kit line already naming it is untouched. The supply is set like any other
(`kitWithDaySupplies`): the Outrigger is now `movesBetweenSites`, and
`suggestSupply` borrows such a kit from whichever hospital holds it — so
Consignment at Calvary, **Calvary Loan** at RHH, and `tmLoanDispatches` puts
"Transfer the Mariner Outrigger kit from Calvary to RHH" on the working day
before. The Add booking buttons offer it on the same rule (ONLY_WHEN, now also
for PLIF). `outrigger.test.js`.
**Never on a cranial case** (Brent, 27 Nov 2026: a "stereotactic redo
craniotomy" got it — "Outrigger will never be used in a craniotomy even if it
says redo"): `needsOutrigger` needs spine — a level below the neck, a spine
word or a posterior construct word — and refuses cranial words (crani…, burr
hole, shunt, stereotactic, biopsy, lesion, tumour …) unless a thoracolumbar
level is named. "Redo" alone is not enough.
**Turned down for one case** (Brent, 30 Nov 2026: "It should be default but
I should be able to tick Mariner Outrigger not needed for this revision"):
`cases/OutriggerOptOut.jsx` (`data-no-outrigger`), on Add booking (under the
systems) and Edit booking (under the kit), shown only where the rule would
add it (`outriggerApplies`). Ticking writes "Mariner Outrigger not needed"
into the notes (`notesWithOutriggerOptOut` — the line `OPTED_OUT` already
reads, so a later save never puts it back) and takes it off the kit
(`kitWithoutOutrigger`, or off the chosen systems); unticking takes the line
out and the next save adds it again. `outriggerOptOut.test.jsx`.
**…and no automatic spinal kit on any cranial booking** (Brent, same day: "It
must not mix in spine implants into cranial bookings — that's a bad
mistake"). `isCranialCase` in `src/clinicalPlan/cranial.js` (pure,
`cranial.test.js`): a craniotomy / burr hole / shunt / stereotactic / biopsy /
lesion / pituitary / aneurysm operation with nothing spinal in it (no level,
spine word or implant word; "cranially" alone is a spine direction). Every
automatic kit rule asks it first: `needsOutrigger`, `suggestSystems` (no
systems offered or pre-ticked), `assumedKit` (no kit assumed from an email or
the surgeon's usual), and `inSituReason` (no In situ? tag). A person can still
add a system by hand through All systems.
**In situ is only for spine cases** (Brent, 2 Jan 2027: "Redo needle aspiration of cerebral abscess" showed In situ? — "It's a needle biopsy"). `CRANIAL` now also knows cerebral / cerebellar / abscess / aspiration / empyema, and `inSituReason` never asks about an operation on a limb, the face or the sinuses with nothing spinal in it (`NOT_SPINE`, `mentionsSpine` in `cranial.js`). `clinicalPlan/inSituSet.test.js`.

### A PLIF or TLIF always has its cage (Brent, 2 Dec 2026)

"It must add the cage if a PLIF or TLIF is booked" — an email said only
"Diplomat" for a Gupta PLIF extension and the booking had screws and no cage.
`kitWithAutoCage` / `needsCage` / `cageFor` in `src/clinicalPlan/autoCage.js`
(pure, `autoCage.test.js`): a PLIF / TLIF / P/TLIF (or the words written out)
whose kit names no cage (Global / BMD / Forza / MOBIS / Catenary, or cage,
interbody, Tritanium, PEEK …) gets the surgeon's cage from `SURGEON_SYSTEMS`
(Gupta Global BMD PLIF, JPW Forza XP), else Global BMD PLIF. Applied in
`writeBooking` (Add booking, Inbox Accept, a pasted message) and in
`handleSave` whenever hospital, operation or kit change, before the Outrigger;
the supply is then set by the day. "No cage" / "cages not required" in the
notes leaves it off; never on a cranial case. Bookings already on the calendar
get it on their next edit.
**Turned down for one case** (Brent, 15 Dec 2026: an Ibbett PLIF kept
getting Global BMD PLIF back — taking it off the kit is a kit change, which
ran the rule again). `cases/CageOptOut.jsx`
(`data-no-cage`, Add booking and Edit booking, PLIF / TLIF only —
`cageApplies`): "No cage for this case" writes "No cage — not needed for this
case" into the notes (`notesWithCageOptOut`, read by `OPTED_OUT`) and takes the
cage off the kit (`kitWithoutCage`). In Edit booking, removing the cage in the
kit picker ticks it by itself. Ibbett has no PLIF row in `SURGEON_SYSTEMS`, so
she gets the default. **Another company's cage counts** (same day: Shipp's CNS email booked Stryker's Cascadia, which `HAS_CAGE` did not know, so Global BMD PLIF went on beside it) — Cascadia, Aleutian, Concorde, Coroent, Cougar and our other cages are now read as a cage. `clinicalPlan/cageOptOut.test.js`.

### Two-stage cases, and Forza at RHH (Brent, 27 Nov 2026)

"This is a two stage procedure. Stage 1 is a Life Healthcare L5/S1 ALIF which
we are not needed for. Stage 2 is ours … view these two stages clearly in the
case tab." `stagesOf` in `src/clinicalPlan/stages.js` (pure, `stages.test.js`)
reads "Stage N" from the operation and the notes — "Stage 1: L5/S1 ALIF" or
"LHC ALIF stage 1 then Mariner back up stage 2" — the operation's own stage
winning. A stage is ours when the operation names it (or, with no stage in the
operation, when nothing names another company — `OTHER_COMPANY`: LHC / Life
Healthcare, Stryker, J&J, Medtronic, Zimmer, Globus — or says "not needed").
`Stages` in `CaseWeek.jsx` (`data-case-stages`, `data-stage`,
`data-stage-ours`) replaces the operation line on the phone card and the week
card alike: a "Stage N" tag per row, ours in the card's ink, the other greyed
"— Life Healthcare, not us". Derived on every draw; operation and notes are
already in `planSignature`. **Forza** alone now reads as Forza XP (`aka`), so
"Firebird / Forza" at RHH is Consignment, not "supply?". Brent, 28 Nov 2026: **one
Firebird and one Forza XP set is consigned at each of RHH and Calvary**
(`inventory.js` `consigned: { RHH: 1, CLV: 1 }` on both); the bookings that
read "Forza" with no supply were given "Forza XP (Consignment)" in Google.

### Turn a kit around, and what happens to it after the case (Brent, 21 Nov 2026)

"An option to 'turn a kit around' … When we do usage with a loan kit … look
ahead and ask … 'Are you holding onto the kit for pt xyz, and do you need to
let Sharon and Calvary loans know to hold onto it?' … prompt … priority tags
… if it is being used the next day … If the portal can't see a booking …
ask 'what's happening with the kit after the case?' … distributor loan kits
go back to distributor and only our TM office kits come back to us."
`src/clinicalPlan/turnAround.js` (pure, `turnAround.test.js`): `afterCase(case,
bookings)` — every loan kit on the case (Distributor / TM / Calvary / RHH
Loan, written or as `suggestSupply` would put it) with the next booking at the
same hospital within `LOOK_AHEAD_DAYS` (28) that wants the same system, and a
consignment kit only when it is wanted again the same or next day; `priority`
when the next use is that day or the next. `kitAfterEmail` writes the hospital
email (hold and turn around, with "please process it as a priority" when it
is; or back to the distributor / leave it in our bay / back to the other
hospital). `action=kit-after` on `api/calendar/today.js`: GET by `id`+`date`
(Edit booking) or `surname`+`date` (usage, ±2 days, one match); POST
`{key, outcome: hold|return|priority, email}` keeps the decision at
`kitafter:{case}:{system}` (60 days), and **holding a distributor set marks
the next booking's loan as arranged** (`loanreq:{next}:{distributor}` with
`turnedAroundFrom`, only if none) so no new request to the distributor is
offered for it. The email is drafted to `calvary_loans` (Sharon) or
`rhh_loans` (Katelin) and goes through the ordinary notice sheet
(`offerNotices`) — a person sees and sends it. `cases/KitAfterCase.jsx`
(`data-kit-after`): on the usage Done screen (not a test send) and in Edit
booking under the loan trail — "Are you holding onto the kit for pt …?" (Yes —
hold it and tell them / No), "Needed again tomorrow — put priority tags on
the trays" (Priority tags on), and with nothing ahead "What's happening with
the kit after the case?" (Back to E4 Surgical — tell Calvary loans / no email).
**Never before the case** (Brent, 18 Dec 2026: Mat answered it on Monday's booking on the Friday and "Mariner Outrigger … finished with — back to Calvary" went to RHH loans before the case): Edit booking shows the card only once the case day has come (`originalWhen.date <= todayStr()`), `action=kit-after` POST refuses a case still ahead (409 `notYet`, nothing kept or drafted), and an answer given before the case day is not read back. `api/kitAfterNotYet.test.js`. **Never a case later the same day** (Brent, 16 Dec 2026: Freshney then Salter — "the team will just utilise another kit on shelf … we wouldn't be able to turn instruments around"): `afterCase` looks only at bookings from the next day on, for loan and consignment kits alike. **A borrowed variant is wanted only by the same variant** (Brent, 4 Dec 2026:
the Mariner Open tray borrowed from RHH was lined up for the next Calvary
Mariner MIS case and asked to tell Sharon — "Mariner MIS is now consigned to
calvary"). In `afterCase`, a variant the hospital does not hold (`consignedAt`
0 under `consignedVariants`) matches only a later booking that also needs it;
a Mariner MIS or plain Mariner case at Calvary uses the consigned set, so the
Open tray has no next case and goes back to RHH. `turnAround.test.js`.

**The question must be answered, and it moves the kit room** (Brent, 13 Dec
2026: E4's Reform loan set sat on the Calvary shelf in the kit room after it
went back — "they MUST answer the question about the returning of the kit").
The card is on the usage **review** now (`KitAfterCase required onAnswered`,
title "Before you send — the loan kit"): Confirm is off until every loan kit
has an answer (`allAnswered`; `data-kit-question-needed`), test sends are not
held, and a failed look-ahead never holds the usage. **Both Hobart hospitals**
are looked at for a loan set's next case ("ensure it is offered to those cases
before it is returned"): `afterCase` takes a later booking at Calvary or the
RHH for any loan kind (a consignment set, its own hospital only); `next` has
`site`/`siteName`, and the hold email says it goes on to the other hospital.
**The kit room counts** (`src/kit/loanSets.js`, pure, `loanSets.test.js`):
`suppliesWithLoanSets` — a system booked with no supply where the kit room has
a loan set of it (kind `loan`, or a TM loan set away) is on that set, and a set
held for this patient is added; `loanSetFor` gives each entry its `kitId`.
Answering runs `settleLoanSet` in `_kits.js`: back to the distributor takes a
distributor loan set off the kit room (kept whole on `kits:returned`, last 50,
history "Going back to E4 Surgical after pt … — off the kit room"), a TM loan
set comes home to the office; held moves the set's case (`heldFor`, or the
location via `reassignedLoc`). The email to Sharon / Katelin still goes
through the notice sheet. **Kit room ⚙ → Loan sets out**
(`data-loan-sets-out`, `looseLoanSets`): every loan set away with its last
case, red when that has passed, **Gone back — take it off** /
**Back at the office** (`kits=loan-gone`, admins and the clinical team). The
E4 Reform loan set was cleared by `reform-e4-loan-returned-2026-12-13`.
`api/kitLoanSettle.test.js`.
**"Which patient was this actually used for?"** (Ben, 24 Nov 2026: the
3rd case on a Calvary list was booked on the TM loan Dakota and the 4th on
the Calvary consignment set; in theatre the nurses opened the consignment set
for the 3rd). On the kit card, each kit with
another live case that day at that hospital on a different set of the same
system (`swapCandidates` in `turnAround.js`, sent as `others` by the GET) has
**Used a different set?** (`data-kit-swap-open`) → **The {supply} set — swap
with pt …** (`data-kit-swap-with`, asked once) → POST `kit-after` with
`swapWith` (`swapKitWith` in `api/calendar/today.js`): both bookings read
fresh, only that system's bracket swapped (`swapKitSupply`), a title naming
the old set retitled (`retitleSupply`), a line on each "{system}: X (was Y)
— swapped by Ben dd/mm/yyyy", each write version-checked (the first put back
if the second fails), and both cases' kit decisions for that system let go so
the question is asked again about the right patient. No email is sent by the
swap; a correction to the loans team goes through the card's own buttons or
by hand. **The booking was right** (Brent, 24 Nov 2026: "there was nothing
wrong with the original allocation of the kit. The nursing staff just opened
a different kit") — the day-supply rule stays as it is; this switch is for
when theatre opens the sets the other way round.

### TM loan kits are sent ahead (Brent, 5 Nov 2026)

When a case takes a **TM Loan** kit — written on the booking, or the
portal's own suggestion (the second Dakota at Calvary on a day) — the week
shows a dashed task on the **dispatch day: the last weekday at least two
days before the case** (Tue 24 → Fri 20; Mon/Tue → the Friday before):
"Send the Dakota TM loan kit to Calvary · for Ibbett · Calvary · Tue 24 Nov".
Worked out from the bookings every time the week is built
(`tmLoanDispatches` in `src/clinicalPlan/dispatch.js`, counting consignment
sets per site per day in list order exactly as `withDaySupplies` does) —
never written to Google by itself, so a moved or cancelled case takes it with
it. The week fetch reads **four days past the week** (`aheadOf` in
`provider.js`, `DISPATCH_AHEAD_DAYS`) so Friday can see next Monday–Thursday.
Tapping it opens Add a task prefilled (Move a kit, the kit, TM Office → the
hospital, the case); once a real Move a kit task for that kit and hospital
exists before the case (`alreadyTasked`), the suggestion steps aside. Hospitals
are compared by `siteCode` — the plan carries full names.
**A kit borrowed from the other hospital is a transfer the working day
before** (Brent, 6 Nov 2026: two Lonestar cases at RHH, one set there):
`tmLoanDispatches` also returns `kind: 'transfer'` for a Calvary Loan / RHH
Loan (and for a "Consignment" past the sets on that shelf), dated
`transferDay` — "Transfer the Lonestar kit from Calvary to RHH". The Inbox
numbers same-day cards per kit and hospital (`kitOrderOnDay`) and passes
`nth` to `assumedKit`, so the second card arrives as Calvary Loan. `planSignature` now
includes each day's tasks, so a dispatch appearing, or a task ticked in
Google, reaches the screen.

### Tasks are done once, everywhere

Tapping a calendar task opens `cases/TaskSheet.jsx`; it no longer ticks on the
spot. `taskdone` then runs `settleTask` (`api/_taskDone.js`): copies of the same
task (same words, same "For") within -30/+60 days get the same state, and open
project items that are the same task (same person; identical words or 0.8
similarity) are closed — and reopened on undo, from the ids it recorded. A
project item ticked on the Projects page ticks its calendar copies the same way.
`settleCopies` in `tasks.js` also shows a copy as done in the week view when a
twin is done. Exact words for calendar copies: the same trip written on two
days may be two trips.
**Unticked day jobs carry over** (Brent and Toni, 10 Nov 2026: "they should
carry over if not completed"). `action=opentasks` in `api/calendar/today.js`
reads TASK: events from the last `CARRY_DAYS` (60) days before today that are
not done (`carriedTasks` in `tasks.js`); `CaseWeek` polls it with
`useLiveRefresh` and puts them in front of today's jobs (`withCarried`), red,
"overdue, was Mon 3 Nov". They stay on their own day in Google; ticking one
from today ticks that event and both lists reload.

### Review fixes (6 Nov 2026)

Small rules from the full review, each with a test:
- **Loan-set update on a change of set**: `loanRequestsFor` sends an update
  when the sets asked for change (`setChanged`), not only date or hospital.
- **Timesheet resubmission** replaces only a `DRAFT` or `REJECTED` Xero
  timesheet (PROCESSED is paid), and `existingTimesheet` reads every page.
- **Amend** keeps the case's `folderName`, re-reads the record before saving,
  and sends a correction only to distributors that had the usage; others get
  `needsFirstSend` and are sent the usage from the case.
- **Resupply save** lets the claim go if saving fails; the PDF is uploaded
  with `keep: true` (Dropbox adds " (1)") so a resupply never overwrites one.
- **Self-funding quotes** save each heads-up as it goes (`persist`), and a
  quote drafted in a pass counts for `alreadyQuoted` in the same pass.
- **The daily crons** start PO/quotes/inbox work alongside the reminders and
  wait for it only until 50s in; `ingestBookings` holds `bookings:ingest:lock`.
- **Preference cards** claim each version (`prefs:claim:{n}`); **tray-list
  edits** take `kits:list:lock:{kit}` — no lost update between two editors.
- **Leave dates** must be real `YYYY-MM-DD` days.

### Kit room

`api/_kits.js`, served from `api/guides.js?kits=` (no new function). Kits are
one Redis key (`kits:defs`, seeded once from `inventory.js`); each kit's
whereabouts is its own key (`kits:loc:{id}`) so two moves cannot overwrite each
other; `kits:history` is the log. A move is two steps — `move` returns the
drafted email, `confirm` does it — and the location changes only on confirm.
Recipients come from the `calvary_loans` / `rhh_loans` contacts in Admin →
Notices, never from the request. Every hospital at either end is told:
into a hospital, that hospital plus the one it left; back to the office, the
hospital it left. **Returns are announced too** (Brent, 26 Nov 2026: "turn on
notification emails when a kit is returned (same as when we send a kit) … close
the loop after the transfer is complete"): `draftKitEmail({ isReturn })` says
"is returning … This closes off the earlier transfer", subject "TechnoMed kit
return — …", the move sheet shows When / Note and the email step for a return
too (no case picker). Only an office-to-office move tells nobody. **Hospital emails are off
(`kits:settings`) until an admin turns them on after the stock-take** — until
then a move shows the email it would have sent and sends nothing. **Turned on
30 Nov 2026** (Brent: "Turn on the kit movement emails but still allow us to
check and edit them before they send") by the one-time correction
`kit-emails-on-2026-11-30` (`seed: 'emails-on'` → `saveKitSettings`); the ⚙
switch still turns them off. Nothing changed about sending: every move shows
the email, its wording editable (`EmailPreview`), and only **Send** sends
(`confirmMove` sends the edited `text`). `api/kitEmailsOn.test.js`. A move whose
email fails is not recorded, so it can be retried.

**Tray lists** (`kits:list:{id}`): what each tray should hold, `{code,
description, qty, kind}` with `kind` implant (counted) or instrument (ticked).
Uploaded from the kit sheet (`kit/TrayList.jsx`) through the Blob handshake in
`api/meetings/agent.js` (paths under `traylists/`, because a hospital PDF is
past the request-body limit), read by `action=tray-read` with
`api/_trayLists.js`, shown to a person, and only saved on their confirm
(`guides.js?kits=savelist`). The original goes to Dropbox under
`/Tray Lists/Hospital Copies/{Calvary|RHH|TechnoMed}`; the blob is deleted after
reading. For a tray living at a hospital, the hospital's copy wins over our
master list. Saving replaces the kit's tray names with the list's.

The phone unpacks the file (`kit/readTrayFile.js`: Word and PDF text, a
scanned PDF's pages as images, photos shrunk) and sends only that — the Blob
path stalled on hospital wifi. **Tray photos come across**: each picture in the
document becomes a `[PHOTO n]` marker in the text, the reading returns which
photo shows each tray, and on save each photo goes to Dropbox at
`/Tray Lists/Tray Photos/{kit}/{tray}.jpg`; the list stores that path (only
paths under that folder are accepted) and the screen shows it by a temporary
link fetched per view.
**Every item's picture comes across too** (Brent, 11 Nov 2026: "The photos
from Aimee's uploads didn't come across. We need the photos"). A Calvary CSSD
check sheet has the tray photo and then a picture beside each item; only two
a page were kept. Now every picture on a PDF page is drawn out with where it
sits (`pdfPagePhotos` tracks the transform), and `interleaveByHeight` puts its
marker straight after the first line at or below its top edge — its own row;
one drawn large is marked `— large` (`photoMarker`), the tray. The reading
gives a line a fifth value, its picture (`cleanTrays` drops one that is a
tray's photo or used twice); on save each goes to
`/Tray Lists/Tray Photos/{kit}/{tray}/{n code}.jpg` (`tray-photo` with
`itemName`, four at a time), the line keeps `photo` (photos folder only), an
edit keeps it, and an open tray fetches all its links in one call
(`kits=photos`) and shows a thumbnail per row, tapped to full size. RHH's MaQS
check sheets carry no photos at all (only the MaQS logo) — say so rather than
look for them. A list saved before this has no item pictures until its
document is uploaded again.

**Several documents make one list** (Aimee, 4 Nov 2026). The upload takes
several files at once (and "Add another file" during the check); each is read
in turn into one review, each tray remembers its `file`. Saving **adds** by
default (`mode: 'add'` on `savelist`): a tray of the same name is replaced,
every other tray is kept — because a kit like Diplomat comes as one document
per tray. A tickbox starts the list again (`mode: 'replace'`).
**Every tray keeps its own name** (Aimee, 11 Nov 2026: "it overrides them if
you try to upload a second pdf and saves over"). Trays were matched by name,
so two documents whose trays read the same ("Tray 1") kept only the last, and
its photo was filed over the first's. `uniqueTrayNames` (`src/trayNames.js`,
used by `kit/TrayList.jsx` before photos are filed and by `saveTrayList`)
replaces a tray only when it comes from the **same document**; any other clash,
including two in one upload, gets a number — "Tray 1 (2)".

**A saved tray list is live, not read-only.** Anyone signed in can edit a tray
(`kit/EditableTray.jsx`): quantity steppers, code, description, implant or
instrument, add and remove lines, rename, and **Delete this tray** (Aimee,
16 Nov 2026: Ascot loaded into the Athlet kit could only be removed line by
line) — `op: 'deleteTray'` with `expect: { lines }` (409 if the tray changed
since it was shown), asked first; the tray comes off the list, the kit's tray
names and its location, the whole tray is kept in `kits:list:deleted:{kit}`
(last 50) and the history says so, so a wrong tap can be put back. Each change is one call to
`guides.js?kits=editlist` → `editTrayList` (set | add | remove | rename), sent
with the line it was made against; if that line has changed meanwhile it is a
409 with the current list. Every change is in `kits:history` with who made it,
and the open list refreshes through `useLiveRefresh` (not while editing).
**Each line reads in full** (Brent, 21 Nov 2026: "so you can read each item's
full description, just make it a bit more compact"): in `EditableTray` the
description is a box of its own that grows to fit (`textarea`, height from
`scrollHeight`) and the code, Implant/Instr. chip, − qty + and a ✕ remove share
one slim line under it (`data-edit-line`).

### The kit room is everyone's (Brent, 11 Nov 2026)

"Fully interactive and live … staff … don't want to rely on me … a live
ecosystem a bit like Dropbox." **Every member of staff** can add and edit
kits, upload and edit tray lists and add documents (`canEdit` = signed-in
staff in `handleKits`; tray-read/keep/photo in `api/meetings/agent.js` too);
only taking a kit off the list (`canRemove`) and the hospital-email switch
stay with admins and the clinical team. Everything is in `kits:history`.
- **Documents per kit** (`api/_kitDocs.js`, `kit/KitDocs.jsx`): consignment
  agreements and other documents, Redis `kits:docs:{id}`, filed in Dropbox at
  `/Kit Room/{kit}/{Consignment Agreements|Documents}/` (`keep`, never over
  a file), ≤2.8 MB through the request, larger through the Blob handshake
  (`kitdocs/` prefix). Opened by `doc-link` (a path the kit lists, only);
  taking one off leaves it in Dropbox. Dropped files land on a desktop.
- **Share** (`src/kit/share.js`): the file itself through the phone's share
  sheet (`navigator.share` with files), else downloaded. An iPhone refuses a
  share that comes too long after the tap — `needs-tap` keeps the files ready
  and the screen shows "Ready — tap to share". A tray list shares its original
  document(s) (`tray-file`, only paths its own trays hold), else its text.
- **Tiles**: a "Tray list" and "Agreement" chip on each opens the kit at that
  part (`KitDetail focus`); **press and hold anywhere on a tile** (`useHold`,
  380 ms, cancelled by 8 px of movement so a scroll stays a scroll; the click
  that ends a hold is swallowed) or the ⋮⋮ grip drags it — the page cannot
  scroll under a held tile (non-passive `touchmove`) and scrolls by itself
  near the top or bottom edge (Brent, 11 Nov 2026: "I thought I'd be able to
  move the kit room tiles around"; checked in a real iPhone-sized render) —
  a tile — onto another kit to
  reorder (`kits:order`, shared, `saveKitOrder`), onto another place to open
  the move sheet with that place chosen (`MoveSheet initialTo`; a move still
  goes through its email step).
- **Add from Dropbox** (Brent, same day: "Build option 2"): **+ From Dropbox**
  on a kit (`kit/FromDropbox.jsx`) attaches a file already in Dropbox **by its
  path — no copy** (`linked: true`), so the kit opens the current version.
  Only `LINK_ROOTS` are offered or accepted (`/Admin/Consignment Agreements`,
  `/Tray Lists`, `/Kit Room`; `linkablePath`, never the usage tree); the list
  of them is `dropboxCatalogue` (`listFilesUnder`, cached 15 min in
  `kits:dbx:catalogue`). `suggestFor` ranks by the kit's system words in the
  name or folder, its hospital named (another hospital counts against), the
  word "consignment agreement", "signed", PDF, then year; a PDF and Word copy
  of the same name are one. **Attach agreements from Dropbox** (Kit room,
  admins and the clinical team; `kit/AttachAgreements.jsx`, `dbx-autolink`)
  proposes every kit without an agreement at once — clear matches ticked
  (`proposeAgreements`: hospital named and a point clear, or level and newer),
  the rest offered with Skip chosen — and attaches only what was ticked
  (`doc-dbx` with `picks`). On the real folder (11 Nov): 10 clear, 14 to
  choose (signed vs updated copies), 7 KT kits with none.
- **Read in the portal** (Brent, same day: "a viewer built in so you don't
  need to download the consignment agreement"): tapping a kit document (and
  **View original** on a tray list) opens `src/kit/DocViewer.jsx` — a PDF
  drawn page by page with pdf.js (a PDF in a frame shows an iPhone only page
  one; up to 60 pages), a .docx as text through mammoth in a `sandbox=""`
  frame (no script), photos and text as they are, pinchable
  (`data-zoomable`); an old .doc or Excel says so with Download. Share and
  Download in the bar. Checked in an iPhone-sized render: two-page PDF, Word.
- **Fast documents** (Brent, 12 Nov 2026: "We can't be waiting 5 minutes …
  stuck on 'drawing pages' … We have to have a fast app"). `DocViewer` lays out
  a blank sheet per page at once, draws page 1 straight away and the rest only
  as they scroll near (`IntersectionObserver`, 1200px ahead), at no more than
  1.5× sharpness, up to 400 pages. **Every document opened is kept on the
  phone** (`src/kit/docCache.js`: Cache Storage `tm-docs-v1`, keyed by Dropbox
  path + `rev`, so a changed file is fetched again; 40 docs / 400 MB, oldest
  dropped); the first download shows a progress bar. `temporaryLink` returns
  `rev`; the Resources catalogue carries each file's `rev`, so a kept document
  opens with **no network trip** (`hasDoc`). **Open in Dropbox**
  (`dropboxAppLink`, `dropbox.com/preview/TECHNOMED/…?role=work`) hands it to
  the Dropbox app. Measured: a 120-page PDF, first page in ~1.4s, 0.2s kept.
- **A Drive-style viewer** (Brent, 19 Nov 2026, from an iPhone: "I can only
  move the page around … make it a seamless viewer like on Dropbox or Google
  Drive … download and print etc at the press of a button"). `DocViewer` lays
  everything out to the screen's width and scrolls down only — a Word
  document's frame (`sandbox="allow-same-origin"`, no scripts, no touches)
  takes its content's height, and its HTML is cut to plain formatting first
  (`cleanWordHtml`: no links, handlers or outside images). Zoom is the
  viewer's own (`data-zoomable` is gone, the page zoom stays locked): pinch,
  double-tap fit ↔ 2×, ctrl-wheel, − / + — a transform on the stage inside a
  sizer of the zoomed size, and a PDF's pages drawn again sharp once a zoom
  settles (`rescale`). A PDF shows "Page n of N" (`pageAt`). One bottom bar:
  **Share** (the file from the phone's copy; `onShare` still wins), **Download**
  (a blob of that copy), **Print** (`printAlone`: a print-only copy in
  `#tm-print-root`, everything else hidden by `html.tm-printing`, a PDF drawn
  at ~150 dpi per page first) and **Dropbox**. Checked in an iPhone-sized
  render: no sideways scroll at fit, zoom widens, Print gives the document
  alone, every page.
- **Never stuck on "Opening the first page…"** (Brent, 21 Nov 2026: a signed
  consignment agreement sat there for minutes on his iPhone). Three causes,
  three fixes: the viewer waited one tick for its page area and silently gave
  up if the phone had not drawn it (`waitForElement`, up to ~3s); pdf.js chose
  the browser's own image decoder on everything but Chrome — iPhone Safari
  included — so `openPdf` passes `isImageDecoderSupported: false` and
  `isOffscreenCanvasSupported: false`; and nothing limited a slow open — after
  12s (`SLOW_MS`) it says "big scanned document, tap Dropbox or Download",
  after 90s (`GIVE_UP_MS`, `withDeadline`) it fails with that sentence. A later
  page that fails to draw is left blank, not thrown. Checked in Chromium on the
  signed Outrigger agreement (7 pages, first page ~1s); Safari itself is not
  available here.
- **Spreadsheets open in the portal** (Brent, 22 Nov 2026: "Why do xlsx
  files try to load in PayPal?" — an iPhone cannot show an .xlsx, so a
  download was offered to whichever app claims spreadsheets). `viewKind` now
  gives `.xlsx` / `.xlsm` the kind `sheet`: `DocViewer` reads it with exceljs
  (loaded only then; `readWorkbook` / `sheetsFromWorkbook` / `cellText` /
  `filterRows` in `src/kit/sheetView.js`, pure, `sheetView.test.js`) and draws
  `SheetView` — a tab per visible sheet, **Find in this sheet** (every word,
  heading kept), the table in its own box scrolling both ways with the heading
  row held, codes on one line, zoom making the text bigger; up to 3000 rows ×
  60 columns ("N more not shown — Download"). Formulas show their result,
  links their words only. Print prints the table. Resources and kit documents
  get it for free (both open everything in DocViewer); a past usage's sheet
  (`scan/CaseFiles.jsx`) now opens there too, with no Dropbox path so it is
  never kept on the phone. An old `.xls` still downloads.
- **TM loan kits have no consignment agreement** (Brent, same day: "Just tray
  lists for these kits"): `needsAgreement` (`src/kit/agreements.js`, kind
  `floating` → false) hides the tile's Agreement chip (its Tray list chip
  takes the row), drops the agreement section and button from the kit (other
  documents stay; Add from Dropbox suggests tray lists instead), and keeps
  loan kits out of **Attach agreements from Dropbox**.

### Trays are the list, and instruments go for repair (Brent, 20 Nov 2026)

"The list of trays at the top when you open a kit should be removed. The
list we want to see is the list of the interactive tray buttons … click all
of the trays and edit them, as well as move individual trays … the trays to
represent exactly what's on shelf at the hospitals." `KitDetail` no longer
draws the plain tray-name list; `TrayList` (heading "Trays · N", first on the
kit) shows **every tray the kit names** — those with no document get an empty
one ("Nothing listed yet"), and `editTrayListNow` starts such a tray (and the
list) on its first change. Each tray says where it is (`whereIs`: with the
kit, or its own place from `kit.away.trays`), has **Move** (`onMoveTray` →
`MoveSheet initialTrays`, only that tray ticked) and Edit for anyone signed in.
**Repair** (`kit/RepairSheet.jsx`, `kits=repair` on `api/guides.js`,
`api/_kitRepairs.js`): any instrument line → hospital (RHH / Calvary,
preset from where the tray is) and the fault → the email shown → **Send and
mark it away for repair**; sent first, then the line marked (`op: 'repair'`,
`line.repair = {since, by, hospital, fault}`, kept through edits), shown
"At repair · back?" → `op: 'repaired'`. Recipients are contacts in Admin →
Supplier notices: `rhh_repairs` (Kirsty Patmore, Chris Calverley, RHH CSD
loan coordinator, Toby Long) and `calvary_repairs` (Gerardo Lacapra, Brett
Battersby, Julie Robinson), added to saved settings by
`kit-repairs-2026-11-20`; copied to the clinical team, the sender and
**projects@technomed.com.au** (`PROJECTS_MAILBOX` — on every instrument
enquiry from the portal, never on tray transfers; a test holds `_kits.js`
free of it). Sent regardless of the kit-move hospital-email switch. A stock-
take module, edited in the portal, is to come.

### One tile per system, Add a tray (Brent, 20 Nov 2026)

"Remove the multiple kit options, like Diplomat 1, 2 and 3 … a system tab and
then you open that and within that you have the individual trays listed";
"We will just have Diplomat and then under that we will label each tray as
Diplomat Pedicle Screws 1-5 … No set numbers"; "the add kit button to be an
add tray button". The Kit room draws one `SystemTile` per system
(`groupSystems` / `systemOf` / `traysByPlace` in `src/kit/systems.js`, pure,
`systems.test.js`) with its tray count and where the trays are; tapping opens
`kit/SystemDetail.jsx`: **Add a tray**, then a section per hospital set,
headed by the place (Calvary / RHH / TM office, "· TM loan") — never
"Diplomat 2" — with its stock-take tick, **Move all** (the whole set), its
TrayList (Edit, Move one tray, Repair), Documents and Set details (the old
`KitDetail`). Each hospital set is still its own kit record underneath —
that is what knows where a tray is. **Add a tray** (`kit/AddTraySheet.jsx`,
also on the room for any system or a new one): `kitForNewTray` adds it to
that system's set at the chosen place, or starts a set there
(`kits=save`); a name the system already has is refused. "+ Add a kit" is
gone. The move sheet shows the system name and has **Entire kit** (tick every
tray at once — "a Dakota kit transfer from RHH to Calvary"). Dragging a tile
now only reorders systems (`kits:order` is still kit ids; a system sits where
its first set does); moving between hospitals is tray by tray or Move all.
The kit-move email already names the system. The set names ("Diplomat 1") still
appear in the movement history.

**Trays have their own place, ticked to move, shown apart once moved**
(Brent, same day: "a tick box option so we can select multiple trays to
move … when we move the tray to RHH or Calvary … we don't want it to be
absorbed into the other Diplomat kit block … a section that is transferred
trays"; "mostly just transfer individual trays … but we do need the ability
to transfer an entire kit"). `src/kit/trayPlaces.js` (pure,
`trayPlaces.test.js`): a set's stored location keeps `at` for the set and
`trayAt: {tray: {at, since, byName, …}}` for a tray gone on its own
(`applyMove` in `confirmMove`; `placesFromLoc` in `listKits`, which reads the
old shape — set away with some `trays` — as those trays away). Every tray of
the set moves the set and brings strays home; a tray moved to where its set
is rejoins it; two trays can be at two places. `prepareMove` refuses only
when every tray chosen is already there, and `from` is the trays' place
(`movingFrom`). In a system: **Transferred trays** at the top, by "Now at
Calvary / RHH / TM office", each with "From the RHH set · moved by … " and
the tray itself (TrayList `compact only=`); the set's own list leaves them
out (`except=`). Every tray has a tick box (`data-select-tray`, one set at a
time) and the bar says **Move N trays**. Opened with a place filter on (the
Calvary / RHH / office tiles), a system shows only that place's trays
(`SystemDetail place=`), with **Also show … at the other places** (Brent:
"why is Calvary listed in a kit when I click a kit from RHH?"). The tray list's source line (file
names, saved by, Dropbox path) is no longer drawn.
**Any tray from any set, in one move** (Brent, 21 Dec 2026: "select ANY tray from ANY of the sets and transfer them individually … borrowed torque and reduction, pedicle screws, insertion etc and have the emails sent … flag that there are trays at RHH and that they need to be returned"). Inside a system the tick boxes are no longer one set at a time: `picked` in `SystemDetail.jsx` is `{kitId: [trays]}`, the bar says "N trays ticked from M sets" and **Move N trays** (`data-move-ticked`) opens the ordinary MoveSheet for one set, else `kit/MoveTraysSheet.jsx` (`data-move-trays-sheet`): the trays with their set and where they are now (untick any), Going to, When, the case, a note → `kits=move-trays` (`prepareTraysMove` in `_kits.js`; `traysToMove` groups by set and current place, leaving out trays already there) → the email, editable (`draftTraysEmail`, pure: every hospital at either end, `hospital_transfers` copied between Calvary and RHH, each tray "(from the Calvary Ibbett kit set)", a return when every tray goes home) → `kits=confirm-trays` (`confirmTraysMove`: sent first, then each set's place changed with `applyMove`, a history line per set) → the courier step. Each tray stays in its own set's record, so it shows as transferred and comes back with **Back**. **Kit room ⚙ → Trays away from their set** (`data-trays-away`, `traysAway` in `src/kit/loanSets.js`): every tray gone on its own, by set, place and case, red once its case has passed (or it went for none), **Bring back** opening the move to its set; a tray past its case puts the amber dot on the ⚙. `api/kitTraysMove.test.js`, `src/kit/traysAway.test.js`, `kit/tickAnyTray.test.jsx`.
**The place counts and tile chips** (Brent, 21 Nov 2026: "why does it show
only one kit at TM office … what do the numbers next to Calvary and RHH
mean?"): the Calvary / RHH / office tiles count **systems** with a set or a
tray at that place — a set with no trays named yet counts too
(`traysByPlace` gives it 0), so the TM loan sets at the office are no longer
missed — and the filter uses the same test. A system tile's chips read
"RHH · 4 trays", or "Office · no trays listed".
**Option C and the system screen** (Brent, 21 Nov 2026: "get rid of the two
warnings/alerts at the top … put them somewhere else"; from the mock-ups
`claude.ai/artifact/NyuHARFe7bPotZhjG7jmve` he picked C and "Inside a
system"). The kit room's band carries three **tray** counts (Calvary / RHH /
office — the filter) and a ⚙ (`data-kit-settings`, an amber dot while the
stock-take is unfinished or emails are off) that opens `kit/KitSettings.jsx`:
stock-take progress, the hospital-email switch, Courier numbers, Reset all
trays, Attach agreements, Movement history. The distributor chips are gone
(search covers distributors). A tile is the distributor in small capitals, the
system's name, a bar split by where its trays are (`data-place-bar`), the
same in words, and "N trays on the move". Inside a system
(`kit/SystemDetail.jsx`): a white header (back — a solid navy 44px button
with a bold white arrow, `data-system-back`, Brent 22 Nov 2026: "so the arrow
is a bit more noticeable" — name, **Rename**, distributor
· trays, **+ Add a tray** and **Documents** — each set's tray-list tools,
`TrayList rows={false}`, its documents and Set details), then **"On the shelf
at {place} · N"** per place: each set there (its tick, Move all) with its
trays, a tray of that set that is elsewhere as an amber "… is at Calvary"
line with **Back**, and trays of other sets moved in, in an amber box "From
the RHH set · moved by …" with **Back** (`onMoveTray(kit, trays, to)`). A tray
row is the tick, the name and what it holds, and a chevron; **Move, Edit and
Print are inside it** once opened (`data-tray-actions`).
**Consignment and loan, apart** (Brent, 21 Nov 2026: "The Calvary set is
too small … If there's a loan set at Calvary that needs to be really clear …
a consignment section and a loan section"). Each place in a system splits into
**Consignment** (sets that live there and are not loan sets — `isOwn`; at the
office, every set at home) and **On loan here** (a TM loan set or another
hospital's set there, and trays moved in), `data-set-group`. Every set is its
own card (`data-system-set`) under a coloured header (`data-set-header`: teal
for consignment, amber for loan) with the set's name at heading size, a line
saying what it is (`setNote`: "Consigned to Calvary", "TechnoMed loan set, on
loan to Calvary", "Borrowed from RHH") and a CONSIGNMENT / TM LOAN / LOAN chip;
a loan set's Move all reads **Send it back**.
**Which case a loan is for** (Brent, 21 Nov 2026: "You need to tell me
which case it's for as you asked the question in the portal when I did the
move"). The move sheet's "For which case" (surname, day and now surgeon) is
kept on the move (`META` in `trayPlaces.js`) and shown: on the set's card
(`data-set-case`, "For pt … · Gupta · Tue 24 Nov", `caseFor` in
`src/kit/systems.js`), on a moved tray's box, and on the tile ("TM loan set at
Calvary · for pt …"). A move made before this has no surgeon.
**Keep it here for another case** (Brent, 30 Nov 2026: "keep this kit on
site at RHH and reallocate it to another case for Wednesday"). On any set away
from its home, beside Send it back: **Keep it here for another case**
(`data-keep-for-case`) → `KeepForCase` in `SystemDetail.jsx` (the hospital's
cases for the next fortnight, `CasePick` / `useCasesAt` from `moveParts.jsx`)
→ `kits=keep-for-case` → `reassignCase` in `_kits.js` (pure `reassignedLoc`):
the set's stored place keeps where it is and since when; only `caseDate` /
`surname` / `surgeon` change, the old case kept as `previousCase`, who as
`keptBy`; a `keep` history line "Kept at RHH for pt … (was pt …)". Nothing
moves. **The loans team is asked to turn it around** (Brent, same day:
"draft an email to RHH loans to keep the kit and ask them to turn it around"):
**Next: email the loans team** (`data-keep-draft`, `preview: true`) shows
`draftKeepEmail` — to the loans contact of the hospital the set is at, cc
bookings@ and the clinical team, "please keep the Calvary … set at RHH after pt
… and turn it around for … pt … · surgeon · day", its trays, priority when the
case is today or tomorrow — editable (`EmailPreview`); **Send and keep it
here** (`send: true`, the edited `text`) sends first and keeps only once sent;
**Keep it here without an email** as before. Recipients only from the server.
Keeping again for the same case is how the email is re-sent.
`api/kitKeepForCase.test.js`, `kit/keepForCase.test.jsx`.
**Catenary ALIF** (Brent, 21 Nov 2026: "This is the Global BMD ALIF. It
needs to be called Catenary ALIF"): renamed in `inventory.js` (old names kept
as `aka`), `systems.js`, `systemSuggestions.js` and the kit room
(`catenary-name-2026-11-21` → `renameSystem`); "catenary" now routes to E4 in
`_distributors.js` (it did not — a Catenary kit line got no E4 notice). Its
picture is the cage from E4's brochure with a whole Catenary screw beside it, head
to tip (cut from page 4 of E4's Catenary brochure, Eland's email of 22 Jul 2026;
Brent, 22 Nov 2026 — the screw guide's photos hide the head inside the cage); Firebird has the coloured screws and
Ascot the plate with green screws (his files). Later the same day: Shoreline's picture became
his single cage-and-plate shot, and Mariner's screw was cut out of its grey
studio background (OpenCV GrabCut, run once here; the file is plain white).
**Calvary's Catenary ALIF trays** (Brent, 21 Nov 2026: "Check my email
from Gerardo. It has the trays for the E4 Catenary trays when he renamed
them"): from his CSSD sheets of 8 Oct (`api/_kitSeedCatenaryClv.js`: E4
Catenary ALIF Inst / Trials / Hyperlordotic Trials DNO — 13, 28 and 21 items
as the sheets total, liner and tray tag left out). `catenary-trays-clv-2026-11-21`
puts them into the Calvary Catenary set, adding only trays it does not
already have filled. The sheets have no whole-tray photos.
**A set is never a system** (Brent, 21 Nov 2026: "Cylox and Cylox set 2
should both be put under Cylox"): `systemOf` drops a trailing "Set N" from a
system name, and `set-n-systems-2026-11-21` stored CYLOX Set 2's system as
CYLOX — a second Calvary set under one tile.
**Branded tiles, option B** (Brent, 21 Nov 2026, from the mock-up
`claude.ai/artifact/Mc1sUce8kyQEGGFGHh8Uuc`: "B looks good … do the changes and
I'll tell you which ones to change"). Each system tile has the system's
product picture across the top (`data-tile-art`, 88px, from the theatre
guides) and the maker above its name — as its logo (`data-tile-logo`, 15px, on a
chip of `logoBg` when that is dark — Brainlab's is white), never over the
picture (Brent, same day: "the Seaspine logo covers part of the images"), else
its name in its colour (`data-tile-maker`, falling back to the distributor).
Then (same day): SIGNUS (from Dropbox `/Distributors/Signus/Signus Logos`),
SIGNUS (Brent's sharper file, same day), TechnoMed on every TM kit, Arthrex (and the Arthrex drill as the Mini Drill's
picture — two stray black marks cleaned off, 22 Nov 2026), Newclip (its mark beside its name, so it reads at tile size), the
Cercess retractors' picture (a SIGNUS product — SIGNUS logo, Brent same day), Boost UltraFibres (the fibres and Australian
Biotechnologies' logo from the Device brochure in Dropbox), Catenary under
Global Biomedica, and Firebird's screws cut out of their grey studio background.
A tile whose logo already names the maker does not repeat it (`tileName`:
Newclip, Arthrex, Orthofix — "Trans-Articular Screw", "Firebird"), and the
Arthrex Mini Drill 300 is shown as "Drill Saw Mini 300" (`displayName`,
display only — the record keeps its name).
Logos are drawn to about the same area, not one height (Brent, same day:
"make the logos for the company names consistent sizes"): `logoAspect` per
maker, `logoHeight` gives 14–24px (SeaSpine ~16, Global/Orthofix/Precision
~21); logo files are trimmed to their edges. Global's is his full-colour one.
Logos for Brainlab, Precision Spine and Global Biomedica (from
the guides) and SeaSpine and Orthofix (Brent's files, same day — he also sent
product shots for Mariner, Shoreline, Diplomat, Dakota, MOBIS (the curved
ST-Line cage), CYLOX and Forza XP, which replaced or added those pictures). `brandFor` in `src/kit/brands.js`
(pure, `brands.test.js`): `RULES` system words → maker and picture, `MAKERS`
name, ink, logo. No picture → the system's initial. Pictures are 240×240
JPEGs in `public/kit-art/` — **to change one, replace the file**; a new logo is
a PNG there plus `logo`/`logoBg` on its maker. The logo is stacked in the
picture's grid cell, never positioned absolutely.
**A tile counts kits, not trays** (Brent, 10 Dec 2026: "I'm not sure it's useful to have 14 trays listed. We want to know the number of kits at each hospital"): the place bar and its words come from `kitsByPlace` in `src/kit/systems.js` — each set where it now is, "Calvary 2 kits · RHH 1 kit", "+ spares" where a spare-trays set has trays; a set shown inside another tile (the Outrigger) is not counted. The band's tray counts and the place filter still use `traysByPlace`.
**A finished move is not "on the move"** (Brent, same day: the Dakota TM loan
set moved to Calvary read "3 trays on the move"). The tile says where things
are now — `awayLines` in `src/kit/systems.js`: "TM loan set at Calvary", "RHH
set at Calvary", "2 trays moved to RHH" (`data-away-line`); inside a system a
TM loan set is "TM loan set", never "TM office TM loan set".
**Renaming** (Brent, 21 Nov 2026: "editing the tray name isn't editing the
display name on the kit tile"): the tile shows the **system**, which no
screen could change — Set details edits one set's own name. **Rename** beside
the name on a system (`kits=rename-system`, `renameSystem`) changes `system`
on every set of it, and a set name that starts with it. A tray renamed in its
list now keeps its place if it was moved on its own (`trayAt` key renamed).
**The Mariner Outrigger is inside the Mariner tile** (same day): `INSIDE`
in `src/kit/systems.js` shows a kit under another system's tile —
display only; bookings, supplies and moves keep its own system. Its section
reads "Calvary · Mariner Outrigger" (`setLabel`), the move sheet names it, and
Add a tray never puts a Mariner tray in it.

**The Mariner MIS set at Calvary** (Brent, 21 Nov 2026: "We have just added a
Mariner consignment kit to Calvary … extract the images and data and enter it
into the portal"). From Appendix 1 of the consignment agreement:
`api/_kitSeedMarinerMis.js` (seven trays, codes, descriptions and quantities,
`#n` = the number on the tray photo; **no prices**) and
`_kitSeedMarinerMisPhotos.js` (the tray photos, imported only when it runs).
`KIT_CORRECTIONS` `mariner-mis-clv-2026-11-21` adds the set (`add`, id
`mariner-mis-clv`, system Mariner) and `runSeed` files each photo at
`/Tray Lists/Tray Photos/Mariner MIS/{tray}.jpg` and saves the list — only if
the set has none. Three photos missed on the first run (all seven sent at
once); `mariner-mis-photos-2026-11-21` files the missing ones one at a time,
three tries each, and photo uploads in the seed are sequential since. The agreement itself (unsigned, carries prices) is not in
the repo; attach the signed copy in the set's Documents. **Bookings count it** (Brent,
same day: "Bookings should treat Calvary as having one Mariner MIS kit"):
`inventory.js` Mariner is `consigned: { RHH: 1, CLV: 1 }` with
`consignedVariants: { CLV: ['MIS'] }`, read through `consignedAt(item, site,
system)` (suggestSupply, suggestSupplyOnDay, loanNeed, dayShortfall,
dispatch, the notices' inferred loan): a Mariner MIS or plain Mariner at
Calvary is Consignment and asks Device for nothing; a **Mariner Open** there
is still a Distributor Loan. A second MIS at RHH the same day borrows
Calvary's (Calvary Loan, transfer the day before); a second Open is a loan.
**RHH also holds one Mariner Open add-on tray** (Brent, same day: "the default
should ask if we want to borrow the Mariner Open tray from RHH"):
`addOnTrays: { RHH: ['Open'] }`, `addOnElsewhere` — a Mariner Open case at
Calvary gets no supply by itself (`suggestSupply` null, so no Device request is
offered), `loanNeed` says `need: 'ask'` ("RHH has a Mariner Open add-on tray —
borrow it (RHH Loan), or ask the distributor for a loan set?"), and the person
picks RHH Loan or Distributor Loan on the booking.

**Print works on a phone** (Brent, 21 Nov 2026: "Print button isn't working
for tray lists"): `printTrayList` no longer prints from a hidden frame (an
iPhone ignores it or prints the app behind); it builds the sheet with
`trayListParts` (CSS scoped under `#tm-print-root .tm-tray-print`), waits for
the photos, and prints it alone in the app's page through DocViewer's
`printAlone`, like the document viewer's Print. Checked in Chromium's print
media: only the tray sheet is on the page.
**On an iPhone, Print is a PDF for the share sheet** (Brent, same evening:
"Print button still not working" — a Home Screen web app ignores a page's
print). `isAppleMobile` → `trayListPdf` (`src/pages/kit/trayListPdf.js`,
pdf-lib, the same sheet: photo, code, description, type, qty, count box,
Checked by) → `shareFileObjects` in `src/kit/share.js`; the share sheet has
Print, AirDrop, Mail, Save to Files. If the phone refuses a share that came too
long after the tap, a bar says "Tray list ready" with **Print or share**
(`data-print-ready`, `shareReady`). Computers still print in the page.
**An open tray reads like a checklist** (Brent, 21 Nov 2026: "It's just a long
way to scroll to get to the bottom of the list"). In `TrayBlock` the tray
photo is `position: sticky` (`data-sticky-photo`, `top: -space.md` to cover
SystemDetail's padding; the block is `overflow: clip`, not hidden, or sticky
breaks), at most `min(30vh, 240px)`, tapped for full size in `DocViewer`. The
lines are compact rows (`data-tray-line`), not a table: the photo's number
from a `#n` description as a badge, the description with code (and "implant")
beneath, ×qty, Repair. About twice as many lines on a phone screen.
**A tray opens as its own page** (Brent, same day: "when you open a tray that
should open its own page rather than keeping the rest of the list at the
bottom … tap back to go back to the rest of the list"). A saved tray
(`asPage` in `TrayBlock`: it has Move/Edit/Print, not the upload review's
Leave out) opens `TrayPage` — full screen in an `Overlay`, zIndex 3150
(above SystemDetail 3100, under Repair 3200 / Move 3250 / DocViewer), the
back arrow (`data-tray-back`) and the phone's back button (`useBackLayer`)
return to the list; Move, Edit, Print, the photo (sticky at the page's very top —
`top: -space.sm` to cover the page's own top padding, or rows showed through a
strip above it; Brent, 21 Nov 2026)
and only that tray's lines. A tray being checked after an upload still
opens in place.
**Instrument trays, then implant trays** (Brent, same day: "group instrument
trays and implant trays together. With the order of trays"). `groupTrays` /
`trayKind` in `src/kit/trayKind.js` (pure, `trayKind.test.js`): an implant
tray is one where most lines are implants; a tray with nothing listed goes by
its name, instrument words first ("Screw Removal" is instruments). TrayList
draws "Instrument trays · N" then "Implant trays · N" (`data-tray-group`),
each in the kit's order. A tray's line under its name gives the
implant count only when it mixes implants and instruments (`implantNote`;
Brent, same day: "get rid of 0 implants").
**Sterile implants last, in their own section** (Brent, same day: "Sterile
implants for Shoreline, Catenary ALIF, Global PLIF, MOBIS and Athlet need to
be listed separately at the bottom"): `isSterileTray` / `STERILE_SYSTEMS` in
`trayKind.js` — for those systems only the boxed interbodies and cages (a
tray named interbody / cage / spacer, or whose implants are mostly those),
anywhere a tray named "sterile" — goes under "Sterile implants · N" after the
implant trays (`groupTrays(trays, { system })`). **Not every implant tray**
(Brent, same day: "Not all implant trays are sterile … only … sterile
implants (in boxes) like the shoreline interbodies"): a plate-and-screw tray
stays with the instrument and implant trays; other sterile implants to be
added later.

**The kit room filled from the consignment agreements** (Brent, 21 Nov 2026:
"I'm ok for the unsigned copies to be used to populate the kit room"; chose
trays, photos and agreement, filled trays left alone). 25 agreements in
`/Admin/Consignment Agreements` (signed where we have one, else the latest
draft, Word files converted) were read into `trays.json` and built by
`scripts/build-agreement-seeds.py` into `api/_kitAgreementData.js`
(`AGREEMENTS`: doc, kit, hospital, distributor, agreement path, trays with
`set`, `#n` refs in descriptions; **no prices** — the build stops on any `$` /
price / AUD) and `api/_kitAgreementPhotos_<doc>.js` (900 px, loaded one
agreement at a time via `PHOTO_LOADERS`; every photo checked by eye — scanned
pages cropped, the signature-page and price-column ones cropped or dropped).
Kit room → ⚙ → **Fill from consignment agreements** (`kit/FillAgreements.jsx`,
`kits=agreements` on `api/guides.js`, admins and the clinical team; guides.js
`maxDuration` 60) runs `fillFromAgreement` in `api/_kitAgreements.js` one
agreement per request: the sets of that system at that hospital (made if
none — TM Corpectomy, TM Cercess, TM Fixed Nav Drills, NewClip, Arthrex Mini
Drill 300, Boost UltraFibres), set n's trays into the nth set (more sets in
the document than on the shelf → the first), `planForSet` (nothing filled →
the agreement's trays replace the placeholders; some filled → only trays
`sameTray` does not match are added; names with numbers must agree), photos
filed three at a time to `/Tray Lists/Tray Photos/{set}/{tray}.jpg`, the
agreement linked where the set has no consignment document. Once per
agreement (`kits:agreements:done`). Document quirks the readers flagged are in
the source `trays.json` checks (e.g. RHH Dakota totals copied from Calvary's,
Mariner RHH two arithmetic errors); the Mariner Open update's iliac tray is the
same tray as the Mariner set's and was left out.
**The photos came across without a word lost** (Brent, same day: "I can't
see any of the new tray image additions"). Two causes: the fill sent three
uploads at once (Dropbox refuses — too_many_write_operations) and swallowed the
failure, and a "°" in a tray name ("Dakota 7° Interbodies") broke the
`Dropbox-API-Arg` header, which must be ASCII — `apiArg` in `_dropbox.js` now
writes it with `\uXXXX` escapes (uploads and downloads). Photos now go one at a
time, three tries each; a fill reports `photos` / `photosMissed` per set. **Add
missing photos** on the same sheet (`kits=agreements` with `{doc, photos:
true}`, `addMissingPhotos`) gives every tray without a photo whose name is one
of its set's agreement trays (exact, else `sameTray` — so a tray that was there
before gets one too) its photo, 8 uploads a request with `more`, the list
re-read before writing; a photo already on a tray is never replaced.
A tray typed in under another name (Aimee's RHH Mariner lists) is matched by
its codes too — `byCodes`: half the smaller tray's codes in common, the maker's
`2SEA-` / `SEA-` prefix ignored (`codeKey`).
**Shoreline as the trays are now** (Brent, same day: "you still have trials
separate from instruments, but everything has been merged into one instrument
tray with a DNO tray as back up"; the photos did not match). `KIT_CORRECTIONS`
`shoreline-trays-2026-11-21` runs `runShorelineFix` (`api/_kitShorelineFix.js`,
pure `plannedShoreline`): **Calvary** from Gerardo's CSSD sheets of 29 Oct
(`api/_kitSeedShorelineClv.js`: Shoreline Inst 1 / Inst 2 / Extras 1, codes as
the sheet prints them, totals checked) — set 1 Inst 1, Plate & Screw 1, Extras
1; set 2 Inst 2, Plate & Screw 2; a filled plate tray keeps its lines under the
new name, with the plate-caddy photo; **RHH** from Mat's agreement of 20 Nov —
Shoreline Instruments (trials inside, one variable drill guide, as Kirsty and
Mat settled), Instruments Extras DNO, Plate & Screw. Trays named trials or
insertion come off (kept in `kits:list:deleted:{kit}`); anything else stays,
sterile implants last. Calvary's old photos were close-ups of the retired
trays. **The RHH photos serve Calvary too** (Brent, same day, shown them:
"This is accurate for the Shoreline kits"): `shoreline-photos-clv-2026-11-21`
runs `runShorelinePhotos` after the tray fix — `rhhPhotoFor` by kind of tray
(Inst → instruments, Extras/DNO → extras, Plate → plate and screw, Sterile →
interbodies), filed under each Calvary set, replacing what was there. "Shoreline No Profile" (on Calvary's tray list)
is not in any document we hold.
**Calvary's Dakota as it is on the shelf** (Brent, 21 Nov 2026: "The Dakota
tray photos you have are from the loan kits"; chose to rebuild from the
stocktake). The set had come from the 2023 agreement — E4 catalogue photos,
an old tray split. `dakota-clv-shelf-2026-11-21` runs `runDakotaClv`
(`api/_kitSeedDakotaClv.js`, pure `plannedDakotaClv`): Calvary CSSD's own
**Dakota Inst** (every instrument, the drills and all nine trials, with
Calvary's own tray photo, May 2025), the implants as E4's September 2026
stocktake of the Calvary consignment counts them (Screws, Cages 14x12 and
16x14, Cages 18x15), **Bed Arm 1 and 2**, and the cervical retractors
(**TM ACDF** from the stocktake, **Ibbett 2** from CSSD TT31967). Quantities
are what a tray should hold, not the day's count. Old trays go to
`kits:list:deleted:{kit}`; photos (cut from the stocktake sheets, in
`_kitSeedDakotaClvPhotos.js`) filed one at a time under
`/Tray Lists/Tray Photos/Dakota Calvary/` — not `Dakota/`, which the RHH set
shares. The stocktake also showed the E4-1169 cage impactor missing (count 0),
left off.
**Calvary's CYLOX: two sets, one tray each** (Brent, 2 Dec 2026: "CYLOX
instruments and Trials 1 and CYLOX instruments and trials 2 … both with one tray
each and the tray list and photo of the tray"). The agreement fill had split set
1 into five trays (set 2's landed there too). `cylox-clv-shelf-2026-12-02` runs
`runCyloxClv` (`api/_kitSeedCyloxClv.js`, pure `plannedCyloxSets` /
`plannedCyloxList`): sets named CYLOX 1 and CYLOX 2 (a missing one added, a
spare empty one taken off), each with one tray, "CYLOX Instruments and Trials
n", from Calvary CSSD's check sheets of 15 Oct 2026 (caddy in, tray tag out;
set 2 has the self-retaining shaft 22-40-0305 in place of a second CZ0007),
and CSSD's tray photo (`_kitSeedCyloxClvPhoto.js`) filed under
`/Tray Lists/Tray Photos/CYLOX Calvary/`. Old trays go to
`kits:list:deleted:{kit}`; trays moved on their own are cleared.
`api/kitSeedCylox.test.js`.
**Calvary's Diplomat as three kits and spare trays** (Brent, 2 Dec 2026: "The
number 38 is useless. We need to know the number of diplomat kits"). The
agreement had filled the three Calvary sets in its own order.
`diplomat-clv-kits-2026-12-02` runs `runDiplomatKits` (`api/_kitSeedDiplomatKits.js`,
pure `plannedDiplomatKits` / `slotOf`): **Ibbett kit** (Ibbett Custom, Torque &
Reduction, Rods & Tulips, Pedicle Screws, Power, Probe Navigated,
Compressor/Distractor (DNO)), **Thani kit 1** (Thani Custom, T&R, R&T, PS, Power,
Probe), **Thani kit 2** (the same without Power — `kitNote` "use the Linvatec
drill from Calvary's ortho department" — with the second Compressor/Distractor
(DNO)), and **Spare trays** (`spares: true`, a fourth set `diplomat-clv-spares`):
Insertion 1 and 2 (Gupta), Dubey Custom (was "Dubey Instruments") and Dubey
Custom Implants (added empty), Pedicle Screws DNO 1 and 2, and the rest. The
third Insertion (dismantled) and third Compressor/Distractor are taken off and
kept in `kits:list:deleted:{kit}`; a tray away on its own keeps its place.
Bookings still count Diplomat from `inventory.js`. A set's `kitLabel` names its
card ("Calvary · Ibbett kit"), `kitNote` shows under it, and both and `spares`
survive Set details edits (`saveKitDef`). **The shelf heading counts kits**
(`shelfWords` in `SystemDetail.jsx`, `data-shelf-heading`): "On the shelf at
Calvary · 3 kits · 18 spare trays", trays moved in counted apart — for every
system. `api/kitSeedDiplomatKits.test.js`, `SystemDetail.test.jsx`.
**Diplomat MIS is a long-term TM loan set at RHH** (Brent, 13 Dec 2026:
"lives at RHH as a long term TM loan set. It lives in the cooling room upstairs
in CSSD"). `diplomat-mis-rhh-2026-12-13` runs `runDiplomatMis`
(`api/_kitSeedDiplomatMis.js`): the Diplomat MIS Instruments and Tulips trays
(from Calvary's Diplomat agreement, sitting among Calvary's trays) move with
their lines and photos into set `diplomat-mis-rhh` — kind `floating`, home
RHH, `longTerm`, `kitNote` the cooling room. A long-term set is drawn under
its own **Long-term TM loan** group at its home ("Lives here — stays after a
case"), is never in Loan sets out (`isOnLoan` — it is at home) and is never
asked to go back after a case; taken elsewhere for a case, it comes back to
RHH. `longTerm` survives Set details edits. `api/kitSeedDiplomatMis.test.js`.
**The Outrigger sits after the Calvary Mariner set** (Brent, same day: "should
be underneath the Calvary instrument kit; not listed first") — `groupSystems`
ranks an `INSIDE` set half a place later.

**Kit room system names without the operation** (Brent, 22 Nov 2026: "make
Catenary ALIF name just catenary, and drop PLIF from the Global BMD name").
The kit room says **Catenary** and **Global BMD** (`system-names-2026-11-22`
→ `renameSystem`); bookings, the inventory and the booking buttons keep
"Catenary ALIF" and "Global BMD PLIF". `kitSystemName` / `KIT_SYSTEM_NAMES` in
`src/kit/systems.js` map between them, used by Resources' Tray list link and by
the agreement filler (`sameSystem`, new sets), so neither loses the renamed
sets; `inventoryFor` already knows both short names as `aka`. Same day, tile
pictures: Newclip (the two screws, black background removed), TM Locking
Distractor (grey background removed, a soft outline so its white parts read
on the white tile), TM Corpectomy (a Signus bone curette from page 10 of their Lumbar Preparation
brochure in Dropbox, `/Archives/Distributors/Signus/POSEIDON/` — the
tray-photo cut-out first used was too soft), TM Screw Removal (Brent's picture of
the driver bits, blue background removed). **The TM Corpectomy tray's own photo is in colour** (Brent, same day:
"the tray in the kit room is black and white … I love the colour photo"):
the signed agreement PDF is a grey scan; the Word copy has the colour photo.
`corpectomy-colour-2026-11-22` overwrites the tray's photo where it is in
Dropbox (`_kitSeedCorpectomyPhoto.js`), and the generated
`_kitAgreementPhotos_clv-corpectomy.js` carries the colour one too, **The TM Screw Removal tray likewise** (Brent, 23 Nov 2026: "black and white and old"): `screw-removal-colour-2026-11-23` files the wire-basket photo from our master tray list (`/Tray Lists/Technomed Master Set List/TM Screw Removal Tray.docx` — the tray as Calvary CSSD's 13 Nov sheet shows it) over the old one (`_kitSeedScrewRemovalPhoto.js`, `colourTrayPhoto` in `_kits.js`, shared with the Corpectomy one), and Mariner and Dakota cleaned of a
background remnant and a yellow fleck.

**A distributor's loan set in the kit room** (Brent, 21 Nov 2026: "put that
Loan kit into the Kit room under Reform as a loan set so it can be turned
around"). Kind `loan` (beside consignment / floating / technomed): never a
hospital's own set (`isOwn`), under "On loan here" with an "E4 LOAN" chip,
"E4 Surgical loan set at Calvary — goes back to E4 Surgical", no consignment
agreement (`needsAgreement`), never chosen by Add a tray, always a line on the
tile (`awayLines`: "E4 loan set at Calvary · for pt …, then pt …"). The case
it is for sits on the def as `heldFor` (`{surname, surgeon, caseDate, then}`,
kept through Set details edits; `caseFor` reads `then`). First one: E4's
Reform loan set at Calvary (`api/_kitSeedReformLoan.js`, correction
`reform-e4-loan-clv-2026-11-21`) — eight trays from E4's loan set CSSD
checklist with their photos (`_kitSeedReformLoanPhotos.js`, filed under
`/Tray Lists/Tray Photos/Reform E4 loan set/`), totals as the sheets give;
`heldFor` read from the calendar when it runs (`reformCaseFrom`: the next two
live Calvary bookings naming Reform), never written in the code. Bookings and
supplies are unaffected — they come from `inventory.js`. When the set goes
back, an admin takes it off the kit room.

### Find a tray, and say a move (Brent, 21 Nov 2026)

"Within each kit … a search function so you can find a kit quickly to do a
transfer. Also … a speech function … 'I want to move the Diplomat torque and
reduction tray from RHH to Calvary.'" Inside a system, **Find a tray**
(`data-find-tray`): every word must be in the tray's name, its set or where it
is ("torque rhh"), loosely (`matchesSearch` in `src/kit/moveRequest.js` —
prefixes, one letter out); a search looks at every place and hides sets with
nothing matching. **Say a move** (`kit/SayMove.jsx`, on the kit room and the
mic beside the search): tap, speak, tap — the recording goes to
`kits=hear` on `api/guides.js` (`transcribe`, primed with every system and tray
name, `kitVocabulary`) — or type it. `readMoveRequest` (pure, no model) takes
the places from "from … to …" (Calvary / RHH / Royal Hobart / office) and
scores every tray (and "the whole … kit") against the rest; what is already at
the destination drops out; up to five choices, best first, a To row to change
the place. **Move it** opens the ordinary move sheet with that tray and
destination chosen — the email step still decides, nothing moves from here.

### Call a courier after a move (Brent, 20 Nov 2026)

"Build in a call courier button when you confirm the kit move … Jet courier
… the three Smartways contractors … move the kit, send the email, and then
have the option to call the courier." The move sheet's last step, after
`confirm`: "✓ Moved to Calvary · email sent", the move in a few words to read
out (`bookingWords`) and a **Call …** button per courier (`tel:` link,
`dialable`) — tapping logs "Courier called: Jet Couriers" on the movement
history (`kits=courier-called`, `logCourierCall`); **No courier needed** /
**Done** closes. The list is `kits:couriers` (`getCouriers` / `saveCouriers`,
returned with `kits=list`), seeded from `DEFAULT_COURIERS` in
`src/kit/couriers.js`: Jet Couriers 03 6228 1900 and the Smartways office
02 9808 2750, both from the office's freight document (April 2026), and the
Smartways contractors Chetan, Clayton and Stefan (numbers from Brent, same
day; `withKnownNumbers` fills them into a list saved before, never over a
typed number). Edited on Kit room → **Courier numbers**
(`kit/CourierNumbers.jsx`, admins and the clinical team, `kits=couriers`);
`cleanCouriers` refuses a bad number and any "password" — every phone sees it.
**Brett, Julie and Toby on every Calvary ↔ RHH move** (Brent, 23 Nov 2026:
"For all trays that move between calvary and rhh, please include Brett, Julie
Robinson and Tobias Long in the email trails"). Contact `hospital_transfers`
in `_bookingNotices.js` (added to saved settings by
`hospital-transfers-2026-11-23`, edited in Admin → Supplier notices — its
addresses sit in To because a contact needs one); `betweenHospitalsCc` in
`_kits.js` copies them on a kit / tray move (`draftKitEmail`) and a "Move
something else" (`draftOtherEmail`) whenever one end is Calvary and the other
RHH — never to or from the office.
**Move something else** (Brent, 23 Nov 2026: "an entry portal page a bit
like the add booking page for kit transfers that aren't part of our day to day
kit … transfer the Brainlab trays on behalf of the hospital … still be able to
email the respective loans departments and book couriers"). A dashed button
under the Kit room's search row (`data-move-other`) opens
`kit/OtherMoveSheet.jsx`: what is moving (typed), whose (RHH / Calvary /
Brainlab chips or typed), from and to (office / Calvary / RHH), trays one a
line, when, the case (as a kit move) and a note → `kits=move-other`
(`prepareOtherMove`, pending `other-…` an hour) → the email shown and editable
→ `kits=confirm-other` (`confirmOtherMove`) → the courier step.
`draftOtherEmail` (pure) tells the loans contact of **every hospital at either
end** — into the office too, since it is usually their property — label
"Transfer". Sent **whatever the kit-move email switch says** (that waits on
our own stock-take, as repairs do). Nothing's location is kept: one
`kind: 'other'` history line; a courier call is logged by `itemName`. The
courier step, case picker and email preview are shared with MoveSheet in
`kit/moveParts.jsx`. `api/kitOtherMove.test.js`, `OtherMoveSheet.test.jsx`.
**Clear on the card** (same day): the timesheet Clear is also on each
waiting card ("Clear — already dealt with"), not only inside it.
**Reset all trays to home** (Brent, same day: "reset all trays to their
original locations in one tap"): a Kit room button for admins and the
clinical team, asked once (`kits=reset-all`, `resetAllLocations`): every set
away and every tray moved on its own goes back to its set's home, no email,
stock-take ticks kept, one history line (`kitReset.test.js`).

### TechnoMed guides (Brent, 20 Nov 2026)

Theatre guides has a **TechnoMed** section (`GROUP_ORDER` in
`TheatreGuides.jsx`, after Spine) for guides to our own kits; it shows only
when a guide is in it. The **Mariner Outrigger** guide
(`theatre-guides/mariner-outrigger/index.html`, slug `mariner-outrigger`,
maker SeaSpine) was first filed there, then moved (Brent, same day: "needs to
be with the other SeaSpine trays … not by itself") to `distributor: 'device'`,
`group: 'Spine'`, beside the Mariner guide. The **Fathom retractor** guide (Brent, 21 Nov 2026), from his own artifact
`claude.ai/artifact/X8pNFHHPHbnRB4HbH67Rso`, is `theatre-guides/fathom/`,
slug `fathom`, also under Device/SeaSpine. The **CITADEL anterior lumbar plate** guide (Brent,
30 Nov 2026: "used for Anterior Lumbar plating particularly in the setting of
Corpectomy … in conjunction with the X-Core System") is
`theatre-guides/citadel/`, slug `citadel`, `distributor: 'globus'` beside
XCore, built from Globus's technique guide (GMTGD160U 07.13 Rev A; pictures
cut from it and embedded, no outside requests) — Overview, Plates, Screws,
Technique, Sets with part numbers. **X-Core 2 and Citadel are booking
systems** (`inventory.js`, `distributor: 'globus'`, `consigned: {}`,
`mainlandOnly` — always Distributor Loan, so Globus gets the loan request;
`systems.js` reads "XCore 2" / "X-Core" but never "XCore Mini"; both offered
for a corpectomy, and "corpectomy" written out now reads as one;
`_distributors.js` routes their usage lines to Globus; Resources rebate codes
by range). `clinicalPlan/xcoreCitadel.test.js`. **No general Nuvasive or Globus button** (Brent, 8 Dec 2026: "General Nuvasive tab should be removed. The systems we use are Reline (Pedicle Screws) X-Core and X-Core Mini and Fortify"): the two inventory rows are `retired` — off `SYSTEM_BUTTONS` and the Resources tab, still read on an old "Nuvasive loan" booking as a Globus loan; **X-Core Mini** (cervical) and **Fortify** are systems of their own (loan only, offered for a corpectomy, read from a kit line — Mini never as X-Core 2), Resources files ACP / Fortify under Fortify and each X-Core under its own card (`SYSTEM_ALIASES` may be a pair of words), and Fortify and REline usage routes to Globus. `clinicalPlan/nuvasiveSystems.test.js`. A TechnoMed guide is a folder
there plus a `GUIDES` row with `group: 'TechnoMed'` and no `distributor`.

### Surgeon preference cards (Task 18)

Editable data, not a page. `api/_preferences.js` keeps them in Redis
(`prefs:current`, a full snapshot per version at `prefs:v:{n}`, `prefs:history`),
seeded once from `src/preferences/seed.js` — generated from Aimee's 28 Oct card by
`scripts/extract-preferences.py`, and `seed.test.js` asserts no phrase was lost.
Served from `api/guides.js?prefs=` (no new function). The clinical team and
admins edit; a save against an older version is refused (409); restoring is a new
version. Bold is `**text**`, never HTML. `GuideView` renders
`pages/PreferenceCards.jsx` for the `surgeon-preferences` slug, so the booking's
Preferences button and Theatre Guides both open it. The static HTML file remains
only as the seed's source. **Cards added from a conversation** (`CARD_ADDITIONS` in
`api/_preferences.js`, Brent 7 Nov 2026: the Synthes Pelvic Recon 3.5 mm card
"under the other orthopaedics cards"): applied on the first read after
shipping, into the group whose name matches (made if none), as a normal new
version; the id is kept in `data.added` so it happens once.
`PREF_ADDITIONS=off` only for the editing tests. Aimee's system guides still carry their own copy of each
surgeon's preferences ("Synced with the Surgeon Preferences app") — those are not
editable here and will drift until she drops them.

### Talking to Claude

Every call goes through `askClaude` / `streamClaude` in `api/_anthropic.js`. Nothing calls the SDK or `api.anthropic.com` directly — the point is that one failure is handled one way wherever it happens.

- **The API's own words never reach a screen.** `AiUnavailable` carries the caller's sentence as `message` and the real cause as `detail`. The caller supplies the sentence, because only it knows what the person was trying to do: "Voice booking is unavailable right now — please fill in the form below."
- **Timeout is 20s, retries are cut to 1.** The SDK defaults — ten minutes, two retries — are sane for a server job and wrong inside a Vercel function that is killed at its `maxDuration`: a call still waiting when that happens is a 504, which is the one failure the app cannot turn into a sentence. A streamed scan gets 55s instead, because a vision pass over six pages legitimately takes most of a minute.
- **Billing and auth failures email `ALERT_EMAIL`, once per feature per day.** Nobody knew the account had run out of credit until a rep hit it in a corridor at RHH. `busy` and `timeout` do not alert — they clear on their own, and an alert nobody can act on teaches people to ignore the sender.

### Email sender

`onboarding@resend.dev` is Resend's *test* address and can only ever deliver to
the Resend account's own owner — every other recipient is refused. It is the last
resort in `api/_email.js`, not a working default, so an unset `EMAIL_FROM` shows
up as the feature being broken. Usage mail is sent as the rep who scanned it
(`sender: { name, email }` from the session, with `reply_to` set to them), which
needs technomed.com.au verified as a domain in Resend. `explainSendFailure()`
names the cause for the two failures this app actually hits, because Resend
reports both as a flat 403.

### One letterhead for every email (Brent, 18 Nov 2026)

"Make the notification emails and the usage emails (and all emails) a
consistent template similar to the usage one … labeled clearly (booking,
usage, loan set request)." `api/_emailLayout.js` (pure, `emailLayout.test.js`):
`emailShell({ label, body, banner })` — the inline logo top left, the label in
teal capitals top right (`data-email-label`), a teal rule, the body, the
address — and the pieces a body is built from: `para`, `factsPanel` (the
label/value panel), `bullets`, `button`, `aside`, `signoff` (a person from
the roster via `personSignoff`, or "Sent by the TechnoMed staff portal").
Everything is escaped there. Every email uses it: usage (Usage / Usage
correction), Boost tracking only, booking notices (`badge` = `WORD[kind]`:
New booking / Booking changed / Booking moved / Booking cancelled), loan set
requests (`LOAN_WORD`), hospital loan notices (Loan set notice …), kit moves,
self-funding quote heads-ups, leave (Leave request / approved / declined /
amended), timesheets, meeting minutes, sign-in code, PIN reset, in-situ
check, usage reminder, portal alert. `sendBookingNotice` wraps a notice body
(or, for a draft someone edited, its plain text via `shellFromText`) with
the label and signature; `send()` attaches the logo whenever the html uses
`cid:technomed-logo`. A new email builds its body from these helpers and
passes a label — never its own outer HTML.

### Staff roster is the shared source of truth

`src/staffConfig.js` is a hardcoded `STAFF` array (name, `firstName`, email,
division, role, `isAdmin`, `hasTimesheets`). `firstName` is written down rather
than derived because Brenton is **Brent** and Matthew is **Mat** — no rule gets
from one to the other, and it goes on the bookings calendar where it has to match
what the team already writes by hand. Notably, **`api/auth/pin.js` imports it across the frontend/backend boundary** (`import { STAFF } from '../../src/staffConfig.js'`) — so `src/` is not purely client-side. Adding or renaming staff means editing only this file, but a name change also has to match the Xero employee record (see below).

### Leave application lifecycle

1. `LeaveForm.jsx` — 4-step wizard, POSTs the whole form to `/api/submit`.
2. `api/submit.js` — validates the dates and leave type, writes `leave:{id}` and pushes the id onto the `leave:pending` list, then fires a Resend notification email. The employee's email is persisted on the record so later approval/decline mail can reach them.
3. `AdminPortal.jsx` → `api/admin/action.js` — approve or decline. Re-acting on a non-pending application returns 409, so a double-tap cannot submit to Xero twice.
4. On approve: `updateApplicationStatus` moves the id from `leave:pending` to `leave:approved`/`leave:declined`, then **three side effects run independently, each in its own try/catch** — Xero leave application, Google Calendar event, notification email. Any of them can fail without blocking approval; each result and error is returned in the response body (`xeroError`, `calendarError`, `emailError`) and surfaced in the admin UI banner, so a silent integration failure cannot look like a clean approval.

5. **Amend** (Brent, 11 Nov 2026: Aimee's annual leave to 10.5 hours): admins
   amend pending or approved leave from Admin → Leave (`admin/AmendLeave.jsx`,
   `action: 'amend'` in `api/admin/action.js`) — dates, type and the hours of
   every day (0 = not leave). Always in hours. Pending: the record changes and
   the person is emailed. Approved: also the **same** Xero application is
   changed (`amendXeroLeave`, LeaveApplicationID sent back, LeavePeriods per
   pay period, other overlapping leave stops it) and the calendar entry moved
   (`updateLeaveEvent`: the `calendar.eventId` kept at approval since this
   change, else found by title on its old first day) — each step on its own,
   failures shown. `amendments` keeps who, when and what it was. TOIL follows
   because `leaveOnDays` reads the record's hours. **Part days for everyone**:
   the leave form's "Any part days?" gives anybody on a standard week the
   hours card (7.6 a day, editable), and `api/submit.js` takes hours whenever
   sent.

6. **Cancel leave, keeping the record** (Erin, 1 Dec 2026: "a 'cancel leave'
   button, where I can add in a note, cancel the leave and keep the record").
   Admin → Leave, on pending and approved leave (`data-cancel-leave`): a note
   is required → `action: 'cancel'` in `api/admin/action.js`
   (`cancelledRecord`, pure): the record kept whole as `status: 'cancelled'`
   with `cancelled: {by, at, note, wasStatus, xeroToRemove}`, moved off
   `leave:pending` / `leave:approved` onto `leave:cancelled` (so nothing counts
   it), shown under a **Cancelled** tab; approved leave comes off the calendar
   (`removeLeaveEvent` in `_googleCalendar.js`); the person and approvers are
   emailed (`sendLeaveCancelledEmail`, label Leave cancelled). **Xero is not
   changed** — the payroll 1.0 API cannot cancel a leave application — so leave
   that reached Xero shows "Still in Xero — delete it there" with **Removed in
   Xero ✓** (`action: 'xero-removed'`). `api/leaveCancel.test.js`.
   **The timesheet follows the portal's cancel** (Ben, 7 Dec 2026: a cancelled
   day still showed as annual leave): `leaveForPeriod` skips a Xero application
   matching a cancelled record (by `xero.id`, else same days and type) and notes
   "cancelled in the portal but is still in Xero — delete it there".
   `src/timesheetLeaveCancelled.test.js`.
   **…and the portal takes it out of Xero itself** (Brent, 12 Dec 2026: "I
   don't want to have to update Xero separately to the portal"). Payroll AU
   has `POST /LeaveApplications/{id}/reject` (`rejectXeroLeave` in
   `_xeroClient.js`; the leave stays in Xero as rejected and is not paid).
   Cancel calls it straight away (`takeCancelledOutOfXero` in
   `api/_leaveXeroRemove.js`, `xeroRemoved` on the record); the timesheet read
   (`leaveFor` in `api/timesheet/agent.js`) finds any cancelled leave Xero
   still holds (`cancelledStillInXero`) and rejects it; `overlappingXeroLeave`
   leaves rejected applications out (`isRejectedLeave`). Only if Xero refuses
   (e.g. already paid) does Admin → Leave show **Take it out of Xero**
   (`data-xero-remove-now`) and **Removed in Xero by hand** (`manual`).
   `api/leaveXeroRemove.test.js`.

7. **My leave** (Toni, 26 Nov 2026: "the ME section of portal could hold all
   future leave dates for yourself that have been requested and already
   approved … generated from 'staff leave' calendar"). Me → Pay and time →
   **My leave** (`pages/leave/MyLeave.jsx`, sub `myleave`; the old Leave card
   is now **Apply for leave**). `action=myleave` on `api/calendar/today.js`
   (read-only, the signed-in person only): their pending and approved portal
   requests (two LRANGEs and one MGET) and every Staff Leave calendar entry
   naming them for the next 400 days. `myUpcomingLeave` in
   `src/leave/myLeave.js` (pure, `myLeave.test.js`): a calendar entry counts as
   approved; one the portal wrote on approval (`calendar.eventId`) or covering
   the same days as a portal request is shown once, as the portal's record;
   Away / RDO / Training entries are listed with their label. Nothing is
   written anywhere.
   **Only the days the person works count** (Toni, same day: "it's saying my
   January leave is 8 working days rather than 5 … You MUST have people's
   hours accurately recorded"): `leaveAmount` — a fixed work pattern
   (`workPattern` in `staffConfig.js`, Toni Mon/Wed/Thu 5.5h) through
   `leaveDays` in `leaveHours.js`, a flexible one as weekdays with no hours
   guessed (Erin), no pattern as weekdays at 7.6h; public holidays never
   count (`publicHoliday`); a portal request's own hours per day as written.
   Each row says "N working days · Xh".

Redis keys: `leave:{id}` (JSON blob), `leave:pending` / `leave:approved` / `leave:declined` (id lists), `pin:{email}` (4-digit PIN, plaintext), `session:{token}` (JSON, 1h TTL), `xero_at` / `xero_rt` / `xero_tid` / `xero_exp`.

All Redis access goes through the single exported `redis()` helper in `api/_redis.js`; don't re-implement it per route (it used to be duplicated in `api/auth/pin.js` and `_xeroClient.js`, which is how the token-encoding mismatch went unnoticed).

Leave type ids used throughout are `ANNUAL_LEAVE` | `SICK` | `TOIL`. Each integration maps them to its own display label with its own local `LEAVE_LABELS` map (`_email.js`, `_googleCalendar.js`) — they intentionally differ ("Personal / Sick Leave" vs "Personal Leave"), so keep the three maps in sync when adding a type.

### Auth

One mechanism, in two parts:

- **Staff PIN** — `api/auth/pin.js`, one handler multiplexing on an `action` field (`check` | `verify` | `set` | `reset` | `logout`). PINs are self-service on first login only; `set` returns 409 if a PIN already exists, so changing one requires an admin `reset`. PINs are stored as plaintext in Redis.
- **Sessions** — `api/_auth.js`. A successful `verify`/`set` mints a `crypto.randomUUID()` token stored at `session:{token}` with a 1-hour TTL. The client keeps it in `sessionStorage` and sends it as `Authorization: Bearer <token>`; `requireAdmin(req, res)` guards `api/admin/*` and the debug action of `api/xero/info.js`, writing the 401/403 itself and returning `null` so handlers just `if (!session) return`.

**Sessions are remembered for a minute** (Brent, 11 Nov 2026, speed and the Upstash limit): `getSession` keeps a read in the instance's memory for 60s and pushes the sliding TTL at most hourly — it was GET + EXPIRE on every request. Sign-out (`destroySession`) and a PIN reset (`endAllSessions`) clear it on that instance; elsewhere it lapses within a minute. Off under vitest unless `SESSION_MEMO=on`.

`isAdmin` is re-read from `staffConfig.js` on every request rather than trusted from the stored session, so revoking admin takes effect immediately. There is no shared admin password — the previous `ADMIN_PASSWORD` secret (and its `'Technoadmin2026'` fallback, which was shipped in the client bundle) is gone; do not reintroduce a secret into `src/`.

### Brute-force guard (Brent, 17 Dec 2026)

"Absolute brute force hack resistant … not offensive to use." `api/_guard.js`
on the sign-in paths only (a couple of Redis commands each — nothing on an
ordinary request):
- **A new device needs the emailed code once.** The right PIN on a phone or
  computer with no device token answers `needsCode` / `newDevice`; with the
  code it signs in and returns `device` — a random token the phone keeps in
  `localStorage` (`tm_device:{email}`, PinScreen `deviceToken` / `keepDevice`)
  and sends with every `verify`; only its SHA-256 is in Redis
  (`device:{email}:{hash}`, sliding 90 days, listed in `devices:{email}`). A
  first PIN (`set`) and Face ID (`passkey-login`) also hand one out. An admin
  reset forgets every device (`forgetDevices`).
- **Ten wrong PINs in a day** (`guard:day:{email}`, `STEP_UP_AFTER`) put the PIN
  behind a code: it is not checked until the emailed code is right (`stepUp`),
  so guessing learns nothing. The five-wrong 15-minute lock stays, and a locked
  person is offered **Email me a code to sign in** (`codeOffered`, `sendCode`)
  — a lock never keeps the real person out; Face ID works throughout.
- **One address**: any wrong PIN, code, Face ID, read key (`api/agent.js`), guest
  link that does not exist (`handleRsvp` in `guides.js`), or knock on a locked /
  stepped-up PIN counts against it (`guard:ip:{hash}`); `IP_MAX` 20 in an hour
  blocks that address for an hour (429, `blocked`). Only that address.
- **Brent is emailed** (`sendSecurityAlertEmail`, label Security alert, to
  `ALERT_EMAIL` else brenton@) when an account locks, a day's limit is reached
  or an address is blocked — at most one an hour of each kind.
- The code email says why (`sendSignInCodeEmail(staff, code, purpose)`: setup /
  device / stepup). `CRON_SECRET` is compared in constant time (`isCron`).
- **Security headers** on every response (`vercel.json`): HSTS, nosniff,
  `X-Frame-Options: SAMEORIGIN`, Referrer-Policy, Permissions-Policy (camera and
  microphone for this site only) and a CSP of `frame-ancestors 'self'; base-uri
  'self'; object-src 'none'; form-action 'self'` — no `script-src`, which would
  risk the scanner engine, pdf.js and inline boot script.
- **Tightened the same day** (Brent: "Tighten everything and make it
  indestructible"). **A new device's PIN is never checked without the code**:
  `verify` with no trusted device token emails a code first (`codeGate`
  `device`) and checks the PIN only with a right code, so the answer is the
  same for a right and a wrong PIN and a PIN cannot be tested at all without
  the person's inbox; a wrong PIN after the code is `codeSpent` and the next
  try emails another. **Codes are capped** at `CODES_PER_DAY` (8) per person
  (`guard:codes:{email}`, cleared on a successful sign-in or an admin reset;
  `codeLimit`, 429, Brent alerted 'codes'). **Floods cost no database calls**:
  `tooFast` (`BURST_MAX` 30 a minute per address, in memory) on `auth/pin`,
  the read key and guest links; a blocked address is remembered in memory
  (`blockedHere`); `getSession` refuses any token that is not a UUID before
  Redis (`TOKEN_SHAPE`, loose under vitest unless `SESSION_SHAPE=on`); and
  `requireSession` turns an address away for the minute after `MISS_MAX` (40)
  requests with no valid session. Not in code (Brent's to do): 2-step
  verification on every Google Workspace account, Vercel Firewall rate limits.
- Off under vitest unless `GUARD`, `DEVICE_CHECK`, `GUARD_ALERT` are `on`.
  `api/guard.test.js`, `src/pages/pinNewDevice.test.jsx`.

### Xero integration (the fragile part)

`api/_xeroClient.js` handles OAuth token refresh and leave submission. Notes:

- Tokens are stored as **four separate short Redis keys** rather than one JSON blob — earlier attempts at a single key failed because Upstash's REST API passes values through the URL path. They are stored **raw, not base64**: Xero tokens are already URL-safe, whereas base64 padding and `+` were being mangled by URL decoding (hence the old `.replace(/ /g, '+')` workaround). `storeXeroTokens()` is the only writer — the OAuth callback and the refresh path both go through it, so the read and write encodings cannot drift apart again.
- Leave type IDs are resolved at submit time by name-matching against the org's `/LeaveTypes` (`LEAVE_TYPE_PATTERNS` in `_xeroClient.js`), which is what makes TOIL work. `FALLBACK_LEAVE_TYPE_IDS` holds the known annual/personal UUIDs and is used only if that lookup fails (e.g. missing `payroll.settings` scope). Inspect the live org with `GET /api/xero/info?action=debug` (admin session required), which returns employee names plus leave type names *and* IDs.
- Employee matching is fuzzy — exact full name, substring, then last-name-only fallback. A `staffConfig.js` name that doesn't resemble the Xero record fails at approval time.
- Dates are sent in Xero's legacy `/Date(ms+0000)/` format, and the API base is the *old* `payroll.xro/1.0` (not the newer AU Payroll API), which is why endpoint paths were repeatedly wrong in the commit history.
- OAuth flow: `/api/xero/connect` (redirect to Xero) → `/api/xero/callback` (token exchange, then `res.redirect('/?xero=...')`). Scopes in `connect.js` must match those configured on the Xero app or consent fails silently.

### Invoices and quotes (Brent, 5 Nov 2026)

Admin → Invoices (`src/pages/admin/Invoices.jsx`), served by `api/xero/info.js`
(`po-list`, `po-read`, `sales-lookup`, `invoice-create`, `quote-create`, all
admin-only; no new function).

- **Purchase orders are read from accounts@**, read-only, through the same
  domain-wide Gmail grant as bookings@ (`api/_purchaseOrders.js`; `PO_MAILBOX`,
  `PO_QUERY` default `from:calvarycare.org.au has:attachment newer_than:120d`).
  Nothing labels, moves or marks a message read. Claude reads the attached PDF
  into lines (`PO_VISION_MODEL`); `cleanOrder` types it and never invents.
- **Drafts only, on a person's tap** (`api/_xeroAccounting.js`). Nothing is
  approved, sent or emailed from Xero. A line with no quantity or a blank price
  is refused, not drafted at $0. A known Xero item code is sent as `ItemCode`;
  an unknown code is kept in the description.
- **Only POs with no invoice are offered** (Brent, 5 Nov 2026). `po-list`
  reads Xero's sales invoices once, from 60 days before the oldest PO
  (`salesInvoicesSince`), finds the PO number in each Reference
  (`invoicedByPo`) and `splitOrders` returns `outstanding` (the only ones with
  Read PO), `invoiced` and `noNumber` (folded away), the same PO sent twice
  counted once. If Xero cannot be asked, nothing is outstanding — it is all
  `unchecked`. Calvary's numbers are mostly **LVH0012240**-style (two letters,
  H or P, seven digits); the reader once knew only LVP/ACP and missed them.
- **PAUSED 6 Nov 2026** (Brent: "until I've chatted to Toni"): `autoInvoice`
  returns `{paused: true}` and drafts nothing unless `PO_AUTO=on` is set in
  Vercel. Reading POs and drafting by hand are unaffected.
- **POs are invoiced by themselves** (Brent, 5 Nov 2026: "the whole point is
  to automate them from email"). `autoInvoice` in `api/_poAuto.js` runs in both
  daily cron jobs and whenever Admin → Invoices opens (`po-auto`): each
  outstanding PO is read with Xero's item list in the prompt (`xeroCode` per
  line) and `planInvoice` drafts it the way every Calvary invoice in Xero
  already looks — contact by PO prefix (`SITES`: LV → Lenah Valley, SJ → St
  Johns), reference = PO number, each line a Xero item **at the Xero price**,
  `F/H Local` freight added (`PO_FREIGHT_CODE`), due in 30 days
  (`PO_DUE_DAYS`). Still **DRAFT** — approving and sending stay in Xero.
  Anything else is **held** with the reason (unmatched line, PO price ≠ Xero
  price, total does not add up, PO number in the PDF ≠ the email's, unknown
  site) and stays on the screen with Try again / Read PO. Results are in Redis
  `po:auto:{po}`; held POs are not re-read each run, failures up to 3 times. A
  90s lock (`po:auto:lock`) stops two passes drafting the same PO.
- **A PO is invoiced once**: before creating, Xero is asked for an ACCREC
  invoice (not voided/deleted) whose Reference contains the PO number; if one
  exists nothing is created (409).
- **Permission is a separate connection**: "Allow invoices" is
  `/api/xero/connect?invoices=1`, adding `XERO_INVOICE_SCOPES` to payroll's.
  A plain "Reconnect Xero" asks for payroll only and drops invoicing, so after
  one, tap Allow invoices again. The scopes must also be enabled on the Xero app.
- **Check accounts@** (`accounts-audit`, `api/_remittances.js`) — read-only:
  Calvary's remittances and other mail in accounts@ over 180 days, the Gmail
  labels each sits under (Toni's filing), and invoice numbers named. Calvary
  pays in batches (one deposit, several invoices), so remittances are what a
  payment would be split by. **Filing by the portal is not built**: the Gmail
  grant is read-only (`gmail.readonly`); labelling needs `gmail.modify` added in
  Google Admin, and the format comes from this report first.
- **Quote templates** (`quote-templates`, `quoteTemplates`) — read-only: every
  quote in Xero for the contact "DRAFT QUOTE TEMPLATE" (`QUOTE_TEMPLATE_CONTACT`),
  with its lines. Brent's self-funding procedure (Dropbox, Admin/Policies and
  Procedures, May 2024) builds each quote from these; they are meant to become
  the rules for drafting Shelley's (CNS) uninsured quotes automatically.
- **Quote requests** (`quote-requests`, `api/_quoteRequests.js`) — read-only:
  CNS self-funding quote requests (quote wording in the **subject** — a booking
  email that only mentions self-funding is not one) found in **bookings@ and brenton@**
  (`QUOTE_MAILBOXES`; Brent, 5 Nov 2026: CNS sends to bookings and cc's him,
  sometimes only him), searched narrowly (CNS domains + quote wording), the same
  email in both counted once by Message-ID. Reading brenton@ uses the same
  domain-wide `gmail.readonly` grant as bookings@.
- **Self-funding quotes draft and follow up by themselves** (`api/_quoteAuto.js`,
  Brent 5 Nov 2026: "use the templates to inform; 20% is blanket for all
  distributors; email the distributor with the quote once we send it; save it
  the same way"). Each CNS request is matched by Claude to one Xero quote
  template; `checkPlan` keeps **only that template's lines and prices**
  (quantities may change for levels, nothing invented), 20% on distributor
  lines unless the template says otherwise; a DRAFT quote for Centre for
  Neurosurgery with the Surgeon/Patient/Date/Procedure/Kit summary. Once the
  quote is SENT in Xero: PDF filed in the surgeon's self-funding folder
  (`quoteFolder`, the team's existing paths; `{Patient} Self Funding Quote
  QU0492.pdf`) and each distributor on it (`distributorsOnQuote`) emailed a
  heads-up with the PDF, from Brent, bookings@ copied — surname only in the
  body. Surgeon / Patient / Procedure for the filing and the heads-up are read
  from the **sent quote's Summary** (`fromSummary`), not the request email —
  the Lewis heads-up said "Surgeon: TBC" because Shelley's email never named
  one. A patient already on a CNS quote in Xero (`alreadyQuoted`, by surname)
  is not drafted again. Runs in both crons and when Invoices opens; records `quote:req:{id}`,
  each step once; held requests have Try again.
- **The booking fills in what the request leaves out** (Brent, 3 Dec 2026:
  a CNS request was held for "the operating surgeon, the planned
  procedure, the levels … the implant system" — "The portal has the booking in
  … so it knows the information it is asking for"). After the first reading,
  `findUpcomingBooking` in `_googleCalendar.js` (Google search by the patient's
  surname, today to 150 days ahead, cancelled left out, one booking day only —
  two days and nothing is guessed) and, when the reading held or lacks surgeon
  or procedure, the request is read again with the booking (`bookingNote`);
  the quote Summary's Date comes from the booking. A request already held needs
  **Try again**. `api/quoteFromBooking.test.js` The booking is looked up under every
  word of the patient's name, surname first either way round ("Surname, First"), then
  the subject's (`surnameCandidates`); **Try again** waits for a pass already
  running and reads that request first (`quote-auto` with `first`). Google's search can miss a booking
  made minutes before, so the reader also gives `surgeryDate` and that day is read
  whole (`findUpcomingBooking({ day })`); a held request shows when it was checked
  and whether a booking was found (`data-quote-checked`). **Try again** (`quote-retry`) now reads that
  request there and then, alone (no follow-ups), says "Reading it again — up to a
  minute…" and shows a failure under the request.
  **A template code a character off the list is still priced** (Brent, same day:
  rods and cages flagged "not on the price list"): Xero's templates write
  `AB00955-xxxxx` and `BMD2409xxxx` where the list has `AB0955-…` and `BMDH2409…`;
  `listPrice` matches the part before the x's within one character (`oneOff`) and
  returns `near`, flagged "correct the template's code in Xero". **Replies about
  our own quotes are not requests** (`aboutOurQuote`: a subject naming QU-#### or
  "from TechnoMed"), and the list shows only what is waiting — a sent quote or one
  already in Xero is folded under **Dealt with** (`data-quote-done`).
- **A sent quote flags its booking** (Toni via Brent, 8 Dec 2026: "if the
  quote has been done and sent via portal … Apply a SELF FUNDING button/flag on
  the portal booking, and needs to alert staff at time of case … the quote could
  also be hyperlinked"). On each `autoQuotes` pass, every request whose quote is
  SENT looks for its booking (`bookingFor`, today onwards, one booking day only;
  `findUpcomingBooking` now returns `eventId`) and `markSelfFunding` in
  `_googleCalendar.js` adds one description line, **"Self funding: QU-0492"**
  (`descriptionWithSelfFunding`, once, version-checked; the title is left
  alone) — `booking` on the record; tried up to `MARK_TRIES` (40) passes, since
  a quote is often sent before the case is booked. `readBooking` reads it
  (`selfFundingQuote` in `parse.js`, in `planSignature`): the card's chip reads
  "Self funding · QU-0492" (`data-self-funding`), Edit booking shows **Self
  funding — quote QU-0492 sent** with **Open the quote**
  (`cases/SelfFundingQuote.jsx`, `data-open-quote` → `action=quote-file` on
  `api/calendar/today.js`: the number looked up in `quote:file:{n}`, written
  when the portal filed the PDF — the path never comes from the request — and
  opened with `temporaryLink(…, { portalFiled: true })`, any staff), and the 6pm
  usage reminder says "— self funding (quote QU-0492)" (`caseLine`).
  **The day before, the team leader is emailed** (Brent, 9 Dec 2026: "Email
to the team leader before the case important"): `selfFundingAlerts` in
`api/_selfFundingAlert.js`, from the morning cron — tomorrow's live bookings
marked self funding, to the leader on shift today (`leaderEmailOn`), once per
booking (`selffunding:alerted:{id}`, let go if the send fails), label "Self
funding", the patient's surname in the body only (Brent, same day — never the
label or subject), the filed quote PDF attached
(`sendSelfFundingAlert`). **The quote goes with the usage** (same day): the
usage scan reads the booking's quote number (`bookingFacts` →
`caseRecord.selfFundingQuote`) and `action=email` attaches the PDF the portal
filed (`quoteFilePath`, `extraAttachments` on `sendUsageEmail`) to every
distributor's usage email but DTBV's; never fatal. **The usage says SELF FUNDING** (Brent, 13 Dec 2026: "so that the distributor
is reminded"): with a quote on the booking, the subject starts "SELF FUNDING –",
the body has a bold line asking them to bill as quoted, and the panel's first row
is "Self funding: Yes — quote QU-… attached" (`selfFunding` on `sendUsageEmail` /
`usageEmailContent`; "attached" only when the PDF could be read).
**The quote is found even when its filed copy is not** (Brent, 16 Dec 2026: Freshney's usage went with QU-0508 named but not attached — the quote was sent on 4 Dec, before the portal noted where it files each PDF): `quotePdfForUsage` in `_quoteAuto.js` tries the filed copy, then fetches the quote from Xero by its number (sent quotes only). `api/quotePdfForUsage.test.js`. **…and it is filed with the usage** (same day: "The quote is not in Dropbox. Find it in Xero and put it in Dropbox"): each quote pass (`fileQuotesWithUsages`, step 2c of `autoQuotes`, three a pass, once per usage under `quote:usagefiled:{usageId}`) puts the quote of every recent usage whose booking named one into that usage's own case folder as "{Surname} Self Funding Quote QU0508.pdf" (`keep`), from the filed copy else Xero, and makes it the copy the portal opens for that number.
**A line's level wording follows the case** (Brent, 16 Dec 2026: Freshney's single-level PLIF went out on a three-level template's wording, quantities right): `checkPlan` rewrites "3 level" / "three levels" in a template line to the case's count (`levelCount` from the reading's levels or procedure — "Single level", "L4/5", "T9-T11"; `withLevels`); no count read, the wording is left. A quote already sent is corrected with **Amend and resend**.
**Save Xero's copy to Dropbox, and Amend from the quote as it is** (Brent, 16 Dec 2026: QU-0508 amended by hand in Xero — the only fixation-with-PLIF template is three levels, and Amend kept going back to it). Each sent quote under Dealt with has **Save Xero's copy to Dropbox** (`data-quote-refile` → `quote-refile` → `refileQuote`): Xero's PDF written over every copy the portal filed (the record's `filedPath` and the copy its number opens, e.g. the usage's case folder), or filed as new if there is none; Xero unchanged, nobody emailed. **Amend and resend** now opens on "As it is in Xero now (QU-…)" (`currentAsTemplate`, `planQuote({ amend })`): that quote's own lines, prices, discounts and wording (`tpl.current` in `checkPlan` skips the price list, the 20% rule and `withLevels`); the templates are still in the picker. `api/quoteRefile.test.js`.
**Boost is never discounted** (same day): `isBoostLine` in `_quoteAuto.js` —
`checkPlan` gives a Boost line 0% whatever the template carries, and Device's
Boost heads-up says no discount applies. `api/selfFundingUsageEmail.test.js`. **Calvary Supply is told** (Brent, 16 Dec 2026: "only for self funding patients … so they have a heads up that we have provided that quote"): after the distributors' emails, a self-funding usage at Calvary sends one email of its own to the `calvary_supply` contact (Admin → Supplier notices, added by `calvary-supply-2026-12-16`) — every distributed item's sheet, the scanned form, the quote — worded "For your information … No action is needed" (`forInformation` on `sendUsageEmail`), once per case (`calvarySupplyDue` in `api/_calvarySupply.js`, key `calvary_supply`, `notice: true`); a test goes to the rep. `api/calvarySupply.test.js`. Any staff member may open
the quote (Brent, same day). `api/selfFundingFlag.test.js`.
- **Prepare a quote by hand, and reply to the requester** (Brent, 8 Dec
  2026: Kathy's request asked for 4 Diplomat screws for a T9–T11 fixation —
  "the quote should be a 2 level Pedicle screw fixation so 6 screws … make it
  in the portal so I can generate the quote and also send an editable reply to
  her when the quote is sent"). On each waiting request in Admin → Invoices →
  Quote requests, **Prepare the quote** (`admin/PrepareQuote.jsx`,
  `data-quote-prepare`; **Redo QU-…** on a draft) → `quote-plan` on
  `api/xero/info.js` (`planQuote` in `_quoteAuto.js`: the reader, now also told
  screws follow the levels — two per vertebra — and returning `requesterName`
  and `differences`; an optional instruction "Read it again with this"
  overrides the request): the template's lines at list prices with − / +,
  patient / surgeon / procedure / levels, and a reply drafted by `replyDraft`.
  **Draft the quote in Xero** → `quote-draft` (`draftQuoteFromPlan`, under the
  quote lock): `checkPlan` again — only that template's lines — a new DRAFT,
  or the request's own draft **updated in place** while still a draft
  (`updateDraftQuote` in `_xeroAccounting.js`), never a second quote; a quote
  already in Xero for that patient is asked about first. The reply is kept on
  the record (`reply: {text, status}`, `quote-reply-save`) and goes with
  **Send the reply** (`quote-reply`, `sendQuoteReply`) only once the quote is
  SENT in Xero (409 `not-sent` before): to the request's own From
  (`addressOf`, never from the screen), `Re:` its subject, in its thread
  (`In-Reply-To` / `References` — `headers` on `send()` and
  `sendBookingNotice`; `messageId` now on each request), from Brent with
  bookings@ copied, the quote PDF attached, once (`quote:reply:{id}`). A
  request with a reply still to send stays in the waiting list.
  **One reading, and a template picker** (Brent, same day: Redo said "Load
  failed" — two Claude reads ran past the function's time — and the first
  draft was a single-level template for a two-level case): `planQuote` looks
  for the booking first (the record's patient or the subject, 8s each,
  `within`) and asks the reader once; the screen has a **Template** select
  (`data-quote-template`, every template priced by `pricedTemplates`), says
  "took too long — tap Try again" for Safari's "Load failed" (`plain`) and
  offers **Try again** (`data-quote-plan-retry`).
  `api/quotePrepare.test.js`, `admin/prepareQuote.test.jsx`.
  **The surgery day is on the quote** (Brent, same day: "Why is the date for
  the quote next year when the patient is having surgery next week" - the case
  was not booked yet, so the Summary said Date: TBC and the only date was the
  30-day expiry). `surgeryDay` in `_quoteAuto.js`: the booking's day, else the
  day the request names (today to a year ahead); the reader is given TODAY so a
  day with no year is the coming one; the screen has a **Surgery date** box.
  "Please", "thanks" and the like are never looked up as a surname.
  **Redo works, and the booking must be this case** (Brent, same day: Redo
  said "Please provide a valid Status Code" and "Booking found: 2027-03-24"
  for a case next Tuesday, surgeon "Imogen"). `updateDraftQuote` sends no
  `Status` (Xero refuses an update to a DRAFT that restates it);
  `findUpcomingBooking` matches the name as a whole word of the title (it
  had matched "adam" inside another name); `bookingFits` - a booking must
  be a case (surgeon or operation) and on the day the request names; the
  surgeon is kept only if the portal knows them (`knownSurgeonOrBlank`, "Imogen"
  is Ibbett - an alias in `parse.js`, Brent: "Imogen is the surgeon. Imogen
  Ibbett"; Kathy is CNS's booking officer), else the booking's. A
  template code a character off the list (the rods' AB00955-xxxxx) is
  priced quietly - no Check line (Brent: "just ignore that"). Quotes drafted before that still carry the old note on their record; `shownFlags` (`admin/quoteFlags.js`) never shows it (Brent, 8 Dec 2026: "It looks like an error"), and a drafted request now reads "check it, then send it to the requester below".
  **Sent from the portal, filed in the case folder** (Brent, same day: "I
  rather the idea of the portal sending the email to Kathy as long as a copy
  goes to bookings@ … The quote should go to a folder the same as a case
  usage folder … everything for that patient lives in one place"; "CNS
  bookings will only be done at Calvary"). On a drafted quote the reply box's
  button is **Send the quote to {name}** (`data-quote-send`, the name from the
  reply's greeting) → `quote-send` → `sendQuoteToRequester`: `markQuoteSent`
  (Xero status SENT, Xero emails nobody), `sendQuoteReply` (bookings@ copied
  by `sendBookingNotice`), then at once `followUp` and `markBooking` under the
  quote lock. A quote already sent from Xero keeps **Send the reply**.
  `followUp` files the PDF in the **case folder** - `quoteCaseFolder`: the
  usage tree's `{Patient}_{DDMMYYYY}_{Surgeon}_{Procedure}_CLV` under the
  surgeon and month (`buildFolderName`, `caseFolderPath`, the surgeon via
  `knownSurgeon`, the day from `surgeryDate` on the record or the Summary's
  Date line), an existing case folder for that patient and day if there is one
  (`caseFoldersOnDay`); with no surgeon or day, the old self-funding folder. A
  folder the quote made is remembered (`quote:casefolder:{name}`) and the
  usage save files into it instead of calling it an earlier case
  (`quoteMadeFolders` in `action=save`, `api/usageQuoteFolder.test.js`).
  `quoteFilePath` accepts a case-folder path named "… Self Funding Quote
  QU####.pdf". The heads-up to distributors gives the surgery date. Booking
  lookups for a quote run side by side. **Off the waiting list once sent** (Brent, 9 Dec 2026): `isComplete` (sent and filed) is set by `sendQuoteToRequester` and by the next pass for a record sent earlier, and the list also counts sent + filed as dealt with; the list's Close keeps its size beside a wrapping title (`data-quote-requests-head`).
- **Amend and resend a sent quote** (Brent, 9 Dec 2026: "needs to be
  changed back to 4 screws. How would I amend from the portal and resend to
  Kathy"). Each sent quote under **Dealt with** has **Amend and resend**
  (`data-quote-amend`) → `PrepareQuote amend` (the reply drafted by
  `amendedReply`: "Please find attached the amended quote QU-… It replaces the
  quote we sent earlier.") → **Amend QU-… in Xero** (`quote-draft` with
  `amend: true`): `updateDraftQuote({ allowSent })` changes the SENT quote in
  place — same number, refused if Xero makes another — and the record goes back
  to `drafted` with `amended` counted, `filed: false`, reply waiting. **Send the
  quote to Kathy** then sends it in the same thread, files the PDF over the old
  one in the case folder, and tells the distributors it is an **amended** quote
  (subject "Amended self-funding quote — …"). The send claim is per amendment
  (`quote:reply:{id}:{n}`). Without `amend` a sent quote is never touched.
  A distributor's second heads-up for the same request always says
  **amended** (`quote:headsup:{request}:{distributor}`, set on each heads-up),
  even when the automatic pass sends it — Signus were once told of QU-0512 as
  if new.
  **Xero renumbers a quote updated without its number** (QU-0509 → QU-0510,
  then QU-0510 → QU-0512, same QuoteID): `updateDraftQuote` now sends
  `QuoteNumber` back, and a renumbered quote with the same QuoteID is accepted
  under its new number (a different QuoteID is still refused). The record then
  clears `booking` (`replaces` the old number) so the booking's line is
  rewritten — `descriptionWithSelfFunding` replaces an existing "Self funding:
  QU-…" line rather than adding a second.
- **The page, tidied** (Brent, 13 Dec 2026: "it's really basic"): a navy summary card (POs waiting or "All invoiced", Refresh, the 9am / 6pm note; `data-invoice-summary`), then the actions as hub rows with icon tiles — **Create** (New invoice, New quote, Quote instruments), **From email** (Supplier quotes → PO, Quote requests, Check accounts@), **Check** (Check a sales report, Quote templates). Same handlers and labels as the old button grid.
- **Quote prices come from Toni's price list** (Brent, 5 Nov 2026, "option 2"):
  the template decides the lines, `api/_priceList.js` the prices — the newest
  `…Distributor_Price_Lists….xlsx` in Dropbox `/Admin/Accounts`
  (`PRICE_LIST_FOLDER`), each tab read from its "Product code" / "Price" header
  row, cached 12h in `pricelist:cache`. `listPrice` matches the exact code, or a
  template code with x's for sizes (`AB0321-xxxxx`) when every match costs the
  same. Anything else keeps the template price and is listed as a **Check:**
  flag on the request (`flags` on the record); an unreadable list flags the
  whole quote rather than holding it.
- **Supplier quotes → purchase orders** (Brent, 9 Nov 2026: "tap check for
  POs in email … read a quote and generate a PO"; Cody at MAC Surgical, quote
  00012501, "updated PO-0147"). Admin → Invoices → **Supplier quotes → PO**
  (`SupplierPos` in `Invoices.jsx`, `api/_supplierPos.js`, actions
  `supplier-quotes` / `supplier-quote-read` / `supplier-po-save` /
  `supplier-quote-dismiss` on `xero/info.js`). Finds supplier emails in
  brenton@ and admin@ (`SUPPLIER_PO_MAILBOXES`, `SUPPLIER_PO_QUERY`; not
  Calvary or CNS) with a quote attached or a PO asked for; Claude reads the
  quote into lines plus `checks` (e.g. a description contradicting the item);
  the supplier is matched to a Xero contact and a PO named in the email
  (`ourPoNumber`) is fetched. Save either **replaces the named PO's lines**
  (keeping its status, account and tax; never a BILLED PO) or makes a **new
  DRAFT PO**; quote number goes in the Reference. Nothing is sent to the
  supplier — that is done from Xero. Each email remembers what was done
  (`supplierpo:{messageId}`). Uses the invoices connection's Xero permission.
- **Check a sales report** (Brent, 9 Nov 2026: "you need to be able to cross
  check with the portal"). Admin → Invoices → **Check a sales report**
  (`SalesReportCheck` in `Invoices.jsx`, `action=sales-check` on
  `api/usage/agent.js`, admins only; logic in `api/_salesCheck.js`). Upload a
  distributor's monthly report (.xlsx; Signus's layout: Invoice No, Carrier =
  surgeon, Project Name = patient, Code, Qty, Sales — the header row is found by
  its words). Each invoice is matched to its case: usage records first
  (`usageCasesBetween`, same surname, up to `LOOKBACK_DAYS` 120 before the
  invoice, scored by hospital, surgeon and codes in common), then the bookings
  calendar. The same workbook comes back with **Surgery Date / Found in /
  Check** added after the last column (never inserted — the report's own total
  and 30% formulas must keep pointing at the same cells) and a **Not on this
  report** sheet: the distributor's portal cases from the first case covered to
  the last invoice that no invoice matches. Checks: no usage / not found,
  calendar date ≠ usage date, surgeon or hospital ≠, code billed not on the
  usage or more billed than used (`sameCode` lets "MACNIT18470 R/R" match
  "MACNIT18470"), a unit price under that code's top price **at the same
  hospital** (RHH and Calvary prices differ — not a discount), and the same case
  on two invoices. Read-only; the report is never stored.
  **Device's layout too** (Brent, 10 Nov 2026): Billing Doc / Billing Date /
  Bill-To-Party, surgeon as a full name with a title, patient as the hospital
  typed it (surname + UR, or first name + surname). `samePatient` looks for the
  portal surname among the field's words; `sameSurgeon` matches any word. A
  **Procedure Date** column narrows matching to ±7 days and flags a
  disagreement; Device and Boost are one distributor there (`family`).
- **Claude's read-only key** (`api/agent.js`, same day): `AGENT_READ_KEY` in
  Vercel (32+ chars; unset or short = 404). `GET ?action=usage&from=&to=` (≤400
  days; codes and quantities, never lot numbers or the rep) and `POST
  ?action=sales-check {file}`. Nothing else, nothing writes; every call, refused
  ones included, is logged to `agent:log` (last 500). The cloud environment
  holds the same value as `TM_PORTAL_AGENT_KEY`.
- **The key also reads Case billing and the shared mailboxes** (Brent, 13 Dec
  2026: "You need to be able to access the portal's database … and the accounts
  email through the portal"): `billing-month&month=`, `billing-case&id=`,
  `usage-records&from=&to=` (whole records, removed ones left out), and
  `mail-find` / `mail-email` / `mail-file` with `mailbox=accounts|admin|bookings`
  (`AGENT_MAILBOXES` — never a person's own inbox; an attachment ≤ 8 MB as
  base64). Still read-only and logged. In a cloud session the key goes in as a
  network secret on `technomed-leave.vercel.app` (Authorization: Bearer).
  `api/agentMail.test.js`.
- **…and timesheets** (Brent, 14 Dec 2026: "You need to have access to the
  timesheet"): `timesheets&email=&period=` — submitted and approved records,
  read-only, logged.
- **TechnoMed's letterhead on every draft** (Brent, 17 Nov 2026: "I just
  generated a PO from the portal, but it didn't have the Technomed logos").
  Drafts made through the API took Xero's default branding theme, which has no
  logo. New POs, quotes and invoices now carry `BrandingThemeID` from
  `withTheme` / `pickBrandingTheme` in `api/_xeroAccounting.js`:
  `XERO_BRANDING_THEME` (a theme's name) if set, else a theme named TechnoMed
  with a logo, else any theme with a logo (`/BrandingThemes`, needs
  `accounting.settings.read`, remembered per instance). Unreadable → drafted as
  before. A PO being replaced keeps its own theme.
- **The invoice form, tidied** (Brent, 21 Nov 2026: "looks a bit clunky"):
  details in two even columns that never spill (PO number | Date, Due |
  Account code, each with a one-line hint; date boxes drawn like the rest —
  an iPhone drew them grey, centred and wider than the column); each line is
  Code + ✕, the description (grows to fit), then Qty | Unit ex GST |
  Discount % and the line's amount; "Paste from a spreadsheet" is a link
  that opens the paste box only when wanted.
- **Instrument quotes read from the email** (Brent, 9 Dec 2026: "I'm not
  really interested in doing quotes manually and searching contacts … I want
  the portal to read the email and build the quote. 40% mark up is fine").
  Admin → Invoices → **Quote instruments** now opens `InstrumentQuotes`
  (`data-instrument-quotes`): Ben's forwards in brenton@
  (`INSTRUMENT_QUOTE_QUERY`: from projects@ / ben@, quote words, 45 days, with
  a $ price or a PDF) → **Build the quote** (`instr-quote-read`,
  `readInstrumentQuote` in `api/_instrumentQuotes.js`): the first name of who
  asked ("Kylie has requested…") is looked up in brenton@ over a year
  (`peopleNamed` / `tallyPeople`: full name, address, how often, hospital by
  address domain — `CUSTOMERS`), Claude reads the email with those people into
  hospital, attention, items with the maker's price, supplier, lead time,
  reference and checks (e.g. a laser marking naming another hospital); the
  portal finds the hospital in Xero itself (no contact search). Priced at
  cost + 40% plus $80 freight, editable; **Draft the quote in Xero**
  (`instr-quote-draft`, `draftInstrumentQuote`): a DRAFT with "Attention: …",
  the maker and lead time in the Summary, the cost never sent, once per email
  (`instrquote:{id}`; "Draft another anyway"). Nothing is emailed. "Or start
  one by hand" keeps the manual form below. `api/instrumentQuotes.test.js`,
  `admin/instrumentQuotesScreen.test.jsx`.
- **Every supplier email, sorted** (Brent, 9 Dec 2026: "it needs to be able
  to read all supplier emails and discern which ones are which and which ones
  require quotes to be generated"). Quote instruments now lists every email in
  brenton@ about a quote or a price in 45 days (`INSTRUMENT_QUOTE_QUERY`: not
  Brent's own, not Calvary / CNS / Xero / no-reply), the newest of each
  conversation only (`newestPerThread`), each sorted once by Claude
  (`INSTRUMENT_SORT_MODEL`, kept 60 days at `instrquote:kind:{id}`) into
  **Needs a quote** (a maker priced something we sell on — Cody replying to our
  request counts), **Customer asking** (no supplier price yet), **We are
  buying** (for Supplier quotes → PO) and **Not a quote** — the last three
  folded, each with who it is for and why (`data-instr-kind`, `data-instr-why`);
  one the reader could not sort shows under Needs a quote, "Not sorted yet".
  The reader takes a supplier's reply too (our quoted request says the
  customer) and any customer — Brainlab Australia Pty Ltd is in `CUSTOMERS`,
  another company is kept as written and looked up in Xero (`customerName`;
  the screen's "or type a company"). On the screen: a code and ✕ per line,
  **Back order** (`data-instr-backorder` → " – BACK ORDER" on the line, once),
  **+ Add a line** for stock items, and the freight wording.
- **Quote instruments** (Brent, 9 Dec 2026: "add a 40% margin to the
  instruments plus freight and do a quote … with the tap of a button"):
  Admin → Invoices → **Quote instruments** (`data-instrument-quote`, the
  quote Editor with `kind: 'instruments'`): each line takes the maker's price
  as **Cost ex GST** and shows **Quoted each** = cost + **Margin on cost %**
  (default 40, `sellPrice` / `instrumentLines` / `instrumentTotals` in
  `src/invoiceLines.js`), one **Freight** line (default $80 "Freight – Sydney
  to Hobart", as on the MAC K-wire invoice; 0 for none), an **Attention** box
  written as the Summary's first line, and "Cost … · quoted … · we make …".
  Only the quoted prices go to Xero (`quote-create`, a DRAFT) — never the cost.
  `src/instrumentQuote.test.js`, `admin/instrumentQuote.test.jsx`.
- **Discount per line** (`DiscountRate`, 0–100) — self-funding quotes carry
  the standard 20% off implants. A quote's **Summary** holds the Surgeon /
  Patient / Procedure lines. **Paste lines** reads rows copied from a
  spreadsheet (code, description, qty, price, discount; `src/invoiceLines.js`),
  skipping headers and total rows and never guessing a price.

### Distributor price lists, kept in the portal (Brent, 18 Nov 2026)

"We need this data saved somewhere in the portal as a resource to cross check
when usages are sent and also for future reference for all of the stock
control processes." Toni's `TechnoMed_Distributor_Price_Lists.xlsx` in Dropbox
`/Admin/Accounts` stays the master (one tab per distributor, one layout: range,
type, description, code, rebate (PL) code, price, price setting, UDI, ARTG,
supply, notes; KT on two tabs — Private and RHH; a Read me and a Rebate codes
tab, both skipped). `api/_priceStore.js` reads **every line** (`parsePriceBook`;
$0 kept, "-" / blank = no charge, `null`) into Redis, one key per list
(`prices:list:{signus|e4|globus|kt-private|kt-rhh|device}`, packed arrays, no
expiry) plus `prices:meta` (file, modified, readAt, counts, each tab's note);
`loadPriceBook` is one MGET, memoised 10 min. Read again by the nightly cron
when the file's name/modified changed (`refreshPriceBook`) and by Admin →
**Price lists** → Read it again (`guides.js?prices=status|search|refresh`,
**admins only**, 404 otherwise; `admin/PriceLists.jsx`: counts, a search by
code / description / range / rebate code with price, rebate, setting, supply,
ARTG and notes). Self-funding quotes (`priceList` in `_priceList.js`) now price
from it first, the 12-hour Dropbox read as fallback. **No pricing in the repo
or tests** — fixtures are invented; the real workbook was checked locally
(counts match its Read me: 282 / 587 / 1639 / 803 / 692 / 1001).
**Upload a distributor's own price file** (Brent, 13 Dec 2026: "upload a file
that we might get from a new distributor or from a distributor with price
updates directly to the portal so that it will update the price list
directly" — part of dropping Microsoft Office). Admin → Price lists → **Upload
a price file** (`admin/PriceUpload.jsx`, `data-price-upload`): choose the list
(or **A new distributor…** and its name), choose an .xlsx / .csv — read on the
phone (exceljs / `parseCsv`); the heading row and each column are worked out
from the headings (`detectColumns`, `fieldForHeading` in `src/prices/upload.js`,
pure, `upload.test.js`) and can be changed; a row whose code has no digit is
not a product. **Check the changes** (`prices=upload`, `preview`) →
`mergeList`: matched by code (and price setting where the list has the code
twice), a blank in the file leaves the field alone; new, changed (from → to),
the same, and — only with "This file is their whole list" (`replace`) — taken
off. **Save** (asked once) against the list's `version` (409 if it moved on),
under `prices:lock`; the list before is kept at `prices:prev:{key}` for **Undo
last upload** (`prices=undo`, once; a list the upload started goes, and a list
that was the workbook's goes back to it). From then on the list is **the
portal's** (`meta.portalLists`): `savePriceBook` from Toni's workbook leaves
it alone. A new distributor's list is `meta.extraLists` (`allLists`, loaded by
a second MGET, in search and the download); the usage check and Case billing
use it only once that distributor is added to the portal in code. **Download
every list as a spreadsheet** (`prices=book`, `data-price-download`) gives the
workbook's columns, a tab per list. Admins only, as before.
`api/priceUpload.test.js`, `admin/priceUpload.test.jsx`.
**Files Claude puts in Dropbox** (Brent, 24 Nov 2026: "I want you to put
the device price list into Dropbox"). Claude's Dropbox tools write text only,
so it leaves a delivery note — a `.json` in `/Admin/Claude Inbox` — and the
portal writes the file (`api/_dropboxInbox.js`, `deliverInbox`, run first by
`refreshPriceBook`: Read it again and the nightly cron). A note is a whole
file (`base64` + `sha256`) or `kind: 'edit'` — `appendRows` (styled like the
last row), `replaceInFormulas`, `setCell`, `autoFilter` applied with exceljs,
checked to keep Toni's workbook cell for cell. Only into `ALLOWED`
(`/Admin/Accounts/`, and `/Distributors/` — MAC Surgical's drawings and IFUs
from 25 Nov 2026, every distributor's reference documents from 30 Nov, `/Admin/Policies and Procedures/` from 13 Dec — the policies Brent approved), never the usage tree; a file too big for a note
names an email it is attached to instead (`gmail: {mailbox, messageId,
filename}`, our own mailboxes only, `attachmentByName` in `_gmail.js`) and the
portal fetches it, the SHA-256 still checked; `replaces` (the Dropbox
content_hash it was made against) must still match or nothing is written; the
note is deleted once delivered; results in `dropbox:inbox:log`. Prices travel
in the note, never the repo. First use: Boost UltraFibres 2.5g (NCC90), 5.0g
(NCC78) and DBM 2.5cc (NCC98) on the Device tab — codes from Device's email of
27 Oct 2022, prices as invoiced Mar–Jul 2026; there is no 10g.
**Every scanned usage line is checked** (`src/usagePriceCheck.js`, in
`action=scan` after the loan check, never fatal): `listed` (rebate code filled
where blank; "✓ On the price list · Diplomat · QQ741"), `other-distributor`
(the code is on another company's list → to review, "Send to E4 Surgical"
button), `not-listed` ("check the code", with **Use {code}** when one is a
single character away). The lists are the single source of truth (Brent,
15 Dec 2026 — checked: every system we carry has its range; the gaps are a few
unpriced rows, not missing products). KT uses the RHH list at the RHH. Device Boost → Device's list; DTBV →
KT private. **Never a price** on the review or in any email. The line shows
only while the code is the one checked (`priceCheckLine`).
**A misread code is put right from the list, not offered** (Brent, 27 Nov
2026, Ben's resupply: the usage read the rod sticker as AB0805-00-150, the list
has AB0855-00150, so the resupply matched nothing — "The codes should just be
right"). `listedCodeFor` / `withListedCode` in `src/usagePriceCheck.js`: a code
on its distributor's list is written as the list writes it; one that is not is
replaced by the **single** list code it fits (same letters and digits, one
character changed / added / dropped, or a missed suffix such as "R/R"); two
candidates and nothing changes. The reading is kept as `codeAsRead`, the review
says "Code put right from the price list (read as …)". Applied in
`priceCheckCase` (scan) and `priceCheckResupply` (every resupply line), and
`comparisonFor` matches against `withListedCodes(record)` so a usage saved
before this still matches its resupply.
**A code read short is found by its sizes** (Brent, 10 Dec 2026: Case billing left
Mariner "SEA-MF1-2550" unpriced — the list has SEA-MF1-255050, 5.50 x 50):
`listedCodeFor(..., { words })` takes the line's description and size; when
nothing else fits, the one list code of the same family (before the last hyphen)
that holds the read characters in order and whose description gives the same
sizes is used. Two or more, or no sizes on the line, and nothing changes. `src/usageCodeFix.test.js`.
**…or with the maker's prefix left off** (same day: "12-1065", "99-1018-12" for
SEA-12-1065, SEA-99-1018-12): a list code that is the read code plus a short
letter prefix (`2SEA-`, `SEA-`) is a candidate like any other.
**A cage's screws are $0, not a problem** (Brent, same day: Dakota 71-DV
"Self-Drilling … Pin" flagged "$0 on the list" — "It shouldn't be listed as a
pin"). E4's sales reports bill the Dakota self-drilling screws and the BMD
lumbar screws at $0; the standalone cage carries the price. A $0 row whose
list note says "included in" is priced at $0 in Case billing (`INCLUDED` in
`src/billing/model.js`, `included: true`, "In the cage's price"); the list
rows were renamed screw and given that note through the Claude Inbox, with 11
Device codes found on Asher's invoices (Nov 2025 – Nov 2026) appended. **The code knows it too** (Brent, same day: "You know that the screws for ALIF are not billed"): `CAGE_SCREWS` in `src/billing/model.js` prices a $0 71-DV or BMDSLT line at $0, included, whether or not the list note has arrived. **Lonestar bone screws too** (Brent, 11 Dec 2026: "I would think the screws are billed at zero"): KT's private list has "-" for them, so at a private hospital `CAGE_SCREWS` prices 83-34/35/38/39xx at $0, included; at the RHH the RHH list's own price stands. The Lonestar cover plate (83-7110 / 83-7120, ER579) is $0 privately too (Brent, 13 Dec 2026: worked back from KT's monthly reports — every Calvary Lonestar case Feb 2025 – Apr 2026 was billed at exactly the cage price times the cages, nothing for the cover plate); `CAGE_SCREWS`, `anyList`. At the RHH the RHH list's price stands. **No charge** (Brent, 11 Dec 2026: "Fathom clip is no charge"): `FREE_ITEMS` in `src/billing/model.js` prices the SeaSpine Fathom alignment clip (SEA-MR2-1020xx, or "Fathom … clip") at $0, "No charge" on the line, whether or not a list has it. **At the RHH a "Charged at RHH; no charge on the private list" note is a charge** (Brent, same day: Reynolds' screws and cover plate read "The list says no charge") — `NO_CHARGE` ignores "no charge on the … list". **A KT code read short** ("84-53" for 84-5306, 15 x 13 x 6mm): `shortRead` takes an all-digit family of two or more characters, and an angle (7°) is not a size. **Two near codes are settled by the line's size** (Brent, 11 Dec 2026: Brandall's curved rod read "AB0955-00.06", near both the 60 and 65mm rods): `listedCodeFor` takes the one whose list description holds every size on the line; no size, nothing changes. **Letters read for look-alike digits** (Brent, 16 Dec 2026: the Diplomat K-wire read "MACNITIB470 R/R" and went unpriced — "you cannot have these errors popping up"): `listedCodeFor` compares both sides with O/I/L/B/S/Z folded to 0/1/1/8/5/2 (`lookAlike`) and with a trailing "R/R" off the read code, still one list code only. `src/usageCodeLookAlike.test.js`. **Two neighbouring characters swapped count as one character out** (same day: the Mariner fascial blade read SEA-MM2-000321 for the list's SEA-MM2-000231) — `oneApart`, still only when exactly one list code fits.
**A code printed short and finished by hand** (Brent, 15 Dec 2026: KT's Forza XP sticker prints "REF: 28-31__" and the rep wrote "065", the 6.5 height, for 28-3140 — 6.5 x 10 x 24 Lordotic): when nothing else fits, `listedCodeFor` takes the list code sharing the longest printed start with the read code (four characters at least, half the code) whose description gives exactly the line's sizes — one code only. `src/usageCodeHandFinished.test.js`. **Flagged to the rep** (same day: "flag it with Aimee … that's why you have the price list to cross check"): every code put right is listed in an amber box at the top of the review (`data-codes-corrected`) — the form's code beside the list's, and "write the full code next time".
**Pillar SA and a graft's barcode** (Brent, 11 Dec 2026: "Search the KT medical pricing lists and update this one"): at a private hospital the Pillar SA bone screws (49-50/51/55xx, "-" on KT's private list, "no charge on the private list (integrated cage screw)" on the RHH tab) and its cover plate (49-00xx, no price or rebate code on either list) are $0, "In the cage's price" (`CAGE_SCREWS`, the cover plate `anyList`). And a line whose code is not on the list but whose own words name one — a DTBV graft read with its allograft ID as the code, "(barcode DTBVCBM10014)" in the description — takes that code (`listedCodeFor`, `named`: product name, description, size; one code only).
**Reform rods** (Brent, 11 Dec 2026: "straight reform rods should be listed in the price list. If not they attract the same price as prelordosed rods"): a code read with zeros padded into its last part ("55-ST-005120" for 55-ST-5120, `unpadded` in `usagePriceCheck.js`) is put right like any misread code, and a Reform straight rod (55-ST / 55-SC) not on E4's list is priced as a prelordosed one (55-LT) in Case billing. `src/billing/reformRod.test.js`.
**DTBV is the same price at the RHH** (Brent, 10 Dec 2026: CBM at the RHH read "only a private hospital price"): Ben Reynolds's DTBV sales reports Mar–Nov 2026 bill RHH cases at the PL price, so `priceLine` uses a DTBV code's "Private (PL)" price at the RHH when the list has no RHH or all-hospitals row. KT lines keep their own RHH list.
**Every resupply line is checked too** (Brent, 19 Nov 2026: "the resupply
scanner must use the list also"). `priceCheckResupply` (same file) on
`resupply-read` (before matching, `infer: true` — a docket whose supplier was
not recognised takes the distributor most of its codes are listed under,
`distributorFromList`), on `resupply-compare` (now also called with no case,
just to re-check after a code is corrected or the distributor changed; it
returns the checked `resupply`) and on save. `listSuggests` when most checked
lines are on one other distributor's list. The review's **Codes on the price
list** panel (`PriceCodes` in `ResupplyScan.jsx`): "✓ N of M codes on X's
list", each wrong or unlisted code with **Use {code}**, and "It's from
{distributor}". Advisory, never a stop, never a price. Saved lines keep
`listed` (the status) and `rebate` for the stock processes to come.

### Label Studio (Brent, 25 Nov 2026)

"Replace Vistaprint for implant product labels" — then: "It must give us the
full functionality of the Vistaprint version." **Office → Labels** for everyone
on the staff list since 10 Dec 2026 (Brent: "add the labels studio to everyone's
admin page"; `{tab:'office', sub:'labels'}`, `labels/LabelsPage.jsx`; admins
still have it in Admin too) — `labels=` on `api/guides.js` answers anyone not on
the staff list 404, no new function; **deleting a label and Tidy all labels are
admins only** (403 on the server, the buttons hidden; `api/labelsAccess.test.js`). Printed on the Epson ColorWorks CW-C4010A, 68 × 21 mm
die-cut gloss labels.
- **Store** (`api/_labels.js`, `labelStore()`, deps injectable for tests):
  `labels:<id>` (the label + `version`, created/updated by and at),
  `labels:index` (set of ids), `labels:logos` (`{k: {k, name, w, h, url}}`,
  the pictures in **Vercel Blob** `labels/logos/…`; one shared library for
  every label), `labels:deleted` (last 50, whole), `labels:seeded`. A list is
  SMEMBERS + MGET + GET. **Seeded once** on the first `labels=list` from
  `api/_labelSeed.js` (94 labels, 10 logos) and `_labelSeedLogos.js` (the
  PNGs, imported only then), under `labels:seeding` (NX, 120 s); if Blob
  refuses a seed logo it is kept at `labels:logodata:{k}` and served inline.
  Both seed files are generated: `node scripts/build-label-seed.mjs
  export.json` (the export's 20 images are 10 pictures — deduped by hash).
  `vercel.json` gives guides.js `includeFiles:
  "{theatre-guides/**,node_modules/@vercel/blob/**}"`.
- **Actions**: `list`, `create`, `save` (`{id, label, version}` — 409 with
  `current` if someone saved since; the editor offers Load theirs / Keep
  mine), `delete`, `logo` (PNG/JPEG ≤ 2 MB, checked by magic bytes,
  `imageSize`). `sanitiseLabel` (model.js) cuts every save down to the model;
  a logo is only ever a key in the library, never a URL.
- **The model** (`src/labels/model.js`, pure, shared with the server):
  canvas `w × h` mm including bleed (Vistaprint's 70.7 × 23 / 24); items in
  draw order — `txt` (`runs` of `{text, font, size pt, color, underline,
  bold, italic}`, `ha`, `lh` line spacing × size, `ls` letter spacing in
  1/1000 em), `img` (`k`, `crop` fractions), `rect` / `ellipse` / `line`
  (`fill`, `stroke {color, width mm}`); every item `x y w h rot`, `locked`.
  Colours are stored `#rrggbb` (CMYK converted r = 255·(1−c)(1−k)).
  **Trim**: 68 × 21 mm, `TRIM_OFFSETS` (23 mm canvas → 1.35, 1.0; 24 mm →
  1.35, 1.5) — assumed centred, **not yet checked against a printed
  Vistaprint label**; change those numbers only. Safe area 1.5 mm.
  **Import** (`importLabel` / `cleanRuns`): trailing spaces and blank lines
  dropped, leading blank lines dropped with the box moved down by their
  height, spaces inside a line kept, the page's white ground dropped.
  `nameCheck` flags a project name whose "N x Mmm" disagrees with the label
  — only "Signus Diplomat K-Wire 1.6 x 500mm" (label reads 1.8 x 500mm, REF
  MACNIT18500; imported as the label reads, `check` shown as **To check**
  until someone taps Mark as checked and saves).
- **Fonts** (`public/fonts/labels`, OFL, from fontsource; `fonts.js` adds
  them with the FontFace API when Label Studio opens): Apertura → **Mulish**,
  Borges Titulo CE Blanca → **Cormorant Garamond**, Alumni Sans, Alex Brush,
  Damion as themselves, Arial → Arial / Helvetica. Import maps to these
  names. Cormorant's digits are old-style by default; its **lining figures
  are baked into the four files** (`scripts/freeze-lining-figures.py`
  remaps 0–9 to the `lnum` glyphs — canvas cannot switch an OpenType
  feature on), so REF numbers sit on the line.
- **Fit to box** (coordinator review, 25 Nov 2026 — Vistaprint parity):
  Mulish is wider than Apertura, so every **imported** text item has
  `fit: true` and keeps to its Vistaprint box width `w`: a line wider than
  the box is condensed (scaleX down to `MIN_CONDENSE` 0.85), past that the
  type is made smaller too (`fitFactors`). Worked out from the real font
  wherever it is drawn — Fabric's own width in the editor and print
  (`applyFit`, re-run as text is typed or styled; the squeeze is kept in
  `tmFitX/Y` and is never folded into the saved sizes), the browser's
  `measureText` for the SVG thumbnails (`measure.js`; identical to Fabric's
  on all 333 imported text items). The text panel says "Fitted to its N mm
  box: letters at 92% width…" with a **Fit to its box width** switch; new
  text is not fitted unless switched on. Labels seeded before this get
  `fit` once (`labels:fit-v1`, only those still at version 1). Checked on
  all 94 in Chromium: 73 of 333 text items squeezed (35 also smaller type,
  Shoreline's REF lines the most at 76% / 90%); **none past its box or the
  trim**; 4 REF lines past the safe area only because Vistaprint's own box
  runs past it (Reform Rod Straight 350mm Ti, Signus Diplomat Tulip
  Standard, Rod Straight, Crosslink Medium) — move them in the editor if
  wanted. Fabric's default `strokeWidth: 1` (a whole mm here) is set to 0
  on text: it widened every text box by 1 mm for snapping and alignment and
  moved the printed text half a mm.
- **Editor = Fabric.js** (`fabric` 6.7.1, the one runtime dependency added,
  only in the Labels chunk). The saved format is the model; Fabric is
  reached through `fabricAdapter.js` (pure `itemToSpec` / `objectToItem`:
  text is an IText, originX = alignment, never wraps, one style per
  character; images centre-origin with cropX/cropY; scale folded back into
  sizes) and `editorCanvas.js` (`createObject`, `readAbsolute` — reads an
  object inside a multi-selection — and `renderLabelPng`). Fabric works in
  millimetres; zoom is the viewport. **Text turns about its anchor**
  (`pivot`), shapes and logos about their centre. `LabelEditor.jsx`: inline
  typing; per-letter font/size/B/I/U/colour (highlight letters while typing);
  colour swatches (colours used across the labels), picker and CMYK;
  alignment, line and letter spacing; logo library + upload, swap, crop
  (ghost picture + frame), keep proportions; rectangles, ellipses, lines;
  handles, rotate (snaps to 45°), multi-select, snapping with guides
  (`snap.js`: trim centre/edges, safe area, other items; Alt turns it off),
  align/distribute, layer order, lock, copy/paste (works across labels),
  duplicate, delete, nudge 0.1 / Shift 1 mm, undo/redo (`createHistory`,
  Ctrl/⌘ Z, Shift Z, Y), zoom −/Fit/+, X/Y/W/H/Turn readout in mm from the
  trim's corner, trim + safe + bleed drawn in `after:render`, rename, save,
  "Unsaved changes" and a Save / Discard / Keep editing dialog on ✕, the
  phone's back (`useBackLayer(backToken)` re-arms itself) and page unload.
  Fabric wraps its canvas, so it sits alone in `[data-editor-canvas]` —
  React inserting a sibling beside it threw `insertBefore`.
- **Thumbnails** are SVG (`LabelSvg.jsx`, viewBox in mm) laid out exactly as
  Fabric lays text (`layoutText`: pitch = size × lh, baseline 0.879 × size).
- **Print** (`print.js`, `pdf.js`, `PrintSheet.jsx`): each label drawn by
  Fabric at **600 dpi** (1606 × 496 px, the trim only) → pdf-lib, one label
  per **68 × 21 mm page (192.756 × 59.528 pt)**, quantity N = N pages, a PNG
  embedded once. One label, or the **print queue** (+ Queue on cards) of
  several with a quantity each in one PDF. Print (hidden frame on a
  computer; share sheet on an iPhone, as tray lists), Download PDF, Open PDF.
  Print at 100% / Actual size on the Epson's 68 × 21 mm media.
- Library (`LabelStudio.jsx`): search name / REF / rebate code / brand / any
  word (`matchesSearch`), sort by name or recently changed (`tm_labels_sort`),
  New label (`blankLabel`, 70.7 × 23), Duplicate, Delete (asked once).
  **Delete label inside the editor too** (Brent, 15 Dec 2026): admins see
  `data-editor-delete` in the editor's top bar once the design is saved; asked
  once (`data-confirm-delete`), it is the same `labels=delete` (kept on
  `labels:deleted`), the editor closes and the card leaves the library.
  `labels/editorDelete.test.jsx`.
- Tests: `src/labels/model.test.js`, `snap.test.js`, `fit.test.js`, `fabricAdapter.test.js`
  (node; real Fabric via `fabric/node` when node-canvas is installed — it is
  fabric's optional dependency — else skipped), `api/labels.test.js`.
  Screenshots: `docs/label-screenshots/`.

**Name in the top row, a bigger size line, bands to the edge** (Brent, 10
Dec 2026: "bring the distributor name up into the top of the label … more
space … for the sizing … slightly larger for the fields that we are hand
writing"; "a full length stripe down the left hand side"). `tidyLabel`
(`TIDY_VERSION` 2) puts the system name (SIGNUS DIPLOMAT™ …) in the logo row,
between the TechnoMed logo and the maker's, 7.5 pt bold, fitted to that gap;
the description is 7.5 pt and the size line 9.5 pt (`SIZE_PT`). Labels change
only when someone runs Tidy all labels again. On A4 sheets a design smaller
than its place is printed into its bleed (`bleedToSlot` in `sheetStocks.js`,
`renderLabelPng({ extend })`, `stretchEdges` in `model.js`: a shape touching
a trim edge is stretched to the new edge) — a 68 × 21 label on an L7157 place
had been shrunk to 19.8 mm high with 2.3 mm of white above and below, cutting
the colour band short. The one-label Epson PDF is unchanged.
Mock-up: `claude.ai/artifact/Px8HiPcPYXSP9fY5d3LWLv`.
Then (same day: "the space at the bottom … needs to also be a bit bigger"; "the
distributor name being squeezed between the logos is a bit tight"):
`TIDY_VERSION` 3 — the name is the system alone (DAKOTA, FIREBIRD® NXG,
DIPLOMAT™; the maker's logo says the maker), 8.5 pt; REF and REBATE 8.5 pt,
the rule moved up to make room (`RULE_FROM_BOTTOM` 6.2).
**Laid out for the sheet, not shrunk onto it** (Brent, 10 Dec 2026, a test
print on L7157: "shifted everything up … useless space at the bottom … use the
whole label so the font is bigger"). A 68 × 21 design on a 64 × 24.3 place was
shrunk to 19.8 mm high. Now `makeLabelPdf` on a sheet calls `relaidForSlot`
(`tidy.js`): a **tidied** implant label (not an own-size one) is laid out
afresh by `tidyLabel(label, logos, { size: slot })` at the place's own size,
actual scale — `layoutFor(h)` gives the extra height to the type (on L7157:
size line 12.1 pt, REF / REBATE 9.8 pt, description and name 8.3 / 9.3 pt) and
a little to the margins. The saved design, the editor and the Epson 68 × 21
print are unchanged. `relaid.test.js`.
**Print opens on the right sheet and closes when sent** (Brent, 10 Dec
2026: "90% of the labels we print are the implant labels that go on the
L7157"; "the print window would disappear once you had hit print"). Print
label opens on **A4 sheet** for every label (the label printer is one tap
away) with the sheet from `suggestedStock` (`sheetStocks.js`): an implant
label → L7157, a label with its own Avery layout → that, one the size of a
stock → that stock (the printer sign → L7168); marked "(suggested)" in the
list, and a sheet someone chose for that label is still remembered. With a
tidied label the line reads "laid out to fill each label", never "(shrunk)" or
"drawn at 94%", and Enlarge is hidden. Once the print is sent (printed,
shared or downloaded) the window closes; a cancelled share keeps it open.
`PrintSheet.test.jsx`.
**The printer sign** (Brent, 10 Dec 2026: Officeworks PPS78168 shipping
labels, 199.6 × 143.5 mm, two an A4 sheet — the L7168 stock): "PLACE PAPER /
LABEL SIDE UP / INTO PRINTER" under the TechnoMed logo and a teal rule, with a
teal up arrow made of three bars (`printerReminderLabel` in
`api/_labelExtras.js`). Added once by `addExtras` in `api/_labels.js`: each
`EXTRA_LABELS` entry has a `labels:extra:{id}` marker read in the same MGET as
`labels:seeded`, goes through `sanitiseLabel`, by "Claude for Brent", and is
written only if no label of that id exists (SET NX) — an edited or deleted one
is never brought back. A new one-off label is another entry there.
**The 2.8 mm K-wire label** (Brent, 10 Dec 2026: "the same size and layout as
the label for the Single pin fixator with a little image of the wire"):
`kwire28Label` in `api/_labelExtras.js` — Avery J8162 (99.1 × 33.9, 16 a
sheet), as the fixator's sheet in Dropbox (`/Projects & Development/Instrument
Production/Single Pin Fixator/Labels 6mm x 100mm.pdf`): K-WIRE DRILL TIP, Ref
MACTM28500, 2.8mm x 500mm, GMDN 35685 and ARTG 398845 (the TGA certificate in
`/Distributors/MAC Surgical/K-Wire 2.8x500mm Drill Tip (MACTM28500)/`) in
Arial on the left, the TechnoMed logo top right and a line drawing of the wire
under it. An extra label may carry `logos`; `addExtraLogos` puts each picture
in the library once (`api/_labelExtraLogos.js`, drawn for the portal — no
supplier artwork).
**Avery L7162** (Brent, 11 Dec 2026: "Add this template"): the laser twin of
J8162 (99.1 × 33.9, 16 a sheet, same layout) — one stock, listed in Print label
as "J8162 / L7162" (`also` on the stock, read by `shortStock`).
**The CIRQ fixed length drill label** (Brent, 11 Dec 2026: "the same as the
label for the k-wire and the single pin fixator"): `cirqDrillLabel`, on the
same J8162 layout (`instrumentLabel` in `_labelExtras.js`, shared with the
K-wire) — CIRQ DRILL, Ref TM32035-CQ, 3.2mm x 35mm, Fixed length, GMDN 32390
and ARTG 185996 (MAC Surgical's "Drill bit, surgical" certificate in
`/Distributors/MAC Surgical/CIRQ 3.2 x 35mm Drill (TM32035-CQ)/`; the IFU
still says TBC), and a line drawing of the drill (`cirq-drill`).
**Envelopes** (Brent, 21 Dec 2026: Christmas envelope designs "built exactly for the specifications of this envelope so I can print it perfectly on our LexMark printer" — DL linenbond 90gsm). A design the size of an envelope (`ENVELOPES` / `envelopeOf` in `sheetStocks.js`: DL 220 × 110, C6, C5, either way round) opens Print on **Envelope** only — one per page, the page the envelope itself, with help to choose the DL paper size and 100% / Actual size (`data-envelope-help`). A laser cannot print to the paper's edge, so envelope art keeps everything `ENVELOPE_MARGIN` (5 mm) in. **Cutive** (OFL, `public/fonts/labels/cutive-*`) is a label font — the typewriter face of the designs. A template's text may carry `letterSpacing` and `fit: false` (`templateToLabel`). The designs themselves (addresses) are imported through **Import labels** from a ZIP made outside the repo — never committed. `src/labels/envelope.test.js`.
**Print onto blank label sheets, filled** (Brent, 26 Nov 2026: "print these
labels onto multi-label glossy sheets … generate the right number of labels
onto the right sized sheet"). On A4, `PrintSheet.jsx` offers the label's own
Avery layout or a blank sheet from `src/labels/sheetStocks.js` (`STOCKS`: Avery
L7765 gloss 8-up, 980014 gloss 14-up — layout estimated, `check`, test print
first — L7165, L7163, J8162 / L7162, L7160, **L7157** (64 × 24.3, 33 a sheet — the office's box of Avery 936108, Brent 30 Nov 2026), L7169, L7168, L7651; `stocksFor`
puts the sheets the design fits first), remembered per label
(`tm_label_stock:{id}`). One label **fills the sheet** from the start place by
itself until a quantity is typed (**Fill the sheet** puts it back); a picture
of the sheet (`data-sheet-picture`) shows the places that print. `fitInSlot`
draws a smaller design at actual size, centred (or enlarged, **Enlarge the
design to fill each label**, `tm_label_fill`), and shrinks a bigger one,
proportions kept; **Line up with the sheet** nudges every label in mm
(`tm_label_offset`, ±10). `sheetFor` in `print.js` picks the layout;
`placeOnSheets` in `pdf.js` takes `fit` and `offset`. `sheetStocks.test.js`. **The sheet list fits a phone** (Brent, 30 Nov 2026: "you can't read the whole size … cut off at the right hand side"): each option is short (`shortStock`: "L7157 · 64 × 24.3 mm · 33", "(shrunk)" when the design is made smaller), the box is the sheet's width, and the chosen sheet's full name and note are written under it (`data-stock-name`); checked at 390px, nothing past the edge.

**Tidy all labels** (Brent, 25 Nov 2026: "sweep all the labels … make all
the fonts, sizes, orientations etc consistent"; chose option A of
`claude.ai/artifact/3vCGEyKmTBgDQgTXfLaK1p`). Label Studio → **Tidy all
labels** (`TidySheet.jsx`, `data-tidy-sheet`): every label before and after,
those with something to check first, untick to leave one alone, then **Tidy N
labels** — each saved with `tidy: true` against the version it was made from.
Rules in `src/labels/tidy.js` (pure, `tidy.test.js`): `readLabel` reads the
system line, description, size, REF(s), rebate, logos and size bands;
`tidyLabel` rebuilds — TechnoMed logo top left, the maker's logo(s) top right
(`MAKERS`; Reform is Reform + E4, Orthofix systems Orthofix + KT), logos
trimmed of blank space (`LOGO_TRIM` crops, measured once from the seed files —
SeaSpine's was 80% blank) and sized to the same area, capped at the 5 mm row
(`logoHeight`); the name the same for every label of a system (`SYSTEMS`,
"SEASPINE MARINER MIS", Mulish 8 pt bold in the maker's colour), description
and size 7 pt black, centred; a 0.15 mm line in the maker's colour; `REF` left,
`REBATE` right only where there is a code (fascial blades, K-wires, guidewires
have none). Placeholder dots → `____` (`writeIn`, `tidySize`: "4.5 × ____ mm").
**Device Technologies' logo comes off** (they stop distributing SeaSpine next
year; the DE… rebate codes are kept until Brent has new ones). **Screw size
colours** (`SCREW_COLOURS`): a 4 mm band on the left edge into the bleed —
Diplomat pedicle 4.5 grey, 5.5 burgundy, 6.5 Mariner's yellow, 7.5 royal blue,
8.5 brown, 9.5 green; Mariner by diameter 4.5 dark grey, 5.5 dark magenta, 6.5
navy, 7.5 green, 8.5 yellow, 9.5 blue, 10.5 purple; Reform keeps its own. It
never invents a REF or rebate (a test holds every seeded label to that) and
tidying twice changes nothing. **Put back** on a tidied card (`labels=restore`,
`restoreLabel`): the label as it was before tidying is kept at
`labels:prev:{id}` (the first tidy only) and restored as a new version.
`summarise` now reads "REBATE EY011" as well as "Rebate Code:", and REF only
as a word (it read "REFORM" as REF "ORM").

### Instrument projects sheet (Brent, 10 Dec 2026)

"Rationalise all the projects currently outstanding for MAC Surgical into a
separate page within the portal. An interactive sheet built off the
spreadsheet we had previously, and pull all data from items I have sent
recently to projects@technomed." **Projects → Instrument projects ›**
(`{tab:'projects', sub:'instruments'}`, `pages/projects/InstrumentSheet.jsx`;
the band link on a computer, a row under the tabs on a phone), shown only when
`action=instruments&op=access` answers 200 — `INSTRUMENT_SHEET_USERS` (default
brenton@, ben@); everyone else a plain 404 and no link.
- **One set of data.** The sheet is a spreadsheet view of the Engineering
  projects' tasks (`prj-instruments` and any project in that division) — every
  instrument project, with **MAC Surgical** one tap (`isMac`: the maker, else
  "Maker: MAC" in the notes). Its own fields sit on the task as `instrument`
  (`INSTRUMENT_FIELDS`: customer, maker, next action, their quote #, our quote
  #, our PO #, ARTG / TGA, lead time, last update), cleaned to those keys by
  `cleanInstrument` in `src/projects/instrumentSheet.js` (pure, tested). Status
  is the board's column, lead and also-on, due and priority the task's own.
- **Every cell saves alone, through the ordinary task PATCH** (`action=task`
  takes `instrument` — Brent and Ben only, 404 otherwise — and `expect`: the
  values the screen showed). Somebody's change meanwhile is a 409 with the row
  as it is (`conflictOn`), and the screen asks **Use theirs / Keep mine**. Each
  change is a line in `sheetLog` (last 30), shown with the task's comments in
  the row's sheet (⋯ on a computer, the card on a phone).
- **The screen**: a dense table in its own scrolling box on a computer (header
  row and first column held), cards on a phone; sort any column (status by the
  pipeline); MAC Surgical, Waiting on maker, Overdue, Show done, a status and a
  person filter and a search over every word (`filterRows`, `sortRows`);
  **+ Add a project** (`op=add`, the board's first column, Ben unless chosen);
  **Download as spreadsheet** — on the phone, nothing sent. **Colour coded**
  (Brent, 17 Dec 2026: "This is a super basic excel spreadsheet. Do better"):
  `buildInstrumentWorkbook` in `src/projects/instrumentWorkbook.js` (pure,
  `instrumentWorkbook.test.js`, also usable from node) — **Register**: navy
  title band, a teal line of counts (open, with MAC, urgent, overdue), a key,
  the projects grouped by pipeline step under a band in its colour
  (`STATUS_COLOURS`), status and priority cells filled, MAC's maker in teal,
  an overdue due date red, done greyed, real dates, frozen header, filter,
  A4 landscape fit to width; **Summary** (by status, lead, maker; urgent and
  overdue with their next action); **Notes and history** (the long notes, so
  the register's rows stay short).
- **projects@ read up to 10 Dec** went into the seed `instrument-update-2026-12-10`
  in `api/_projectSeeds.js` (`kind: 'update'`, once under `projects:seeded`):
  next actions, quote / PO / ARTG numbers and lead times only where a field is
  empty, a status moved only while the task is still in the register's column,
  a dated comment, and five new rows (instr-29 … 33). **17 Dec 2026** (Brent: "find the most
  recent … MAC surgical projects list and ensure all projects are on it" — the
  20 Nov register is still the newest; the sheet is its live copy):
  `instrument-update-2026-12-17` adds instr-34 (RHH bed arm repair at MAC) and
  instr-35 (Ankush's slimmer bone funnel, E4) and brings CYLOX, the elevators
  and the spinous process clamps up to date. An update seed's `after` lists the
  earlier updates: a field still holding what they wrote may be refreshed, a
  column still where they put it may move — anything typed in the portal stays. **No prices and no
  outside contact details** (`api/projectSeeds.test.js`).
- **From then on, suggestions** (`api/_instrumentSheet.js`,
  `checkProjectsInbox`): projects@ (`PROJECTS_MAILBOX`) read with the read-only
  Gmail grant — the newest message of each thread from the last 14 days, after
  `READ_FROM`, each once (`instruments:inbox` keeps the seen ids), at most 8 a
  run; Claude (`INSTRUMENT_INBOX_MODEL`) says which row it is about and what
  changed (`cleanSuggestion`: a row it was offered, a known status, the sheet's
  fields only, or a new project). Each waits at the top of the sheet with
  **Apply** / **Dismiss** (`op=apply` / `op=dismiss`; Apply claimed once);
  nothing reaches the board until Apply. Runs in the morning cron and on
  **Check projects@ now** (`op=check`, one at a time — `instruments:inbox:lock`).
  Nothing is ever sent, labelled or marked in Gmail.
- `src/projects/instrumentSheet.test.js`, `api/instrumentSheet.test.js`.

**Option B, the pipeline, and every project's files** (Brent, 18 Dec 2026: "Go with B. But we need to be able to click each one and edit easily … automatically allocate files like drawings and pictures to the projects … a true one stop shop for instrument modifications … super easy to upload a file"; mock-ups `claude.ai/artifact/N5Z7GEhnkYz1hXtofomDWJ`). The sheet opens on the **pipeline** (`Pipeline` / `StageTrack` in `InstrumentSheet.jsx`, `data-instrument-pipeline`): one row per project — name, who it's for · maker · who has it, a track of dots across the board's columns (`data-stage-dot`; tap one to move it there, through the same `action=task` PATCH), the next action, the due date (late in red) and its file count; tap the row to open and edit everything. The spreadsheet is the **Table** switch on a computer (`tm_instr_view`). An Engineering project opened from Projects goes to this page (for people who may open it) instead of the card board. **Files**: each opened project has **Drawings, pictures and documents** (`FilesPanel`, `data-project-files`): pictures as thumbnails (`op=thumb`), other files listed, all opened in DocViewer (`op=link`, only a file on that project), ✕ takes one off (kept in Dropbox, remembered as `hidden` so it never comes back), **+ Upload** or drop files (whole up to 2.8 MB, else 2 MB pieces through a Dropbox upload session) into the project's own folder — where most of its files already are, else `/Projects & Development/Instrument Production/{project name}` (`uploadFolderFor`, `keep`), and **Found in Dropbox** suggestions with Attach. The automatic pass (`allocate` in `src/projects/instrumentFiles.js`, pure; `syncFiles` in `api/_instrumentFiles.js`) reads `/Projects & Development/Instrument Production` and `/Distributors/MAC Surgical` (`FILE_ROOTS`, cached 15 min in `instruments:dbx`) and gives a folder by itself to the one project it clearly names (every distinctive word of the folder name, at least two, or a product code like TM32035), one such folder per project (plus any sharing a code); looser matches are only offered. Runs once each time the sheet opens (`op=sync`) and every morning (cron). Store: `instruments:files` hash, field = task id. `src/projects/instrumentFiles.test.js`, `api/instrumentFiles.test.js`, `src/pages/projects/instrumentPipeline.test.jsx`.

### Erin sees what Brent sees (11 Dec 2026)

"Allow her account to view everything my account can view": erin@ is on
`DRAFT_USERS` (Case tracker, Stock on hand, and — she is an admin — Case
billing), and on the defaults of `STOCK_PREVIEW_USERS`, `COMMISSION_USERS` and
`INSTRUMENT_SHEET_USERS`. A Vercel variable of the same name still overrides a
default. Not given: Treasury (`TREASURY_USERS`, Vercel only, Brent's own
finances) and Decisions (`DECISIONS_USERS`, reads Brent's own inbox) — his to
decide separately.

### Case tracker (Brent, 10 Dec 2026)

Toni's booking spreadsheet (`/Admin/Bookings/Spine_Booking_Doc_Reconciliation.xlsx`,
sheet Bookings, 39 columns since June 2020) as a live screen: **Office → Case
tracker** (`{tab:'office', sub:'casetracker'}`, `pages/ledger/CaseTracker.jsx`,
a case opens in `CaseSheet.jsx`). **Draft**: only `mayUseDraft` (src/draftAccess.js)
— everyone else a plain 404 and no card (OfficeHub asks `ledger=access`).
- **Who sees what** (Brent): every case and its resupply / back-order state for
  anyone let in; **PO numbers, the RHH proforma / recs / quote columns, commission
  months, ALL PO's and Case billed are admins only** — `forViewer` in
  `src/ledger/model.js` drops them (and their edits and history) from every
  answer to a non-admin, `saveField` refuses them (403). Toni is not an admin, so
  she does not see them until that changes.
- **Import once, then the portal** (Brent): an admin's **Import from Dropbox**
  (`ledger=import`) downloads the workbook (`downloadFile`, not the usage tree),
  `readBookingsWorkbook` / `rowsOfSheet` (`api/_ledgerSheet.js`) → the pure
  `parseBookingRows` (columns by header, else by place; "Week commencing" rows and
  blanks skipped; hospital, surgeon normalised; `importKey` = date|surname|hospital,
  `#n` for the nth same key). `mergeImport` makes re-importing safe: matched by
  `importKey`, never duplicated, and a field edited in the portal (`edited[field]`)
  is never overwritten. **Download as spreadsheet** (`ledger=export`,
  `trackerWorkbook`) writes the same columns (admin columns for admins only) plus
  "Back order chased" and "Calendar".
- **Live from the calendar**: every case on the bookings calendar (spine, ortho,
  CMF, navigation — anything `readBooking` reads as a case; Brent) is a row
  (`bookingsFromEvents`, `mergeCalendar`: linked by event id, else date + surname
  + hospital); one with no stored row is `virtual` (`cal-{eventId}`) and stored on
  its first change from the booking's own fields (`seed`). Cancelled bookings are
  struck and say CANCELLED.
- **What the portal knows, shown not typed** (`auto`, dashed chip / italic):
  the booking's fields where the row is blank, self funding from the "Self funding:
  QU-…" line, and per distributor from the usage records (surname ±2 days,
  `withScans`) and their resupplies (`resupply:case`, stage partial / complete,
  back-ordered lines) — written in the team's own "partial 6.11.26" words. "Write it
  in" makes it typed.
- **Distributors on a case** (`distributorsOn`): the inventory's systems per
  distributor plus the sheet's own words (Scarlet = Life Healthcare, ESP =
  Orthotech, CBM = DTBV), any of their cells filled, or a scan. No distributor, no
  chips.
- **Back orders** (everyone): a resupply cell saying partial / back order while
  ALL Implants Resupplied is not yes, by distributor, with a per-distributor
  "chased" field (`{dist}Chased`). **Commissions owing** (admins): a distributor on
  a past case with its comms month blank, from the column's own start (Oct 25; Dec
  25 for Device and Boost), **OVERDUE after 75 days, cases from 1 Jan 2026** (`OVERDUE_DAYS`, `OWING_FROM` — Toni's sheet, 18 Dec 2026).
- **Storage** (`api/_ledger.js`, `api/_ledgerRoute.js`, `guides.js?ledger=`):
  `ledger:month:{YYYY-MM}` (`undated` for no date) = `{version, cases}` through
  `redisSetBody`; `ledger:meta` (months, last import, counts). A month's read is
  one MGET; the calendar and the scans are kept a minute in the instance. A save
  is one field against the value the person saw (409 with the current value —
  Use theirs / Keep mine), under `ledger:lock:{month}` (SET NX PX); a date change
  moves the case to its month under both locks. History per case (last 60).
  `src/ledger/model.test.js`, `api/ledger.test.js`.

**The Admin hub, complete cases and Toni's access** (Brent, 15 Dec 2026: "the
case tracker needs to be the heartbeat of the administration/purchase order side
… resupply tracking as part of the case tracking document, as well as the case
billing and invoicing hub directly linked to Xero"; shown to Toni 15 Dec).
- **Office admin**: `officeAdmin: true` on Toni's roster row; `isOfficeAdmin` in
  `src/officeAccess.js` (admins too), `requireOfficeAdmin` in `api/_auth.js`.
  It opens the Case tracker with its admin columns (`_ledgerRoute.js` — isAdmin
  is admin or office admin), Case billing (`mayUseBilling`), every Invoices &
  POs action (`INVOICE_ACTIONS` in `xero/info.js`) and the sales check — nothing
  else (no leave, timesheets, payroll, commissions, Treasury). Office →
  **Invoices, POs and quotes** (`sub: 'invoices'`, `admin/OfficeInvoices.jsx`)
  for an office admin who has no Admin section.
- **One door in** (Brent, 16 Dec 2026: Office listed the Admin hub beside Case
  tracker and Case billing and the hub listed them again — "its not laid out
  well"). For an office admin, Office's **Admin** group is the Admin hub alone;
  Case tracker, Case billing, Invoices, Brainlab invoice, Price lists,
  Commission pay run and Usage checks live inside it (the last four admins only,
  the pay run when `commission-access` says so). Office keeps **Approvals**
  (leave, timesheets, TOIL) and **Email and system**. Someone let into the
  tracker who is not an office admin still gets Case tracker on Office. Every
  screen opened from the hub carries `from: 'adminhub'`, so its back arrow (App
  `back`, and AdminPortal's `onExit`) returns to the hub, not to Office.
  **Invoices, POs and quotes sit with Case billing** (Brent, 16 Dec 2026):
  in the hub's **Billing, invoices and commission** group right under Case
  billing (the Xero group is gone; Brainlab invoice and Commission pay run are
  there too), and as a row at the top of the Case billing screen
  (`onOpenInvoices`, `data-billing-invoices`, opened with `from: 'billing'` so
  back returns to Case billing).
- **The Brainlab invoice is Brent's and Toni's** (Brent, 16 Dec 2026: "Toni
  needs brainlab invoice added to her admin hub. Erin does not"):
  `brainlabInvoice: true` on their roster rows, `mayDoBrainlab` in
  `src/officeAccess.js`. The hub's card (and its "Brainlab to answer" tile)
  opens `{tab:'office', sub:'brainlab'}` (`admin/OfficeBrainlab.jsx`); Admin →
  Money shows it only to them; `brainlab-*` on `xero/info.js` answers anyone
  else 404. **A Brainlab draft that said only "Xero failed (400)"** (Toni,
  same day, December as a test): the "already invoiced?" check is no longer a
  where-query — `invoicesForContact` reads Brainlab's own invoices by
  `ContactIDs` and `sameReference` matches the month's reference; the draft
  passes them to `createDraftInvoice` as `existing`. Each step says which one
  failed, and `readXero` now shows Xero's `Detail` / `Title`.
  **Update the draft in Xero** (Brent, same day: the December test draft had to be refreshed): when the month's one invoice in Xero is still a DRAFT, `data-brainlab-refresh` (asked once) → `brainlab-invoice` with `refresh: true` → `updateDraftInvoice` replaces its lines, date and due date in place, same number; anything past draft is never touched — delete it in Xero to start again.
  `api/brainlabInvoiceDraft.test.js`.
- **Only Brent, Erin and Toni** (Brent, 18 Dec 2026: "just toni erin and me should have access to business ops"): the Case tracker route (`_ledgerRoute.js`) lets in admins and office admins only (`isOfficeAdmin`) — no longer `mayUseDraft`, so `DRAFT_OPEN=on` never opens it.
- **Named Business operations hub** (Toni, 18 Dec 2026: "replace 'ADMIN' and 'Admin hub' with BUSINESS OPERATIONS HUB"): Office's group and card, the hub's own title and the eyebrow of the screens opened from it. Code names (`adminhub`, `AdminHub.jsx`) are unchanged.
- **Office → Admin hub** (`sub: 'adminhub'`, `pages/ledger/AdminHub.jsx`,
  `ledger=hub` → `store.hub`, one read): the flow (booking → usage → resupply →
  billing → sales report → commission), tiles for Resupply owed (overdue,
  partial / back order), Commission owed (overdue, on the next report), Brainlab
  to answer and Complete this month, three months' complete bars, then the
  tools: Case tracker, Resupply owed, Scan a resupply (opens Scan on Resupply),
  Case billing, Check a sales report, Commission owed, Invoices. A tracker tab is
  opened by `{tab:'office', sub:'casetracker', view}` (`startTab`).
- **Complete** (`isComplete` in `model.js`): a past, live case marked ALL
  Implants Resupplied, or every distributor that resupplies in or n/a — resupply
  only; commission and billing are their own lists. Brent chose "fade + green
  tick": a complete row goes pale grey with a grey bar and a solid green
  **✓ COMPLETE** (`CompleteBadge`, `COMPLETE_GREEN` in `ledger/Chip.jsx` — a
  stronger green than Thani's or Gupta's wash), `data-complete`; **Hide
  complete** filter; "N of M cases done so far this month are complete" bar.
- **Resupply outstanding** (named so — "owed" read as us owing them; chips say "Waiting on Signus") replaces the Back orders tab (`resupplyOwed`, `ledger=owed`,
  Toni's "… Resup Outstanding" tabs): every case of the last 180 days
  (`OWED_SINCE_DAYS`) not all resupplied whose distributor is waiting (usage
  sent, nothing back), partial or on back order, by distributor, oldest first,
  OVERDUE after `RESUPPLY_OVERDUE_DAYS` (14), with Chased. A resupply scan takes
  it off (`withScans`).
- **Commission owed in Toni's words**: `status` overdue ("OVERDUE — chase",
  past 75 days; Expect next report past 45) / expect ("Expect next report", an earlier month) / notdue.
  **An interactive list** (Brent, 16 Dec 2026: "not really useful laid out like
  that"): tabs Overdue — chase / Expect next report / Not due yet / All with
  counts (`data-owing-tab`), a chip per distributor, a search, cases grouped by
  surgery month; **Invoiced…** on a line offers this and the last two months in
  Toni's form ("DEC-26", `data-owing-month-pick`) or **No usage — not owed**,
  saved to the commission cell through `ledger=save` and the line goes.
  **Not owed** (same day: Signus cases "outstanding for over 400 days"):
  `notOwedReason` — never when the usage went to them; their resupply written
  n/a; the system swapped on the day ("Diplomat + E4 BMD (Dip changed to
  Mariner)", `swappedOut`: the words before "changed to" back to a bracket or
  dash, else the first system named); a removal with nothing resupplied. Those
  are folded under **Left out — not owed** (`leftOut` on `ledger=owing`).
- **Case billing on the case**: `withScans` keeps `usageIds`; CaseSheet's
  **Case billing** section (`data-case-billing`, admins and office admins)
  prices each usage through `billing=case` — per distributor amount, lines
  priced, our commission estimate, total ex GST.
`src/ledger/adminHub.test.js`.

**Import from Toni's newest workbook** (Brent, 18 Dec 2026: "hunt through dropbox to locate any of Toni's documents related to the booking document"). Toni now saves dated copies (`Spine_Booking_Doc_Reconciliation_17Dec2026_v2.xlsx`) and moves old ones to Superseded, so the fixed `LEDGER_SOURCE` no longer exists; `importFromDropbox` lists `/Admin/Bookings` and `pickBookingsFile` takes the newest `Spine_Booking_Doc_Reconciliation*.xlsx` (never a calendar-sync or backup copy), falling back to the old name; the notice says which file. Her workbook's commission engine ("Owing Engine" / "Comms Owing", per-distributor Comms and Resup Outstanding tabs) named systems the tracker did not know — Introx and cement (Signus), icotec and Reef (Device), Blackstone and Pillar (KT), ACP (Globus) — now in `DISTS`. `api/ledgerSource.test.js`.

**The case's paperwork from the tracker** (Brent, 20 Dec 2026: "click the case and click a usage button, or a resupply button … ALL of the resupply documents for that case in one place … the case tracker should be a central source of truth"). Every case sheet has **Paperwork** (`ledger/CaseDocuments.jsx`, `data-case-documents`): **Usage** (`data-open-case-usage`) opens the usage itself in `UsageView` (record and the files the portal filed; a picker when the case has more than one, `row.usageIds` from `withScans`), **Resupply (N)** (`data-open-case-resupplies`) a full page of every resupply scanned against those usages, grouped by distributor, each with its lines and **View the document** (`ResupplyRow` from `scan/PastResupplies.jsx`, `action=resupply-open`) — served by `action=resupply-list&usage=id1,id2` (`getCaseResupplies` per usage, oldest first). Anyone who can open the tracker. `ledger/caseDocuments.test.jsx`.

**The tracker follows the booking** (Brent, 20 Dec 2026: "the system information hasn't been updated properly … the tracker must maintain sync with the portal case page"). The System column reads the kit line's systems, as the case cards do — never the title's leftover words (`bookingsFromEvents`: the supplies' systems, `read.system` only when no kit is named; a mis-read title had given "SURNAME / FIRSTNAME / SHORELINE + Shoreline"). And a booking field nobody typed in the portal (`followsBooking`: not in `edited`, and the case came from the calendar or is today or later) shows the booking as it now stands, even when a value was seeded on a first change or imported — before, any edit froze the booking fields at that moment. An imported past case keeps Toni's words. `applyEdit` raises no conflict on such a field (the person saw the booking's value). `mergeCalendar(cases, bookings, { today })`. `src/ledger/model.test.js`.

**The same surname twice in a week** (Toni, 21 Dec 2026: "Where there are two or more cases during the same week with the same surname, can the portal also please include the patient's first name … for both billing and resupply tracking"; Brent, same day: "Just display the first name, don't give the option to add it"). `firstNameFrom` reads it off the booking — a "Patient: Sam Example" (or "Example, Sam") line in its notes, as Toni writes it — into `calendar.firstName` (`bookingsFromEvents` / `mergeCalendar`); `sameSurnameInWeek` (Monday–Sunday, live cases) decides where it shows: "Example, Sam" in the table, cards, spreadsheet's patient cell, case sheet and download (`patientLabel(row, true)`, `data-first-name`). Nothing to type, no prompt; a booking whose notes give no first name shows the surname as before. The usage reader still never reads a first name. `src/ledger/sameSurname.test.js`.
**…and on the Cases page** (Brent, 21 Dec 2026: two patients with one surname the same week showed the first name in the tracker but not on the cards): `firstNameFrom` now lives in `src/clinicalPlan/firstName.js` (re-exported by `ledger/model.js`); `buildWeekPlan` reads it onto each case and `firstNamesWhereRepeated` keeps it only where a live case's surname repeats that Monday–Sunday week; the phone and desktop cards read "Example, Sam" (`patientLabel` in `CaseWeek.jsx`); in `planSignature`. `clinicalPlan/firstNameWeek.test.js`. **And on the calendar title** (Brent, same day: "yes, add the first name to the calendar titles"): `titleWithFirstName` / `titlesToAddFirstNames` in `firstName.js` (pure) make "Example, Sam DIPLOMAT - Thani" — surname first, so every reader that takes the title's opening word as the surname still does ("Sam Example …" with no labels read as a patient called Sam Example); only a title that starts with the surname, never twice, never a cancelled twin. `addFirstNamesToTitles` in `api/_firstNameTitles.js` lists the weeks, PATCHes only `summary` with If-Match; it runs after every `tidyDay` (every booking write, that day's week) and in the morning cron for the next 28 days (edits made in Google). Off under vitest unless `FIRSTNAME_TITLES=on`. `api/firstNameTitles.test.js`.
**No implants used reaches the tracker** (Brent, 21 Dec 2026: "It should be an ultimate source of truth … Everything must be reflected here"). `bookingsFromEvents` carries `noImplantsUsed` (the booking's "No implants used" line from Edit booking's No usage) onto `row.calendar`; the row says NO IMPLANTS USED (`data-no-implants`: table, cards, the spreadsheet's System cell, the case sheet, the download's System column, search); each distributor with no usage sent is "{name} · no implants used" (state `na`), the case counts as complete, and no commission is owed (`notOwedReason`). A usage that did go still counts. `src/ledger/noImplants.test.js`.
**Case tracker and Case billing in the left-hand menu** (Brent, 21 Dec 2026: "move the case tracker and Case billing to the left hand menu for Brent, Toni and Erin. So it's not inside the business operations hub"): on a computer `SIDE_LINKS` in `App.jsx` (`data-side-link`, for `isOfficeAdmin`) under the tabs, and the hub leaves those two cards out; a phone keeps them in the hub. **Thani and Gupta in Google's own Sage (#33b679) and Basil (#0b8043)** in the tracker (`TRACKER_COLOURS`).
**Newest cases at the top** (Brent, 18 Dec 2026: "filtered by date from oldest to newest and set the default as the most recent cases at the top"): the month's cases are drawn newest first (`byDate` in `CaseTracker.jsx`; undated last, same-day order kept); **Newest first / Oldest first** buttons at the end of the filter row (`data-order`) switch it, remembered per browser (`tm_tracker_order`). `ledger/trackerOrder.test.jsx`.

**Filters are buttons** (Brent, 14 Dec 2026: "we talked about a button like the
surgeon button"): the hospital and distributor drop-downs and the Needs
something tick are tap buttons (`FilterChips` in `CaseTracker.jsx`,
`data-filter-hospital` / `data-filter-dist` / `data-filter-needs`), tap again to
clear; only distributors on the month's cases are offered.
`ledger/filterButtons.test.jsx`.

**Toni's commission timing** (Brent, 18 Dec 2026: "follow Toni's spreadsheet for overdue timing and start date", from her workbook's Comms Owing tab): `commissionsOwing` counts only cases from `OWING_FROM` (1 Jan 2026), and a case is Not due yet to `NOT_DUE_DAYS` (45) days, Expect next report to `OVERDUE_DAYS` (75), then OVERDUE — chase. This replaces the 30-day rule of 10 Dec and the column starts (Oct 25 / Dec 25) for what is owed; the sales-report check uses the same list.

**Sales reports against every case owed** (Brent, 14 Dec 2026: Toni's
cross-check of Device's November report found a repeat Boost bill, a doubled
part, a line with no patient and four cases owed since Aug–Oct that a
November-only check missed). Case tracker → **Sales reports** (admins;
`pages/ledger/SalesReports.jsx`): upload a distributor's report (.xlsx) →
`ledger=sales-report` (`readSalesWorkbook` in `_salesCheck.js`, then
`reconcile` in `api/_salesReconcile.js`, pure): each invoice matched to its case
(surname within the dates, same hospital), flagged **repeat** (that
distributor's "Comms INVOICED in month" already filled for an earlier month),
**double** (one part family billed on two invoices, more than the usage), no
case or not used; lines with no patient listed with the owed cases they could
be; and **every case still owed** that distributor (blank comms cell, from the
column's start, `commissionsOwing`) that this report did not pay — earlier
months included. A Device report covers Boost (`FAMILY_DISTS`). **Mark N as
invoiced in Nov 26** (`ledger=mark-invoiced`, `markInvoiced` in `_ledger.js`)
fills only blank comms cells of the clean matches, a virtual calendar case
stored from its booking first; that is what carries a case off the owed list.
The report itself is never stored. **Better than by eye** (Brent, same day: "It
needs to be better" — the first version missed Toni's Mariner rate and leaned on
her comms cells): every billed line is priced against our price lists at the
case's hospital (`priceLine` from `src/billing/model.js`; over or under by more
than $1 / 0.5%, and anything billed that the list puts in a cage's price or as
no charge), the wrong hospital, a cancelled booking (cancelled cases are still
matched), and **used but not billed** (`partly`: the usage's items less every
invoice for that case, this report's and earlier ones', $0 items left out). Every
matched invoice is remembered in `ledger:billed:{company}` (`registerUpdate`,
two years, keyed by invoice number so re-checking a report changes nothing): a
case billed again for parts an earlier report already billed past the usage's
quantity is a **repeat** whether or not its cell was filled, an invoice number
on an earlier month's report is flagged, and a case an earlier report billed is
not owed. Accurate once the last few months' reports have been checked once,
oldest first (the screen says so until then). Raised: repeat, double, price,
hospital, cancelled. `api/salesReconcile.test.js`, `api/ledger.test.js`.

**Brainlab on every case** (Brent, 13 Dec 2026: "The case tracker should show if
Brainlab was used/booked/appropriately allocated … a one stop shop for all things
related to all cases"). `bookingsFromEvents` carries what the Brainlab invoice
reads (`brainlabIn`: procedure, kit, notes, Brainlab line, reps, No F2F,
navigation, not used); `brainlabOf` / `withBrainlab` in `src/ledger/model.js`
put it through the invoice's own `sortMonth` with that month's answers
(`brainlab:month:{m}`) and invoice (`brainlab:invoiced:{m}`) — read in the
month's one MGET — so the tracker and Admin → Brainlab invoice never disagree.
Everyone sees what was booked, not used, cancelled or No F2F and who attended
(`label`, a chip in the table and on cards, `data-brainlab-chip`); admins also
see where it stands for the invoice (To bill / Invoiced / To answer / Not billed
and why, the amount) — `forViewer` drops `billing`, `amount`, `state`,
`question`, `answered` and `brainlabIn` for anyone else. A case's Brainlab
section (`data-case-brainlab`) lets an admin answer **Attended?** and **Bill
as** AIRO / Navigation / Not billed (`ledger=brainlab` → `decide` in
`_brainlabMonth.js`, the same store). A past case still to answer counts under
"needs something" for admins. The download adds Brainlab (and, for admins,
Brainlab billing). `api/ledger.test.js`.

**Colour-coded like Toni's sheet** (Brent, 13 Dec 2026: "difficult to differentiate
hospitals and surgeons without reading every line … use the colours from the
portal"): each case in the table and on the cards is washed in its surgeon's
portal colour (`washFor`) with a 5px bar of it down the left (`accentForCase`),
the surgeon written in it (`accentTextForCase`, `data-surgeon-ink`), the
hospital a badge (`data-hospital-badge`: RHH navy, Calvary teal outline), and a
key of the month's surgeons above (`data-surgeon-key`). **Tapping a surgeon in that key filters the list to their cases** (Brent, 13 Dec 2026; `data-surgeon-filter`, tap again or **All surgeons** — `data-surgeon-all` — to clear; the key keeps every surgeon the other filters allow). `ledger/surgeonFilter.test.jsx`. **Thani is a true sage and Gupta a darker basil in the tracker** (Brent, 16 Dec 2026 — the pale wash had made both the same mint): `TRACKER_COLOURS` / `surgeonColours` in `CaseTracker.jsx`, tracker only; the Cases page keeps the calendar colours. `ledger/trackerColours.test.jsx`. The Brainlab chip reads
the same way on every case — what was booked, then (admins) to bill / ✓
invoiced / to answer / No F2F / not billed — so "AIRO + Curve · not billed" on a
Calvary case and "AIRO + Curve · to bill" at the RHH. **The List line is never read
for navigation** (Berwick's anterior corpectomy was labelled AIRO + Curve because
its List line told the list ahead, "2. PLIF"): `withoutListLines` in
`systems.js`, used by `findNavigation` and `brainlabService`.
`clinicalPlan/navListLine.test.js`.

### Case billing from the usages (Brent, 10 Dec 2026)

"For the case billing for a usage, you have every price already listed in the
price lists so you should be able to know every individual usage price from
every single usage." **Office → Admin · money → Case billing**
(`{tab:'office', sub:'billing'}`, `pages/billing/CaseBilling.jsx`), shown only
when `guides.js?billing=access` answers 200 — an admin `mayUseDraft` lets in
(Brent alone); everyone else a plain 404, **even with `DRAFT_OPEN=on`**
(`mayUseBilling` in `api/_billingRoute.js`: prices are admins only).
`billing=month&month=YYYY-MM` and `billing=case&id=`; one bulk read of the
usage records, the memoised price book and one GET of `commission:rules`; a
month's answer kept a minute in the instance (`&fresh=1` skips it).
- **Pricing** (`src/billing/model.js`, pure, `model.test.js`): every line of a
  record's **current** items (so an amendment counts) that went to a
  distributor — not excluded, not held for review, and that distributor in
  `emailsSent` as a real send (tests do not count; lines not sent yet are
  counted, not priced). The code goes through `withListedCode` first (a misread
  code is put right, `codeAsRead` kept), then the hospital's list (`listsFor`:
  KT's RHH list at the RHH, its private list elsewhere; Device Boost → Device;
  DTBV → KT private) and, where the list carries a code more than once, the
  row whose **Price setting** fits the hospital (`settingClass`: "Public (RHH)"
  → RHH, "Private (PL)" / Calvary → private, "All" or blank → both). Amount =
  unit × quantity.
- **Flagged, never guessed** (amber on the screen, with the reason): not on
  the list, on another distributor's list, only the other hospital's price,
  blank / "-" / $0 / "no charge", two prices for one setting, no quantity, no
  list in the portal, and a code the list prices differently by **loan and
  consignment** (`by-supply` — the price should not change; the list is to be
  checked).
- **Our commission** is an estimate, TechnoMed's `tmRate` from the commission
  rules × list price, shown only where the rules say it plainly
  (`commissionRateFor`): Signus, E4, Globus (the Nuvasive row), Device by its
  Mariner / Shoreline / Boost words, Boost, KT cross links and connectors, DTBV
  (not for JPW, where the rules have two rates). Anything else has none.
- **The screen**: month arrows, totals (with commission where known), by
  distributor (tap to filter) and by hospital, cases as cards on a phone and a
  fixed-column table on a computer (date, surname, surgeon, hospital, systems
  — the list's Product range — amount per distributor, total); a case opens
  every line (`useBackLayer`); **Download as spreadsheet** (exceljs on the
  phone: Cases and Lines sheets). The stock preview's billing mock-up stays as
  a mock-up and says where the real one is. `api/billing.test.js`.

**Forecast from bookings** (Brent, 18 Dec 2026: "forecast what the likely
comms are based on the cases that are still yet to be done or billed … the
cases booked for next week which are decent billing cases with lots of multi
level PLIFs"). Case billing has two modes (`data-billing-mode`): **Billed from
usage** (as above) and **Forecast from bookings** (`BillingForecast.jsx`,
`billing=forecast&from=&to=`, ≤120 days, kept a minute): Next week / Next two
weeks / This month / This month and next. Every live booking in the window
(`casesBetween` in `_brainlabMonth.js`) is priced from its own usage when one
is in the portal (same surname, within a day — `priceCase`, exactly as above),
else estimated by `src/billing/forecast.js` (pure, `forecast.test.js`):
`learnModel` takes the last 600 usages priced the same way, per Case billing
distributor, kind of operation (`operationClass`: PLIF/TLIF, ALIF, ACDF,
corpectomy, fixation, other) and vertebrae spanned (`levelsFrom`); the median
of 3+ cases at those levels, else per level × levels, else the operation's or
the distributor's median, commission at its share of those cases. The kit line
decides the distributors (`distributorsForKit`, the Outrigger never). Totals,
by distributor, by week; each case says "from the usage", "done, no usage yet"
or "booked" and what the estimate rests on. Read-only.

### Stock on hand preview (Brent only, 22 Nov 2026)

"Wire in these stock on hand modules into my admin portal for now (not
visible by anyone else). I want to have a play with them and give feedback."
Admin → **Stock on hand (preview)** (under "Trying out"), shown only when
`/api/xero/info?action=stock-preview-access` answers 200 — `STOCK_PREVIEW_USERS`
(default brenton@; `mayPreviewStock` in `api/_stockPreview.js`), everyone else
a plain 404. `src/pages/admin/stock/StockPreview.jsx` lists the twelve
mock-ups (`claude.ai/artifact/DhntrzaARgzpwbwfSnnRmN`) and opens each from
`stock/screens/*.jsx` (lazy, its own chunk; phone screens in a 420px frame) —
ported from the mock-ups with the portal chrome dropped, responding to taps on
**made-up data**: no fetch, no storage, nothing saved or sent
(`stockPreview.test.jsx` holds that). Screens link to each other with `go(id)`
(stocktake → count → review). Shared colours in `stock/ui.js`. The open screen is held by `AdminPortal` (`stockScreen`), so the band's back arrow (and the phone's back) returns to the stock list, not the Admin hub; the band then names the screen. When the design
settles, the real thing is built properly and this preview is removed.

### Stock on hand (Brent, 10 Dec 2026)

The real thing, built from the preview's designs. **Kit → Stock on hand**
(`{tab:'kit', sub:'stock'}`, `pages/stock/StockGate.jsx`): a **draft** — only
people `mayUseDraft` lets in (`src/draftAccess.js`) get `?stock=access` 200,
the card and the screens; everyone else keeps "Stock take — not set up yet"
and the server's plain 404. Served from `api/guides.js?stock=` (access,
overview, log; POST set, add, take, unmatched, places — places admins only);
store `api/_stock.js`; pure rules `src/stock/model.js` (`model.test.js`,
`api/stock.test.js`, `api/stockAccess.test.js`). **No prices anywhere.**
- **Starting numbers: tray lists as full, then count.** Each implant line
  (`kind: 'implant'`, a code, qty > 0) of a saved tray list is that tray's
  stock and its **par** (`parFromLists`), at wherever the tray is now
  (`trayPlace` — a tray moved to RHH counts at RHH). Instrument lines are not
  stock. **A distributor's loan set (kit kind `loan`) is never counted** —
  ours only: consignment, TM sets, restock, erectors, office.
- **Places** (`DEFAULT_PLACES`, exactly): Calvary restock, RHH restock, Calvary
  lumbar erector, Calvary cervical erector, RHH loans corner, TM office; admins
  add more (`place|{id}` in `stock:meta`). They start empty; Add stock fills them.
- **Redis**: `stock:qty` hash, field `{loc}|{codeKey}` → `{qty, v, at, by}`
  (loc `tray:{kitId}:{tray}` or `place:{id}`; a tray field never written is at
  par, a place's is 0); `stock:meta` hash — `item|{key}` (a code only a place
  holds), `place|{id}`, `counted|{loc}`, `unmatched|{id}`; `stock:log` (last
  2000); `stock:take:{id}`; `stock:applied:{usage|resupply}:{id}` (SET NX, once).
  A read is two HGETALLs plus the kit room's (its par cached 60s per instance).
  Every write takes `stock:lock` (NX PX 5000), re-reads and compares `v`: an
  edit against an old number is a 409 with the current one.
- **Automatic, pooled per hospital** (`api/_stockHooks.js`, never throws, never
  holds the save up; off under vitest unless `STOCK=on`): `action=save` (not a
  test send) takes each coded, non-excluded item off that hospital — trays there
  holding it (fullest first), then its restock box, then its other places
  (`planTake`); what it cannot find goes on **Used, not found in stock**.
  `action=resupply-save` puts each line (less back-ordered) back — into the
  trays there below par, then the restock box (`planPut`); no hospital known →
  to be placed. Each logs with the case id (and surname — staff see it, the
  server log never does).
- **Screens** (`pages/stock/`): overview tiles per system (on hand, below par,
  out); a system's **Size grid** (screws by diameter × length, `parseSize`),
  **List** and **By tray**; a place filter; search over everything; any number
  tapped opens where it is with − / + / Set (`QtyControl`); **Add stock**;
  **Movements** (filter by system / place); **Used, not found** (take it from a
  place, or leave it); **Start a stocktake** (`StockTake.jsx`: choose → count,
  pre-filled with what is expected → each difference a reason chip + note →
  Save: one `stock:take`, the counts applied, the tray marked counted).
- **Never a mainland loan system** (Brent, 14 Dec 2026: "nuvasive is a loan kit so it should not exist there"): `counted` also leaves out any set whose system `inventory.js` marks `mainlandOnly` (Nuvasive, Globus, X-Core, Fortify, Citadel, REline, Northstar), whatever kind the kit room gave it.
- The preview (`admin/stock`) stays until this is settled.

### Commissions (Brent only, 15 Nov 2026)

"Build an auto commission pay calculator, based on the commission tables saved
in Dropbox … uses the Xero invoiced data … commissions paid on the 1st … for
all sales two months before." Admin → **Commissions**, shown only when
`action=commission-access` answers 200 — `COMMISSION_USERS` (default
brenton@; everyone else a plain 404, `mayUseCommissions` in
`api/_commissions.js`). Served from `api/xero/info.js` (`commission-*`).
- **When** (`src/commissions/schedule.js`): sales month M is paid on the 1st of
  M+2, or the next business day (weekend or Hobart public holiday,
  `isDayOff`); worked out **three business days before** (`calcDateFor`) by
  the morning cron (`commissionsDue`), or on the screen at any time.
- **Rules** (`src/commissions/rules.js`, seeded from the September 2026
  workbooks; edited on the screen, saved in `commission:rules` with a
  version): `ROWS` say which Xero invoice lines are which source (contact +
  words, specific first; Lateral Medical is TechnoMed's own sales of the
  Jackson/shoulder kits and beach chair masks to Calvary LV that month);
  `PEOPLE` give each person's rate, `base` (`tm` = TechnoMed's commission, the
  line amount; `sales` = the sales figure the line states) and Xero pay item.
  Mat: spine 1.5% of TM, Evomed 10% of sales, Novus 15% of TM, Lateral 1% of
  sales. Toni: Novus 15% of TM. Jeremy: J&J capital, Boost Ultrafibres, Mat
  Ortho — **no J&J trauma** (agency ending). Jeremy's pay item names are a
  guess until checked against Xero.
- **Sums** (`src/commissions/calc.js`, pure): each line's month from its words
  or reference, sales from "Sales of $X"; amounts on each pay item's total
  base, as the workbooks do. A late correction for an earlier month
  ("Additional AUG 2026 Comms") is paid once — lines already in an approved
  month are `counted` — and **only when it was raised after the previous
  run's date** (`calcDateFor(month − 1)`) and by this run's: a month's own
  commission invoices are raised the month after, and October once read
  September's Signus invoice (19 Oct) as a correction — $372k of "October"
  sales (Brent, 15 Nov 2026). `expected` rows with nothing are listed as missing.
  `calc.test.js` reproduces September 2026 exactly (Mat $12,546.44).
- **Boost in orthopaedic cases is Jeremy's** (Brent, 28 Dec 2026). Device
  invoices all Boost on one line, which reads as spine, so `MOVES` in
  `src/commissions/rules.js` lists each ortho case by invoice and Device
  billing doc (never a patient's name): the month it is paid in, and the row
  it comes off, if any. Since the surgeon split (below) moves go to
  `boost_ortho`, are applied in `peopleFor` (so a draft worked out again never
  applies one twice; applied keys join `run.counted`), a move's `doc` stops a
  later report paying that case again, and `onlyWithoutReport` makes a move
  stand aside once Device's report is uploaded (the split covers that case).
  The split replaces adding moves by hand; keep MOVES for cases on no report.
- **What to type into Xero** (Brent, 29 Nov 2026: "I need the total sales
  amounts for each section … AND the commission amount so I can enter the
  total amount into Xero which then uses the respective rate"): each person's
  "Pay run — enter these in Xero" box lists, per pay item, **Total sales**
  (`data-commission-sales`, the number typed into Xero), TechnoMed's
  commission where the rate is on that, the commission ($ and rate) and the
  sections with their sales — `payItemsFor(person)` in
  `admin/Commissions.jsx`, worked out from the run's lines so months approved
  before this show it too (`forXero` from `commissionsFor` is kept for the
  same reason but not drawn). **One figure for two rates** (same day: "I
  dont have a separate capital pay item in xero"): when a pay item mixes rates
  (Evomed implants 10%, capital 3%) the box adds "Enter in Xero's {pay item}
  (10%)" — `enterFor(commission, rate)`, the amount that at the pay item's own
  rate gives the same commission to the cent (`data-commission-enter`).
- **Boost by surgeon** (Brent, 28 Dec 2026). Device's invoice has one Boost
  line and no surgeon; Device's monthly report (Technomed Agent.xlsx) has one per
  case. On a draft run, **Upload Device's sales report** (`commission-boost`,
  read by `readSalesWorkbook`) keeps only the ABT- lines — billing doc, billing
  date, hospital, surgeon, code, sales, never the patient — at
  `commission:boost:{month}`, lines counted by **billing date**. Each line's
  TechnoMed commission is sales × Device's 12%; the surgeon's specialty from the
  editable list (`rules.surgeons`, `DEFAULT_SURGEONS` in
  `src/commissions/boost.js`, aliases as whole words — IBBET, PETERS-WILKE)
  decides: **ortho → Jeremy 20%, "Commissions Boost Ortho"** (row
  `boost_ortho`, never Mat; `until` on his rate ends it); **CMF → Mat 30%,
  "Commissions Boost CMF"** from 1 Jan 2027 (row `boost_cmf`, `from`), before
  that spine; **spine** stays in Mat's spine. Ultrafibres is split with it
  (Jeremy's old Ultrafibres 10% is gone). Spine is Xero's Boost figure less the
  rest, so the split always adds up to the invoice; the report's total and the
  difference are shown, never block. A blank or unknown surgeon is never
  guessed: it waits for **Choose…** (`commission-boost-assign`) and, like a
  month with Boost and no report, is a `blocker` — Approve is refused (409).
  `splitBoost` / `peopleFor` (pure) work a draft out again from `run.sources`
  without Xero. Rules saved before are brought up by `upgradeRules`. A rate
  entry may carry `from` / `until` (`rateActive` against the sales month).
- **Adjustments** (same day): on a draft, person, pay item, TechnoMed amount
  (negative allowed), rate, reason (`commission-adjust`, `addAdjustment` /
  `removeAdjustment`), kept on the run with who and when, carried through Read
  Xero again, shown on screen and as "Adjustment — reason · Added by …" in the
  workbook. One may name the Device billing doc it pays (`paidCase`): that line
  on a later report goes to nobody (`paidAheadBefore`, "Already paid").
  November 2026: Jamieson ($2,750 Boost, ortho surgeon) is split to Jeremy
  automatically (its move stands aside); Wilkinson's Aug case (INV-2019, doc
  93965466) is the MOVES entry, $456 at 20% — not to be added again as an
  adjustment. `src/commissions/boost.test.js` reproduces Mat
  $12,926.47, Jeremy $201.30, Toni $504; `api/commissionAdjust.test.js`,
  `admin/commissionBoost.test.jsx`.
- **Approve** files each person's workbook in Dropbox as before
  (`/Admin/Accounts/Finances/Commissions/{Mat|Jeremy|Toni} Commissions/
  … {Month YYYY}.xlsx`, `keep`) and locks the month. **Nothing is written to
  Xero payroll** — Brent enters the pay-item totals in the monthly
  unscheduled pay run on the Fortnightly calendar.

### Google Calendar

Service-account JWT signed inline with `node:crypto` `createSign` — no `googleapis` dependency. **The token is kept for its hour** (Brent, 11 Nov 2026: slow bookings, flat batteries): `getGoogleToken` holds it in memory and in Redis (`google:token:{who}:{scope}`) until five minutes before expiry, so a request no longer signs and waits on Google's token server first; off under vitest unless `GOOGLE_TOKEN_CACHE=on`. `handleBooking` reads the event, the no-usage mark and the loan log side by side. `getGoogleToken(scope)` in `api/_googleCalendar.js` is the single signer; `api/calendar/today.js` imports it with `CALENDAR_SCOPE_READONLY` and the write path uses `CALENDAR_SCOPE_WRITE`. Approved leave becomes an all-day event on `bookings@technomed.com.au` in Grape (`colorId` 3), with `end` shifted +1 day per Google's exclusive-end convention. `TodayView.jsx` reads that same calendar back and distinguishes leave from bookings by `colorId`.

**Every calendar day in the app is a `YYYY-MM-DD` string in Australia/Hobart,
produced by `src/clinicalPlan/week.js`.** Not a `Date`, and never the device's
locale. That module already anchors the week plan; the calendar view did not use
it and rolled its own, which is the whole of the "app gets the dates mixed up"
bug: the day was held as a `Date` and keyed with `toISOString()` (UTC) while the
heading beside it came from `getDay()`/`getDate()` (the device). In Hobart those
disagree for the first ten hours of every day — eleven in summer — so before 10am
the heading named one day and the events shown were the day before, and after
10am it agreed with itself again, which is why it read as intermittent.

If you add a screen that shows a date, use `todayStr`, `parseDateStr`,
`addCivilDays`, `mondayOf` and `weekdayName` from `week.js`. `TodayView.test.jsx`
pins the clock to 8am Hobart and to summer AEDT specifically, and the suite is run
under several `TZ` values — a screen that reads the device's timezone fails.

The week starts **Monday** everywhere: the plan, the fortnight anchor, and now the
calendar strip, which alone had started on Sunday.

`api/calendar/today.js` uses the same helpers for its window. It previously added
a fixed ten hours and called `setHours` on the result, which resolved against the
server's timezone (UTC on Vercel) and was an hour out from October to April.

### Usage scanning

Reps photograph a hospital "Record of Implantable/Rebatable Items Used" form; it is read by vision extraction, filed to Dropbox, and emailed to each distributor whose products appear.

`api/usage/agent.js` routes `scan` → `save` → `email` → `list` off `?action=`, in **one** serverless function. That is not stylistic: Vercel's Hobby plan caps a deployment at 12 functions and the app is now exactly at 12, which is also why `api/meetings/agent.js` is shaped the same way. Splitting these into the four separate files the spec describes needs a Pro plan first.

The domain rules live apart from the route so they can be tested and edited without touching the request handling:

- **`api/_distributors.js`** — the contact groups, the `DISTRIBUTOR_RULES` product→distributor patterns, the exclusion list (Floseal, TachoSil, Gelfoam, Surgicel and other haemostats — **dropped from a scan entirely** by `normaliseCase`, not listed as excluded; Brent, 5 Nov 2026; since 25 Nov 2026 also Surgiflo, Avitene, Evicel, Gelita, Hemopatch and Veriset, and **dropped from resupply papers too** in `normaliseResupply`), and `CLINICAL_TEAM_CC`. **Global Biomedica / Global BMD / Catenary are E4** (Brent, 25 Nov 2026: E4 distributes them in Australia; an E4 resupply had read BMD as another company). Rule order matters: `BOOST` must be tested before the generic Device match, and the allograft rules before anything matching a bare "global". This is the only file to edit when contacts or systems change.
- **`api/_usageCase.js`** — normalises an extraction into a case: Australian-order dates, Calvary/Royal Hobart → `CLV`/`RHH`, `x1`/`×4` quantities, surname extraction, and the `{Surname}_{DDMMYYYY}_{Surgeon}_{Procedure}_{Hospital}` folder name. The procedure there is a **label, not a description** (Brent, 5 Nov 2026): `procedureLabel` keeps only ACDF, ALIF, PLIF, TLIF, Fixation and Boost UF (Boost also from the items used), joined by `+` — e.g. `Hollis_05112026_Thani_ACDF_CLV` — else an acronym from the form, else two words. **The model's own `distributor` field is deliberately ignored** — `detectDistributor` re-derives it, because emailing the wrong company is worse than flagging a row.
- **`api/_usageExcel.js`** / **`api/_usagePdf.js`** / **`api/_dropbox.js`** — the usage sheet, photos combined into one PDF, and the `ALL SURGEON USAGE/SPINE/{Surgeon}/{Month Year}/{Case}` tree.

  The sheet is a **header block over a narrow item table**, not a wide grid. It
  was twenty columns with all seven case details repeated on every row so that a
  row would stand alone in a pricing workbook; on the phone it is actually opened
  on, that was several screens of sideways scrolling made mostly of the same case
  detail. Details now appear once, vertically, and the table below carries only
  what differs per item — about 105 characters wide against 380.

  Pricing, Rep Name, Manual Review Flag and Notes are gone as columns. Unit Price
  and the live Extended Price formula were the reason a row had to stand alone and
  were never filled in. `buildUsageWorkbook(caseRecord, items, { internal })`
  takes `internal: true` for the Dropbox copy, which is the only caller that
  needs the two facts those columns carried — see the invariants below.

  Distributor is a header line when every row shares one (every email attachment)
  and a column when they do not (the Dropbox copy).

Invariants worth preserving:

- **The rep who scanned it is recorded three ways.** Their name is a `Scanned by`
  line in the header block of the *internal* sheet (it was a column repeated on
  every row, and the Dropbox copy is the only place it belongs — a distributor has
  no use for it), they are the sender of the distributor email, and their `firstName` is
  appended to the matching booking on the calendar as `(Brent)` — `markAttendance`
  in `api/_googleCalendar.js`. That last one writes to the team's shared calendar,
  so it is strictly additive: it appends and never reformats, it is idempotent, and
  a day with two bookings for the same surname is **left alone** rather than
  guessed at. It runs in its own try/catch and is reported, never thrown — a
  calendar that will not take a title change must not cost the filing.
- **Everyone written on the form attended** (Brent, 9 Dec 2026: "Aimee
  had written Aimee and Ben … The portal overrode the planned rep attendees
  with just Aimee's name"). The reader's `repName` is every rep written on the
  form ("Aimee and Ben"); `staffOnForm` (`api/_usageCase.js`) turns it into
  roster first names, and `markAttendance({ firstName, firstNames })` records
  the scanner plus all of them through `attendanceTitle` in
  `_googleCalendar.js` — missing names join the rep bracket at the end
  ("(Aimee)" → "(Aimee/Ben)"), a bracket that is not our people is left alone,
  nobody is written twice. The names written on the form are who attended; only when none is written does the scanner count (`attendeesFor`). `api/usageAttendees.test.js`.
- **A test send goes to the signed-in user and nowhere else.** `testOnly: true` on
  the email action replaces every distributor recipient with `session.email`, drops
  the CC, marks the subject `[TEST]`, and says in the body who it would have gone
  to. The address is taken from the session and *never* from the request body:
  this attaches a workbook of patient identifiers, so an endpoint that mailed it to
  a caller-supplied address would be a way to walk that data out on one valid staff
  login. A test is also not written to `emailsSent`, so it cannot make a case look
  sent when the distributor has had nothing.
- **Nothing uncertain is ever sent.** `groupByDistributor` skips anything excluded, flagged, or without a resolved distributor. Held-back rows still appear on the Dropbox sheet — shaded amber, with a `Held back from email` line in the header block saying how many. That replaced the `Manual Review Flag` column and is the whole record that they did not leave the building, so it has to survive any further tidying of that sheet. A distributor's sheet never shades a row: it is built from items that already passed the filter, and amber would be telling them a transcription was uncertain.
- **The same patient's usage on the same day goes to a distributor once**
  (`earlierSends` in `api/_usageRepeat.js`, checked in `action=email`).
  Matthews, 6 Nov 2026: one form scanned twice, two cases with different folder
  names, Device's Boost desk emailed twice. A distributor that already had a
  usage for that surname and date from another case is **held** (`held: true`,
  shown amber, "Send to … anyway" sends with `confirmRepeat`); a real addition
  belongs in Amend, which sends a correction. Tests are never held.
- **Each distributor gets a case once** (review, 6 Nov 2026). `action=save`
  over an existing id keeps the *stored* `emailsSent`, `createdAt`,
  `createdByEmail` and `amendments` (a phone's stale copy used to wipe the
  record of a send), and once a real send has gone the `folderName` is frozen.
  `action=email` holds a distributor this case already went to (`held`, same
  "Send anyway" → `confirmRepeat`), claims each send (`claimUsageSend`, SET NX
  120s) so a double tap sends once, and merges results onto the record as
  re-read after sending. A removed record is 410 on save and email and never
  goes back on `usage:all`.
- **A case is filed once** (Brent, 6 Nov 2026: "is there already a folder in
  Dropbox?"). Before anything is written, `action=save` checks the portal's
  records and the Dropbox case folders for that patient and day
  (`caseFoldersOnDay` — names only in one surgeon's month folder, a deliberate
  narrow exception to the read lock, matching `{Surname}_{DDMMYYYY}_` so a
  differently-read procedure cannot hide it) and compares items by code, lot /
  graft number and quantity (`findDuplicate` in `api/_usageDuplicate.js`).
  Identical or nothing new → 409 `duplicate`, nothing filed or sent, and the
  review shows **AlreadyFiled** (Discard); something new → Amend the earlier
  case; a folder with no record → confirm. "It is a different operation"
  sends `confirmSeparate`, filed under `freeFolderName` (`…_2`) so it can never
  land in or overwrite an existing folder. A folder of exactly this case's name
  and no record is a retry of the same save and passes. After a save the
  screen keeps the case id, so a test then the real send update one case.
  **Filed but never emailed** (Aimee, 30 Nov 2026: signal dropped between
  filing and sending; her rescan hit "already filed" with no way to send):
  `findDuplicate` returns `earlier.unsent` (`unsentDistributors` — keys with
  items and no real send), and on an identical scan AlreadyFiled offers **Send
  the usage email now** (`data-send-earlier`) → `action=email` on the earlier
  case with this scan's pages; a distributor that already had it is held as
  usual.
  And **without scanning again** (Brent: "The scan is saved though so we can
  leave the hospital without double scanning?"): Past scans shows **Not
  emailed — send now** (`data-send-unsent`, from `unsent` on `action=list`) on
  such a case; `action=email` with no pages attaches the scan the portal filed
  (`{folder}_Usage_Scan.pdf`, only when in `filesSaved`, read with
  `downloadFile(path, { portalFiled: true })` — the rest of the usage tree
  stays locked).
  **I sent it myself** (Aimee, same day — she emailed it by hand):
  `data-mark-sent` beside it (admins or whoever scanned it) → `action=mark-sent`
  records each unsent distributor as `{ok, manual: true, sentAt, markedBy}` —
  nothing is emailed — so Send now goes away (no double send) and Ben's
  stock-take copy follows for a Signus case. The row then says "Sent by hand".
  **Remove duplicate** (admins, or whoever scanned it) takes a case off history,
  Still owed and matching — `removeUsageRecord`, kept under `usage:removed`,
  never erased; Dropbox and the email log are untouched.
- **The Boost tracking form is scanned on its own and goes to the Boost team
  alone** (Brent, 9 Nov 2026: one email to boost@ + ortho + spine
  marketing let the graft be processed twice). `device_boost` usage goes to
  `dl_spine_marketing` + `ortho` only, for resupply, labelled Boost. The form
  is a separate scan: **Boost tracking form** (`scan/BoostForm.jsx`) on the
  Done screen of a Boost case and as **Boost form** on its row in Past scans
  (`hasBoost` / `boostFormSentAt` from `action=list`) → `action=boost-form`:
  those pages only, to `BOOST_TRACKING` (`boost@device.com.au`, cc
  `admin@technomed.com.au`), "Boost tracking only – …", "for tracking only —
  not a usage … do not resupply" (`sendBoostTrackingEmail`); filed beside the
  usage as `{folder}_Boost_Tracking_Form.pdf` (`keep: true`); recorded as
  `emailsSent` key `boost_tracking`, once (409 unless `confirmRepeat`); a test
  goes to the rep only and is neither recorded nor filed.
- **Both Boost forms in one scan are split by themselves** (Brent, 13 Nov
  2026: "the allograft form for Boost should only be automatically emailed to
  the Boost tracking email and our admin email … the chargeable item form with
  the Boost sticker … goes to ortho@ Device etc for restocking"). Each page is
  read with `boostTrackingPages` (`api/_boostPages.js`); the case keeps
  `boostPages`. On `action=email` those pages are left out of every
  distributor's scan PDF and sent, once, to `BOOST_TRACKING` alone
  (`sendTrackingForm`, shared with `boost-form`; a test goes to the rep only),
  filed beside the usage. A graft read off the tracking form is dropped when
  the chargeable form also has a Boost sticker (`splitBoostReadings`), so it is
  restocked once. Scanning the tracking form on its own still works.
  **One scan, filed apart** (Brent, 14 Nov 2026: "scan everything in one
  scan … split the boost form off … store in Dropbox separately"):
  `action=save` files the usage scan **without** the tracking pages and the
  tracking form beside it as `{folder}_Boost_Tracking_Form.pdf` (in
  `filesSaved`, so the send does not file it twice). Review says "Boost
  tracking form found — page N". **The separate Boost form scan is gone from
  the screens** (Brent, 24 Nov 2026: "obsolete, as the portal automatically
  recognises and sends the boost usage to where it needs to be") — no card on
  the Done screen, no Boost form button in Past scans (`boostFormGone.test.jsx`);
  `scan/BoostForm.jsx` and `action=boost-form` remain, unreachable.
- **The DTBV allograft form is split off the same way** (Brent, 26 Nov 2026:
  "a similar set up to the boost emails … scan all items on the usage … the
  DTBV allograft form to go to Ben Reynolds, allograft@ and DTBV utilisation@
  plus technomed admin … automatically … Just to those email addresses").
  The reader returns `dtbvAllograftPages` per page; `splitDtbvReadings` /
  `splitFormPages` in `api/_dtbvPages.js` (pure, `dtbvForm.test.js`) keep them
  as `dtbvPages` on the case, drop a form page's graft when another page has a
  DTBV item, and keep them out of **every** other distributor's scan PDF. The
  DTBV usage email (`DISTRIBUTORS.dtbv`: dtbv.utilization@vifm.org,
  allograft@ktmedical.com.au, ben@ktmedical.com.au; its own `cc`
  admin@technomed.com.au replaces the clinical team copy) carries the usage
  pages **and** the form; with no DTBV item on the usage the form goes alone
  (`sendDtbvFormEmail`, key `dtbv`, once). Filed beside the usage as
  `{folder}_DTBV_Allograft_Form.pdf`, not inside the usage scan. The review
  says "DTBV allograft form found — page N" (`data-dtbv-pages`).
  **Recognised for sure** (Brent, same day: the form went to every
  distributor): the prompt's "exactly this shape" JSON had no place for
  `boostTrackingPages` / `dtbvAllograftPages`, so the reader mostly left them
  out. It now has them plus `pageType` (usage | boost_tracking |
  dtbv_allograft | other) and how to tell the forms apart; `saysDtbv` /
  `saysTracking` read either. And `looksDtbv`: in a scan of several pages, a
  page not called usage whose every item is a DTBV graft is the form.
  "Cancellous bone matrix" counts as DTBV without the letters CBM. DTBV need
  the full patient label on that form (TGA — Anna Ciabarra, 6 Nov 2026).
- **Loan stock must be marked LOAN** (Brent, 13 Nov 2026, after the Munro
  usage went to Device as consignment). The reader returns `stockMarking`
  per item (loan / consignment / ''); `action=scan` looks up the day's one
  booking for the surname (`findBookingFacts`, read-only, `supplyKit` = each
  system with its supply) into `caseRecord.bookingKit`. `loanStampFlags`
  (`src/usageLoanCheck.js`, shared) flags lines of a **Distributor Loan**
  system (matched by name via `inventoryFor`, or by distributor when that is
  the only system of theirs booked; never Boost) that say consignment or have
  no LOAN stamp. Review shows "Mark the loan stock LOAN" with Retake the
  pages and a tick; Send is disabled and `action=save` refuses until
  `loanConfirmed`.
  **The sheet says Loan or Consignment** (same day): `withStock` sets each
  line's `stock` at save — the form's marking, else the booking's supply for
  that system (Distributor Loan → Loan; Consignment / RHH Loan / Calvary Loan
  → Consignment; Boost is always Consignment — consigned to TechnoMed), a confirmed flagged line Loan. `buildUsageWorkbook` writes a
  "Stock" header line when every row agrees ("LOAN — distributor loan set"),
  a Stock column when they differ, nothing when no row knows.
  **LOAN read against a consigned system** (Toni, 19 Nov 2026: a Mariner
  case at RHH — consigned there — went to Device as loan). The reader's
  `stockMarking` counts **only TechnoMed's own stamps** — the red LOAN stamp
  or the blue CONSIGNMENT stamp (Brent, same day: the hospital's "Loan
  instruments/implants" box had been ticked) — never a tick box, printed
  label or handwriting; `stockConflicts` flags lines
  read LOAN whose system the booking has as Consignment / RHH Loan / Calvary
  Loan, and the review asks **Loan or consignment?** — **It's consignment**
  (`asConsignment`) or **It really is a loan** (`stockConfirmed`); save refuses
  until one is chosen. `findBookingFacts` now also looks two days either side
  when the form's day has no booking for the surname (the form was dated a day
  after the booking, so the kit came back empty).
- **The usage follows the stickers; the rep is asked only on a clash** (Brent, 16 Dec 2026: Freshney — consignment instruments, a loan bank of Global BMD cages from E4; "we tagged the implants as loan" but the usage said consignment, as the booking did; then "I dont want the rep to have to choose every time … only if theres an anomaly"). The reader now also counts LOAN / CONSIGNMENT written by hand beside a sticker (still never the hospital's tick box or printed labels), so such lines go as Loan (`stockFor`); the existing questions stay the only ones — LOAN on a system booked as consignment (`stockConflicts`, "It really is a loan") and a loan booking without the stamp (`loanStampFlags`). Every line going out as loan has a red **LOAN** stamp on its review card (`data-loan-stamp`). `stockGroups` / `withStockChoice` (pure, `stockChosen` lines left alone by both checks) are kept for a per-system choice, not drawn. `src/usageStockChoice.test.js`.
- **The surgeon must be one the portal knows** (Brent, same day: a case was
  read with the surgeon as the patient and the patient as the surgeon, and
  filed under a new surgeon folder named after the patient — "the portal needs
  to know that [the patient] is not a surgeon and should be able to tell that
  Thani is a surgeon because he's known to the portal"). `knownSurgeon` in
  `api/_usageCase.js` uses `normaliseSurgeon` from `parse.js` — the same
  `SURGEON_KEYS` and aliases the bookings are read with ("Dr Nova Thani",
  "Nova", "Thanni" → Thani; JPW files as `Peters-Willke`, its Dropbox folder,
  via `SURGEON_FOLDER`). `normaliseCase`: a known surgeon is spelled the
  portal's way; one of ours in the patient box with an unknown surgeon is
  swapped back (`namesSwapped`, said on review); any other unknown surgeon is
  `surgeonUnknown`. `recomputeCase` respells a typed surgeon. Review shows
  "not one of our surgeons — pick the surgeon" with a button per known
  surgeon, or a tick for a genuinely new one; `action=save` refuses an unknown
  surgeon (it would make a new surgeon folder) unless `newSurgeonConfirmed`. A
  record already saved wrong is corrected on read by `api/_usageFixes.js` —
  keyed by a SHA-256 of its old folder name, never the name.
- **What the form leaves out comes from the booking** (Brent, 2 Dec 2026: a
  usage filed as "…_UnknownSurgeon_Procedure_RHH" for a case the calendar had
  under Dubey). `findBookingFacts` (the day's one booking for the surname, ±2
  days) now returns `surgeon` and `hospital` too, and `fillFromBooking` in
  `api/_usageCase.js` (in `action=scan`) takes the booked surgeon when the form
  gives none or one the portal does not know (a surgeon of ours on the form is
  kept), and the procedure and hospital when blank; the folder name is worked
  out again and `fromBooking` lists what was filled — the review says "Not on
  the form — the surgeon and procedure are from the booking"
  (`data-from-booking`). `api/usageFromBooking.test.js`.
- **Signus usage copied to Ben for the stock take** (Brent, 30 Nov 2026:
  "From 4pm today until 7pm Friday 4/12/26 all Signus usages need to be sent
  separately to Ben, just with a simplified version of the excel spreadsheet",
  plus the week's Signus usages already sent). `api/_stocktakeCopy.js`: a
  case whose usage really went to Signus (not a test) since Mon 30 Nov 00:00
  Hobart gets one email to `STOCKTAKE_TO` (ben@ only, from the portal, label
  "Stock take") with a sheet of its Signus lines — details, then Reference,
  Description, Size, Lot, Qty, Stock (`stocktakeWorkbook`) — once
  (`stocktakeCopy` on the record, claimed as `signus_stocktake`). Sent right
  after `action=email`, and swept for any still owed from Past scans
  (`action=list`) and the hourly cron, under a shared ten-minute lock
  (`stocktake:sweep`). Nothing goes after `STOCKTAKE_UNTIL` (7pm AEDT Fri
  4 Dec 2026) — then this can be removed. Off under vitest unless
  `STOCKTAKE=on`. `api/stocktakeCopy.test.js`.
- **Tap a past usage to see its files** (Brent, 9 Nov 2026: "tap the usage
  from past scanned usages and see your scanned files"). In Past scans the
  case's name is a button (`data-open-usage`) that opens `scan/CaseFiles.jsx`:
  the record's `filesSaved` under its `dropboxPath` (scan, sheet, amended
  sheets, Boost tracking form), each opened through `action=open`, which only
  opens files the portal itself filed (`isPortalFiled`) — the rest of the usage
  tree stays locked. A PDF or photo is fetched from the temporary link into a
  blob and shown in Chat's `FileViewer`; a spreadsheet downloads; a link that
  cannot be previewed opens in a new tab.
- **Filed and sent in one request** (Brent, 30 Nov 2026: "It's a real
  problem being in low data wifi areas"; "as long as the changes don't affect
  functionality"). The phone's Confirm sends `send: {testOnly, note}` with
  `action=save`; after filing, the server runs the same `handleEmail` with the
  pages already in that request (`emailInline`) and answers `emailed` /
  `emailStatus` beside the save. The photos go up once instead of twice, and
  once they have arrived the case is filed **and** sent even if the phone then
  drops out. Everything else is the old path — same emails, holds, claims,
  tests to the rep only; a save without `send` emails nobody, and a phone
  whose server answers without `emailed` sends the second request as before.
  `api/usageSendOnce.test.js`.
- **Dropbox succeeds before any email goes out**, so a failed save is retryable without double-sending.
- **The distributor email carries two attachments**: the 20-column sheet of their
  own items, and the scanned form with every page merged into one PDF
  (`buildScanPdf`). Most distributors need the signed original for traceability,
  not only the transcription.

  The pages come **with the email request**, not out of storage, because nothing
  stores them — the record holds the transcription, not the photographs, and the
  PDF built during save goes to Dropbox and is discarded. So the scan reaches the
  distributor whether or not Dropbox is connected. A retry after the app has been
  reloaded has no pages to resend: the sheet still goes and `scanError` says the
  form did not, rather than leaving its absence to be noticed at the other end.

  Note what this means: the scanned form is one hospital sheet listing every
  system used, so **every distributor sees the whole form**. The *sheet* is still
  split — a distributor never sees another's line items, and there is a test for
  that — but the scan is not splittable. Raised and accepted deliberately. Emails record a per-distributor outcome and a single failure can be retried with `{ only: [key] }`.
- **The usage email is personal from both ends** (Brent, 17 Nov 2026, option B
  of the mock-ups, `claude.ai/artifact/KLFYtSx7me31Z5KwSrDgFg`):
  `api/_usageEmailBody.js` (pure, `usageEmailBody.test.js`) — the logo inline as
  letterhead, "Hi {greeting}," per distributor (`DEFAULT_USAGE_GREETINGS`;
  Signus is Jasper and Amanda, E4 Roy and the E4 team; edited in Admin →
  Supplier notices, stored as `usageGreetings` in `notices:settings`,
  `usageGreetingsFrom`), a panel of patient (surname only — added 19 Nov 2026,
  Toni via Brent: "so you don't have to look back at the subject line"),
  surgeon, hospital, date, their systems and item count, the rep's optional **Note to the
  distributor** (a box above Confirm on the review, `note` on `action=email`,
  escaped, 600 characters), and the rep's signature from `staffConfig.js`
  (name, role, phone, email) — no closing line before it (Brent, 18 Nov 2026:
  "Any questions, reply here…" was "a bit unprofessional"). Corrections and tests use the same layout, the
  correction line first, TEST at the top.
  **The note goes only to the distributors ticked under it** (Brent, 11 Dec
  2026: an "implant/explant" note reached Device's Boost-only email). A chip per
  distributor on the review (`data-note-for`, `data-note-to`); every implant
  distributor is ticked to start with, Boost and DTBV are not (`GRAFT_ONLY`,
  `defaultNoteFor` / `noteGoesTo` in `src/usageNote.js`); `noteFor` travels with
  `send` and `action=email`, and with none sent the server leaves the note off
  Boost and DTBV.
- **The subject spells the date out, and DTBV always says DTBV** (Toni,
  9 Dec 2026: "26th November 2026 rather than 26112026, due to filter/searching
  by month in email … some of the usage emails for DTBV have 'DTBV' or
  'CBM/DBM' in the email title, and some just have procedure"). `usageSubject`
  in `api/_usageCase.js` writes every usage email's subject (usage, correction,
  DTBV form, Boost tracking) from the folder-style name with spaces and the
  date as "26 November 2026"; a DTBV email gains "DTBV" and the grafts it
  carries (CBM, DBM — `dtbvWords`) before the hospital: "Sainsbury 26 November
  2026 Peters-Willke ACDF DTBV CBM DBM CLV". The Dropbox folder and the
  attachment names keep `{Surname}_{DDMMYYYY}_…`. `api/usageSubject.test.js`.
- **The rep on the review is the signed-in person** (Aimee, 7 Dec 2026: "form reads 'Aimee Vulmovich'" — the reader's guess at her handwriting, different every time): the review shows `repName` only (`data-rep-name`); the name read off the form is not shown.
- **Patient data never reaches a log.** Identifiers travel inside the Excel attachment; the usage email's panel carries the surname only (19 Nov 2026), never a first name, UR or date of birth. Error strings never interpolate extracted content — keep it that way when adding to this module.
- **The review's size box has the room** (Ben, 24 Nov 2026: a BMD cage's
  size "W … L … H: 13mm A: 8°" had to be scrolled across). Size sits beside a
  narrow Qty box (`data-size-row`, `minmax(0, 1fr) 76px`) and is a `GrowField`
  — a one-line textarea that grows to show the whole value; a typed newline is
  dropped. **Nothing on the review is cut off** (Brent, same day: Procedure
  and Lot number were chopped): every plain text `Field` is a `GrowField`
  (wraps, `overflowWrap: 'anywhere'` for long codes), Procedure has a full
  row (`wide`); dates, numbers and choices stay inputs. `usageSizeField.test.jsx`.
- **The whole save / send request stays under Vercel's 4.5MB** (Brent, 26 Nov
  2026: a usage scanned with its chargeable, Boost and DTBV forms stopped on
  "The string did not match the expected pattern." — Vercel's plain-text 413,
  which an iPhone reports as a JSON error). `filingPages` used to cap only the
  sharper copies, with every later page's reading copy on top; now the total
  is held to `BODY_BUDGET` (3.8M), and `fitPages` re-encodes the pages smaller
  if the reading copies alone exceed it. `readJson` turns a non-JSON answer
  (413, 504) into a sentence. Used by usage save, email, retry and resupply
  save. **Orthofix, Firebird, Forza and Lonestar route to KT Medical**
  (`DISTRIBUTOR_RULES`; a line reading only "Orthofix" had no distributor).
- **One graft read twice is one line; rebate codes are rebate codes; clips
  and glue are not on a scan** (Brent, 26 Nov 2026). `mergeDuplicateItems` in
  `api/_usageCase.js` (in `normaliseCase`): two lines whose reference is the
  other's lot, or two grafts (DTBV / Boost / allograft words) with the same lot,
  are one — the line with fewer review reasons, then more filled in, is kept
  and takes the other's size or lot where it has none; implants sharing only a
  lot are never merged. `cleanRebate`: a rebate is kept only when 3–10 letters
  and digits together and not the item's reference or lot (Calvary's form
  heads its left column "rebate code", and the reference was copied into
  both); the prompt says the same. Horizon / Weck clips and Dermabond are
  dropped like the haemostats, and so is **"Patient bone graft used"** (Brent,
  9 Dec 2026: autologous bone — also "patient's own bone", autologous,
  autograft; never an allograft, Boost or DBM line), on usage and resupply. `api/usageCleanup.test.js`.
- **Images are downscaled to 1568px client-side** (`src/pages/UsageScan.jsx`). That is both Claude's effective maximum resolution and what keeps a 3-page form under Vercel's 4.5MB request-body limit. Do not remove it and post full-resolution photos.

### Resupply scanning (Brent, 6 Nov 2026)

The Scan tab is one camera with a choice of what the paper is — **Usage |
Resupply** (`scan/ScanKind.jsx`, remembered per phone in `tm_scan_kind`;
`ScanTab.jsx` picks the screen). Tray restock and stock-take join that row
later. `ResupplyScan.jsx` reuses UsageScan's page helpers and `CameraSheet`.
**Both draw their capture step with `scan/ScanPages.jsx`** (Brent, 6 Nov 2026:
"keep it consistent … mimic the scan pages of Google Drive"): a white card
with a page-and-corners picture and one round shutter before the first page;
then a strip of thumbnails (number, ×, ‹ ›) ending in a dashed "Add page"
tile, one wide "Read N pages" pill and Upload. `NewScanButton` is the start
pill on both. UsageScan's local `Header` now wraps Shell's, so both tabs share
one header; the Usage | Resupply switch hides mid-scan on both. New scan
kinds use these — never a screen of their own.

What comes back after a usage — a delivery docket, packing slip, or the photo
E4 replies to the usage email with — is read (`RESUPPLY_PROMPT` in
`api/_resupply.js`, surname only as on the usage side), matched to the saved
usage case (`candidateCases`: the usage folder name as a reference beats the
surname, then date, surgeon, product codes in common; a case with none of that
distributor's items is never offered; matched outright only when named and
clearly ahead, else the person picks), and compared **by product code, never
lot** — resupplied stock has new lots (`compareResupply`: used, back before,
this paper, still owed; lines the case did not use listed apart as a top-up or
substitute). Device and Boost count as one company there.

Recording is `action=resupply-save` in `api/usage/agent.js` (no new function):
one key per resupply, **appended** to `resupply:case:{usageId}` — never a
field rewritten on the usage record, so two people cannot overwrite each other
— and claimed by the client's id (`claimResupply`, SET NX) so a double tap or a
retry saves once. The pages are filed **in the usage case's own Dropbox folder,
the way the team already names them**: `{Surname} {Distributor} resupply.pdf`,
`{Surname} partial {Distributor} resupply {n}.pdf` (`resupplyFileName`; the
second and later are "partial … n").
**Named by the portal, never by staff** (Toni and Brent, 20 Nov 2026: a
Boost resupply filed as "partial Device resupply 2"; "Don't let the staff label
things"). `resupplyNaming` in `api/_resupply.js` (pure, `resupply.test.js`),
from the names the team has used in Dropbox since 2020: `{Surname} {Supplier}
resupply` (all back in one), `{Surname} partial {Supplier} resupply` (the
first of several, still owed), `… partial … resupply {n}` (later ones),
`{Surname} remaining {Supplier} resupply` (the one that finishes it). Supplier
words: Signus, E4, Device, **Boost**, KT, Globus, DTBV. `familyKey` decides
Device vs Boost from each line (Boost words, else the usage item it pairs
with), else the usage's only kind; that key is the one recorded and counted
(`resupplyStage` counts owing per exact key — `itemsFor(…, { strict })` — so
Device implants never make a Boost paper "partial"). `comparisonFor` returns
`naming`; read, compare and save use it, and the review shows "Will be filed
in the case folder as …" with why (`data-resupply-name`) — no box to type a
name, and the supplier picker snaps to the settled supplier. Staff guide:
`docs/resupply-naming-guide.md`.
**Toni's three (20 Nov 2026).** *Black pages*: two Signus resupplies were
filed with page 2 pure black — the 2400 px filing copy; an iPhone short of
canvas memory encodes an empty canvas as black. `src/scanner/blankCheck.js`
(`looksBlank`, `release`) checks every sharp copy before use (`fileToPage`,
CameraSheet's `asItWillBeSaved`) and falls back to the reading copy, frees
each canvas once encoded, and refuses a blank reading copy; the server
refuses a flat page in `validatePages` (`looksLikeBlankJpeg` in
`api/_blankPage.js`: bytes per pixel under 0.03 on 400k+ pixels — the black
pages were 0.016, real ones 0.53). *Received stamp*: every filed resupply
carries "RECEIVED 20 Nov 2026 / UPLOADED BY TH" boxed in teal, top right of
page 1 (`stampLines` + `buildScanPdf(pages, { stamp })` in `_usagePdf.js`,
Hobart date, initials from the session; an uploaded PDF is stamped too).
*Nothing matched*: the review warns when no line on the paper matches that
supplier's items on the usage (`data-nothing-matched`) — an E4 photo of the
usage page had been filed as the E4 resupply.
**What came, not received, and the tracker (Brent, 18 Dec 2026)** — "If
the rep flags something as missing … the portal needs to … flag them in the
case tracker"; "Reps can write the words not received … the email should be
drafted and then the rep should be able to adjust. It's from the rep … admin
must be cc'd"; "treat a wrong item as such but also ask … to arrange a
collection of the incorrect implant"; "mark the resupply as incomplete until
EVERYTHING is resupplied"; "Toni should be able to edit the cells … as easily
as … excel". **From 1 January 2027 only** (`RESUPPLY_TRACK_FROM` in
`src/ledger/model.js` and `api/_resupplyNotice.js`); older cases as before; no
reminder emails. The reader also returns `notReceived` ("not received", "NR")
and `wrongItem` per line (`RESUPPLY_PROMPT`); `lineStatus` / `receivedQty` /
`lineFlags` in `api/_resupply.js`. The review has **What came**
(`LineStatuses` in `ResupplyScan.jsx`, `data-line-status`): Received / Not
received / Back order / Wrong item per line, one tap, the rep's choice final;
Wrong item picks which used item it should have been (`data-wrong-for` →
`wrongFor` / `wrongForName`); only received lines count towards the usage.
`resupply-save` stores each line's status and `awaiting` (`awaitingFrom`: each
usage item of that supplier still to come, `why` backorder / not-received /
wrong / not-sent), stamps page 1 "RECEIVED & CHECKED {date} / BY {initials}"
plus "N ITEMS NOT RECEIVED" / "N WRONG ITEMS" (`stampLines({ checked })`), and
for a not-received or wrong line returns a draft (`resupplyNoticeDraft`, pure):
to the supplier's usage contacts (`noticeRecipients`, from `_distributors.js`,
never the phone), cc admin@ always, the case and each line, collection of a
wrong implant asked for. The done screen (`NotReceivedEmail`,
`data-not-received-email`) lets the rep change subject and words, then
**Send** (`action=resupply-notify` → `sendResupplyNotice`, from the rep so it
is in their Sent, label "Resupply not received", once —
`resupply:notified:{id}`) or **Send a test to me**. **The tracker**:
`withScans` gives each 2027 distributor's resupply cell `awaitingCell` — "Waiting
on E4 resupply", "Still awaiting the BMD cage (BMD-…) (not received — distributor
told 21.1.27) from E4 to complete this resupply", "… — all back" — with a
`state` read by `cellState` → `distributorStatus`, so `isComplete`,
`resupplyOwed` and Resupply outstanding follow it; typed text wins. Real time:
every usage or resupply save and every notice bumps `ledger:scans:v`
(`SCANS_VERSION`), and the tracker's two-minute copy of the scans is keyed by
it (one GET). **Spreadsheet view** on a computer, the default there since 18 Dec 2026 (`ledger/SheetGrid.jsx`,
`data-view="sheet"`, Summary remembered in `tm_tracker_view`): every column of Toni's
sheet the viewer may see; click a cell and type, Enter saves and goes down,
Tab right (Shift+Tab left), Esc puts it back; the portal's words in grey
italics until typed over, clearing brings them back; each cell through
`ledger=save` against the value shown (409 → Use theirs / Keep mine).
The sheet keeps the Open button, the date and the patient fixed on the left while it scrolls right (`FROZEN` in `SheetGrid.jsx`; `borderSpacing: 0` separate borders, since collapsed borders do not move with sticky cells), every row the same height (two lines, the whole text in the cell's tooltip and edit box), each row in its surgeon's tracker wash with a bar on the left (`colourOf`, CaseTracker's `caseColours`). `api/resupplyNotReceived.test.js`, `src/ledger/resupplyTracking.test.js`,
`src/pages/resupplyLineStatus.test.jsx`, `src/pages/ledger/sheetGrid.test.jsx`.
**Past resupplies** (Brent, 16 Dec 2026: "a tracker in the resupply scanner
… look at resupply documents that were scanned into the portal … a bit like
the usage scanner"). **Past resupplies** under the Resupply scanner's start and
done screens (`data-open-past-resupplies`, step `history`, the phone's back
returns to the scanner) → `scan/PastResupplies.jsx`: every resupply scanned
(`action=resupply-list`, the newest 300 from `resupply:all` and their usage
cases, by MGET — `getResupplyListData` in `_redis.js`), newest first, each the
case (patient · surgeon, hospital, case day), distributor, **Partial / All back
/ Rest of it**, lines and back orders, who scanned it and when; a search over
every word (patient, surgeon, distributor, document, code) and chips per
distributor and stage; tapped open, its lines and **View the document**
(`action=resupply-open&id=` — the path worked out on the server from the
resupply and its case, `filedPathOf`, never sent by the phone; opened with
`portalFiled`). Rows from `resupplyRows` in `src/resupplyList.js` (pure,
`resupplyList.test.js`) — never a price. New resupplies keep `filedPath`.
**Usage forms scanned as resupplies** (Brent, 18 Nov 2026: "people are
scanning their usage with the resupply scanner"). The Scan tab **always opens
on Usage** — `tm_scan_kind` is no longer remembered; `saveScanKind` asks for a
kind for the next opening only (search → a resupply, sessionStorage). And both
readers return `documentKind` (usage / resupply / other; several pages only
when they agree, `documentKindOfPages`): the wrong one stops before review on
`scan/WrongKind.jsx` — "This looks like a usage form, not a resupply" — with
**Read it as a usage** / **Read it as a resupply**, which hands the same pages
to the other scanner (`ScanTab` `carry`, read at once), or carry on.
**E4's resupply is a reprint of the chargeable form** (Brent, 21 Nov 2026):
`RESUPPLY_PROMPT` says an E4 form printed or photocopied (not the original
with stickers) is `resupply`, and `normaliseResupply` never returns `usage`
for a paper whose distributor is E4 — it is not stopped as a usage.
**Matching to usage only** (Brent, 10 Nov 2026: "remove the owed items … the
previous system is in place … at this stage let's just match it to usage").
The **Still owed** list, `action=resupply-owing` and the Decisions "Resupply
owed" source are gone; the review and Done screens show **Matched to the
usage** — each used line "N on this paper ✓" or "not on this paper", and lines
on the paper that the usage did not have. `compareResupply` still computes
`owing` internally (stored as `owingAfter`); nothing shows it. The stock
review process is in the bookings doc — read it before building any more here.
**Matching was too strict** (Erin and Mat, 10 Nov 2026). Lines pair with used
items by `codeMatch` (identical, or a code read short or with/without the
maker's prefix, or the same digits) and, only where a code is missing, by
description (`pairLines`); each line to one item. A docket naming no patient
offers the distributor's cases from the three weeks before it (`recent case`)
and pushes cases over 45 days old down. **Find the case** on the review
(`action=resupply-find`, `findCases`: surname, surgeon or folder name over
the last 600 records) picks any case the scan did not offer.
A code with characters lost from the middle (`codesRelated`: same start, the
shorter's characters in order within the longer, at most four missing) pairs
**only when the descriptions agree too** (Mat, same day: "SEA-85-09" off an
obscured sticker for "SEA-85-0509"). **Amend can now correct the code of an
existing line** (`data-amend-code`); it was only quantities and new lines.

### The scanner

`src/pages/scan/CameraSheet.jsx` plus four modules in `src/scanner/`:

- **`opencvLoader.js`** — loads `public/vendor/opencv-4.13.0.js` (11MB, WASM
  embedded) once per session. Served from this origin, not docs.opencv.org, which
  is documentation hosting rather than infrastructure. The version is in the
  filename so `vercel.json` can cache it immutably for a year.

  **The handshake is the part that breaks.** The file ends `return cv(Module)`, so
  what lands on `window.cv` is a *thenable* whose `.Mat` does not exist yet and
  which resolves to itself. Three separate ways of getting this wrong all present
  identically — "Edge detection loading", for ever, on a device that downloaded
  the file perfectly:

  1. waiting for `window.cv.Mat`, which never appears on the thenable;
  2. seeding `window.cv.onRuntimeInitialized` before the script, which the UMD
     wrapper's `root.cv = factory()` discards;
  3. `resolve(module)` — the Promise machinery *adopts* a thenable, calling `then`,
     which hands back the module, which is adopted again, for ever. `delete
     module.then` before resolving is what fixes it.

  `npm run check:engine` runs the real file through the real handshake in jsdom
  and is the only check that catches any of this. Run it after touching the
  loader; a mock cannot see these.

  Never fetch the file to report progress. That was tried: response → chunks →
  Blob → `.text()` → `eval` is several copies of 11MB plus a 22MB UTF-16 string,
  and on a phone holding a camera stream it gets the tab killed — which presents
  as the camera not opening at all.
- **`documentDetect.js`** — Canny → `findContours` → **convex hull** →
  `approxPolyDP`, then `chooseCandidate` ranks every 4-gon over 20% of the frame.

  **Largest does not win, and must not.** The surface a page is lying on is always
  a larger quadrilateral than the page — a table shot from above, a cutting mat, a
  desk — and just as four-sided, so "largest" put the outline on the table with
  its corners off the edges of the picture. Nothing downstream could help: the
  answer was confidently wrong rather than noisy. Two rules, each with a fallback
  so an awkward frame still gets an outline rather than none:

  1. **A candidate enclosing a lighter one is the surface, not the page** — and
     "lighter" is judged against the enclosing candidate's *own border band*, not
     its whole interior. Most of a mat's interior **is** the page: measured whole
     it read 205 against the page's 208, three levels apart and useless. The band
     inside its border is the mat, at 168. The tone test is also what stops this
     preferring a form's inner print box, which is enclosed by the page but the
     same tone as it — without that, an older bug returns where the outline
     snapped to the heavy rule under a form's header.
  2. **A quad clipped by the frame edge loses to any wholly visible one**, because
     cropping to it would cut the form off whether or not it is the page.

  `chooseCandidate` is exported and unit-tested directly in
  `documentDetect.test.js`. The frame-edge rule has no other cover: a flat surface
  running off the picture leaves no closed contour, so the synthetic scenes cannot
  produce a clipped candidate at all. Three details are
  load-bearing and each fixed a real failure: the hull (print reaching a margin
  joins the border and made the outline a 16-gon), filtering on *hull* area rather
  than contour area (a border broken anywhere traces an open ribbon enclosing
  nothing, so the largest survivor became the region below a form's header rule),
  and ladders of Canny thresholds and approx epsilons because no single value
  spans a form on a dark bench and the same form on a white one.
- **`documentTracker.js`** — the anti-jitter, and the thing the rebuild was
  actually for. **Rewritten once already**: the first version averaged eight
  detections with linear weights and froze the outline below a 3% shift, and came
  back as "still sluggish and sloppy, deviates all over the place". All three
  faults were separate — a weighted mean puts four fifths of the outline where the
  page *was*; a wrong detection is blended in rather than rejected; and freezing
  then jumping is a worse artefact than the jitter it hides.

  Now: exponential smoothing whose gain rises with movement, gated by a jump
  filter, and no freeze. **The gain keys off direction, not distance** — that is
  the whole design. Keying it off distance is the obvious thing and it is wrong,
  because the detector's own noise moves its answer a long way *every* frame, so
  noise scores as movement and gets followed at the fast gain. `trackDrift`
  compares a smoothed delta *vector* against the smoothed *length* of those
  deltas: reversing noise shrinks the first and not the second, movement in a line
  keeps them equal. Kept per corner, because a page being brought closer moves its
  four corners in four opposing directions and an average across them cancels
  exactly as noise does.

  `jumpTolerance` (7%) and `jumpConfirmations` (3) were **measured, not chosen** —
  see the numbers in `documentTracker.test.js`. The detector's wrong answers land
  8–10% out, so the original 12% gate let every one through; and its wrong answer
  on a given scene is usually the *same* wrong answer, so at two confirmations it
  only had to appear twice in a row to be believed, at which point the outline
  snapped 8% onto it. Two → three took the worst jump from 8.34% to 0.10%.

  Also decides auto-capture: 800ms still, `minFill` of the most the page could
  cover, enough contrast — about 0.86s from acquiring a page to the shutter. The
  toggle in the camera view stays and gates it.

  **`minFill` has been wrong in both directions.** At 0.6 it worked only because
  the detector was locking onto the *table*, which filled the frame; the moment
  that was fixed, auto-capture stopped firing entirely, because a page held at a
  working distance covers about 28% of a portrait frame (and there `fill` is close
  to the raw area, since `most` is near 1.0). It is 0.25 now, consistent with the
  detector's own 20%-of-frame floor: nearly anything detected and held still is
  worth capturing, and a page half the frame's width is still about a thousand
  pixels across on a 1920-wide capture.

  A rejected outlier does **not** restart the stillness clock. Rejecting a
  detection as noise for drawing and then trusting it enough to make the shutter
  wait is incoherent, and it means a camera producing an outlier more often than
  every `stillForMs` can never auto-capture however still the page is held. A jump
  that is real confirms within three frames, and that path does restart it.
- **`cameraStream.js`** — one shared stream, module-level, held across pages. A
  component that stops its tracks on unmount re-opens the camera for every page,
  which on iOS is a stall and a second of black each time.

**Resolution is the first thing that makes a scan unreadable** (Bowes usage,
5 Nov 2026: filed at ~800x1100 px, about 100 dpi, sticker lot numbers
illegible). iPhone Safari has no full-resolution still from a web page, so the
page comes from a video frame, and the stream was stuck at 1920: `raiseResolution`
tried only the camera's maximum (4032), which an iPhone offers only as a 4:3
photo mode, so the shape check reverted it every time. It now walks
`WIDTH_LADDER` (4032, 3840, 3264, 2880, 2560, 2304) and keeps the first width
that keeps the shape — 3840x2160 on an iPhone — and asks even when
`getCapabilities` says nothing. The review screen measures the page
(`pageDpi` in `rectify.js`) and, under `MIN_READABLE_DPI` (150), says "Not
enough detail to read the stickers" with **Use the phone's camera** (the
existing photo picker, which on iOS offers the 12 MP system camera). Filed
copies are JPEG 0.92 (`FILE_JPEG_QUALITY`), and photos from the picker now keep
a 2400 px filing copy instead of being shrunk to the 1568 reading size.

**Android (Aimee's Samsung S25 FE, 5 Nov 2026) was worse, for two reasons.**
Asked for width alone, Chrome opened a 1920x886 stream — the screen's 19.5:9,
cut from the middle of the sensor, so the view was narrowed and a page got ~880
px across. And the full-resolution photo (`takeStill`, ImageCapture) was
discarded because its 4:3 shape did not match the video's. Now: where
ImageCapture exists, `constraintLadder()` asks for `aspectRatio: 4/3` first
(the sensor's native shape — crops nothing; iPhones keep the width-only
request), `stripSize` keeps a requested aspect when raising the width, and a
photo of another shape is used anyway, the outline carried across by the
centred crop between the two (`cornersOnStill` in `stillMapping.js`) before
the usual re-detection on the photo. `takePhoto` is told `fillLightMode: 'off'`
unless the torch is on — an auto flash over steel is glare on the stickers.
The camera hint shows which rule made an outline unsure (`unsureWhy`: one edge
faint / corner in glare / corners disagree) and the stream size, small, so a
screenshot says what the phone saw. The review's detail line should read
`photo` and several thousand pixels on Android; `best of 5` there means the
photograph path failed.

**The review's photograph is 2048 px at JPEG 0.88** (`EDITOR_IMAGE_DIM`). It
was 900 px at 0.7 to keep corner-dragging light, and stretched over a phone
screen it made a crisp 3024x4032 capture look as though resolution was lost
on the shutter. The filed copy never came from it — `asItWillBeSaved` warps
the full photo at `FILE_IMAGE_DIM` when the page is accepted.

**HD photo — the phone's own camera** (Brent, 5 Nov 2026: "pull out all the
stops"). A button on the scanner releases the portal's stream (an Android
camera app will not open while a page holds the camera — `releaseCamera`
*before* the click) and opens `<input type="file" capture="environment">`: the
phone's camera app, full sensor, its own autofocus, stabilisation and HDR — what
Dropbox's scanner uses. The photo is drawn the right way up at up to 4096 px
(`photoToCanvas` in `scanner/photoFile.js`) and goes through the **same**
`review()` step as a live capture (re-detection, flattening, the review), with
method `phone camera`. In HD, "Yes — scan it" and Retake reopen the phone's
camera inside the tap; "Back to the live scanner" re-acquires the stream.
`takeStill` now focuses once (`focusMode: 'single-shot'`, `FOCUS_SETTLE_MS`)
before `takePhoto` where the camera offers it, then goes back to continuous.
**Check the detail** on the review opens the page as it will be filed
(`asItWillBeSaved().full`) at its own pixel size, to pan across the stickers
before anything is filed or sent.

Two constraints here were learned the hard way and must not be undone:

- **Never request a width *and* a height.** An iPhone has several rear lenses at
  several native aspect ratios; asking for a shape it does not have is satisfied
  by cropping the sensor or picking a longer lens, and the preview comes back
  magnified with a form that will not fit in it. Hint one dimension (`width:
  {ideal: 1920}`) so a sharp mode is chosen, never both.
- **The engine must never gate the camera.** It loaded behind a full-screen
  "Starting the scanner…", which on a hospital connection is most of a minute of
  nothing moving and no way to take a photograph. It now downloads with a
  progress chip and a 45s deadline while the shutter works throughout; without it
  there is no outline and the whole photograph is kept.

The first camera permission prompt is browser-enforced and cannot be removed from
the app. What the code guarantees is one `getUserMedia` per session — the prompt
is per page load, so on iOS a standalone PWA launch will ask again unless the site
is set to Allow in Safari's settings.

**The shutter only fires by itself on an outline it is sure of** (Aimee's
stainless bench at RHH, 4 Nov 2026). `detectDocument` returns `confident`:
every measurable side has a clear step under it (`weakestSide >= 0.65`), or
the weak side is busy with print rather than empty (`filledSide >= 0.9`, a
page printed to its border). Wrong answers on the steel scenes all had an
empty side (0.14–0.64); right ones 0.71 and up. The tracker needs the last
three detections confident (`sureFrames`); otherwise the reason is `unsure`,
the outline is drawn dashed, and the person taps. The bench now has six steel
scenes (`paintMetal` in `scenes.js`: brushing, gradients, seams, reflections,
glare), counts wrong outlines the shutter would take, and runs 40 noisy frames
per scene through the real tracker — it fails on any wrong auto-capture.
Two more rules make an outline unsure: a corner in near-white glare
(`cornerInGlare`), and another good candidate for the same page (three corners
agreeing) putting the fourth somewhere else (`disputed`) — on a clean frame
every method agrees to a pixel; where glare erased an edge they disagree about
the corner it hid.

Finding the page on steel (same day):
- **The bright-region fallback closes before it opens** (`REGION_CLOSE`).
  Without it a form's printed rules cut the paper into strips and the region
  search never saw a page — which is why it never rescued a shiny bench.
- **`refineQuad` re-fits a nearly right outline**, run (twice) on any
  candidate with a weak side, at most `MAX_REFINES` distinct seeds a frame.
  Each side is searched along its normal for the nearest point where the
  inside matches the paper's tone and the outside is darker *and stays darker*
  — medians of six pixels, so a printed rule drops out and glare (brighter
  than paper) never qualifies — then a robust line (`robustLine`) through
  those points, so a seam crossing the side is one outlier. Re-fitted quads go
  through the same tests and ranking as everything else.
- **Samples under near-white glare are not counted** in `edgeSupportDetail`
  (`GLARE`), like a side along the frame's edge. Its softer halo was tried and
  rejected: it excused real sides on pale steel and cost steadiness.

`scripts/scanner-stress.mjs [count] [seed] [detector]` makes random stainless
benches (position, size, angle, streaks, seams, reflections, glare) and runs
each through the real detector and tracker. On 200 scenes (seed 42): 142
outlined correctly and 115 captured by themselves, against 104 and 87 before
this work, **with 0 wrong auto-captures** — the number that must stay at zero.
Pass another detector file as the third argument to compare.

A Hough line-pairing approach was tried for glare-broken edges and removed: it
more than doubled detection time and found no page the contours missed.
`scripts/scanner-diag.mjs "<scene>"` lists every candidate considered.

**Detection runs at 240×180 on every second frame**, and low is deliberate: a page
border survives downscaling and a form's printed table rules do not, so the small
frame is *more* accurate as well as four times faster. Every third frame was a
third more latency for very little — detection measures about 2ms.

**Do not restore the early exit from the Canny ladder.** It used to stop at the
first threshold that found any quadrilateral, reasoning that this was the most
selective one that could and there was nothing to gain by looking further. That is
wrong whenever a frame contains two candidates, and it was the single largest
cause of the outline jumping about: on the tilted-bench scene one rung found the
page (1.3px out) and another found something 25px out, whichever fired first
flipped with the sensor noise, and comparing their *areas* would have picked
correctly every time — the wrong candidate was the smaller. Removing the exit took
accuracy from 8/15 to **12/15** and that scene's frame-to-frame jump from 13.5% of
frame width to 0.06%.

A previous-frame coherence bonus was tried alongside it and **deliberately
removed**: it changed no outcome on any of the twelve scenes, and a rule that
biases selection toward the last answer can only create stale locks. The ladder
fix was the whole of it.

Treat that bench as a regression check, not as evidence about real performance.
The hand-written detector it replaced scored 11/15 there and was unusable on an
actual phone — single-frame accuracy on piecewise-flat synthetic renders turned
out not to predict either temporal stability or Canny's behaviour on a real
camera frame.

**Reading is per page, in parallel, at medium effort** (Brent, 6 Nov 2026:
"cut it to 15-20 seconds"): `readForm` in `api/usage/agent.js` sends each
page as its own request at `USAGE_VISION_EFFORT` (default medium), joins them
with `mergeExtractions` (header from the first page that has each field, items
in page order), and re-reads a page at high effort when its answer is
unusable or truncated. `USAGE_FAST=off` restores the single full-effort read.
`maxDuration` for the usage function is 120s (Vercel Pro).

The vision call uses `claude-opus-5` (first pass at medium effort, see above), streaming (a slow extraction would otherwise hit the HTTP timeout), overridable via `USAGE_VISION_MODEL`. `budget_tokens` and `temperature` are rejected on this model family — don't add them. `maxDuration` is set to 60s in `vercel.json`; a very long form on a slow connection can still exceed it, which needs a Pro plan (300s).

### Timesheets

Fortnightly timesheets under Payroll → Timesheets, submitted to Xero AU Payroll and approved by Brenton or Erin in the Admin portal.

**`FORTNIGHT_ANCHOR` in `api/_fortnight.js` is the single source of every pay period.** It is `2026-06-15`. The spec said "Monday 16 June 2026", but 16 June 2026 is a Tuesday; Monday→Sunday is the load-bearing shape (it drives the grid, the Xero `NumberOfUnits` ordering and the Sunday deadline), so the anchor is that week's Monday. Changing this constant shifts every period — do it deliberately.

- **`api/_fortnight.js`** — all period maths, on UTC date-only strings so no server timezone can shift a boundary. "Today" is AEST (UTC+10), matching `api/calendar/today.js`.
- **`api/_payItems.js`** — `CATEGORY_RULES` maps Xero earnings-rate *names* to categories, ordered most-specific-first: the two Toni rates must be tested before the generic `/ordinary/`, or she would get the wrong rate. Earnings rate **IDs always come from Xero**, never hardcoded. An unrecognised Xero rate is surfaced as `kind: 'other'` rather than hidden, so a new rate shows up instead of silently going missing.
- **`api/_timesheetValidate.js`** — totals and validation. `src/pages/Timesheets.jsx` mirrors `computeTotals` so the running total a staff member sees is the number that gets validated; **change both together.** A `unit: 'count'` category (call-in allowance) must never add to the hours total.
- **`api/_timesheetXero.js`** — `NumberOfUnits` has **one value per day of the period, so 14 for a fortnight.** The spec's example showed 7; a 7-value array silently drops the second week. Length is derived from the period rather than written down.

**No per-day limit.** Staff enter the hours they worked; the old "over the 7.6h
standard day" warning and overtime nudge are gone (Erin works 8-hour days).
**Hours over a full-time contract become TOIL**: `src/timesheetRules.js`
`toilOverflow`, for roster rows with `contract: { fortnightHours: 76,
overflowToToil: true }` (Aimee, Ben, Mat). Ordinary hours over 76 less approved
leave move to `toil_accrued` from the end of the fortnight back; double time
entered stays double time. The screen shows the split before submit and the
server applies the same function on submit (idempotent).
**Asked on submit, not flagged per day** (Brent, 14 Nov 2026: "staff hours
are very variable … submit hours and then the portal automatically ask them
if they are under hours, if they would like to take TOIL, or if they are over
hours if they would like to add TOIL"). For everyone who earns TOIL,
`fortnightBalance` (`src/timesheetRules.js`) compares ordinary hours + leave
+ TOIL taken with the contract — `contractFor` now also derives one from a
work pattern (Toni: 5.5 × 3 days = 33h). The review screen shows
`FortnightQuestion`: **over** → "Bank Xh as TOIL" or "Keep as paid hours"
(`bankToil: false` on submit skips `toilOverflow`); **under** → "Take Xh
TOIL" (up to the balance less TOIL already on the sheet; `spreadShortfall`
puts it on the days furthest short of the usual day, earliest first) or
"Leave it short". Submit waits for an answer. To Xero: banked TOIL is the
TOIL Accrued line on the timesheet; TOIL taken goes as TOIL leave
applications on approval (`sendToilTaken`).
**TOIL is the default; the alternative is asking Erin for overtime** (Brent,
29 Nov 2026: "The staff member needs the option to bank the hours as TOIL and
this is the default option. Otherwise they must request approval for overtime
from Erin which she will then approve at the time of entering time sheets").
Over the fortnight, **Bank Xh as TOIL** shows chosen from the start (Toni's
first TOIL kind, admin) and Submit needs no answer; the only other button is
**Ask Erin to approve Xh overtime** (where the person has double time). **Keep
as paid hours is gone** — the server banks the excess even when an older screen
sends `bankToil: false` (`timesheetLeave.test.js`). Under the fortnight is
unchanged: Take TOIL or Leave it short, and Submit waits for that answer.
**Or overtime at double time, approved by Erin** (Brent, 14 Nov 2026): over
the fortnight, a third button "Claim Xh overtime (double time)" (only where
the person has the `overtime_double` pay item) — `overtimeOverflow` moves the
same hours to double time, submit sends `overflowAs: 'overtime'`, and the
record carries `overtimeClaim` (`status: 'pending'`, `moved` per day). Admin →
Timesheets shows it (`OvertimeBlock`): **Pay as overtime** or **Bank as TOIL
instead** must be chosen before Approve (`overtime` on `decide`, 400
otherwise); banking runs `overtimeToToil` — only the claimed hours move, on
the same days — and the approved Xero timesheet carries the result. April is
casual (no contract, no `earnsToil`) and is never asked.

**Each person's pay, confirmed (Brent, 14 Nov 2026)** — `PAY_OPTIONS` in
`src/payOptions.js`, every row `reviewed`, now **always applied** and, since
15 Nov 2026, **alone** — the Xero pay template no longer narrows a confirmed
row (`templateDecides` only for someone without one). Brent is tidying the
templates down to Ordinary Hours: on-call, call-ins, TOIL and overtime come in
on the timesheet (on the template they added a second line every pay run —
Mat's carried a fixed 62h on-call), and commissions only in the monthly
unscheduled pay run. `comparePerson` now flags any of those still on a
template, and Ordinary Hours missing from one.
**Except call-ins and on-call** (Brent, 29 Nov 2026, after Mat's submit was
refused: `Earnings Rate "Call in" does not exist or is not valid for
timesheets`): Xero takes a timesheet line only for a pay item on the person's
template, so "Call in" and "On Call Hourly Rate" go on the template (no units)
of everyone paid them (`onTemplate` / `TEMPLATE_ALLOWANCES` in
`_payrollCheck.js`, from `paysCallIns` / `paidOnCall`); the check flags them
missing and no longer says to remove them. TOIL, overtime and commission stay
off. **Approval tries every line again** — a pay item refused at submit is
sent on approval, dropped only if Xero refuses it again (`refusedRateIds` is
then the approval's), and a note says when one refused at submit was taken.
**Every timesheet post is logged** (`xeroAttempt`, Redis `timesheet:xerolog`,
last 200: pay item names, units per day, update or new, Xero's answer — off
under vitest unless `XERO_LOG=on`), read by admins at
`/api/timesheet/agent?action=xerolog`.
**What Xero's API refuses goes on the payslip** (Brent, 29 Nov 2026: "I
don't want these alerts coming up it should work seamlessly"). Claude in
Chrome found the cause: the live "Call in" (`bdee0ebc-…`, Allowance, $250 per
"Call ins") is a rate Xero converted from the old overtime "Call in Spinal"
(internal flag `hasEarningsRateTransitioned`), and the payroll 1.0 API refuses
it on a timesheet although Xero's own screen takes it (a call-in typed there on
Aimee's 16–29 Nov draft saved). So at approval every pay item still refused,
or never sendable (`timesheetOk` false), is put on the person's **draft
payslip** as an earnings line (`payslipItems` → `addEarningsToPayslip` /
`earningsLinesFor` in `_timesheetXero.js`: Xero's lines kept, never a second
line for a rate already there, read back after posting), recorded as
`payslipExtras`; with no draft pay run yet Admin → Timesheets' pay-run
checklist offers **Add to payslip** / **Added by hand ✓**
(`action=payslipextras-post|-done`). A salaried person whose only lines are
refused (Mat with call-ins only) gets no Xero timesheet (`allowEmpty`,
`xero.skipped` with `refusedRateIds`). The old "… add it in the pay run" note
is no longer written, and older records' copies are hidden (`shownWarnings` in
`src/timesheetFlags.js`). A line typed by hand in Xero for a refused rate is
dropped from the timesheet by the update and goes on the payslip instead.
**Then fixed at the source** (same day, Claude in Chrome on Brent's
approval): the converted rate was renamed "Call in (old)" and archived, and a
fresh **"Call in"** made (`0fc0c5e4-ab6b-465e-ab40-14f3087de97f`, Allowance,
Tasks, $250 per "Call ins", not transitioned) and put on Ben's, Aimee's,
Mat's and April's templates in its place. The portal finds it by name, so
nothing in code names either ID; approval reads the pay items fresh, and its
update replaces every line, so a hand-typed old-rate line on a draft goes. The
payslip route stays as the backstop.
**Later on 29 Nov 2026 (Claude in Chrome, Brent: "fix it all")** — the Xero
log showed the template is *not* what decides a line: Ben's 55h "On Call
Hourly Rate" was taken with it off his template, and Aimee's new "Call in"
(`0fc0c5e4-…`) was still refused with it on hers (same type, Tasks, as on-call;
only the unit differs). So `comparePerson` now requires only ordinary hours on
a template, and a fixed-amount allowance on one (Aimee's Motor Vehicle
Allowance) is not a problem. Call-ins still reach pay through the payslip
route. Also fixed: `getAllTimesheets` de-duplicates `timesheet:index` (a race
in `saveTimesheet`'s lrem+lpush had every approved record, and its payslip
extras, listed twice) — and since 13 Dec 2026 by person and fortnight too,
because approval saves one record under both the submitted and the approved
key (Aimee's and Mat's call-ins were still listed twice; `timesheetIndexTwice.test.js`); leave types are read from **`/PayItems`** — payroll
1.0 has no `/LeaveTypes` (404), which had left TOIL with no id (Mat's TOIL
taken); the approval note compares refused items by pay item, not rate id
(the swapped Call in made Aimee's say "accepted" when it went to the payslip);
and a salaried record whose only extras were refused says so.
**Every timesheet's hours go to Xero, salaried staff included** (Brent,
29 Nov 2026: "staff (even salaried staff) MUST be able to submit hours …
aiming for the 76 hours per fortnight … over or under … take TOIL and add
TOIL"; then "The hours must go to xero. Like a timesheet!"). This reverses
the 15 Nov rule that kept a salaried person's ordinary hours in the portal:
`buildTimesheetLines` ignores `salaried` now, and `payslipItems` no longer
skips ordinary hours. Over 76 is banked as TOIL (moved off ordinary to TOIL
Accrued by `toilOverflow`), under 76 is made up with TOIL taken (a TOIL leave
application on approval) — the same question as everyone's. A submit where
Xero refuses every extra still goes through (`allowEmpty`), and the dry run
shows what was recorded (`recorded`, `data-dry-run-recorded`).
`api/salariedSubmit.test.js`.
**The portal makes the draft pay run** (Brent, 29 Nov 2026: "Staff submit,
Erin approves, Draft pay run written and submitted from timesheet upload,
Brent approves draft pay run and executes pays"; due Monday 12pm, paid
Tuesday). `api/_payRun.js` `advancePayRun(periodStart)`, run after every
approval and by the hourly cron (`job=payrun`, `12 * * * *`, for the fortnight
most recently ended and the current one), state in `payrun:{start}`:
**waiting** — until every `hasTimesheets` person's record is approved or
cleared (`readiness`), or the deadline has passed with nothing left waiting for
Erin (anyone missing is named); **made** — a DRAFT pay run already in Xero for
that period is adopted, else `POST /PayRuns` on the pay calendar of an approved
person's employee record, refused (and Brent emailed once) if Xero makes it for
another period; then every approved record's banked TOIL accrual and
`payslipExtras` go on the payslips; **told** — Brent emailed "Draft pay run
ready in Xero" (`sendPayRunEmail`, `PAY_RUN_EMAIL`, no pay amounts); while it
is a DRAFT anything not yet written is tried again hourly; **finished** — once
he has POSTED it, every banked TOIL balance is read back
(`checkToilBalance`) and he is emailed only on a mismatch. The portal never
posts or pays. Approving every timesheet before the pay run is made is what
puts them in it — the portal makes it only after. Off under vitest from the
approval path unless `PAYRUN=on`. `api/payRun.test.js`.
**From Claude in Chrome's audit of Xero (15 Nov 2026):** rates are matched by
Xero's **exact names** first (`EXACT_RATE_NAMES` in `_payItems.js`) and
**archived rates are never used** (an archived "Double time" was 1×, "Call in
Cranial/Spinal" and "Time off in Lieu (TOIL)" would catch a loose match);
leave types likewise (`LEAVE_TYPE_NAMES` in `_xeroClient.js`: "Annual Leave",
not "Annual Leave PT"; "Personal/Carer's Leave"; "TOIL"; archived skipped).
Toni's TOIL taken goes to "TOIL - Admin" (`toilLeaveType` in staffConfig).
**Salaried staff** (`salaried`: Ben, Aimee, Mat) never have ordinary hours on
the Xero timesheet (`buildTimesheetLines({ salaried })`) — they would replace
the salary line and pay by the hour; with nothing on top of the salary no Xero
timesheet is made (`xero.skipped`, approval skips Xero), and a leftover Xero
timesheet for the fortnight is warned about. **Banked TOIL does not reach the
Xero balance by itself** (every TOIL leave type is no-auto-calc): approval
records `toilAccrual` (`toilToAccrue`, per Xero leave type) and **writes it
onto the draft payslip itself** (Brent's amendment, 15 Nov 2026:
`addToilToPayslip` in `_timesheetXero.js` — the draft pay run for the period,
the person's payslip, a positive manual `LeaveAccrualLines` entry per TOIL type
(TOIL, or TOIL - Admin / TOIL - Science for Toni), Xero's own lines kept
(`accrualLinesFor`), never a second line of a type already there, read back
after posting; the balance before is kept). With no draft pay run yet, Admin →
Timesheets (`PayRunChecklist`) offers **Add to payslip**
(`action=toilaccrual-post`) or **Added by hand ✓** (`action=toilaccrued`);
once the pay run is posted, **Check the balance** (`action=toilaccrual-check`,
`checkToilBalance`: before + banked − TOIL taken on that timesheet) flags a
mismatch in red. Writing the payslip needs the `payroll.payslip` scope the
connection already asks for. **Salaried staff** (Ben, Aimee, Mat): their draft
payslips show the full salaried fortnight — no Ordinary Hours from the
timesheet, extras on top, leave does not reduce it (acceptance test 7). It
also says when a **draft pay run already existed** at approval
(`draftPayRunFor`, read-only) — Xero only includes timesheets approved before
the draft was made. Erin: ordinary, time and a
half (odd Saturdays), double time, TOIL — 24h a week, days vary, `earnsToil`,
approves her own. Toni: admin and science ordinary (ad hoc, mostly admin),
double time, TOIL in either — on "Bank as TOIL" she picks admin or science
(`toilInto` on submit → `toilOverflow({ into })`). Ben, Aimee: ordinary, double time, TOIL, call-in, on-call. Mat
(director by title only): the same without double time — not in his contract
(15 Nov 2026), so he is offered TOIL or paid hours, never the overtime claim. April
(casual): ordinary, call-in, on-call (`paidOnCall`). Jeremy is salaried — no
timesheet. **A call-in is $250 however long** — the "how long were you there /
double time past five hours" step is gone.
**The 2027 contracts** (Brent, 28 Dec 2026; Erin's contracts for Mat from
1 Jan, Ben and Aimee from 8 Jan 2027). **Call-outs $450** (up to five hours;
hours past five typed on Overtime — Double that day): `callOutFrom` on the
roster row, `src/callOuts.js` — the call-in row is tapped as before and
`splitCallOuts` moves the days from that date onto the Xero rate **"Call-out
($450)"** (category `call_out`, `hidden`, in `PAY_OPTIONS`) on submit and on an
approval with edited hours; April stays on "Call in" ($250). Without that Xero
rate nothing moves and the record warns. **TOIL two for one**: the contract
`toil2027(from)` (`toilRate: 2`, `toilRateFrom`) — `toilOverflow` banks
`hours × toilRateOn(contract, day)` on each day it takes hours from, `moved`
keeps `banked`, `undoToilOverflow` takes the banked figure back off; overtime
claimed at double time still moves hour for hour. **Mat has overtime** from
1 Jan 2027. **Commission rates by sales month** (`from` / `until`, `rateActive`); Mat's are `MAT_RATES_2027` in
`src/commissions/rules.js` — spine 1.5% to Dec 2026, the Transition Support
Payment 3.25% of TechnoMed's spine commission for 2027 sales, Evomed to Dec
2026, **KLS Martin** 35% (new row `kls`) from Jan 2027, Boost CMF 30% from
2027, Novus 15% and Lateral 1% unchanged — put into saved rules on read by
`withMat2027` (inside `upgradeRules`, `applied: ['mat-2027']`). Not automatic
(done by hand on the run): the 45% KLS step-up past $88,500, bipolar 35% of
margin, Novus and Lateral new business (Lateral 2% of sales), Lateral
headlights, the 2026 Stryker bonus. `src/contracts2027.test.js`.
**Public holidays** (`src/publicHolidays.js`, Hobart's, computed; `EXTRA` for
one-offs): paid at the usual hours, no special rate — staff enter them; marked
"Public hol." on the grid. **On call runs through
them** (`weekendHours`): from 17:00 the last working day before a run of days
off to 07:00 the first working day after — a long weekend to Tuesday 07:00,
Easter Thursday evening to Tuesday morning, a midweek holiday 7 + 24 + 7.
**No pre-fill** (Brent, 15 Nov 2026: "staff will be changing every day anyway"): a new timesheet opens empty; a public holiday in the fortnight is named in a note and marked on the grid.
**Erin's approvals**: each waiting timesheet shows chips (`flagsFor` in
`src/timesheetFlags.js`: overtime to decide, TOIL banked/taken, call-ins, on
call, leave, leave not in Xero, warnings) or "Nothing unusual"; **Approve all**
approves every one without an overtime decision (`needsDecision`).
**The grid's leave rows sit under Ordinary Hours, and the total bar is
sticky** (Brent, 15 Nov 2026: the leave was hidden under the bar). The
fortnight-total bar is `position: sticky; bottom: 0` inside the page
(`data-total-bar`), never `fixed` at a guessed 70px over the tab bar;
`safeArea.test.js` holds it.
**Clear** (Brent, 23 Nov 2026: two old timesheets "need clearing from the
portal memory"): beside Approve and Return, asked once — `decision: 'clear'`
on `action=decide` marks it `status: 'cleared'` (`clearedReason`, who, when),
off the waiting list; nobody is emailed and Xero is not touched. It still
counts as filed for that fortnight (no resubmit, no call-ins logged into it).
**"Try a timesheet as…"** (Brent, 15 Nov 2026): Admin → Timesheets, a button
per person opens their own timesheet screen (`Timesheets actAs`), every
request carrying `as` (admins only, else 403; `req.actingAs`). Nothing of
theirs is saved as a draft (POST `draft` with `as` is 403) and no call-in is
logged from a preview. The review offers **Dry run** (`dryRun: true` on
submit — every rule and check, then the exact Xero lines, nothing sent or
stored) and **Submit for real** (filed in Xero for them, `submittedBy` on the
record). Admins (Brent and Erin) approve in the same screen.
**Keyboard and keypad** (Brent, 15 Nov 2026: "enter the number and then tap
the arrow … to go to the next cell"): on a computer Enter and → keep the
number and go to the next day (wrapping to the next row), ← back, ↑ ↓ change
row (`moveFrom`; only typing boxes are stops). On a phone the keypad has
**Next day ›** (`data-pad-next`) beside Done.
**Read-only Xero check** (`api/_payrollCheck.js`): earnings rates, leave types
and each person's pay template against their contract (`comparePerson` —
missing items, extra items, call-in paid by the hour, items Xero will not take
on a timesheet). No per-person pay amounts. Admin → Timesheets **Check Xero
setup** (`action=payrollcheck`) — which also lists every current pay item as Xero has it (`rateWords`: "$250 per call-in · allowance", fixed amount, by the hour, not allowed on timesheets; Brent, 28 Nov 2026) and Claude's key (`api/agent.js`
`payroll-check`).

Flow and invariants:

- Staff submit → Xero as `DRAFT`. Admin approve → the **same** Xero timesheet (`TimesheetID` included in the POST, which makes it an update) flips to `APPROVED`. That is how the spec's "submit to Xero" and later "approval triggers the pay run" both hold.
- **Validation runs before Xero**, so invalid hours never leave the app; and Xero is called before the record is stored, so a submitted record always means Xero accepted it.
- **The latest submission replaces the earlier one** (Brent, 13 Dec 2026: "the latest submission needs to overwrite the old submission in Xero") while it is still waiting for approval (or was returned): the record is overwritten (`replaced` keeps the earlier times and totals) and the same Xero DRAFT timesheet is updated by its ID (`mayResubmit` in `api/timesheet/agent.js`). Once approved it is 409 until Erin or Brent returns it; returning requires a reason. The screen says "Submit again to replace it" (`data-resubmit-note`).
- **Due Monday 12pm from the changeover fortnight** (Erin's email of 19 Nov
  2026, "Pay cycle change": payday moves to Tuesday, first Tue 15 Dec;
  "Timesheets must now be lodged by Monday at 1200pm"; Toni, 23 Nov: the
  banner still said Sunday). `periodDeadline` in `api/_fortnight.js`: periods
  starting on or after `NOON_MONDAY_FROM` (2026-11-30) are due 12 noon Hobart
  the Monday after they end; 16–29 Nov "goes ahead as normal" (Sunday).
  `isPeriodClosed` uses it, and `periodDue` gives the fortnight owed — on that
  Monday morning, the one just ended.
  **The screen opens on the fortnight owed** (Toni, 14 Dec 2026: on the
  Monday it was due the screen showed the fortnight starting that day, with
  no way back). `periodChoices` in `_fortnight.js` / `openingPeriod` in
  `api/timesheet/agent.js`: Monday to Wednesday after a fortnight ends
  (`LATE_DAYS` 3), `payitems` returns `choices` (last and this fortnight) and
  opens on last fortnight unless it is already filed; the screen shows a
  **Last fortnight | This fortnight** switch (`data-period-choice`), and
  `payitems` / `draft` take `periodStart`. A draft of another fortnight is
  kept beside the working one (`timesheet:draft:{email}:{start}`, 60 days) so
  switching, or a call-in logged into this fortnight, never loses it; submit
  clears only that fortnight's draft. `api/timesheetPeriodChoice.test.js`. The banner (`dueWords` in
  `PromptBanner.jsx`) says "due Sunday" / "due Monday 12pm" / "due today by
  12pm"; the morning reminder also runs that Monday. Periods are still Monday
  to Sunday — Toni asked Erin whether they become Tuesday to Monday (her email
  says so) and that was not answered; `FORTNIGHT_ANCHOR` is unchanged.
- `api/cron/timesheet-reminder.js` is now both daily jobs (Hobby allows two), chosen by `?job=`: `evening` 07:00 UTC (6pm AEDT) sends the "usage not sent" reminders (`api/_usageReminders.js`, Task 11), `morning` 22:00 UTC (9am AEDT) escalates yesterday's unsent usage to the week's team leader and, on Sat/Sun only, sends the timesheet reminders as before. It verifies `CRON_SECRET`. **Tasmania observes daylight saving**, so from October to April this lands at 9am local — Hobby allows only two crons total, so there is no seasonal second pair. Staff `mobileNumber` fields in `staffConfig.js` are blank, so every reminder is currently skipped rather than sent.

**Leave and TOIL taken on the timesheet** (Brent, 12 Nov 2026). Xero keeps
them apart — a timesheet holds worked hours, leave reaches a pay run only as
a leave application — so `src/timesheetLeave.js` (shared) and
`api/timesheet/agent.js`: **leave is shown, never sent in the timesheet.**
`leaveForPeriod` builds rows per type (Annual / Personal / TOIL leave). **Xero's
hours win** (Brent, 12 Nov 2026: Toni's Monday showed 15.2h of old portal
personal leave over the 5.5h in Xero): when Xero answers, its applications are
the leave — typed by their leave type's name (`listLeaveTypes`), hours spread
over the days the person works (`workPattern`), an application with **no hours
counts for nothing**; a portal application shows only if it never reached Xero
(flagged `inXero: false`), one sent and since removed or changed in Xero is
Xero's to say (`notes` explain both). Only if Xero cannot be read do the
portal's records stand in (`source: 'portal'`, `xeroError`). Pending listed
apart. **One day's leave is shown once** (14 Nov 2026: Toni's Monday showed 5.5h
as both "Personal leave ⚠" and "Leave"): a portal request never sent to Xero
is not counted on a day Xero already holds leave; Xero leave of no known type
takes the type of the portal request for that day; and when the leave-type
list cannot be read (payroll.settings), the person's own `LeaveBalances`
name the types, then `FALLBACK_LEAVE_TYPE_IDS`. `action=leavedays` returns it (`leave`, plus `toil` room; admins may pass
`email=`); the grid draws read-only purple rows, the footer "+ Xh leave",
review "Worked + leave". **The fortnight total includes the leave** (Brent, 29 Nov 2026: "just so we have a total number of hours visible"): the sticky bar shows worked + leave (TOIL taken included) as the big number, "Xh worked + Yh leave" beside it (`data-fortnight-total`); validation and Xero still use worked hours only. Admin → Timesheets' card shows the same total top right (`data-approval-total`), "Xh worked + Yh leave" under it, or the week split when there is no leave. Submit snapshots it on the record (`leave`), and
leave + TOIL taken come off the contract for `toilOverflow`.
**TOIL taken** (`toil_taken`, kept in the draft's entries, stripped from pay
items by `normaliseEntries`) only for `earnsToil` in `staffConfig.js` (Ben,
Aimee, Mat, Toni). Typing it takes the same hours off that day's ordinary
hours. **Blocked over the balance** (`toilTakenCheck`; `toilRoom` = Xero's TOIL
balance, else the portal's, less TOIL taken on timesheets awaiting approval and
on ones approved in the last fortnight — Xero moves only at the pay run) on
screen, on submit and again on approve. **On approval only** `sendToilTaken`
posts one Xero TOIL leave application per run of consecutive days
(`submitToXero`, its overlap check included) and keeps each as an approved
portal leave record (`source: 'timesheet'`) so the balance and ledger count it;
done runs are remembered (`toilLeave.done`), a failure is shown to Erin with
Try again (`action=toilretry`) and does not undo the approval. **Future TOIL
days go on the Staff Leave calendar** like a leave day (`syncToilCalendar` in
`_googleCalendar.js`, one all-day "Name — TOIL (2h)" per day, today or later
only, kept in step on every draft save and submit, map in
`toilcal:{email}:{periodStart}`); past days never. Admin → Timesheets shows the
leave block per timesheet (in Xero ✓ / not), TOIL taken and its Xero status,
and re-reads leave on open to say if it changed since submission.
**Special leave taken** (Brent, 28 Dec 2026: "so that she can take a special
leave day on her timesheet"). Erin's contract (2.7) gives 6 extra paid days a
year in place of public holidays. `specialLeaveType` on her roster row is the
exact Xero leave type name ("Special Leave (Public Holidays)"); only someone
with it gets the **Special leave** row. It works as TOIL taken does:
`special_taken` in the draft, `specialTaken` on the record, never sent in the
Xero timesheet, blocked over that type's own Xero balance (`specialRoom`), and
on approval one Xero leave application per run of days (`sendSpecialTaken`,
result on `specialLeave`, Try again shares `action=toilretry`). Refused on a
day that already has TOIL or leave. Not written to the leave calendar. The
type's name has "holiday" in it, so `classifyLeave` tests "special" before
annual. Renaming it in Xero means changing `specialLeaveType` too.
`src/pages/Timesheets.special.test.jsx`, `api/timesheetLeave.test.js`.
**TOIL applied for in advance is TOIL taken, not a leave row** (Brent, 14 Dec
2026: Mat's 6.6h TOIL showed lumped with annual leave as "TOIL leave"; "staff
need the ability to put TOIL Taken hours in adhoc as well as apply for them in
advance and Erin needs to be able to approve either"). `leaveForPeriod` takes
the TOIL type out of `rows` into `toil` ({byDay, total, inXero}); `total` and
`byDay` still count it (time off). The timesheet's TOIL taken row draws those
days read only and dashed (`data-toil-advance`), the rest typed as before; a
day typed on the timesheet that was already approved in advance is left off on
submit with a warning (it is in Xero once). Advance TOIL is approved in Admin →
Leave as any leave; typed TOIL by approving the timesheet. Erin's card
(`LeaveBlock`, exported) has one TOIL taken block — "Applied for in advance …
approved, in Xero ✓" and "Typed on the timesheet … sent when you approve" — and
warns on TOIL typed and applied for the same day (`data-toil-twice`) and on
worked hours on a leave day (`data-leave-and-worked`, the record now keeps
`leave.byDay`). `src/timesheetToilAdvance.test.js`,
`admin/toilAdvanceBlock.test.jsx`.
**Add to payslip says what it found** (Brent, same day: "Add to payslip
button doesn't actually do anything" — with no draft pay run it returned
`no-draft` and the line read as before). `noDraftReason` in
`_timesheetXero.js` (used by `addEarningsToPayslip` and `addToilToPayslip`):
`posted` — that fortnight's pay run was already posted without it (add it to
the next pay run by hand), `unreadable` (Xero could not be asked), else
`no-draft`; each with `at`. The checklist line names the fortnight and the
call-in days, says why they go on the payslip, and gives the result
(`payslipStatusText`, `data-payslip-status`); the button reads "Checking
Xero…" while it runs. `admin/payslipStatus.test.jsx`, `api/noDraftReason.test.js`.
**A closed pay run stays closed** (Brent, same day: "I can't understand why
you are making changes to an old pay run. It makes no sense since it is
closed"). The pay-run checklist on Admin → Timesheets looks only at the
fortnight being paid now (`payingFrom`, the fortnight before the current one)
and shows only what needs a person — an error, Xero unreadable, not on the
draft, a TOIL balance mismatch, a draft made before an approval. Nothing is
ever carried from a posted fortnight onto a later pay run (a carry-forward was
built and removed the same day). `earningsLinesFor` / `accrualLinesFor` keep
an `add` option, unused.
**TOIL banked follows the leave at approval** (Brent, same day: Mat typed
71h with 7.6h of TOIL applied for — 2.6h banked — then 6.6h more TOIL was
approved after he submitted). On approve (no hours edited by Erin, no overtime
claim, someone who banks TOIL) the leave is read again; if its total changed,
`undoToilOverflow` (`src/timesheetRules.js`) puts the moved hours back,
`toilOverflow` works the banking out again against the leave now
(71 − (76 − 14.2) = 9.2h), TOIL typed on a day now approved in advance is
dropped, and the record keeps `recalculated` and a warning. Erin's card shows
**TOIL this fortnight** (`data-toil-reconcile`, `toilReconcile`): the Xero
balance now + banked − taken (advance and typed) = after the pay run, red when
below zero, and says when approving banks a different figure from submit.
Either way of taking TOIL works: a TOIL leave application (approved in Admin →
Leave, a TOIL leave application in Xero) or TOIL taken typed on the timesheet
(a TOIL leave application on approval). `src/toilReconcile.test.js`.
**The split is worked out again at approval, every time** (Brent, 14 Dec 2026:
Mat's 11 Dec TOIL came after he submitted; the approved Xero timesheet went
with 68.4 Ordinary + 2.6 TOIL Accrued and he was paid 6.6h over his salary).
`toilSplit` in `src/timesheetRules.js` (pure, `timesheetToilSplit.test.js`):
for a contract that banks the excess, Ordinary Hours are never more than 76
less the leave and TOIL taken as they stand **at approval** — the rest is TOIL
Accrued (Mat: 61.8 + 9.2). `handleDecide` applies it to every approval (Erin's
edited hours too, only their excess moving; not an overtime claim), and the
warning names the change. Erin's card shows **Approving sends to Xero:
Ordinary … · TOIL Accrued …** (`data-toil-split`) before she taps Approve.
**Leave changed after approval** is a red block on an approved card
(`data-toil-after-approval`): the split it should have had and the Xero change
(timesheet Ordinary −/+, TOIL Accrued +/−; payslip accrual while a draft; once
posted, an accrual on the next pay run or leave it as paid) — never fixed
silently; **Settled — leave it as it is** (`action=toil-settle`,
`leaveChangeSettled`). Mat's was settled by `mat-toil-left-paid-2026-11-30`
(6.6h left as paid out, 0.96h stands). Approved tab → **Check earlier fortnights
for leave changed after submitting** (`action=toil-audit`, read-only, since
1 Nov). **The after-the-pay-run check reads the payslip**: it used to take the
balance Xero showed when the TOIL went on the draft (Mat's read 4.36h against
12.56h on 29 Nov — Xero had already taken some of the fortnight's TOIL off) and
subtract only TOIL typed on the timesheet, never TOIL applied for in advance —
hence "Xero 0.96h, expected 6.96h" when 12.56 + 2.6 − 14.2 = 0.96 was right.
`checkToilBalance` now compares the TOIL accrual on the posted payslip with
what the portal banked (`toilPayslipMismatches`, `mismatchWords`), reporting the
balance beside it; checks made the old way are made again once on the admin
list (`recheckOldBalanceChecks`). `_timesheetXero.accrual.test.js`,
`admin/toilSplitCard.test.jsx`.
**One-off timesheet corrections** live in `api/_timesheetFixes.js`
(`TIMESHEET_FIXES`, each once under `timesheet:fixes:{id}`, run from the admin
list and before a carry-forward). First: Mat's and Aimee's 18 Nov call-in
(16–29 Nov) removed (Brent, 14 Dec 2026: "There should be no call in for that
fortnight") — off `entries`, the totals and `payslipExtras`, kept as
`removedCallIns`. `api/timesheetFixes.test.js`.

**Pay items Xero will not take on a timesheet** (Ben, 14 Nov 2026: "Earnings
Rate … does not exist or is not valid for timesheets (400)"). `rateFacts` in
`_payItems.js` sets `timesheetOk` false for a FIXEDAMOUNT rate, an archived one
(`CurrentRecord: false`), or a lump sum / termination / director's fee /
bonus / parental leave / workers comp type. `buildTimesheetLines` leaves those
off the Xero lines; the entries stay on the portal record and the submit adds
a warning per item ("… not sent; add it in the pay run", `notOnTimesheet`).
The entry sheet says so under the item. Any Xero error naming an earnings rate
id is reworded with the pay item's name (`namedXeroError`). And whatever the
reason, a refused rate is retried without (`postDroppingRefused`, never the
last line): the refused ids are kept on the record (`xero.refusedRateIds`) so
approval leaves the same lines off, and they join the pay-run warning. Xero sometimes names the rate in quotes instead of by id (`Earnings Rate "Call in" …`, 28 Nov 2026) — `refusedRateId` matches that name to the pay item, so it is dropped the same way.

**On-call is the roster's, not typed** (Brent, 14 Nov 2026: "should not be an
option for staff to put in … allocated … as an hourly rate on their on call
weekends … Mat, Ben and Aimee … not Brent"). `paidOnCall` in staffConfig.js
(`paidOnCall()` in `clinicalPlan/onCall.js`); the `on_call` pay item is offered
only to them (`categoriesForStaff`) and labelled "On-call (roster)". The grid
draws the row read-only from `action=callins` (`onCall.byDay`, 17:00 Fri –
07:00 Mon, 62h a weekend); the 🌙 On-call button and its modal are gone. On
submit `withRosterOnCall` replaces the row with the calendar's hours (anybody
else's is emptied; a roster that cannot be read leaves it empty with a
warning). The rate is Xero's. The call-in item is labelled "Call-in".
**A weekend not on the roster is claimed by tapping it** (April, 13 Dec
2026: "couldn't add my on call hours last weekend and Friday just gone" — her
orthopaedic on-call is on no calendar the portal reads, so the row stayed
empty). For anyone `paidOnCall`, a weekend or holiday day with nothing from the
roster is a **+** button on the on-call row (`data-on-call-claim`): a tap fills
the whole weekend at the roster's hours (`weekendDaysOf`), a second tap takes it
off. On submit `withRosterOnCall` keeps it through `claimedWeekends` in
`onCall.js` (whole weekends, `weekendHours`, never a typed number, never over a
weekend the roster gives them), records `onCallClaimed` and a warning "… claimed
— not on the roster, check before approving"; such a timesheet is left out of
Approve all (`needsDecision`). `clinicalPlan/onCallClaim.test.js`.
**A casual types her own on-call hours** (Brent, 13 Dec 2026: "April needs
to be able to put on call hours in ad hoc she is casual" — the weekend tap
would not take Friday alone). `onCallAdHoc` in `staffConfig.js` (April) /
`onCall.js`: her on-call row is an ordinary typed hours row (no + buttons, no
hint), and `withRosterOnCall` keeps what she typed for any day in the period
(0–24h), the roster filling only days she left blank; no claim warning.
**Christmas on call is typed** (Brent, 16 Dec 2026, Aimee: the roster had her on call the weekend before instead of 22–27 Dec — "all staff need the ability to adjust their on call base rate hours for the Christmas period"). `ON_CALL_OPEN` / `onCallOpenOn` in `onCall.js` (14 Dec 2026 – 10 Jan 2027): on those days the on-call row is an ordinary typed row for everyone paid on call, started from the roster (a cleared day kept as 0 so the roster does not refill it, `data-on-call-christmas` hint); `withRosterOnCall` keeps what was typed there (`openOnCall`), records `onCallChanged` and a warning "On-call hours changed from the roster over Christmas … check before approving", and such a timesheet is left out of Approve all (`needsDecision`). Outside the window the roster decides as before. `clinicalPlan/onCallChristmas.test.js`.
**The Christmas roster is read as blocks, not weekends** (Brent, 21 Dec 2026: "ensure everyone's timesheet (Aimee, Ben and Mat) is populated with their Christmas on call hours"). The calendar's Christmas entries are all-day blocks with their own times — "Aimee ON-CALL (1730 Tuesday - 0700 Sunday)" 22–27 Dec, "Ben ON-CALL (0700 Sunday - 0700 Thursday)" 27–31 Dec, "Mat ON-CALL (0700 Thursday - 0700 Monday)" 31 Dec – 4 Jan — and `weekendHours` had turned each into the nearest weekend (Aimee got 18–21 Dec). `blockHours` in `onCall.js`: an all-day entry over two or more days whose title has two 24-hour times runs from the first time on its first day to the second on its last (end date exclusive, `endDate` now on `periodEvents`), every day between 24h — Aimee 6.5 + 4×24 + 7, Ben 17 + 3×24 + 7, Mat 17 + 3×24 + 7. Used by `onCallHoursFor` and `callInsFor`; weekend entries ("5:00pm Fri") unchanged. Drafts that already held the wrong days are cleared once on the Christmas days (`rosterRefill` in `api/timesheet/agent.js`, `onCallRoster` 2 on the draft, carried through saves) so the screen fills them from the roster again. `clinicalPlan/onCallChristmasRoster.test.js`, `api/onCallRosterRefill.test.js`.
**On call follows the calendar all year, and is never locked** (Brent, 21 Dec 2026: "anything entered into the calendar is also updated in the timesheet with regards to on call … the portal as a single source of truth for timesheets … not locked. And staff can edit it if they need to. Because sometimes things change"). The on-call row is an ordinary typed row every day for everyone paid on call (the read-only cells, the + weekend claims and the Christmas-only window are gone from the screen). `onCallOwn` — the days the person changed themselves — is kept on the draft and sent with the submit; every other day is the roster as the calendar has it now (`withRoster` in `Timesheets.jsx`; `withRosterOnCall(..., { own })` and `changedFromRoster` / `ownDays` in `api/timesheet/agent.js`). The screen reads the roster again every minute it is in view (`loadCallIns` under `useLiveRefresh`), so a swap or cover entered in the calendar reaches an open timesheet; **Put the roster back** (`data-on-call-reset`) drops their own days. A changed day stands as typed (blank is 0); each one differing from the roster is a warning on the record (`onCallChanged`) and keeps the timesheet out of Approve all. **At approval** a day the person did not change is read from the calendar again (`onCallAtApproval`, a warning "On call updated from the calendar at approval"), unless Erin edited the hours. A draft or record from before has no `onCallOwn` and is read as before. `api/onCallFollowsCalendar.test.js`, `src/pages/timesheetOnCallRoster.test.js`.
**Call-ins are counted by tapping** (Brent, same day: "tap call ins as a
button on the day … tallies the number"): the `call_in` row is a tap-to-add
button per day (`data-call-in-add`, with a − to take one off). Xero's Call-in
is now **$250 per unit** (Brent changed it from a fixed amount), so two
call-ins send 2 and pay $500. **Only April, Ben, Mat and Aimee** are paid
call-ins (`paidCallIns` in staffConfig.js, `paysCallIns()`; the pay item is
dropped for everyone else and `paidCallIns(staff)` in the agent requires it). **On-call hours are
not hours worked**: `totals` in `_timesheetValidate.js` and the screen's
`computeTotals` leave `on_call` out of `byDay`, `totalHours` and the week
totals (`onCallHours` / "· 62h on call" beside them) — a 24h on-call Saturday
plus a call-in's worked hours had pushed the day over 24 and refused the
timesheet.
**One-off leave corrections** live in `api/_leaveFixes.js` (`LEAVE_FIXES`),
applied once from `getAllApplications`: a matched approved record that never
reached Xero moves to `leave:withdrawn` with who and why; Xero and the
calendar are not touched. First: Toni's 2 Nov 2026 personal leave.

**Call-ins are logged, not only offered** (Brent, 7 Nov 2026: "Mat gets a
call-in logged for pt White"). `callInsFor` (`src/clinicalPlan/callIn.js`)
marks a case `auto` when it is out of hours, the person is on the booking (or
nobody is), **and** the calendar's on-call roster has them on call that day.
`action=callins` then writes it into their timesheet draft as one call-in on
that day (`logCallIns` in `api/timesheet/agent.js`) — once per case: the ids
are kept as `autoCallIns` on the draft (a draft save from the screen keeps
them), so one taken off stays off. Never into a fortnight already filed, and
only where the person's pay items include `call_in`. The screen shows
"✓ Call-in logged" with the hours buttons for double time past five hours and
"Take it off". A rep on the booking who was **not** on call is still only
offered it (tap to add).
**Christmas on call: any case, any time** (Brent, 24 Dec 2026: "If people are
on call, eg during Christmas they should be paid a call in any day or time
during their on call period, that they attend a case" — Aimee's 8am case on
23 Dec, office shut, was not logged). In an `ON_CALL_OPEN` window
(`onCall.js`), a case the person attended (their name on the booking) inside
their on-call hours (a block entry's own times, `blockSpan` in `callInsFor`;
a plain weekend entry, the whole day) is a call-in whatever the clock says
(`christmas: true`, auto-logged). `hobart()` now reads Hobart time with
daylight saving (it was a fixed +10). A call-in found after the timesheet was
submitted is added to the **submitted** record (`withCallInsAdded` /
`addCallInsToSubmitted` in `api/timesheet/agent.js`, a warning, `callInsAdded`)
so approval sends it; an approved one is never changed. `sweepCallIns` runs in
the hourly `job=payrun` cron for every person paid call-ins, so nobody has to
open their timesheet. `clinicalPlan/callInChristmas.test.js`,
`api/callInSubmitted.test.js`.
**…only inside their on-call hours** (Brent, 26 Dec 2026: Mat's 10am case on
Mon 21 Dec was logged — his weekend ended 7am). A plain weekend entry now has
hours per day like a block (17:00 Friday to 07:00 Monday, from `weekendHours`);
the first version counted the whole Monday. The hourly sweep takes back a
call-in it logged for an attended daytime Christmas case that is no longer owed
(`christmasDaytimeCases`, `withCallInsTakenBack` — draft or submitted, never
approved, never one tapped on the case; a warning on a submitted record).
**Admins edit a waiting timesheet themselves** (Brent, 27 Dec 2026: "I need
to be able to tap timesheet cells and edit them myself … The call in on 21/12
for Mat is still there. How am I supposed to edit it"). Admin → Timesheets, an
open waiting card has **✎ Edit hours** (`data-edit-hours`): every pay item's
fortnight as tappable boxes (`data-edit-cell="{key}:{day}"`, changed ones
amber), **Save changes** (`data-save-hours`) → `action=decide` with
`decision: 'save'` and `entries` — normalised and validated as on approval,
`adminCorrected` (pure) keeps it waiting with `editedByAdmin`, `adminEdits`
(who, when, each cell was → now) and a warning "Changed by Brent: Call-in
21/12: 1 → 0". From then on the hours stand as set: the hourly call-in sweep
neither adds nor takes back on that record, approval does not re-read on call
from the calendar, and the TOIL split treats the hours as typed. An approved
timesheet is not edited here. `src/pages/admin/editHours.test.jsx`.
**No after-hours call-in button while someone is on call** (Brent, 2 Jan 2027: Mat, on call, tapped "after-hours call-in" on Gibson — "Only offer after hours call in when there is no one on the calendar on call … have a prompt … 'Thank you, your call in has been logged to your timesheet' … make it fool proof"). `onCallAt` in `callIn.js` (pure, `onCallAt.test.js`): who the calendar has on call when the case starts (a block's or weekend's hours, a timed cover's). `action=case-callin` GET returns `onCall`; Edit booking hides the buttons when it has anyone (`data-on-call-note` says who) and ticking the on-call person as attended posts the call-in (`logOnCallAttendance`) with the thank you (`data-call-in-thanks`; unticking takes it off). POST refuses anyone but the on-call person while someone is on call (409). Same booking id as the hourly logging, so never twice; a submitted timesheet gets it added once (`setCaseCallIn` → `addCallInsToSubmitted`).
**Only people paid call-ins** see either (`paidCallIns`: on timesheets and
`call_in` among their pay items) — Brent attends cases as a director and is
not paid them (7 Nov 2026).

## Verifying changes

`npx vitest run` is the suite. `npm run bench:scanner` measures the document
detector against the synthetic scenes in `src/scanner/scenes.js` — which now
include a page on a table with the table's edge in frame, and `scene()` takes a
`surface` quad for it. Every other scene puts the page on an infinite flat
background, which is why none of them could produce the table failure — the suite's own
timing checks are deliberately loose because jsdom timing swings by a factor of
five between runs, so that script is the real figure.

It reports two things, and the second matters more. **Accuracy** is single-frame
corner error. **Steadiness** runs the real detector over one scene for 24 frames
with fresh sensor noise on each and reports how far the *drawn* outline moves
between consecutive frames; it fails the run above 2% of frame width. Single-frame
error cannot see the fault that actually made the scanner feel broken — a detector
can be accurate on average and still draw an outline that will not sit still — and
it was this measurement that found the Canny early exit.

Two more cheap checks worth running after touching `api/`:

```bash
npm run build                     # catches frontend breakage
for f in $(find api -name '*.js' -not -name '_*'); do \
  ./node_modules/.bin/esbuild "$f" --bundle --platform=node --format=esm \
    --log-level=warning --outfile=/dev/null; done
```

The second resolves every import in each route and fails on a missing named export. Three shipped routes were broken that way (`sendApprovalEmail`/`sendDeclineEmail`, `getXeroToken`/`findEmployee`) because nothing type-checks the `api/` boundary — run it before pushing.

### Dropbox connection

`api/_dropbox.js`. Connected like Xero from Admin → System → **Connect
Dropbox**: `guides.js?dropbox=connect` (admin) → Dropbox → `/api/dropbox/callback`
(a `vercel.json` rewrite to `guides.js?dropbox=callback`, answered before the
session check and trusting only a `state` issued in the last ten minutes). The
refresh token is kept in Redis (`dropbox_rt`); access tokens are minted from it
and cached (`dropbox_at`/`dropbox_exp`), because Dropbox access tokens now last
four hours. Calls carry `Dropbox-API-Path-Root` set to the TECHNOMED team folder
(`dropbox_root`, found on connecting, or `DROPBOX_ROOT_NAMESPACE`), which is what
makes `/ALL SURGEON USAGE/...` and `/Tray Lists/...` land in /TECHNOMED.
`DROPBOX_ACCESS_TOKEN` alone still works for a quick test.

**Reading the usage folders is locked** until the redaction is finished
(Brent, 2 Nov 2026): `listFolder`, `temporaryLink`, `searchUsage` and
`patientHistory` refuse any path under `/ALL SURGEON USAGE` unless
`DROPBOX_USAGE_READS=on`. Filing new usage (writes) is unaffected. Do not read
those folders — through the app or otherwise — without Brent's explicit say-so.

**One usage tree from November 2026** (Brent, 20 Nov 2026: Toni found one
case filed twice). The team had kept filing by hand into the old tree
(`/ALL SURGEON USAGE/SPINE Usage/{SURGEON} - SPINE/{YYYY} {Surgeon}/{MM}. {Month
YYYY} {Surgeon}/{Surname} {Dth Month YYYY}`) while the portal filed the same
case into `SPINE/{Surgeon}/{Month YYYY}/…`, and the portal's duplicate check
only looks in its own tree. The team now stops filing by hand. November's
hand-filed copies were moved into the portal's case folders (cases filed
before the portal started, whole folders, names kept) and the old
"11. November 2026 …" month folders removed; everything before November stays
in the old tree as history. Usage and resupplies from now on: the portal tree only.

### Treasury (private)

A financial and Bitcoin dashboard for Brent alone, under Me → Treasury.
`api/treasury.js` is one function switched on `?action=`; the helpers are
`api/_treasury*.js`; the arithmetic is `src/treasury/logic.js` (shared by both
sides); the screens are `src/pages/treasury/`.

- **Who.** `TREASURY_USERS` (comma-separated emails). Unset means nobody.
  Everyone else — signed out, other staff, other admins — gets a plain 404
  identical to a missing route, and the Me card only appears after the server
  has answered `access` with a 200. The Treasury chunk is lazy-loaded from
  `App.jsx` and deliberately **not** in `lazyScreens.jsx`, which is prefetched
  onto every phone.
- **Face ID is enforced by the server.** `LockScreen` hands its fresh sign-in
  to `action=unlock`, which accepts it only if minted in the last two minutes
  for the same person, destroys it, and records `treasury:unlock:{hash}` for 15
  sliding minutes against the main session. Without it every action is a 403
  `{locked: true}` — to that person only.
- **Everything stored is encrypted** (AES-256-GCM, `TREASURY_ENC_KEY`) through
  `tget`/`tset` in `_treasuryStore.js`, audit log included. Never write a
  `treasury:` key with `redis()` directly.
- **Every request is audited**, refusals included (`treasury:audit`, capped).
- **Xero is read-only and separate.** Its own Xero app and tokens
  (`TREASURY_XERO_*`), granular `.read` scopes only, and `_treasuryXero.js` has
  exactly one accounting call, a GET. A test fails on any other method. Don't
  reuse `_xeroClient.js` — that connection can write payroll.
- **On-chain data** comes from BGeometrics (`bitcoin-data.com`), stored per
  metric so charts work when it is down. The free tier is tiny: requests are
  counted in `treasury:onchain:budget` and capped (8/hour, 15/day), six per run.
  Price falls back to Kraken candles; MVRV/STH-MVRV/LTH-MVRV are extended from
  price ÷ cost basis when their series stops.
- **Cron:** `/api/treasury?action=cron` at 19:40 and 07:40 UTC (needs Pro — the
  two Hobby slots are the timesheet jobs). It syncs on-chain, warms the price,
  and takes the month's snapshot if there is none.
- **BAS** (Treasury → BAS). `src/treasury/bas.js` is the arithmetic; `api/_treasuryBas.js`
  reads Xero's `Journals` (the general ledger; `accounting.journals.read`, so the
  Treasury Xero app must be reconnected once after that scope was added) a page at
  a time and keeps **only monthly totals** (`treasury:bas:acc:{month}`, plus
  `bas:cash:{month}` when GST is on a cash basis) — never ledger lines. Journal
  kinds are told apart by the accounts they touch, not `SourceType`: settlement
  (GST/PAYGW/super against the bank — not trading), pay run (wages payable or
  PAYGW plus a wages expense → W1/W2), trading. Account codes are settings
  (defaults 820/825/826/804/477). The PAYG instalment can't come from Xero and is
  entered per quarter. Nothing lodges: "Mark as lodged" records the figures (worked
  out again server-side) and puts the payment on the ATO schedule; a later change in
  Xero to a lodged period is reported as a difference.
- **No financial data in the repo or tests**, ever. Fixtures are invented.

## Environment

Required: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `EMAIL_FROM`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_REDIRECT_URI`. Treasury: `TREASURY_USERS`, `TREASURY_ENC_KEY`, `TREASURY_XERO_CLIENT_ID`/`_SECRET`/`_REDIRECT_URI` (optional `TREASURY_XERO_TENANT`, `TREASURY_XERO_SCOPES`, `BGEOMETRICS_TOKEN`). Optional: `DROPBOX_APP_KEY` + `DROPBOX_APP_SECRET` (then connect in Admin → System), `DROPBOX_USAGE_READS`, `DROPBOX_ROOT_NAMESPACE`, `GOOGLE_CALENDAR_ID`, `ALERT_EMAIL`, `EMAIL_TO_1..3`, `XERO_TENANT_ID` (fallback only — the OAuth callback stores the real tenant in Redis). `.env.example` is current; the `process.env` reads in `api/` remain authoritative.

### Email

`technomed.com.au` must be a **verified domain in Resend**. Without it every outgoing email is refused with a 403 — which is how the portal spent weeks unable to send anything at all, with the only symptom being raw Resend JSON on a phone screen.

Senders, decided in `fromAddress()` in `api/_email.js`:

| Email | From | Why |
|---|---|---|
| Usage to a distributor | the rep's own `@technomed.com.au` address | "Distributors must be able to reply directly to a usage email, so a noreply sender is not acceptable." Reply reaches whoever was in the theatre. |

A usage email goes **only to the distributor it is for** — no Bcc, no archive mailbox, no second copy. A silent Bcc to `usage@` was built and removed on Brent's instruction, because it contradicts a rule set on 4 October: Dropbox is the store of record and the app never keeps a copy. A mailbox full of attachments is exactly the second copy that rule exists to prevent — two copies means "has this been filed?" has two answers that drift. The sent-email log is the record **that** a usage went; the documents themselves are in the Dropbox case folder.
| Everything else | `EMAIL_FROM` | Leave decisions, timesheet notices, meeting minutes — these are from the portal, not a person. |

`EMAIL_FROM` is **required** and must be on the verified domain. An `@resend.dev` address is refused by the app before Resend sees it, because Resend's own error for that case ("you can only send testing emails to your own email address") reads like a broken feature rather than a setting nobody updated.

There is **no fallback sender**. A rejected send fails loudly: staff see `Email not sent — please contact Brenton.` and the technical cause goes to the server log and the sent-email log. The previous silent retry — reported as success — is what let a usage go out from an address the distributor could not reply to.

**A copy lands in the sender's own Gmail Sent folder** (Brent, 26 Nov 2026:
"the sender of that email doesn't get a sent item … the staff are used to
being able to see their sent items"; "lets set up the sent item setting").
`api/_sentCopy.js`: when `send()`'s From is the staff member's own address
(`copyOwner`), once Resend has accepted it, the same message (`buildMime`: headers, text and
html, attachments, inline logo) is filed in their Gmail with the SENT label
by `messages.insert` acting as them (`GMAIL_INSERT`,
`https://www.googleapis.com/auth/gmail.insert`, the service account's
domain-wide delegation — **added in Google Admin by Brent**; until then each
send logs `sentCopy: 'not allowed yet'`). The copy has its own Message-ID (Resend's is not overridden — unverified, and
a refused header would stop every email), so a reply may not thread with it.
Insert only files a message, never sends one; a failure never fails the email. **Uploaded as the message, not as JSON** (Brent, 10 Dec 2026: staff could not see their usages in Sent): the copy is a multipart upload (`/upload/gmail/v1/users/me/messages?uploadType=multipart`, metadata `{labelIds: ['SENT']}` + `message/rfc822`) with a 30s limit — the old base64-in-JSON insert with 8s filed small notices but never an email with attachments (every usage, the quote to the requester). Admin → Email shows "✓ In the
sender's Gmail Sent folder" or why not (`data-sent-copy`). `SENT_COPY=off`
turns it off; off under vitest unless `SENT_COPY=on`. `api/sentCopy.test.js`.

Every send is recorded by `api/_emailLog.js`, readable at Admin → Email. **The subject is deliberately not stored**: for a usage email it is the case folder name, which is built from the patient's surname. The case id is the link back instead. Each entry carries a **`label`** saying which email it was without the patient (Brent, 6 Nov 2026: "no way to tell which outgoing message it is"): booking and loan notices build it from the notice word, supplier, systems, surgeon, hospital and day (`New booking → Signus · Ibbett · RHH Fri 6 Nov`); usage is `Usage · {distributor}`; leave, timesheet, meeting and PIN emails use their subject, which names staff, never patients. Admin → Email shows it with To and Cc.

## Conventions

- API helpers shared between routes are prefixed with `_` (`api/_redis.js`, `api/_email.js`) so Vercel does not expose them as endpoints.
- Styling is almost entirely inline style objects; brand colours live as CSS custom properties in `src/index.css` (`--tm-navy` `#042746`, `--tm-accent` `#2ab5a0`, `--tm-grape` `#8E24AA`). `LeaveForm.module.css` exists but the component uses inline styles instead.
- Reference data (kit/distributor/hospital lists in `KitRoom.jsx`, quotes in `PinScreen.jsx`) is hardcoded as module-level constants inside the component file.
- Australian English in all user-facing copy ("authorised", "colour").
- Anything interpolated into email HTML goes through `escapeHtml` in `api/_email.js` — `reason` and `declineReason` are free text typed by staff.
