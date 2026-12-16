import { describe, expect, it } from 'vitest'

import { serialiseLoadInfo } from '@/lib/card/serialise'
import { LIMITS } from '@/lib/card/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import { typicalCard } from '@/test/fixtures/cards'
import { typicalSet } from '@/test/fixtures/sets'

import { noCardSets } from './card-sets'
import { countChanges, readCardManifest, setsOnCard, type CardCopy } from './drift'
import type { SetRecord } from './types'

/** The typical Set, applied to the card `MD7` that now holds `manifestText`. */
async function setup() {
  const { set, library } = await typicalSet()
  const text = serialiseLoadInfo(set.info)
  const applied: SetRecord = {
    ...set,
    applied: { cardLabel: 'MD7', at: 1, manifestHash: await sha256Hex(text) },
  }
  const entries = typicalCard().files.map(([path, data]) => ({
    path,
    kind: 'file' as const,
    size: data.length,
  }))
  const card: CardCopy = {
    playing: set.id,
    cardSets: noCardSets(),
    manifestText: text,
    entries,
    label: 'MD7',
  }
  const bytes = async (id: string) => (await library.get(id))?.md7.bytes
  const stand = async (record: SetRecord = applied, copy: CardCopy = card) =>
    (await setsOnCard([record], copy, bytes)).get(record.id)
  return { set: applied, card, stand }
}

/** `set` with its first kit key moved to another of its slots. */
function rekeyed(set: SetRecord): SetRecord {
  const kit = [...set.info.kit]
  kit[0] = set.info.slots.find((record) => record.slot !== kit[0])!.slot
  return { ...set, info: { ...set.info, kit } }
}

describe('setsOnCard', () => {
  it('finds the playing set and the card agreeing', async () => {
    const { stand } = await setup()
    expect(await stand()).toEqual({ active: true, drift: 'none', changes: 0 })
  })

  it('says which side changed since the apply', async () => {
    const { set, card, stand } = await setup()
    const edited = rekeyed(set)
    expect(await stand(edited)).toEqual({ active: true, drift: 'here', changes: 1 })
    const onUnit = { ...card, manifestText: serialiseLoadInfo(edited.info) }
    expect(await stand(set, onUnit)).toEqual({ active: true, drift: 'card', changes: 1 })
    // Never applied to this card, so neither side can be blamed.
    expect((await stand({ ...set, applied: undefined }, onUnit))?.drift).toBe('both')
  })

  it('notices a file that is gone or has another size', async () => {
    const { card, stand } = await setup()
    const [first, ...rest] = card.entries.filter((entry) => entry.path.endsWith('.wav'))
    const resized = [{ ...first!, size: first!.size! + 2 }, ...rest]
    expect((await stand(undefined, { ...card, entries: resized }))!.drift).toBe('both')
    expect((await stand(undefined, { ...card, entries: rest }))?.drift).toBe('both')
  })

  it('leaves out a set the card doesn’t have, and reads a listed one from its own file', async () => {
    const { set, card, stand } = await setup()
    expect(await stand(set, { ...card, playing: null })).toBeUndefined()
    const listed = {
      ...card,
      playing: 'other',
      cardSets: { ...noCardSets(), sets: [{ id: set.id, name: set.name, info: set.info }] },
      manifestText: 'not for this set',
    }
    expect(await stand(set, listed)).toEqual({ active: false, drift: 'none', changes: 0 })
  })

  it.each([
    ['isn’t JSON', '{"slots": ['],
    ['is too large', ' '.repeat(LIMITS.manifestMaxBytes + 1)],
    [
      'names a file outside the card',
      '{"version":3,"kit":[],"slots":[{"slot":258,"file":"../../etc/passwd"}]}',
    ],
  ])('claims nothing about a manifest that %s', async (_, manifestText) => {
    const { card, stand } = await setup()
    expect(readCardManifest(manifestText)).toBeNull()
    expect(await stand(undefined, { ...card, manifestText })).toEqual({
      active: true,
      drift: 'unknown',
      changes: 0,
    })
  })

  it('counts records the card’s manifest mangles as differences, without failing', async () => {
    const { set } = await setup()
    const hostile = readCardManifest(
      '{"version":3,"kit":[1e99,-1,"x"],"slots":[null,7,{"slot":"__proto__"}]}',
    )!
    expect(countChanges(hostile, set.info)).toBeGreaterThanOrEqual(set.info.slots.length)
  })
})
