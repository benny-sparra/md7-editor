import { describe, expect, it } from 'vitest'
import { CardStoreError, baseName, normaliseCardPath, parentPath } from '@/lib/card/card-store'

describe('normaliseCardPath', () => {
  it.each([
    ['', ''],
    ['/', ''],
    ['.', ''],
    ['load_info.json', 'load_info.json'],
    ['/kits//808/./kick.wav', 'kits/808/kick.wav'],
    ['kits\\808\\kick.wav', 'kits/808/kick.wav'],
    ['kits/808/', 'kits/808'],
  ])('normalises %j to %j', (input, expected) => {
    expect(normaliseCardPath(input)).toBe(expected)
  })

  it('rejects parent-folder segments', () => {
    expect(() => normaliseCardPath('kits/../../etc')).toThrowError(CardStoreError)
    expect(() => normaliseCardPath('../x')).toThrowError(
      expect.objectContaining({ code: 'invalid-path', path: '../x' }),
    )
  })
})

describe('path helpers', () => {
  it('splits parent and base name', () => {
    expect(parentPath('kits/808/kick.wav')).toBe('kits/808')
    expect(parentPath('kick.wav')).toBe('')
    expect(baseName('kits/808/kick.wav')).toBe('kick.wav')
    expect(baseName('kick.wav')).toBe('kick.wav')
  })
})
