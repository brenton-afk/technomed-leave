// ─── Projects added from a conversation (Brent, 29 Nov 2026) ─────────────────
// "I need to build an engineering/instruments section into the projects page
// that includes the MAC Surgical projects we discussed with Ben and put into an
// Excel spreadsheet." That spreadsheet is the Instrument Projects Register Brent
// sent Ben (projects@) on 20 Nov 2026; it replaced the 15 Nov MAC list.
//
// Applied once, on the first board read after shipping (`applyProjectSeeds`,
// key `projects:seeded`), as an ordinary project and ordinary tasks — from then
// on they are edited in the portal like any other. A seed whose project already
// exists is never applied again.
//
// No prices and no outside phone numbers or emails are written here: this
// repository is public. Quote and PO numbers are kept, so the paperwork can be
// found; the amounts are in Xero and the emails.

import { redis, saveProject, saveWorklistItem, getProjects, getWorklistItem } from './_redis.js'
import { normaliseProject, movedTo, withComment } from '../src/projects/model.js'

const SEEDED_KEY = 'projects:seeded'
const LOCK_KEY = 'projects:seeded:lock'

const BEN = 'Ben Cassidy'
const BRENT = 'Brenton Lovering'
const MAT = 'Mat Usher'

/** How an instrument project moves, from the register's own statuses. */
export const ENGINEERING_COLUMNS = [
  { key: 'scoping', label: 'To scope', done: false },
  { key: 'design', label: 'In design (in-house)', done: false },
  { key: 'maker', label: 'Waiting on maker', done: false },
  { key: 'customer', label: 'Waiting on customer', done: false },
  { key: 'production', label: 'In production', done: false },
  { key: 'confirm', label: 'Confirm closed', done: false },
  { key: 'done', label: 'Done', done: true }
]

const at = '2026-11-20T03:52:27.000Z' // when the register was sent

const task = (n, t) => ({
  id: `instr-${String(n).padStart(2, '0')}`,
  task: t.task,
  assignee: t.lead,
  ...(t.also?.length ? { alsoAssigned: t.also } : {}),
  priority: t.priority || 'normal',
  due_date: t.due || '',
  notes: t.notes,
  column: t.column,
  status: t.column === 'done' ? 'done' : t.column === 'scoping' ? 'open' : 'in_progress',
  ...(t.column === 'done' ? { doneAt: `${t.closed}T00:00:00.000Z`, doneBy: 'Brent' } : {}),
  source: 'register',
  createdAt: at
})

