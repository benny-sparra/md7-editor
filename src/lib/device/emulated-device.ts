/**
 * The emulator: a virtual MD-7 on a virtual MIDI port and a demo card in OPFS, so the whole app
 * can be clicked through without hardware (docs/plan/testing.md §3).
 *
 * `load-device.ts` imports this file dynamically, so it and the card fixtures land in their own
 * chunk that a normal visit never downloads.
 */
import { cardSupport } from '@/lib/card/adapters/capabilities'
import type { FsaDirectoryHandle } from '@/lib/card/adapters/fsa-card-store'
import { OpfsCardStore } from '@/lib/card/adapters/opfs-card-store'
import type { CardStore } from '@/lib/card/card-store'
import { parseLoadInfo } from '@/lib/card/parse'
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { importCard } from '@/lib/sets/import-card'
import { MemorySetStore } from '@/lib/sets/memory-set-store'
import { readCardState } from '@/lib/sets/plan-apply'
import type { SetStore } from '@/lib/sets/types'
import { IdbCardSnapshotStore } from '@/lib/workspace/card-snapshots'
import { IdbPatchMetaStore } from '@/lib/workspace/patch-meta'
import { IdbSampleFavouriteStore } from '@/lib/workspace/sample-favourites'
import { OpfsIdbSampleLibrary } from '@/lib/workspace/sample-library'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { SampleLibrary } from '@/lib/workspace/types'
import { typicalCard } from '@/test/fixtures/cards'
import { downloadFile } from './download'
import { browserAudioContext } from './real-device'
import type { Device } from './types'

/** OPFS folder holding the demo card. */
export const DEMO_CARD_FOLDER = 'demo-card'

export interface EmulatedDeviceOptions {
  /** OPFS root for the demo card and the sample library. Tests pass a fake handle. */
  opfsRoot?: FsaDirectoryHandle
  /** Replace any workspace store, the download or the audio context, as tests do. */
  overrides?: Partial<
    Pick<
      Device,
      | 'library'
      | 'patchMeta'
      | 'sampleFavourites'
      | 'snapshots'
      | 'sets'
      | 'download'
      | 'createAudioContext'
    >
  >
}

/** Opens the demo card, writing `typicalCard()` into it if the folder is empty. */
async function openDemoCard(root: FsaDirectoryHandle | undefined): Promise<CardStore> {
  const store = await OpfsCardStore.openFolder(DEMO_CARD_FOLDER, root)
  if ((await store.list()).length === 0) {
    for (const [path, data] of typicalCard().files) await store.write(path, data)
  }
  return store
}

/**
 * Imports `store` as a Set, recorded as applied to it so that opening the card selects it. Does
 * nothing when there are Sets already or the card has no manifest. The emulator seeds its demo Set
 * with this, and the test device its card's.
 */
export async function seedSetFromCard(
  sets: SetStore,
  library: SampleLibrary,
  store: CardStore,
): Promise<void> {
  if ((await sets.list()).length > 0) return
  const card = await readCardState(store)
  if (card.manifestText === undefined) return
  const { info } = parseLoadInfo(card.manifestText)
  const { set } = await importCard(store, card.entries, info, library)
  const manifestHash = await sha256Hex(card.manifestText)
  await sets.put({ ...set, applied: { cardLabel: store.label, at: set.createdAt, manifestHash } })
}

/**
 * Imports the demo card as the emulator's one Set. The emulator keeps Sets in memory, so this runs
 * on every page load; the Library already holding the card's WAVs just hands them back.
 */
async function seedDemoSet(
  sets: SetStore,
  library: SampleLibrary,
  root: FsaDirectoryHandle | undefined,
): Promise<void> {
  if ((await sets.list()).length > 0) return
  await seedSetFromCard(sets, library, await openDemoCard(root))
}

/** `store`, with every read waiting for `seed` first, so nothing sees the store half-seeded. */
function afterSeed(store: SetStore, seed: Promise<void>): SetStore {
  // A seed that fails leaves an empty store, which the app handles like a first visit.
  const ready = seed.catch(() => undefined)
  return {
    list: async () => {
      await ready
      return store.list()
    },
    get: async (id) => {
      await ready
      return store.get(id)
    },
    put: async (set) => {
      await ready
      return store.put(set)
    },
    remove: async (id) => {
      await ready
      return store.remove(id)
    },
    versions: async (id) => {
      await ready
      return store.versions(id)
    },
    usedBy: async (sampleId) => {
      await ready
      return store.usedBy(sampleId)
    },
    subscribe: (listener) => store.subscribe(listener),
  }
}

export function createEmulatedDevice(options: EmulatedDeviceOptions = {}): Device {
  const { opfsRoot, overrides = {} } = options
  const md7 = createVirtualMd7()
  const midi = new VirtualMidiAccess([md7])
  const library = overrides.library ?? new OpfsIdbSampleLibrary(opfsRoot ? { root: opfsRoot } : {})
  let sets = overrides.sets
  if (!sets) {
    const memory = new MemorySetStore()
    sets = afterSeed(memory, seedDemoSet(memory, library, opfsRoot))
  }
  return {
    kind: 'emulated',
    // The emulator opens its card without the picker.
    cardSupport: { ...cardSupport(), picker: true },
    openCard: () => openDemoCard(opfsRoot),
    requestMidi: () => Promise.resolve(midi),
    library,
    patchMeta: overrides.patchMeta ?? new IdbPatchMetaStore(),
    sampleFavourites: overrides.sampleFavourites ?? new IdbSampleFavouriteStore(),
    snapshots: overrides.snapshots ?? new IdbCardSnapshotStore(),
    sets,
    download: overrides.download ?? downloadFile,
    createAudioContext: overrides.createAudioContext ?? browserAudioContext,
    emulator: { md7 },
  }
}
