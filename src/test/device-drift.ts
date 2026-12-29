/** A virtual MD-7 holding a Set this browser applied to it, and a way to edit its card. */
import { fakeDevice } from '@/hooks/test/fake-device'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH } from '@/lib/card/types'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { ACTIVE_PATH, serialiseSetFile, setFilePath } from '@/lib/sets/card-sets'
import type { SetRecord } from '@/lib/sets/types'
import type { FakeMd7 } from '@/lib/sysex/fake-md7'
import type { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { sha256Hex } from '@/lib/workspace/samples-shared'

import { shortCard } from './fixtures/cards'
import { typicalSet } from './fixtures/sets'

const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? new TextEncoder().encode(data) : data

export async function deviceWithSetOnUnit() {
  const device = fakeDevice()
  // Keeping the unit's card as a new set reads every file over the fake MIDI, so they are short.
  const card = shortCard()
  const { set } = await typicalSet(device.library as MemorySampleLibrary, card)
  const text = serialiseLoadInfo(set.info)
  const applied: SetRecord = {
    ...set,
    applied: { cardLabel: 'MD7', at: 1, manifestHash: await sha256Hex(text) },
  }
  await device.sets.put(applied)
  const files = Object.fromEntries(card.files.map(([path, data]) => [path, bytesOf(data)]))
  files[MANIFEST_PATH] = bytesOf(text)
  files[setFilePath(set.id)] = bytesOf(serialiseSetFile(set))
  files[ACTIVE_PATH] = bytesOf(set.id)
  return { device, unit: giveCard(device.md7, { files }), set: applied }
}

/** A kit edit made on the unit, which then says it wrote its card. Returns key 0's new slot. */
export function editOnUnit(unit: FakeMd7, set: SetRecord): number {
  const kit = [...set.info.kit]
  const slot = set.info.slots.find((record) => record.slot !== kit[0])!.slot
  kit[0] = slot
  unit.files.set(MANIFEST_PATH, bytesOf(serialiseLoadInfo({ ...set.info, kit })))
  unit.notify('cardChanged', { path: MANIFEST_PATH })
  return slot
}
