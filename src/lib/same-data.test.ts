import { describe, expect, it } from 'vitest'

import { sameData } from './same-data'

describe('sameData', () => {
  it('matches copies of the same data', () => {
    const record = { name: 'Kick', tags: ['808', 'Kits'], source: { info: null, bytes: 4 } }
    expect(sameData(record, structuredClone(record))).toBe(true)
    expect(sameData([], [])).toBe(true)
  })

  it('tells apart values that differ at any depth', () => {
    expect(sameData({ tags: ['808'] }, { tags: ['909'] })).toBe(false)
    expect(sameData({ tags: ['808'] }, { tags: ['808', '909'] })).toBe(false)
    expect(sameData({ source: { info: null } }, { source: { info: {} } })).toBe(false)
    expect(sameData({}, [])).toBe(false)
    expect(sameData(1, '1')).toBe(false)
  })

  it('tells a missing key from an undefined one', () => {
    expect(sameData({ role: undefined }, { name: undefined })).toBe(false)
    expect(sameData({ role: undefined }, {})).toBe(false)
  })
})
