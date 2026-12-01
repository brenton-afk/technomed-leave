// ─── Incident reports (Brent, 1 Dec 2026, mock-up A) ─────────────────────────
// "An incident reporting feature which is a similar set up to the booking of a
// case with tabs and buttons you can choose to explain the situation/story."
// Three steps: what happened (the case, the kind, the items from its usage),
// the story (tapped chips), then the report written from the taps — every word
// of it editable — with who hears about it. Pure: shared by the screen and
// api/_incidents.js, so the report the person reads is the one that is sent.

export const KINDS = [
  { id: 'implant', label: 'Implant broke or failed' },
  { id: 'instrument', label: 'Instrument broke' },
  { id: 'kit', label: 'Wrong or missing kit' },
  { id: 'sterile', label: 'Sterility problem' },
  { id: 'harm', label: 'Patient harm' },
  { id: 'near', label: 'Near miss' },
  { id: 'courier', label: 'Courier or delivery' },
  { id: 'other', label: 'Something else' }
]

const VIEW = { title: 'Our view', chips: ['High load, not the implant', 'Possible implant fault', 'Not sure yet'] }

// Each kind's story: groups of chips. Tapped once a chip is so; tapped twice it
// was looked for and not seen ("No rod slid through"), the way Brent's report
// on the Mariner screws read; a third tap clears it.
export const STORY = {
  implant: [
    { title: 'When was it found?', chips: ['In theatre', 'Before discharge', 'After discharge', 'At follow-up'] },
    { title: 'How long after surgery?', chips: ['Same day', '1–2 days', '3–4 days', '5–6 days', '1–2 weeks', 'Longer'] },
    { title: 'What broke?', twice: true, chips: ['Screw broke at the neck', 'Screw broke in the shaft', 'Rod broke', 'Rod slid through', 'Set screw came loose', 'Tulip came off', 'Cage moved', 'Plate or screw backed out'] },
    { title: 'The setting', chips: ['Vertebral fracture', 'Kyphotic deformity', 'Poor bone', 'Fall after surgery', 'Infection', 'None known'] },
    { title: 'What happened next', chips: ['Revision done', 'Implants recovered', 'Not recovered — hospital policy', 'Replaced with another system', 'More surgery planned'] },
    VIEW
  ],
  instrument: [
    { title: 'When was it found?', chips: ['In theatre', 'In CSSD', 'Checking the tray'] },
    { title: 'What was wrong?', twice: true, chips: ['Broke', 'Bent or blunt', 'Would not lock or assemble', 'Part missing', 'Packaging damaged'] },
    { title: 'Any effect on the patient?', chips: ['No patient impact', 'Surgery delayed', 'Fragment retrieved from patient', 'Fragment not retrieved'] },
    { title: 'What happened next', chips: ['Taken out of service', 'Sent for repair', 'Replacement requested'] }
  ],
  kit: [
    { title: 'What went wrong?', chips: ['Wrong kit sent', 'Kit missing', 'Tray missing', 'Implant missing from tray', 'Arrived late', 'Not sterile in time'] },
    { title: 'Effect on the case', chips: ['No delay', 'Case delayed', 'Case cancelled', 'Borrowed from the other hospital'] },
    { title: 'Likely cause', chips: ['Booking error', 'Courier', 'Hospital CSSD', 'Distributor'] }
  ],
  sterile: [
    { title: 'What was found?', chips: ['Wrap torn', 'Wet pack', 'Indicator failed', 'Debris on an instrument', 'Implant past its expiry'] },
    { title: 'When was it found?', chips: ['Before opening', 'After opening', 'During the case'] },
    { title: 'What happened next', chips: ['Reprocessed', 'Replaced', 'Case delayed'] }
  ],
  harm: [
    { title: 'What happened?', chips: ['Wrong implant used', 'Implant malpositioned', 'Nerve injury', 'Dural tear', 'Infection', 'Other harm'] },
    { title: 'How serious?', chips: ['No lasting harm', 'Further surgery needed', 'Serious harm'] },
    { title: 'Who knows?', chips: ['Surgeon aware', 'Hospital incident logged', 'Family informed'] },
    VIEW
  ],
  near: [
    { title: 'What nearly happened?', chips: ['Wrong size nearly opened', 'Wrong side', 'Expired item found', 'Missing item noticed before the case'] },
    { title: 'Who caught it?', chips: ['Rep', 'Nurse', 'Surgeon', 'CSSD'] }
  ],
  courier: [
    { title: 'What went wrong?', chips: ['Late', 'Damaged', 'Wrong address', 'Lost', 'Not picked up'] },
    { title: 'Courier', chips: ['Jet Couriers', 'Smartways', "Distributor's courier"] },
    { title: 'Effect on the case', chips: ['No delay', 'Case delayed', 'Case cancelled'] }
  ],
  other: [
    { title: 'Effect', chips: ['No patient impact', 'Delay', 'Further surgery'] }
  ]
}

