import { describe, it, expect } from 'vitest'
import { filesToDelete } from './_usageRemoveFiles.js'

// Brent, 15 Dec 2026: removing a duplicate left its files in Dropbox for the
// team to delete by hand. Only its own portal-filed files go.
describe('the files a removed duplicate takes with it', () => {
  const dup = { id: 'b', dropboxPath: '/U/SPINE/X/Dec 2026/Case_2', filesSaved: ['Case_2_Usage_Scan.pdf', 'Case_2_Usage.xlsx'] }
  it('its own filed files', () => {
    expect(filesToDelete(dup, [])).toEqual(['/U/SPINE/X/Dec 2026/Case_2/Case_2_Usage_Scan.pdf', '/U/SPINE/X/Dec 2026/Case_2/Case_2_Usage.xlsx'])
  })
  it('never a file another live case lists at the same place', () => {
    const other = { id: 'a', dropboxPath: '/U/SPINE/X/Dec 2026/Case_2/', filesSaved: ['Case_2_Usage_Scan.pdf'] }
    expect(filesToDelete(dup, [other, dup])).toEqual(['/U/SPINE/X/Dec 2026/Case_2/Case_2_Usage.xlsx'])
  })
  it('nothing without a path, and never a name that climbs folders', () => {
    expect(filesToDelete({ id: 'c', filesSaved: ['x.pdf'] })).toEqual([])
    expect(filesToDelete({ id: 'd', dropboxPath: '/U/a', filesSaved: ['../b.pdf', 'ok.pdf'] })).toEqual(['/U/a/ok.pdf'])
  })
})
