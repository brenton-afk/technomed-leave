import { describe, it, expect } from 'vitest'
import { mergeReread } from './_usageReread.js'

const sent = [
  { id: 'a', productName: 'Pedicle screw', referenceCode: 'AB-100', size: '6.5x45', quantity: 4, distributorKey: 'signus' },
  { id: 'b', productName: 'Rod', referenceCode: 'AB-200', size: '100', quantity: 2, distributorKey: 'signus' },
  { id: 'c', productName: 'Cancellous bone matrix', referenceCode: 'DTBVCBM1', lotNumber: 'L77', quantity: 1, distributorKey: 'dtbv' }
]

describe('A rescan read into Amend', () => {
  it('keeps what did not change, changes a quantity, adds a missed line', () => {
    const read = [
      { productName: 'Pedicle screw', referenceCode: 'AB100', size: '6.5x45', quantity: 6 },
      { productName: 'Rod', referenceCode: 'AB-200', size: '100', quantity: 2 },
      { productName: 'Cancellous bone matrix', referenceCode: 'DTBVCBM1', lotNumber: 'L77', quantity: 1 },
      { productName: 'Cross link', referenceCode: 'AB-300', quantity: 1 }
    ]
    const { items, changed } = mergeReread(sent, read)
    expect(items.find(i => i.id === 'a').quantity).toBe(6)
    expect(items.find(i => i.id === 'b')).toMatchObject({ quantity: 2 })
    expect(items.find(i => i.id === 'c').excluded).toBeFalsy()
    expect(items.find(i => i.referenceCode === 'AB-300')).toMatchObject({ addedByRescan: true, quantity: 1 })
    expect(items.find(i => i.referenceCode === 'AB-300').id).toBeUndefined()
    expect(changed).toBe(2)
  })
  it('takes off a line crossed out on the new form', () => {
    const read = [sent[0], sent[2]].map(({ id, ...r }) => r)
    const { items } = mergeReread(sent, read)
    expect(items.find(i => i.id === 'b')).toMatchObject({ excluded: true, takenOffByRescan: true })
  })
  it('matches by lot when the code was read differently', () => {
    const read = [{ productName: 'CBM', referenceCode: 'DTBV-CBM-1X', lotNumber: 'L77', quantity: 1 }]
    const { items } = mergeReread([sent[2]], read)
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe('c')
  })
})