// Distributors an incident can go to, by their usage key. Each has its own
// contact in Admin → Supplier notices (api/_bookingNotices.js, `incident_*`).
export const INCIDENT_DISTRIBUTORS = [
  { key: 'signus', name: 'Signus', contact: 'incident_signus' },
  { key: 'e4', name: 'E4 Surgical', contact: 'incident_e4' },
  { key: 'device', name: 'Device Technologies', contact: 'incident_device' },
  { key: 'kt', name: 'KT Medical', contact: 'incident_kt' },
  { key: 'globus', name: 'Globus / NuVasive', contact: 'incident_globus' }
]

/** The incident distributor for a usage item's distributor key (Boost → Device). */
export function incidentDistributorOf(key) {
  const k = String(key || '').toLowerCase()
  if (!k) return ''
  if (k.startsWith('device')) return 'device'
  if (k.startsWith('kt') || k === 'dtbv') return 'kt'
  return INCIDENT_DISTRIBUTORS.some(d => d.key === k) ? k : ''
}

/** The distributor most of the chosen items came from. */
export function distributorFromItems(items = []) {
  const count = {}
  for (const i of items) {
    const k = incidentDistributorOf(i?.distributorKey)
    if (k) count[k] = (count[k] || 0) + (Number(i.quantity) || 1)
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}

const str = v => String(v ?? '').trim()
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** '2026-11-19' → '19 November 2026'. */
export function longDate(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(day))
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : str(day)
}

const HOSPITALS = { RHH: 'Royal Hobart Hospital', CLV: 'Calvary Lenah Valley' }
export const hospitalName = h => HOSPITALS[str(h).toUpperCase()] || str(h)

/** One item as a line: "Mariner uniaxial screw 6.5 x 50 mm, SEA-MD1-126550 – x2". */
export function itemLine(i = {}) {
  const what = [str(i.description), str(i.size)].filter(Boolean).join(' ')
  const code = str(i.referenceCode)
  const qty = Number(i.quantity) || 1
  return `${[what || 'Item', code].filter(Boolean).join(', ')} – x${qty}`
}

/** What a chip says in the report, tapped once (yes) or twice (not seen). */
function chosen(story = {}, kind) {
  const groups = STORY[kind] || STORY.other
  const yes = [], no = [], view = []
  for (const g of groups) {
    for (const chip of g.chips) {
      const v = story[chip]
      if (v === 1 && g === VIEW) view.push(chip)
      else if (v === 1) yes.push(chip)
      else if (v === 2) no.push(chip)
    }
  }
  return { yes, no, view }
}

const VIEW_WORDS = {
  'High load, not the implant': 'We believe this was caused by high load through the construct, not by implant failure.',
  'Possible implant fault': 'An implant fault cannot be ruled out, and we would like it investigated.',
  'Not sure yet': 'The cause is not yet clear.'
}

