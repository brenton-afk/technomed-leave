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

import { redis, saveProject, saveWorklistItem, getProjects } from './_redis.js'
import { normaliseProject } from '../src/projects/model.js'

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

export const PROJECT_SEEDS = [INSTRUMENT_REGISTER]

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
