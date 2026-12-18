// ─── Files on an instrument project (Brent, 18 Dec 2026) ─────────────────────
// "Automatically allocate files like drawings and pictures to the projects as
// we go along … the instrument production folder in dropbox should have some
// of the data for these projects … It needs to be super easy to upload a file
// to the projects page so we can keep track of everything in one place."
//
// Files are linked where they are in Dropbox, never copied. A project's words
// are matched against the folders and file names under FILE_ROOTS: a folder
// that is clearly this project's (every distinctive word of its name in the
// project's, or a product code in common) is allocated by itself, a weaker
// match is offered with Attach. Pure.

export const FILE_ROOTS = [
  '/Projects & Development/Instrument Production',
  '/Distributors/MAC Surgical'
]
export const UPLOAD_ROOT = '/Projects & Development/Instrument Production'

// Words that say nothing about which project a file is for.
const STOP = new Set(`a an and the of for to in on with at by from x mm cm dr prof ap
  copy final rev version v new old img image photo pic scan doc docx pdf xlsx xls jpg jpeg png heic
  brainlab mac surgical technomed tm instrument instruments set sets kit tray trays drawing drawings
  quote po customer project projects list repair repeat calvary rhh lenah valley hobart sydney brisbane newcastle
  low profile production design modification modifications build`.split(/\s+/).filter(Boolean))

const ALIAS = { sp: 'spinous', spinous: 'spinous', drills: 'drill', clamps: 'clamp', probes: 'probe', pins: 'pin', retractors: 'retractor', elevators: 'elevator', fixators: 'fixator', cutters: 'cutter', chisels: 'chisel', guides: 'guide', screws: 'screw', drivers: 'driver', suckers: 'sucker', frazier: 'frasier' }

/** A product or drawing code: letters then digits, or a long number ("tm32035", "ms100", "41839"). */
export const isCode = w => /^[a-z]{1,5}\d{3,}[a-z0-9]*$/.test(w) || /^\d{5,}$/.test(w)

/** The distinctive words of a name. "3.2x35" → 3.2, 35; "TM32035-CQ" → tm32035, cq. */
export function words(str) {
  const out = new Set()
  const s = String(str || '').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '')
  for (const raw of s.split(/[^a-z0-9.]+/)) {
    for (let w of raw.split(/(?<=\d)x(?=\d)/)) {
      w = w.replace(/^\.+|\.+$/g, '').replace(/mm$/, '')
      if (!w || STOP.has(w)) continue
      if (/^\d+$/.test(w) && w.length < 2) continue
      if (/^[a-z]$/.test(w)) continue
      w = ALIAS[w] || (w.length > 4 && /[^s]s$/.test(w) && !isCode(w) ? w.slice(0, -1) : w)
      if (!STOP.has(w)) out.add(w)
    }
  }
  return out
}

const segmentsBelow = (path, roots) => {
  const low = String(path).toLowerCase()
  const root = roots.find(r => low.startsWith(r.toLowerCase() + '/'))
  if (!root) return null
  return { root, parts: String(path).slice(root.length + 1).split('/') }
}

/** The project folder a file sits in (the first folder below its root), or '' for a loose file. */
export function folderOf(path, roots = FILE_ROOTS) {
  const s = segmentsBelow(path, roots)
  if (!s || s.parts.length < 2) return ''
  return `${s.root}/${s.parts[0]}`
}

const projectWords = task => {
  const ins = task.instrument || {}
  return words([task.task, ins.ourQuote, ins.theirQuote, ins.ourPo, ins.artg].filter(Boolean).join(' '))
}

/** How well a set of words matches a project's: { hit, of, codes }. */
function score(fileWords, pWords) {
  let hit = 0, codes = 0
  for (const w of fileWords) if (pWords.has(w)) { hit++; if (isCode(w)) codes++ }
  return { hit, of: fileWords.size, codes }
}

/**
 * Which files belong to which project. `tasks` are the sheet's rows (task
 * objects), `files` the Dropbox catalogue ({path, name, …}). Returns
 * { [taskId]: { auto: [path], suggest: [path] } }.
 *
 * A folder goes by itself to the one project it clearly names: all of its
 * distinctive words (at least two) in that project's and in no other's as
 * fully, or a code in common. A project takes one folder that way; any other
 * folder it matches as well, and loose files naming two of its words or a
 * code, are only offered.
 */
