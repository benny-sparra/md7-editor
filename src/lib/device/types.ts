/**
 * What the hooks get from `DeviceProvider`: every adapter that touches the browser, so tests, the
 * emulator and the real app differ only in which `Device` they pass in (architecture §1).
 */
import type { CardSupport } from '@/lib/card/adapters/capabilities'
import type { CardStore } from '@/lib/card/card-store'
import type { MidiAccess, VirtualMd7 } from '@/lib/midi/midi-access'
import type { PatchSynth } from '@/lib/patches/synth'
import type { SetStore } from '@/lib/sets/types'
import type { WorkspaceBackup } from '@/lib/workspace/backup'
import type {
  CardSnapshotStore,
  PatchMetaStore,
  SampleFavouriteStore,
  SampleLibrary,
} from '@/lib/workspace/types'

/** The parts of a Web Audio source node that audition uses. */
export interface AudioSourceLike {
  buffer: AudioBuffer | null
  readonly playbackRate: { value: number }
  /** Looping between `loopStart` and `loopEnd`, in seconds of the buffer; all three can change while it plays. */
  loop: boolean
  loopStart: number
  loopEnd: number
  addEventListener(type: 'ended', listener: () => void): void
  connect(destination: unknown): unknown
  start(when?: number, offset?: number, duration?: number): void
  /** Stops now, or at `when` on the context's clock. */
  stop(when?: number): void
}

/** The parts of a Web Audio gain node that playing the kit uses, for velocity. */
export interface GainLike {
  readonly gain: { value: number }
  connect(destination: unknown): unknown
}

/** The parts of `AudioContext` that audition uses, so jsdom tests can pass a fake. */
export interface AudioContextLike {
  readonly state: string
  /** Seconds on the context's clock, which `start(when)` is measured against. */
  readonly currentTime: number
  readonly destination: unknown
  createBuffer(channels: number, frames: number, sampleRate: number): AudioBuffer
  createBufferSource(): AudioSourceLike
  createGain(): GainLike
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer>
  resume(): Promise<void>
  close(): Promise<void>
}

export interface Device {
  readonly kind: 'real' | 'emulated'
  /** What the browser offers for card access, so the UI can explain what's missing. */
  readonly cardSupport: CardSupport
  /**
   * Asks for a card. The real device shows the folder picker and resolves `null` when the user
   * cancels; the emulator returns its demo card. Rejects with a `CardStoreError`.
   */
  openCard(): Promise<CardStore | null>
  /**
   * MIDI access, requested on first call (the browser may prompt). Rejects with a
   * `MidiAccessError`; a later call asks again.
   */
  requestMidi(): Promise<MidiAccess>
  readonly library: SampleLibrary
  readonly patchMeta: PatchMetaStore
  readonly sampleFavourites: SampleFavouriteStore
  readonly snapshots: CardSnapshotStore
  /**
   * The user's Sets (docs/plan/sets-build.md): IndexedDB on the real device, memory seeded from
   * the demo card on the emulator.
   */
  readonly sets: SetStore
  /**
   * Backs up and restores everything the stores above keep. Loads when first asked for; `null` on
   * the emulator, which keeps its Sets in memory.
   */
  readonly backup: (() => Promise<WorkspaceBackup>) | null
  /** Offers `bytes` to the user as a file download, such as a card backup zip. */
  download(bytes: Uint8Array | Blob, fileName: string, type: string): void
  /** A new audio context, or `null` when the browser has no Web Audio. Call from a user gesture. */
  createAudioContext(): AudioContextLike | null
  /**
   * Plays patches in the browser when there's no MD-7 to play them: AMY on the real device, silent
   * on the emulator. It loads nothing until asked.
   */
  readonly synth: PatchSynth
  /** Only on the emulated device: the virtual MD-7, for on-screen pads and tests. */
  readonly emulator?: { readonly md7: VirtualMd7 }
}
