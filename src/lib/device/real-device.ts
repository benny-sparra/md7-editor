import { cardSupport } from '@/lib/card/adapters/capabilities'
import { openCardWithPicker } from '@/lib/card/adapters/fsa-card-store'
import type { MidiAccess } from '@/lib/midi/midi-access'
import { loadAmyEngine } from '@/lib/patches/amy-engine'
import { createAmySynth } from '@/lib/patches/synth'
import { IdbCardSnapshotStore } from '@/lib/workspace/card-snapshots'
import { IdbLibraryFavouriteStore } from '@/lib/workspace/library-favourite-store'
import { IdbMyPatchStore } from '@/lib/workspace/my-patch-store'
import { IdbPatchMetaStore } from '@/lib/workspace/patch-meta'
import { IdbSampleFavouriteStore } from '@/lib/workspace/sample-favourites'
import { OpfsIdbSampleLibrary } from '@/lib/workspace/sample-library'
import { IdbSetStore } from '@/lib/workspace/set-store'
import { downloadFile } from './download'
import type { AudioContextLike, Device } from './types'

/** Web Audio's `AudioContext`, or `null` where the browser has none. */
export function browserAudioContext(): AudioContextLike | null {
  return typeof AudioContext === 'undefined' ? null : new AudioContext()
}

/** Requests MIDI once and shares the result; a refusal is forgotten so the user can try again. */
export function memoiseMidi(open: () => Promise<MidiAccess>): () => Promise<MidiAccess> {
  let access: Promise<MidiAccess> | undefined
  return () => {
    access ??= open().catch((error: unknown) => {
      access = undefined
      throw error
    })
    return access
  }
}

/** The browser's own card picker, Web MIDI and the IndexedDB plus OPFS workspace. */
export function createRealDevice(): Device {
  return {
    kind: 'real',
    cardSupport: cardSupport(),
    openCard: openCardWithPicker,
    // `webmidi` is large and only needed once MIDI is asked for, so it loads as its own chunk then.
    requestMidi: memoiseMidi(() =>
      import('@/lib/midi/webmidi-access').then(({ WebMidiAccess }) => WebMidiAccess.open()),
    ),
    library: new OpfsIdbSampleLibrary(),
    patchMeta: new IdbPatchMetaStore(),
    sampleFavourites: new IdbSampleFavouriteStore(),
    libraryFavourites: new IdbLibraryFavouriteStore(),
    myPatches: new IdbMyPatchStore(),
    snapshots: new IdbCardSnapshotStore(),
    sets: new IdbSetStore(),
    download: downloadFile,
    createAudioContext: browserAudioContext,
    synth: createAmySynth(() => loadAmyEngine()),
  }
}
