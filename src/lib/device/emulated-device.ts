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
import { MANIFEST_PATH } from '@/lib/card/types'
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { emulateScreen } from './emulated-screen'
import { giveCard } from './virtual-md7-card'
import { createSilentSynth } from '@/lib/patches/synth'
import { importCard } from '@/lib/sets/import-card'
import { MemorySetStore } from '@/lib/sets/memory-set-store'
import { readCardState } from '@/lib/sets/plan-apply'
import type { SetStore } from '@/lib/sets/types'
import { IdbCardSnapshotStore } from '@/lib/workspace/card-snapshots'
import { IdbLibraryFavouriteStore } from '@/lib/workspace/library-favourite-store'
import { IdbMyPatchStore } from '@/lib/workspace/my-patch-store'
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
  /** Replace any workspace store, the download, the audio context or the synth, as tests do. */
  overrides?: Partial<
    Pick<
      Device,
      | 'library'
      | 'patchMeta'
      | 'sampleFavourites'
      | 'libraryFavourites'
      | 'myPatches'
      | 'snapshots'
      | 'sets'
      | 'download'
      | 'createAudioContext'
      | 'synth'
    >
  >
}

/**
 * Opens the demo card, writing `typicalCard()` into it while it has no manifest. The app opens the
 * card on arrival while the Set is still being seeded from it, so both callers share one write:
 * two writers would rewrite the same files, and in Chromium a read of a file the other writer is
 * closing fails with `NotFoundError`, which left the emulator with no Set.
 */
function demoCardOpener(root: FsaDirectoryHandle | undefined): () => Promise<CardStore> {
  let written: Promise<void> | undefined
  const write = async () => {
    const store = await OpfsCardStore.openFolder(DEMO_CARD_FOLDER, root)
    if (await store.exists(MANIFEST_PATH)) return
    // The manifest goes last, so a write cut short is finished by the next one.
    const files = typicalCard().files
    files.sort(([a], [b]) => Number(a === MANIFEST_PATH) - Number(b === MANIFEST_PATH))
    for (const [path, data] of files) await store.write(path, data)
  }
  return async () => {
    // A failed write is tried again by the next open.
    written ??= write().catch((error: unknown) => {
      written = undefined
      throw error
    })
    await written
    return OpfsCardStore.openFolder(DEMO_CARD_FOLDER, root)
  }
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
  openDemoCard: () => Promise<CardStore>,
): Promise<void> {
  if ((await sets.list()).length > 0) return
  await seedSetFromCard(sets, library, await openDemoCard())
}

/**
 * `store`, with every call waiting for `seed` first, so nothing sees the store half-seeded. A failed
 * seed is tried once more by the next call. `list` rejects with the error if that fails too, so the
 * app reports it; the other calls go ahead on the store as it is, so new Sets can still be made.
 */
function afterSeed(store: SetStore, seed: () => Promise<void>): SetStore {
  let ready = seed()
  // Nothing may ask for a while; the failure waits for the next call rather than going unhandled.
  ready.catch(() => undefined)
  const seeded = () => (ready = ready.catch(seed))
  const settled = () => seeded().catch(() => undefined)
  return {
    list: async () => {
      await seeded()
      return store.list()
    },
    get: async (id) => {
      await settled()
      return store.get(id)
    },
    put: async (set) => {
      await settled()
      return store.put(set)
    },
    remove: async (id) => {
      await settled()
      return store.remove(id)
    },
    versions: async (id) => {
      await settled()
      return store.versions(id)
    },
    usedBy: async (sampleId) => {
      await settled()
      return store.usedBy(sampleId)
    },
    subscribe: (listener) => store.subscribe(listener),
  }
}

export function createEmulatedDevice(options: EmulatedDeviceOptions = {}): Device {
  const { opfsRoot, overrides = {} } = options
  const md7 = createVirtualMd7()
  // An empty SD card behind its USB port, for syncing a set to the MD-7 itself.
  // 31: card read and write, parameters, and the screen mirror's state and tiles.
  emulateScreen(giveCard(md7, { delayMs: 2, capabilities: 63, screenObjects: true }))
  const midi = new VirtualMidiAccess([md7])
  const library = overrides.library ?? new OpfsIdbSampleLibrary(opfsRoot ? { root: opfsRoot } : {})
  const openDemoCard = demoCardOpener(opfsRoot)
  let sets = overrides.sets
  if (!sets) {
    const memory = new MemorySetStore()
    sets = afterSeed(memory, () => seedDemoSet(memory, library, openDemoCard))
  }
  return {
    kind: 'emulated',
    // The emulator opens its card without the picker.
    cardSupport: { ...cardSupport(), picker: true },
    openCard: openDemoCard,
    requestMidi: () => Promise.resolve(midi),
    library,
    patchMeta: overrides.patchMeta ?? new IdbPatchMetaStore(),
    sampleFavourites: overrides.sampleFavourites ?? new IdbSampleFavouriteStore(),
    libraryFavourites: overrides.libraryFavourites ?? new IdbLibraryFavouriteStore(),
    myPatches: overrides.myPatches ?? new IdbMyPatchStore(),
    snapshots: overrides.snapshots ?? new IdbCardSnapshotStore(),
    sets,
    download: overrides.download ?? downloadFile,
    createAudioContext: overrides.createAudioContext ?? browserAudioContext,
    synth: overrides.synth ?? createSilentSynth(),
    emulator: { md7 },
  }
}
