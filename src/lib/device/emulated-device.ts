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
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { MemorySetStore } from '@/lib/sets/memory-set-store'
import { IdbCardSnapshotStore } from '@/lib/workspace/card-snapshots'
import { IdbPatchMetaStore } from '@/lib/workspace/patch-meta'
import { IdbSampleFavouriteStore } from '@/lib/workspace/sample-favourites'
import { OpfsIdbSampleLibrary } from '@/lib/workspace/sample-library'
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

export function createEmulatedDevice(options: EmulatedDeviceOptions = {}): Device {
  const { opfsRoot, overrides = {} } = options
  const md7 = createVirtualMd7()
  const midi = new VirtualMidiAccess([md7])
  return {
    kind: 'emulated',
    // The emulator opens its card without the picker.
    cardSupport: { ...cardSupport(), picker: true },
    openCard: () => openDemoCard(opfsRoot),
    requestMidi: () => Promise.resolve(midi),
    library: overrides.library ?? new OpfsIdbSampleLibrary(opfsRoot ? { root: opfsRoot } : {}),
    patchMeta: overrides.patchMeta ?? new IdbPatchMetaStore(),
    sampleFavourites: overrides.sampleFavourites ?? new IdbSampleFavouriteStore(),
    snapshots: overrides.snapshots ?? new IdbCardSnapshotStore(),
    sets: overrides.sets ?? new MemorySetStore(),
    download: overrides.download ?? downloadFile,
    createAudioContext: overrides.createAudioContext ?? browserAudioContext,
    emulator: { md7 },
  }
}
