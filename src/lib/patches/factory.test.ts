import { describe, expect, it } from 'vitest'
import { FACTORY_PATCHES } from './factory'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, patchMatcher, searchPatches } from './search'

describe('FACTORY_PATCHES', () => {
  it('has 258 patches with contiguous indices', () => {
    expect(FACTORY_PATCHES).toHaveLength(258)
    FACTORY_PATCHES.forEach((patch, i) => expect(patch.index).toBe(i))
  })

  it('splits banks at 0–127, 128–255, 256 and 257 (ref 05 §2.1)', () => {
    const indicesOf = (bank: string) =>
      FACTORY_PATCHES.filter((p) => p.bank === bank).map((p) => p.index)
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
    expect(indicesOf('juno106')).toEqual(range(0, 127))
    expect(indicesOf('dx7')).toEqual(range(128, 255))
    expect(indicesOf('piano')).toEqual([256])
    expect(indicesOf('amyboard')).toEqual([257])
  })

  it('matches known names from ref 05 Appendix A', () => {
    expect(FACTORY_PATCHES[0].name).toBe('Juno A11 Brass Set 1')
    expect(FACTORY_PATCHES[110].name).toBe("Juno B67 Surf's Up")
    expect(FACTORY_PATCHES[128].name).toBe('DX7 BRASS 1')
    expect(FACTORY_PATCHES[256].name).toBe('dpwe piano')
    expect(FACTORY_PATCHES[257].name).toBe('amyboard default')
  })

  it('has a label key for every bank', () => {
    for (const patch of FACTORY_PATCHES) expect(PATCH_BANK_LABEL_KEYS[patch.bank]).toBeTruthy()
  })
})

describe('searchPatches', () => {
  it('returns everything for an empty query', () => {
    expect(searchPatches('  ')).toHaveLength(258)
  })

  it('matches every word case-insensitively', () => {
    const names = searchPatches('brass 1').map((p) => p.name)
    expect(names).toContain('Juno A11 Brass Set 1')
    expect(names).toContain('DX7 BRASS 1')
    expect(names).not.toContain('DX7 BRASS 2')
  })

  it('matches a number against the patch index', () => {
    expect(searchPatches('256').map((p) => p.index)).toEqual([256])
  })

  it('filters by bank', () => {
    const results = searchPatches('piano', { bank: 'dx7' })
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((p) => p.bank === 'dx7')).toBe(true)
    expect(searchPatches('', { bank: 'amyboard' }).map((p) => p.index)).toEqual([257])
  })

  it('returns nothing when no patch matches', () => {
    expect(searchPatches('kazoo')).toEqual([])
  })
})

describe('patchMatcher', () => {
  it('matches every word against any of the texts, or the patch number', () => {
    const matches = patchMatcher('kick 808')
    expect(matches(258, 'KICK_808.WAV')).toBe(true)
    expect(matches(258, 'KICK.WAV', 'drums/808/kick.wav')).toBe(true)
    expect(matches(258, 'KICK.WAV')).toBe(false)
    expect(patchMatcher('260')(260, 'SNARE.WAV')).toBe(true)
    expect(patchMatcher('26')(260, null)).toBe(false)
    expect(patchMatcher(' ')(300)).toBe(true)
  })
})

describe('discClicksFromZero', () => {
  it('is one click per patch from patch 0 (ref 05 §2.1)', () => {
    expect(discClicksFromZero(0)).toBe(0)
    expect(discClicksFromZero(42)).toBe(42)
    expect(discClicksFromZero(257)).toBe(257)
    expect(discClicksFromZero(359)).toBe(359)
  })

  it('rejects indices outside patches 0–359', () => {
    expect(() => discClicksFromZero(-1)).toThrow(RangeError)
    expect(() => discClicksFromZero(360)).toThrow(RangeError)
    expect(() => discClicksFromZero(1.5)).toThrow(RangeError)
  })
})
