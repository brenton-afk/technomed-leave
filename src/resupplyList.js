// ─── Past resupplies (Brent, 16 Dec 2026) ────────────────────────────────────
// "A tracker in the resupply scanner that gives us the option to look at
// resupply documents that were scanned into the portal. Like a list a bit
// like the usage scanner." Pure: the stored entries and their usage cases in,
// the rows the list draws out. No price ever — the entries hold none.

/** Where a resupply's document sits in Dropbox, or '' when it was not filed. */
export function filedPathOf(entry, record) {
  if (entry?.filedPath) return entry.filedPath
  if (!entry?.filed || !record?.dropboxPath) return ''
  return `${String(record.dropboxPath).replace(/\/+$/, '')}/${entry.filed}`
}

export function resupplyRows(entries = [], records = {}) {
  return entries.map(e => {
    const r = e.usageId ? records[e.usageId] : null
    const lines = Array.isArray(e.lines) ? e.lines : []
    return {
      id: e.id,
      at: e.at || '',
      distributor: e.distributor || '',
      distributorKey: e.distributorKey || '',
      documentNumber: e.documentNumber || '',
      documentDate: e.documentDate || '',
      stage: e.stage || '',
      owingAfter: e.owingAfter ?? null,
      scannedBy: e.scannedBy || '',
      filed: e.filed || '',
      canOpen: Boolean(filedPathOf(e, r)),
      lines: lines.map(l => ({
        referenceCode: l.referenceCode || '', description: l.description || '',
        quantity: l.quantity ?? null, backordered: l.backordered ?? null
      })),
      units: lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0),
      backordered: lines.filter(l => Number(l.backordered) > 0).length,
      case: r ? {
        id: r.id, patientSurname: r.patientSurname || '', surgeonSurname: r.surgeonSurname || '',
        hospital: r.hospital || '', date: r.date || ''
      } : null
    }
  }).sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

/** Every word must be somewhere in the row (patient, surgeon, distributor, document, code). */
export function matchesResupply(row, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [
    row.distributor, row.documentNumber, row.scannedBy, row.filed, row.stage,
    row.case?.patientSurname, row.case?.surgeonSurname, row.case?.hospital,
    ...row.lines.flatMap(l => [l.referenceCode, l.description])
  ].join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}
