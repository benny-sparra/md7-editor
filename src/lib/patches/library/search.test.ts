import { describe, expect, it } from 'vitest'
import { LIBRARY_BANKS, LIBRARY_VOICES } from './catalog'
import { searchLibrary } from './search'

const groupOf = (bank: string) => LIBRARY_BANKS.find((b) => b.id === bank)?.group

describe('searchLibrary', () => {
  it('returns every voice for an empty query', () => {
    expect(searchLibrary('')).toEqual(LIBRARY_VOICES)
    expect(searchLibrary('   ')).toHaveLength(LIBRARY_VOICES.length)
  })

  it('finds voices whose name holds every word, ignoring case', () => {
    const organs = searchLibrary('organ')
    expect(organs.length).toBeGreaterThan(1)
    expect(organs.every((voice) => /organ/i.test(voice.name))).toBe(true)
    expect(searchLibrary('E.ORGAN 1').map((voice) => voice.id)).toContain('amy-01:10')
    expect(searchLibrary('gong bali').map((voice) => voice.id)).toEqual(['amy-27:23'])
    expect(searchLibrary('no such voice anywhere')).toEqual([])
  })

  it('searches across groups', () => {
    const groups = new Set(searchLibrary('bass').map((voice) => groupOf(voice.bank)))
    expect(groups.size).toBeGreaterThan(1)
  })

  it('filters by group and by bank', () => {
    const aquanode = searchLibrary('', { group: 'aquanode' })
    expect(aquanode.length).toBeGreaterThan(0)
    expect(aquanode.every((voice) => groupOf(voice.bank) === 'aquanode')).toBe(true)
    const bank = searchLibrary('', { bank: 'amy-01' })
    expect(bank.map((voice) => voice.slot)).toEqual(Array.from({ length: 32 }, (_, i) => i))
    expect(searchLibrary('organ', { bank: 'amy-01', group: 'aquanode' })).toEqual([])
    expect(searchLibrary('', { group: 'nope' })).toEqual([])
  })

  it('keeps the voices the MD-7 plays as written', () => {
    const asWritten = searchLibrary('', { fitWithin: [] })
    expect(asWritten).toHaveLength(162)
    expect(asWritten.every((voice) => voice.fit.length === 0)).toBe(true)
    expect(asWritten.map((voice) => voice.id)).toContain('amy-10:20')
  })

  it('keeps voices whose ignored settings are all allowed', () => {
    const allowed = searchLibrary('', { fitWithin: ['velocity', 'key-sync'] })
    expect(allowed.length).toBeGreaterThan(162)
    expect(
      allowed.every((voice) => voice.fit.every((c) => c === 'velocity' || c === 'key-sync')),
    ).toBe(true)
    expect(allowed.map((voice) => voice.id)).not.toContain('amy-01:10')
    expect(
      searchLibrary('e.organ 1', { group: 'amy', fitWithin: ['level-scaling', 'key-sync'] }),
    ).toEqual([expect.objectContaining({ id: 'amy-01:10' })])
  })
})