/** The report written from the taps: a title and plain text, every line editable. */
export function draftReport(incident = {}) {
  const kind = KINDS.find(k => k.id === incident.kind) || KINDS[KINDS.length - 1]
  const c = incident.case || {}
  const items = incident.items || []
  const system = str(incident.system) || str(items[0]?.system)
  const { yes, no, view } = chosen(incident.story, kind.id)

  const title = [system, kind.label.toLowerCase()].filter(Boolean).join(' – ')
  const lines = []
  const facts = [
    c.patientSurname && `Patient: ${c.patientSurname}`,
    c.surgeonSurname && `Surgeon: ${c.surgeonSurname}`,
    c.hospital && `Hospital: ${hospitalName(c.hospital)}`,
    c.date && `Date of surgery: ${longDate(c.date)}`
  ].filter(Boolean)
  if (facts.length) lines.push(facts.join('\n'))
  if (items.length) lines.push(['Items involved (from the usage):', ...items.map(i => `- ${itemLine(i)}`)].join('\n'))
  const happened = [...yes.map(y => `- ${y}`), ...(no.length ? [`- No evidence of: ${no.map(n => n.charAt(0).toLowerCase() + n.slice(1)).join(', ')}`] : [])]
  if (happened.length) lines.push(['What happened:', ...happened].join('\n'))
  if (str(incident.notes)) lines.push(str(incident.notes))
  if (view.length) lines.push(view.map(v => VIEW_WORDS[v] || v).join(' '))
  return { title: title || kind.label, text: lines.join('\n\n') }
}

/** The screen's one rule before step 2: a kind, and a case or a reason there is none. */
export function stepOneDone(incident = {}) {
  return Boolean(incident.kind) && (Boolean(incident.caseId) || incident.noCase === true)
}

/** What may be stored: only these fields, in these shapes. */
export function cleanIncident(raw = {}) {
  const kind = KINDS.some(k => k.id === raw.kind) ? raw.kind : ''
  const story = {}
  const known = new Set((STORY[kind] || []).flatMap(g => g.chips))
  for (const [chip, v] of Object.entries(raw.story || {})) {
    if (known.has(chip) && (v === 1 || v === 2)) story[chip] = v
  }
  const c = raw.case || {}
  return {
    kind,
    caseId: str(raw.caseId).slice(0, 80),
    noCase: raw.noCase === true,
    case: {
      patientSurname: str(c.patientSurname).slice(0, 60),
      surgeonSurname: str(c.surgeonSurname).slice(0, 60),
      hospital: str(c.hospital).slice(0, 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(str(c.date)) ? str(c.date) : '',
      folderName: str(c.folderName).slice(0, 200)
    },
    system: str(raw.system).slice(0, 80),
    items: (Array.isArray(raw.items) ? raw.items : []).slice(0, 40).map(i => ({
      description: str(i.description).slice(0, 200),
      referenceCode: str(i.referenceCode).slice(0, 60),
      size: str(i.size).slice(0, 60),
      lotNumber: str(i.lotNumber).slice(0, 60),
      quantity: Math.max(1, Math.min(99, Number(i.quantity) || 1)),
      distributorKey: str(i.distributorKey).slice(0, 40),
      system: str(i.system).slice(0, 80)
    })),
    story,
    notes: str(raw.notes).slice(0, 2000),
    distributor: INCIDENT_DISTRIBUTORS.some(d => d.key === raw.distributor) ? raw.distributor : '',
    report: {
      title: str(raw.report?.title).slice(0, 200),
      text: String(raw.report?.text ?? '').replace(/\r\n?/g, '\n').slice(0, 8000)
    },
    attach: { scan: raw.attach?.scan !== false, sheet: raw.attach?.sheet !== false },
    tell: { distributor: raw.tell?.distributor !== false, hospital: raw.tell?.hospital === true }
  }
}
