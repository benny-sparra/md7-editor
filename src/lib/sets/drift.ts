/**
 * How each Set in this browser stands on the open card, or the connected MD-7
 * (docs/plan/sysex-sync.md §5): whether the card has it, whether it is the one the card plays, and
 * whether the two copies still agree. Everything read from the card is untrusted.
 */
import type { CardEntry } from '@/lib/card/card-store'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { KIT_EMPTY, KIT_KEYS, type LoadInfo } from '@/lib/card/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'

import { pathKey, readManifestText, type CardSets } from './card-sets'
import type { SetId, SetRecord } from './types'

/**
 * `none` when both copies agree. Otherwise which side moved since the Set was last applied:
 * `card` (edited on the MD-7, say), `here`, or `both` when that can't be told. `unknown` when the
 * card's copy can't be read, so nothing is claimed about it.
 */
export type Drift = 'none' | 'card' | 'here' | 'both' | 'unknown'

export interface SetOnCard {
  /** The card plays this Set. */
  active: boolean
  drift: Drift
  /** Slots and kit keys that differ. */
  changes: number
}

export interface CardCopy {
  /** The Set the card plays, when one can be told. */
  playing: SetId | null
  cardSets: CardSets
  /** `load_info.json`, or `null` when the card has none. */
  manifestText: string | null
  entries: readonly CardEntry[]
  label: string
}

/** A card's manifest, or `null` when it can't be read or names a file outside the card. */
export function readCardManifest(text: string): LoadInfo | null {
  const info = readManifestText(text)
  return info && info.slots.every((record) => pathKey(record.file) !== null) ? info : null
}

/**
 * The slots and kit keys that differ. A slot also differs when its file on the card is missing or
 * isn't the size of the sample the Set holds for it.
 */
// shortcut: a sample replaced by one of exactly the same size isn't seen here; the apply plan,
// which compares hashes, still sends it.
export function countChanges(
  card: LoadInfo,
  set: LoadInfo,
  fileDiffers: (key: string) => boolean = () => false,
): number {
  const records = (info: LoadInfo) =>
    new Map(
      info.slots.map((record) => [
        record.slot,
        // Printed as the firmware would, so key order and file name case don't count.
        serialiseLoadInfo({
          ...info,
          kit: [],
          slots: [{ ...record, file: record.file.toLowerCase() }],
        }),
      ]),
    )
  const theirs = records(card)
  const ours = records(set)
  let changes = 0
  for (const slot of new Set([...theirs.keys(), ...ours.keys()])) {
    const record = set.slots.find((item) => item.slot === slot)
    if (theirs.get(slot) !== ours.get(slot)) changes++
    else if (record && fileDiffers(record.file.toLowerCase())) changes++
  }
  for (let key = 0; key < KIT_KEYS; key++) {
    if ((card.kit[key] ?? KIT_EMPTY) !== (set.kit[key] ?? KIT_EMPTY)) changes++
  }
  return changes
}

/** The Sets that are on the card, by id. `sampleBytes` gives a Library sample's card size. */
export async function setsOnCard(
  sets: readonly SetRecord[],
  card: CardCopy,
  sampleBytes: (sampleId: string) => Promise<number | undefined>,
): Promise<Map<SetId, SetOnCard>> {
  const sizes = new Map<string, number | undefined>()
  for (const entry of card.entries) {
    if (entry.kind === 'file') sizes.set(entry.path.toLowerCase(), entry.size)
  }
  const result = new Map<SetId, SetOnCard>()
  for (const set of sets) {
    const active = card.playing === set.id
    const listed = card.cardSets.sets.find((item) => item.id === set.id)
    if (!active && !listed) continue
    // The card plays `load_info.json`, which the MD-7 rewrites, not the set's file in `SETS/`.
    const info =
      active && card.manifestText !== null
        ? readCardManifest(card.manifestText)
        : (listed?.info ?? null)
    if (!info) {
      result.set(set.id, { active, drift: 'unknown', changes: 0 })
      continue
    }
    const differing = new Set<string>()
    for (const [key, sampleId] of Object.entries(set.files)) {
      const bytes = await sampleBytes(sampleId)
      if (bytes === undefined) continue
      // A listed file with no size says nothing either way.
      if (!sizes.has(key) || (sizes.get(key) ?? bytes) !== bytes) differing.add(key)
    }
    const changes = countChanges(info, set.info, (key) => differing.has(key))
    let drift: Drift = 'none'
    if (changes > 0) {
      drift = 'both'
      const applied = set.applied
      if (applied && applied.cardLabel === card.label) {
        const cardSame = (await sha256Hex(serialiseLoadInfo(info))) === applied.manifestHash
        const hereSame = (await sha256Hex(serialiseLoadInfo(set.info))) === applied.manifestHash
        if (cardSame && !hereSame) drift = 'here'
        else if (hereSame && !cardSame) drift = 'card'
      }
    }
    result.set(set.id, { active, drift, changes })
  }
  return result
}