/** The Instrument Projects Register of 20 Nov 2026, as tasks. */
export const INSTRUMENT_REGISTER = {
  id: 'instrument-register-2026-11-20',
  project: {
    id: 'prj-instruments',
    name: 'Instrument projects (MAC Surgical & others)',
    division: 'Engineering',
    owner: BEN,
    colour: 'moss',
    notes: 'Every instrument design, repair and manufacture job — MAC Surgical, Brainlab, SIGNUS and hospital requests. From the Instrument Projects Register (20 Nov 2026). New correspondence through projects@technomed.com.au. Also the agenda for the day at MAC Surgical (Brookvale) before Christmas with Cody and Michael.',
    columns: ENGINEERING_COLUMNS,
    createdAt: at,
    createdBy: BRENT
  },
  tasks: [
    // ── Active projects, by priority ──
    task(1, { task: 'Brainlab two-pin Fixator X-Press Clip – modification', lead: BEN, also: [BRENT], priority: 'urgent', column: 'scoping',
      notes: 'For Sam Woolnough (Brainlab). Maker TBC (likely MAC).\nNext: confirm with Sam when the sample instruments will be sent to the office (ask him to use projects@). Brenton to send his design concept images. Once samples arrive: write the initial design scope of work and basic drawings, then Mat/Ewan 3D print for review.\nHistory: Brenton discussed the design with Sam by phone (20 Nov).' }),
    task(2, { task: 'Odontoid drill guide (for Nova)', lead: BEN, priority: 'urgent', column: 'maker',
      notes: 'For Dr Nova Thani. Maker: MAC (Cody).\nNext: Cody to confirm the true internal diameter of the cannulated stock (must be ≥1.25 mm; guide wire is 1.24 mm) and give an ETA. Chase if no reply. Wanted before Nova\'s next odontoid case.\nHistory: STL sent 13 Oct. Printed version came without the 1.25 mm cannulation (collected 19 Oct). Updated STLs 30 Oct, arm shortened 80 → 50 mm. Ben chased 17 Nov and spoke to Cody 19 Nov: the delay is sourcing cannulated steel; asked for priority.' }),
    task(3, { task: 'CYLOX instrument build (for Nova)', lead: BEN, also: [BRENT], priority: 'urgent', column: 'scoping',
      notes: 'For Dr Nova Thani / SIGNUS CYLOX. Maker: MAC.\nNext: go through Brenton\'s design thoughts and samples, then send MAC a brief with samples/drawings and ask for a quote and lead time.\nScope (requested 19 Nov, ASAP): (1) CYLOX straight screwdriver with press-fit self-retention x4; (2) CYLOX hand-held drill guide x2; (3) CYLOX locking CAM driver, slimline, with clear reference markings/cut-out to show final position x2.\nRelated: a CYLOX screwdriver tip broke — complaint form to SIGNUS 19 Nov, driver returned 20 Nov.' }),
    task(4, { task: 'Brainlab trauma drill guide kit – RHH pelvic set (manufacture)', lead: BEN, also: [BRENT], priority: 'urgent', column: 'customer',
      notes: 'For RHH ortho theatres (Casey Cheetham, Kylie Campbell, Scott Mackie). Maker: MAC (Cody).\nNext: wait for RHH to approve TechnoMed quote QU0502. On approval, give Cody the go-ahead on MAC quote QUOTE0012662 and confirm 1 or 2 kits. Send the sample guide back to Cody if he needs it for fitment. Update the portal to show the loaner guide is back at RHH.\nHistory: reverse-engineering done — 55838-50 trocar 5x180, 55839-28 reduction sleeve 2.8x180, 55839-10 drill guide tube 5x180, 55839-40 tissue protector sleeve (tube + nut), 55839-45 handle. Sample guide returned to RHH. Cody quoted 16 Nov (6 pcs); needs time to source cannulated material. RHH asked 17 Nov for the drill guide plus long wires as part of a pelvic set upgrade; QU0502 sent to Casey 20 Nov. Jeremy is handling the Synthes low-profile pelvic set upgrade (8–10 weeks).' }),
    task(5, { task: 'K-wire 2.78 x 500 mm (MACTM28500) x10', lead: BEN, priority: 'urgent', column: 'production', due: '2026-11-23',
      notes: 'For RHH pelvic trauma / stock. Maker: MAC (Cody).\nNext: due ~23 Nov. Chase the ETA, receive, check the laser markings and restock. RHH has been told they are coming.\nHistory: PO-0147 (revised) sent 9 Nov against quote 00012501, 10 wires. Cody confirmed they are 2.8 mm wires and reissued the quote with the correct description. Out of stock in Tasmania.' }),
    task(6, { task: '2.6 mm fixed navigated drill TM26012 (Calvary & RHH 2.6 mm guides)', lead: BEN, column: 'maker', due: '2026-11-26',
      notes: 'For the Calvary / RHH Brainlab sets. Maker: MAC (Cody).\nNext: await Cody\'s feedback on manufacturability/tolerances and a quote for x6. Chase if nothing by ~26 Nov.\nSpec (drawing + STL sent 19 Nov): Ø2.6 mm, 30 mm flute, OAL 233 mm (97 mm tip to shoulder, 136 mm shank), Ø4.95 mm shaft with AO fitting; laser mark "MAC Surgical TM26012 Lot xxx / Ø2.6mm x 12mm TM Fixed Navigated Drill". 2.4 mm drills dropped — Calvary kits have no 2.4 mm guides.' }),
    task(7, { task: '35 mm fixed-length 3.2 mm drill TM32035-CQ (Brainlab Cirq, Dr Paul Licina)', lead: BEN, also: [BRENT], column: 'maker',
      notes: 'For Brainlab / Dr Paul Licina. Maker: MAC (Cody).\nNext: chase Cody for completion of the laser marking. Collect, get the final drawing and confirm it is added to MAC\'s drill ARTG, then quote Brainlab.\nHistory: original drawing to Michael 22 Sep. Sent back to MAC 12 Nov for extra laser marking: "3.2x35mm" on the shaft (instead of "32mm") plus "35mm Fixed Length Depth Stop". 12 mm stop welded on, 420SS body. Brenton told Brainlab (Pauline Franz, Tom Bronts) on 15 Nov the drill is imminent.' }),
    task(8, { task: 'Curved 6 mm periosteal elevator MS-100.8 x3', lead: BEN, also: [BRENT], column: 'production',
      notes: 'For TechnoMed stock (customer asked for a harder edge). Maker: MAC (Michael).\nNext: confirm a PO has been raised and the drawing signed off. Expect delivery late Dec / early Jan.\nHistory: repeat of the Jan 2024 run — curved 6 mm, TL 200 mm, black thermoplastic handle. 17 Nov: Michael will make them in-house from 1.4034 SS (54–56 HRC), 4+ weeks plus heat treatment, same specs and price. Brenton approved x3 in the harder steel; early new year is fine.' }),
    task(9, { task: 'Brainlab navigation array rod clamp (revision cases)', lead: BEN, column: 'design',
      notes: 'For TechnoMed / Brainlab spine. In-house → MAC.\nNext: redraw from Cody\'s T07-201-000 — bring back a small distal offset (start ~10°, print a couple of variants), remove the M10x1 slap hammer fitting, rename. Mat/Ewan to 3D print; test on each rod diameter with an array mounted. Then send drawing + rod samples to Cody to re-quote.\nHistory: T07-201-000 Rev 0 (28 May): 185 mm overall, 150 mm shaft, upright fork onto the rod locked with a T15 M5 grub screw, Brainlab adaptor at both ends, 420SS 48–52 HRC, bead blast, self-retaining T15 driver. Quoted 10 Jun for 10 sets — not ordered. Cody wants rod samples and to confirm a 250 mm driver length. Handed to Ben 15 Nov.' }),
    task(10, { task: 'Brainlab table-rail reference array clamp (Dr Paul Licina, Brisbane)', lead: BEN, column: 'customer',
      notes: 'For Brainlab / Dr Paul Licina. In-house → MAC. Waiting on Brainlab.\nNext: get Brainlab to confirm the table make/model, rail size (expect EU 25 x 10 mm), gap behind the rail and standoff post spacing (asked Pauline Franz / Tom Bronts 15 Nov; brief also names Oscar Henzell). Then redraw from Cody\'s T07-202-000 and have Mat/Ewan print.\nDesign: replaces an off-label Brainlab C-clamp set-up for ACDF cases. T07-202-000 is drawn for a 30 x 10 mm rail and slides on from the end. Needs a 25 x 10 mm channel (DIN EN ISO 19054), drop-on fit anywhere along the rail (gap behind ~11–14 mm, to confirm), at least two independent rotation axes plus reach, hand-lockable through drapes, rail knob accessible. Needs adding to MAC\'s ARTG listing before clinical use.' }),
    task(11, { task: 'Brainlab spinous process clamp – low profile (A/Prof Mitchell Hansen, Newcastle)', lead: BRENT, also: [BEN], column: 'design',
      notes: 'For Brainlab (Daniel Ferreira) / A/Prof Mitchell Hansen. In-house → MAC.\nNext: Brenton to confirm direction with Dan/Mitch. Preferred route: keep the existing Brainlab wedge clamp (curved arms, wedge, wing nut) and redesign its interface to take the current twist-lock array. Draw, print and test on the printed vertebra model.\nHistory: request 10 Nov — straight arms to reduce incision size, pins up the arms. Brenton replied 12 Nov with engineering concerns (V-closing jaws, grips the weak tip, pushes itself off, ~15% width saving) and floated a modular two-blade concept; STLs and a vertebra model sent to Mat for Ewan to print. Two-blade and hybrid designs since dropped as impractical. Could build several for Newcastle and Hobart surgeons.' }),
    task(12, { task: 'Rod cutter x2 (4.5/5.5/6.0 mm, Art 11-03-00-1801)', lead: BEN, column: 'maker',
      notes: 'For RHH & Calvary (hand-held rod cutter requests). Maker: MAC (Michael, via Germany).\nNext: get a price and lead time from Michael for 2 x 11-03-00-1801 (review spec sheets -1800/-1801/-1804 first). Once quoted, ask Amanda (SIGNUS) to fund one; SomaCare (SeaSpine distributor from 2027) funds the other. Hold distributor emails until the quote is back.\nHistory: options sourced by Michael in June from Germany. No 5.0 mm option exists. Quote for 2 requested 17 Jun; no price or lead time since. Handed to Ben 15 Nov.' }),
    task(13, { task: 'Rod-bending template – sterilisable 3D print', lead: BEN, priority: 'low', column: 'maker',
      notes: 'For TechnoMed (surgeon pre-op plan). Maker: MAC subcontractor.\nNext: chase Cody for price and timing from the subcontractor\'s print run (was due week of 9 Nov). Also get an answer on regulatory requirements for supplying a sterilised, non-implant template.\nNote: MAC can\'t print sterilisable plastic in-house, so it went on a subcontractor\'s run. The source file may contain patient data — handle with care. Could become a regular service.' }),
    task(14, { task: 'Diplomat Thani cross-link driver (short) – Calvary', lead: BEN, priority: 'low', column: 'scoping',
      notes: 'For Dr Nova Thani / Calvary. Maker: MAC.\nNext: scope it and send to MAC (the removed driver is in the office back room). No email with MAC yet.' }),
    task(15, { task: 'CMF dental and osteotomy instruments (from Germany via Michael)', lead: MAT, priority: 'low', column: 'production',
      notes: 'For RHH CMF. Maker: MAC (Michael). Partly complete.\nNext: pay the invoice when it arrives. Send the couple that aren\'t right back to Michael for adjustment.\nHistory: Mat confirmed 12 Oct most are fine and asked for the invoice; a couple aren\'t what the hospital wanted.' }),

    // ── Older MAC jobs — Ben to mark Done or move back into the pipeline ──
    task(16, { task: 'Nerve root retractor (for Ankush)', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (17 Jun): Ben sent a sample to Cody in May. Brenton thought MAC\'s price was steep and asked Ben to check whether Eland (E4) had something similar. Retractors now on RHH sets (consignment record still to update).' }),
    task(17, { task: 'Anterior lumbar disc space spreader MM-49.3510 – modifications', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (14 Apr): Brenton told Michael to proceed 9 Apr. MAC to retrofit, then bill E4 the total.' }),
    task(18, { task: 'MiniAO cannulated ratcheting handles x4 – quote', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (31 Mar): Ben requested a quote. No reply found.' }),
    task(19, { task: 'Cannulated / navigated pedicle probes – laser marking and jig', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (13 Apr): probes went to MAC in March; Michael making a jig to check symmetry. Linked to LifeHealthcare NZ prototype probes.' }),
    task(20, { task: 'Brainlab ICM sterilisation trays', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (16 Dec 2025): Cody offered to help Jess Wilson (Brainlab); asked for a demo tray and photos.' }),
    task(21, { task: 'Synframe blue clamp – seized thread repair', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (11 Dec 2025): Ben posted it to MAC for repair or replacement.' }),
    task(22, { task: 'Frasier suckers and driver heat treatment', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (16 Dec 2025): suckers ready for collection; driver heat treatment still to come.' }),
    task(23, { task: 'Revision instrument set – Mini-AO Torx shafts (TL 165 mm)', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (12 Nov 2025): Brenton sent Michael the list of shafts to build.' }),
    task(24, { task: 'Kerrison sharpening and power drill', lead: BEN, priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (5 Feb): Brenton asked Michael for an update on "our power drill".' }),
    task(25, { task: 'CMF – condyle stripper sharpening, Ragnell retractors (Stille 10-24808 x3)', lead: BEN, also: [MAT], priority: 'low', column: 'confirm',
      notes: 'Older job — confirm closed or move it back.\nLast known (3 Mar): Mat\'s earlier CMF requests; probably folded into the German CMF order.' }),

    // ── Completed, for reference ──
    task(26, { task: 'Brainlab trauma drill guide – reverse engineering (RHH loaner)', lead: BEN, column: 'done', closed: '2026-11-15',
      notes: 'Samples returned to RHH; manufacture is tracked as its own task.' }),
    task(27, { task: 'Diplomat 5.5 mm tap AC0005 – repair (SIGNUS-owned)', lead: BEN, column: 'done', closed: '2026-11-15',
      notes: 'Damaged at Calvary; SIGNUS sent a replacement. Back in the office, nothing further.' }),
    task(28, { task: 'CYLOX screwdriver – broken tip (SIGNUS complaint)', lead: BEN, column: 'done', closed: '2026-11-20',
      notes: 'Complaint form sent to Jasper Hanson (SIGNUS) 19 Nov; driver returned to SIGNUS 20 Nov.' })
  ]
}

// ─── Brought up to date from projects@ (Brent, 10 Dec 2026) ─────────────────
// "Pull all data from items I have sent recently to projects@technomed." Read
// by hand from the mailbox (20 Nov – 10 Dec 2026) for the instrument projects
// sheet. Applied once, like the register: each register task gets its sheet
// fields (`instrument`) where it has none, a dated update as a comment, and a
// new status only if nobody has moved it since the register put it there.
// New projects from the emails are added; nothing is deleted. Quote and PO
// numbers kept; no prices, phone numbers or outside email addresses.

const MAC = 'MAC Surgical'
const upd = (column, instrument, comment) => ({ ...(column ? { column } : {}), instrument, ...(comment ? { comment } : {}) })

export const INSTRUMENT_UPDATE = {
  id: 'instrument-update-2026-12-10',
  kind: 'update',
  projectId: 'prj-instruments',
  at: '2026-12-10T06:00:00.000Z',
  updates: {
    'instr-01': upd('', { customer: 'Brainlab', maker: 'MAC Surgical (TBC)', nextAction: 'Confirm with Brainlab when the sample instruments are coming; Brenton\'s photos of the X-Press clip are on projects@ (20 Nov).', lastUpdate: '2026-11-20' }),
    'instr-02': upd('production', { customer: 'Dr Nova Thani (Calvary)', maker: MAC, nextAction: 'MAC making two guides — sample 1.24 mm wire received 24 Nov. Chase the ETA before Nova\'s next odontoid case.', lastUpdate: '2026-11-24' },
      '24 Nov (projects@): Cody received the 1.24 mm K-wire sample and is making two guides.'),
    'instr-03': upd('customer', { customer: 'Dr Nova Thani / SIGNUS', maker: MAC, nextAction: 'SIGNUS (Jasper) to come back after their stocktake and a meeting with SG; then brief MAC for a quote.', lastUpdate: '2026-11-27' },
      '27 Nov (projects@): Brenton introduced projects@ and Ben to SIGNUS; Jasper will come back once their stocktake is done.'),
    'instr-04': upd('', { customer: 'RHH ortho theatres', maker: MAC, theirQuote: 'QUOTE0012662', ourQuote: 'QU0502; QU0505 (K-wires)', nextAction: 'RHH blue req is through management and finance; K-wire quote QU0505 with stores (1 Dec). On RHH\'s PO, give MAC the go-ahead.', leadTime: '6–8 weeks from PO', lastUpdate: '2026-12-01' },
      '23 Nov – 1 Dec (projects@): RHH put the blue req in for QU0502 (reference code 41839A, may change with the guide). Quote QU0505 for 10 SIJ K-wires sent; RHH sent it to stores 1 Dec as part of the existing pelvic set (no MAP needed). Brenton is holding the loan kit meanwhile.'),
    'instr-05': upd('confirm', { customer: 'RHH pelvic trauma / stock', maker: MAC, theirQuote: '00012501', ourPo: 'PO-0147', artg: 'MAC ARTG received 25 Nov', leadTime: '2 weeks', nextAction: 'Ready 23 Nov and collected (Smartways 15784991). Check the laser marking, restock and mark done.', lastUpdate: '2026-11-25' },
      '23–25 Nov (projects@): the 2.8 mm wires were ready with the 3D printed rod; collection booked; MAC sent the ARTG.'),
    'instr-06': upd('', { customer: 'Calvary / RHH Brainlab sets', maker: MAC, nextAction: 'Ben asked MAC for the quote on 1 Dec — chase again; raise the PO when it comes.', lastUpdate: '2026-12-01' },
      '1 Dec (projects@): Ben followed up with Cody for a quote so a PO can be sent.'),
    'instr-07': upd('production', { customer: 'Brainlab (Dr Paul Licina)', maker: MAC, artg: 'MAC ARTG and updated drawing received 25 Nov; TechnoMed caution document being finalised', nextAction: 'Coming back in the box with the Brainlab gear (Smartways 15861696, 9 Dec). Check the re-done marking, finish the caution document, quote Brainlab.', lastUpdate: '2026-12-09' },
      '23 Nov – 9 Dec (projects@): the re-marking faded the maker label and lot number, so it went back to be redone (freight credited). Ready again 25 Nov with the ARTG and updated drawing; MAC to send it with the Brainlab gear.'),
    'instr-08': upd('', { customer: 'Tasman Med Tech', maker: 'MAC Surgical (Michael)', nextAction: 'Brenton confirmed x3 in 1.4034 steel (54–56 HRC) on 10 Dec — get the drawing for sign-off and send the PO.', leadTime: '4+ weeks plus heat treatment — early January', lastUpdate: '2026-12-10' },
      '10 Dec (projects@): Brenton followed up with Michael, confirming the three in the harder steel.'),
    'instr-09': upd('', { customer: 'TechnoMed / Brainlab spine', maker: 'In-house, then MAC', nextAction: 'Redraw from T07-201-000 with a small distal offset; Mat/Ewan to print variants; then rod samples to MAC to re-quote.', lastUpdate: '2026-11-15' }),
    'instr-10': upd('', { customer: 'Brainlab (Dr Paul Licina)', maker: 'In-house, then MAC', artg: 'To be added to MAC\'s ARTG before clinical use', nextAction: 'Ben to update Pauline (Brainlab) on progress (asked 4 Dec); still need the table make, rail size and gap behind the rail.', lastUpdate: '2026-12-04' },
      '4 Dec (projects@): Brenton asked Ben to give Pauline at Brainlab an update on the bed clamp.'),
    'instr-11': upd('', { customer: 'Brainlab / A/Prof Mitchell Hansen (Newcastle)', maker: 'In-house, then MAC', nextAction: 'Ewan printing both designs (STLs to Mat 7 Dec); Brenton to go through them with Mitch to settle the brief.', lastUpdate: '2026-12-07' },
      '7 Dec (projects@): Brainlab asked Brenton to talk to Mitch directly; STLs of the two designs sent to Mat for Ewan to print.'),
    'instr-12': upd('', { customer: 'RHH & Calvary', maker: 'MAC Surgical (Michael, from Germany)', nextAction: 'Get a price and lead time for 2 x 11-03-00-1801.', lastUpdate: '2026-11-15' }),
    'instr-13': upd('customer', { customer: 'Brainlab (Brisbane)', maker: 'MAC subcontractor (3D print)', nextAction: 'Printed 5.5 mm template sent to Brainlab Brisbane 24 Nov; Brenton asked Oscar for the surgeon\'s feedback 10 Dec.', lastUpdate: '2026-12-10' },
      '23 Nov – 10 Dec (projects@): the 5.5 mm rod template was printed in sterilisable thermoplastic, collected by Brainlab on 24 Nov for Oscar to show the surgeon; Brenton followed up 10 Dec.'),
    'instr-14': upd('', { customer: 'Dr Nova Thani (Calvary)', maker: MAC, nextAction: 'Scope it and send to MAC (the removed driver is in the office back room).' }),
    'instr-15': upd('', { customer: 'RHH CMF', maker: 'MAC Surgical (Michael, from Germany)', nextAction: 'Pay the invoice when it arrives; send the couple that are not right back for adjustment.' }),
    'instr-16': upd('', { maker: MAC }),
    'instr-17': upd('', { customer: 'E4 Surgical', maker: MAC }),
    'instr-18': upd('', { maker: MAC }),
    'instr-19': upd('', { customer: 'Life Healthcare (NZ)', maker: MAC }),
    'instr-20': upd('', { customer: 'Brainlab', maker: MAC }),
    'instr-21': upd('', { maker: MAC }),
    'instr-22': upd('', { maker: MAC }),
    'instr-23': upd('', { maker: MAC }),
    'instr-24': upd('', { maker: MAC }),
    'instr-25': upd('', { customer: 'RHH CMF', maker: MAC }),
    'instr-26': upd('', { customer: 'RHH', maker: MAC }),
    'instr-27': upd('', { customer: 'SIGNUS', maker: 'SIGNUS' }),
    'instr-28': upd('', { customer: 'SIGNUS', maker: 'SIGNUS' })
  },
  tasks: [
    task(29, { task: 'Single pin fixator sets for MUH (Brainlab, Sydney) – 6 long pins, 2 slap hammers, 2 trays', lead: BRENT, also: [BEN], priority: 'urgent', column: 'customer',
      notes: 'For Brainlab — MUH in Sydney adding spine navigation to their Curve. Maker: MAC (Cody).\nA set is one tray with a 100 mm and a 150 mm single pin fixator (S38-012-000 / -002) and a slap hammer.\nHistory: Brainlab asked 8 Dec for 2 sets plus a custom sharp probe; one long pin in stock and enough short ones. MAC quote QUOTE0012712, updated 9 Dec for 6 long pins, 2 slap hammers and 2 trays (no finished slap hammers in stock, part-made parts).' }),
    task(30, { task: 'TM00002 cold chisel x2 (repeat of the 2021 Calvary Lenah Valley chisel)', lead: BEN, column: 'customer',
      notes: 'Maker: MAC (Michael). Same as the signed drawing: 210 mm, solid 24 mm handle, 90 mm knurled section; laser marked "Calvary Lenah Valley Ortho Cold Chisel TM00002" plus lot.\nHistory: Ben asked MAC 2 Dec; Michael quoted 2 Dec — made after the Christmas break, 2–3 weeks. Kylie asked for a quote so she can raise a PO (Ben, 8 Dec).' }),
    task(31, { task: 'TM-3500 replacement trocar – WAND registration and price (Life Healthcare NZ)', lead: BRENT, also: [BEN], column: 'customer',
      notes: 'For Life Healthcare (NZ) — the trocar of the cannulated probes (TM-35000) supplied on their PO 4500036995 / QU-0411. Maker: MAC.\nHistory: LHC asked 25 Nov for a code, ARTG and WAND for the trocar alone (they hold 3 probes). MAC sent quote QUOTE0012683 and its trocar ARTG 26 Nov; LHC has the price and wants the item on their system. WAND application submitted 29 Nov through Paragon; Paragon checking with their regulatory manager (9 Dec). LHC chased 9 Dec.' }),
    task(32, { task: 'CIRQ drill caution document (drills without depth stops)', lead: BRENT, also: [BEN], column: 'design',
      notes: 'For Brainlab / RHH. In-house.\nHistory: 29 Nov — Ben to open the TM loan drill guide tray at RHH, which holds CIRQ instruments and drills without depth stops. 4 Dec — Brenton finalising the caution document for using the CIRQ drill.' }),
    task(33, { task: 'Visit to MAC Surgical, Brookvale – Ben and Brenton', lead: BEN, also: [BRENT], priority: 'low', column: 'scoping',
      notes: 'A day at the MAC workshop with the team to work through the open projects. Erin supports the trip for both (1 Dec); January suggested.' })
  ],
  newInstrument: {
    'instr-29': { customer: 'Brainlab – MUH Sydney', maker: MAC, theirQuote: 'QUOTE0012712', nextAction: 'Send Brainlab our quote for the two sets; order from MAC on their go-ahead and confirm the tray layout.', lastUpdate: '2026-12-09' },
    'instr-30': { customer: 'Kylie (quote request; laser marked for Calvary Lenah Valley)', maker: 'MAC Surgical (Michael)', leadTime: '2–3 weeks, from January', nextAction: 'Send Kylie our quote so she can raise a PO; then give MAC the go-ahead.', lastUpdate: '2026-12-08' },
    'instr-31': { customer: 'Life Healthcare (NZ)', maker: MAC, theirQuote: 'QUOTE0012683', ourQuote: 'QU-0411 (the probes)', artg: 'MAC trocar ARTG received 26 Nov; WAND submitted 29 Nov via Paragon', nextAction: 'Chase Paragon for the WAND sponsorship; tell Life Healthcare once it is approved.', lastUpdate: '2026-12-09' },
    'instr-32': { customer: 'Brainlab / RHH', maker: 'TechnoMed (in-house)', nextAction: 'Ben to check the RHH TM loan drill guide tray; Brenton to finish the caution document.', lastUpdate: '2026-12-04' },
    'instr-33': { customer: 'TechnoMed', maker: MAC, nextAction: 'Pick a date with MAC (January suggested) and take the open project list.', lastUpdate: '2026-12-01' }
  }
}

// ─── projects@ and brenton@ again, 10–17 Dec 2026 (Brent, 17 Dec 2026) ──────
// "Find the most recent and fully up to date MAC Surgical projects list and
// ensure all projects are on it." The 20 Nov register is still the newest
// list; the sheet is its live copy. Since the 10 Dec update: the RHH bed arm
// repair going to MAC, the slimmer bone funnel for Ankush (E4), and news on
// CYLOX, the elevators and the spinous process clamps. A field the 10 Dec
// update wrote is brought up to date only while it still says what that
// update said (`after`) — a value typed in the portal is never replaced.

export const INSTRUMENT_UPDATE_2 = {
  id: 'instrument-update-2026-12-17',
  kind: 'update',
  projectId: 'prj-instruments',
  at: '2026-12-17T06:00:00.000Z',
  after: [INSTRUMENT_UPDATE],
  updates: {
    'instr-03': upd('maker', { customer: 'Dr Nova Thani / SIGNUS', maker: 'SIGNUS (Germany), else in-house', nextAction: 'SIGNUS Germany to commit a date for each of the four CYLOX ST changes by Tue 22 Dec; otherwise we make them in-house from January (and Nova goes back to Shoreline).', lastUpdate: '2026-12-17' },
      '28 Nov – 17 Dec (email): Brenton asked SIGNUS Germany for timelines on four CYLOX ST changes — awl sheath with a stepped tip that sits in the plate opening, hand-held variable-angle drill guide (40–50 mm cylindrical section), self-retaining screwdriver, modified locking cam driver. No reply, so on 17 Dec he asked for a committed date for each by 22 Dec, or TechnoMed makes them in-house from January.'),
    'instr-08': upd('production', { nextAction: 'Elevators with MAC this week, then the handles — send Michael the laser-marking wording. Delivery after the Christmas break.', leadTime: 'After the Christmas break', lastUpdate: '2026-12-13' },
      '13 Dec (email): Michael — the elevators are due with MAC this week, then the handles; he needs our laser-marking instructions. Delivery after the break.'),
    'instr-11': upd('', { nextAction: 'Ewan printed both designs on 14 Dec — check the prints, then go through them with Mitch to settle the brief.', lastUpdate: '2026-12-14' },
      '14 Dec (email): Ben chased; Mat said Ewan was printing them that night.')
  },
  tasks: [
    task(34, { task: 'RHH bed arm tray – lost locking dowel, repair at MAC', lead: MAT, also: [BRENT], priority: 'urgent', column: 'maker',
      notes: 'For RHH CSD (one arm is KT Medical\'s). Maker: MAC (Cody), as our preferred repairer.\nHistory: 15–17 Dec — both arms found fully dismantled and the small metal locking dowel lost; the Dakota bed arm may still be usable meanwhile. KT are happy for it to go to MAC but want to know why it was taken apart and a plan so it does not happen again. 16 Dec — Brenton gave RHH CSD (Kirsty) MAC\'s address; RHH sending it that day. We liaise with MAC on the repair.' }),
    task(35, { task: 'Slimmer bone funnel for Dr Gupta (E4)', lead: BEN, priority: 'low', column: 'maker',
      notes: 'For Dr Ankush Gupta. Supplier: E4 Surgical — not a MAC job.\nHistory: Ben asked E4 (Kian) 25 Nov; Ankush chose the black-handle funnel 2 Dec; Roy (E4) is sending it with the next consignment replenishment. Ben had sketched a custom one if needed: 8 mm OD, 6 mm ID, 200 mm, plunger finishing flush.' })
  ],
  newInstrument: {
    'instr-34': { customer: 'RHH CSD / KT Medical', maker: 'MAC Surgical (Cody)', nextAction: 'Confirm MAC has the arms; get a repair quote and time; answer KT on why it was taken apart and how we stop it.', lastUpdate: '2026-12-17' },
    'instr-35': { customer: 'Dr Ankush Gupta (Calvary)', maker: 'E4 Surgical', nextAction: 'Check the black-handle funnel arrives with E4\'s next replenishment and get it to Ankush; custom version only if it does not suit.', lastUpdate: '2026-12-02' }
  }
}

export const PROJECT_SEEDS = [INSTRUMENT_REGISTER, INSTRUMENT_UPDATE, INSTRUMENT_UPDATE_2]

/**
 * One update seed onto tasks already there. Never over a field somebody
 * changed in the portal: a status moves only while the task still sits in the
 * register's column; a sheet field is written only where it is empty; the
 * update goes on as a comment, which only ever adds.
 */
export async function applyUpdateSeed(seed, { getItem, saveItem, original = INSTRUMENT_REGISTER } = {}) {
  const was = new Map(original.tasks.map(t => [t.id, { column: t.column }]))
  // What earlier update seeds put there: still that value means nobody changed it.
  const earlier = new Map()
  for (const e of seed.after || []) {
    for (const [id, eu] of Object.entries(e.updates || {})) {
      const prev = earlier.get(id) || {}
      earlier.set(id, { ...prev, ...(eu.instrument || {}) })
      if (eu.column) was.set(id, { column: eu.column })
    }
    for (const t of e.tasks || []) {
      was.set(t.id, { column: t.column })
      earlier.set(t.id, { ...(e.newInstrument?.[t.id] || {}) })
    }
  }
  const project = normaliseProject({ id: seed.projectId, columns: ENGINEERING_COLUMNS })
  let changed = 0
  for (const [id, u] of Object.entries(seed.updates || {})) {
    const item = await getItem(id)
    if (!item || item.archived) continue
    let next = { ...item }
    const instrument = { ...(item.instrument || {}) }
    const before = earlier.get(id) || {}
    for (const [k, v] of Object.entries(u.instrument || {})) {
      if (v && (!instrument[k] || (before[k] && instrument[k] === before[k]))) instrument[k] = v
    }
    next.instrument = instrument
    const seeded = was.get(id)
    if (u.column && seeded && (item.column || '') === seeded.column && item.status !== 'done') {
      next = movedTo(next, u.column, project, seed.at)
    }
    if (u.comment) next = withComment(next, { text: u.comment, by: 'From projects@ (Claude)', at: seed.at })
    await saveItem({ ...next, updatedAt: seed.at })
    changed += 1
  }
  for (const t of seed.tasks || []) {
    if (await getItem(t.id)) continue
    await saveItem({ ...t, createdAt: seed.at, projectId: seed.projectId, source: 'projects@', instrument: seed.newInstrument?.[t.id] || {} })
    changed += 1
  }
  return changed
}

let applied = false // once this instance has seen every seed applied

/**
 * Applies any seed not applied yet. One GET per instance once all are in;
 * a seed whose project already exists (put in by hand, or a second instance
 * racing) only marks itself applied. Never throws — the board must load.
 */
export async function applyProjectSeeds({ seeds = PROJECT_SEEDS } = {}) {
  if (applied) return []
  try {
    const done = new Set(JSON.parse((await redis('get', SEEDED_KEY)) || '[]'))
    const todo = seeds.filter(s => !done.has(s.id))
    if (!todo.length) { applied = true; return [] }
    if ((await redis('set', LOCK_KEY, '1', 'NX', 'EX', '60')) !== 'OK') return []
    try {
      const projects = await getProjects().catch(() => [])
      const added = []
      for (const seed of todo) {
        if (seed.kind === 'update') {
          // Onto the board the register made; if it is not there yet, wait.
          if (!projects.some(p => p && String(p.id) === seed.projectId) && !added.length) continue
          await applyUpdateSeed(seed, { getItem: getWorklistItem, saveItem: saveWorklistItem })
          added.push(seed.id)
          done.add(seed.id)
          continue
        }
        if (!projects.some(p => p && String(p.id) === seed.project.id)) {
          await saveProject(normaliseProject({ ...seed.project, updatedAt: seed.project.createdAt }))
          for (const t of seed.tasks) await saveWorklistItem({ ...t, projectId: seed.project.id })
          added.push(seed.id)
        }
        done.add(seed.id)
      }
      await redis('set', SEEDED_KEY, JSON.stringify([...done]))
      applied = true
      return added
    } finally {
      await redis('del', LOCK_KEY).catch(() => {})
    }
  } catch {
    return []
  }
}

/** For tests: forget that this instance has applied the seeds. */
export function resetSeedMemo() { applied = false }
