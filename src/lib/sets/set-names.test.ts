import { describe, expect, it } from 'vitest'

import { setNameFromFile, setZipFileName, uniqueSetName } from './set-names'

describe('set names', () => {
  it('names a Set after its zip', () => {
    expect(setNameFromFile('808 Kit.zip')).toBe('808 Kit')
    expect(setNameFromFile(' Live set .ZIP')).toBe('Live set')
    expect(setNameFromFile('.zip')).toBe('')
  })

  it('numbers a name that is taken, ignoring case', () => {
    expect(uniqueSetName('Kit', [])).toBe('Kit')
    expect(uniqueSetName('Kit', ['kit'])).toBe('Kit (2)')
    expect(uniqueSetName('Kit', ['Kit', 'Kit (2)', 'Other'])).toBe('Kit (3)')
  })

  it('exports under the whole name, replacing only what file systems refuse', () => {
    expect(setZipFileName('My Big Techno Kit Vol. 2')).toBe('My Big Techno Kit Vol. 2.zip')
    expect(setZipFileName('Live: Set #1')).toBe('Live_ Set #1.zip')
    expect(setZipFileName('a/b\\c*?"<>|\u0001')).toBe('a_b_c_______.zip')
    expect(setZipFileName('Ends with dots...')).toBe('Ends with dots.zip')
    expect(setZipFileName(' . ')).toBe('set.zip')
  })
})