export function allocate(tasks = [], files = [], { roots = FILE_ROOTS } = {}) {
  const out = {}
  const pw = tasks.map(t => ({ id: t.id, w: projectWords(t) }))
  for (const t of pw) out[t.id] = { auto: [], suggest: [] }

  const folders = new Map()
  const loose = []
  for (const f of files) {
    const folder = folderOf(f.path, roots)
    if (folder) {
      if (!folders.has(folder)) folders.set(folder, [])
      folders.get(folder).push(f)
    } else if (segmentsBelow(f.path, roots)) loose.push(f)
  }

  // Each folder to the project it names best.
  const claims = []
  for (const [folder, list] of folders) {
    const fw = words(folder.split('/').pop())
    if (!fw.size) continue
    const ranked = pw.map(t => ({ id: t.id, ...score(fw, t.w) }))
      .filter(r => r.codes > 0 || r.hit >= 2)
      .sort((a, b) => b.codes - a.codes || b.hit - a.hit)
    if (!ranked.length) continue
    const best = ranked[0]
    const full = best.codes > 0 || (best.hit === best.of && best.hit >= 2)
    const clear = !ranked[1] || ranked[1].codes < best.codes || ranked[1].hit < best.hit
    for (const r of ranked) {
      if (r === best && full && clear) claims.push({ id: r.id, folder, list, strength: r.codes * 10 + r.hit })
      else if (r.codes > 0 || r.hit / r.of >= 0.6) out[r.id].suggest.push(...list.map(f => f.path))
    }
  }
  // One folder each by itself; the others it won are offered.
  const byTask = {}
  for (const c of claims) (byTask[c.id] ||= []).push(c)
  for (const [id, cs] of Object.entries(byTask)) {
    // Every folder sharing a product code goes by itself; of the rest, only the best.
    const coded = cs.filter(c => c.strength >= 10)
    const rest = cs.filter(c => c.strength < 10).sort((a, b) => b.strength - a.strength)
    coded.forEach(c => out[id].auto.push(...c.list.map(f => f.path)))
    rest.forEach((c, i) => out[id][i === 0 ? 'auto' : 'suggest'].push(...c.list.map(f => f.path)))
  }

  // Loose files by their own names, and files deeper in a folder that name a project's code.
  for (const f of loose) {
    const fw = words(f.name)
    for (const t of pw) {
      const s = score(fw, t.w)
      if (s.codes > 0 || s.hit >= 2) out[t.id].suggest.push(f.path)
    }
  }
  for (const id of Object.keys(out)) {
    const auto = new Set(out[id].auto)
    out[id].suggest = [...new Set(out[id].suggest)].filter(p => !auto.has(p))
  }
  return out
}

/** The folder a project's uploads go in: where most of its files already are, else a new one named after it. */
export function uploadFolderFor(task, attached = [], { root = UPLOAD_ROOT } = {}) {
  const counts = {}
  for (const f of attached) {
    const folder = folderOf(f.path, [root])
    if (folder) counts[folder] = (counts[folder] || 0) + 1
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  if (best) return best[0]
  const name = String(task?.task || 'Instrument project')
    .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  return `${root}/${name || 'Instrument project'}`
}

/** A safe file name for Dropbox. */
export function safeFileName(name) {
  const n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
  return n || 'file'
}

const IMAGE = /\.(jpe?g|png|heic|heif|gif|webp|tiff?|bmp)$/i
const DRAWING = /\.(dwg|dxf|step|stp|igs|iges|sldprt|sldasm|slddrw|x_t|stl|3mf)$/i
/** What kind of file it is, for the icon and the thumbnail. */
export function fileKind(name) {
  const n = String(name || '')
  if (IMAGE.test(n)) return 'picture'
  if (DRAWING.test(n) || /drawing|dwg|\bdrg\b/i.test(n)) return 'drawing'
  if (/\.pdf$/i.test(n)) return 'pdf'
  if (/\.(xlsx?|csv)$/i.test(n)) return 'sheet'
  if (/\.(docx?|txt|rtf)$/i.test(n)) return 'document'
  return 'file'
}
export const isPicture = name => IMAGE.test(String(name || ''))

/** A project's stored files with what the catalogue now says about them. */
export function mergeFiles(record = {}, catalogue = []) {
  const byPath = new Map(catalogue.map(f => [String(f.path).toLowerCase(), f]))
  const hidden = new Set((record.hidden || []).map(p => String(p).toLowerCase()))
  return (record.files || [])
    .filter(f => !hidden.has(String(f.path).toLowerCase()))
    .map(f => ({ ...f, ...(byPath.get(String(f.path).toLowerCase()) ? { size: byPath.get(String(f.path).toLowerCase()).size, modified: byPath.get(String(f.path).toLowerCase()).modified } : {}) }))
    .sort((a, b) => String(b.modified || b.at || '').localeCompare(String(a.modified || a.at || '')))
}
