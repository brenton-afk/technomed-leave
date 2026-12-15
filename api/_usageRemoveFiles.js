// Files a removed duplicate leaves in Dropbox (Brent, 15 Dec 2026: removing a
// duplicate "didn't auto delete from Dropbox", so the team deleted them by
// hand). Only the files the portal filed for that case — its `filesSaved`
// under its own `dropboxPath` — and never one another live case also lists
// at the same place (two scans of one case can share a folder). Pure.

const join = (dir, name) => `${String(dir || '').replace(/\/+$/, '')}/${name}`

export function filesToDelete(record, others = []) {
  if (!record?.dropboxPath) return []
  const kept = new Set()
  for (const o of others) {
    if (!o || o.id === record.id || o.removed || !o.dropboxPath) continue
    for (const f of o.filesSaved || []) kept.add(join(o.dropboxPath, f).toLowerCase())
  }
  return [...new Set(record.filesSaved || [])]
    .filter(f => f && !/[\\/]/.test(f))
    .map(f => join(record.dropboxPath, f))
    .filter(p => !kept.has(p.toLowerCase()))
}
