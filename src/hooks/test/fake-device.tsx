/**
 * A `Device` made of in-memory fakes for hook tests: any card store, a virtual MD-7, an in-memory
 * workspace whose stores can be told to fail, and a fake audio context (jsdom has no Web Audio).
 */
import type { ReactNode } from 'react'

import type { CardStore } from '@/lib/card/card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { seedSetFromCard } from '@/lib/device/emulated-device'
import type { AudioContextLike, AudioSourceLike, Device, GainLike } from '@/lib/device/types'
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import type { LibraryVoiceId } from '@/lib/patches/library/types'
import type { PatchSynth, PatchSynthErrorCode } from '@/lib/patches/synth'
import { PatchSynthError } from '@/lib/patches/synth'
import { MemorySetStore } from '@/lib/sets/memory-set-store'
import type { SetStore } from '@/lib/sets/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { WorkspaceError, type WorkspaceErrorCode } from '@/lib/workspace/errors'
import type {
  CardSnapshot,
  CardSnapshotStore,
  LibraryFavouriteStore,
  MyPatch,
  MyPatchStore,
  PatchMeta,
  PatchMetaStore,
  SampleFavouriteStore,
} from '@/lib/workspace/types'

export class MemoryPatchMetaStore implements PatchMetaStore {
  readonly items = new Map<number, PatchMeta>()
  failWith: WorkspaceErrorCode | null = null

  async all(): Promise<PatchMeta[]> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    return [...this.items.values()]
  }

  async set(meta: PatchMeta): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    this.items.set(meta.index, { ...meta })
  }
}

export class MemorySampleFavouriteStore implements SampleFavouriteStore {
  readonly items = new Set<string>()
  failWith: WorkspaceErrorCode | null = null

  async all(): Promise<string[]> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    return [...this.items]
  }

  async set(file: string, favourite: boolean): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    if (favourite) this.items.add(file.toLowerCase())
    else this.items.delete(file.toLowerCase())
  }
}

export class MemoryLibraryFavouriteStore implements LibraryFavouriteStore {
  readonly items = new Set<LibraryVoiceId>()
  failWith: WorkspaceErrorCode | null = null

  async all(): Promise<LibraryVoiceId[]> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    return [...this.items]
  }

  async set(id: LibraryVoiceId, favourite: boolean): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    if (favourite) this.items.add(id)
    else this.items.delete(id)
  }
}

export class MemoryMyPatchStore implements MyPatchStore {
  readonly items = new Map<string, MyPatch>()
  failWith: WorkspaceErrorCode | null = null

  async all(): Promise<MyPatch[]> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    return [...this.items.values()]
  }

  async put(patch: MyPatch): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    this.items.set(patch.id, { ...patch })
  }

  async remove(id: string): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    this.items.delete(id)
  }
}

export class MemorySnapshotStore implements CardSnapshotStore {
  readonly items: CardSnapshot[] = []
  failWith: WorkspaceErrorCode | null = null
  readonly #listeners = new Set<() => void>()

  async latest(cardLabel: string): Promise<CardSnapshot | undefined> {
    return (await this.list(cardLabel))[0]
  }

  async list(cardLabel: string): Promise<CardSnapshot[]> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    return this.items.filter((item) => item.cardLabel === cardLabel).toReversed()
  }

  async add(snapshot: CardSnapshot): Promise<void> {
    if (this.failWith) throw new WorkspaceError(this.failWith)
    this.items.push({ ...snapshot })
    for (const listener of this.#listeners) listener()
  }

  subscribe(listener: () => void): () => void {
    const call = () => listener()
    this.#listeners.add(call)
    return () => this.#listeners.delete(call)
  }
}

interface Download {
  bytes: Uint8Array
  fileName: string
  type: string
}

export class FakeAudioSource implements AudioSourceLike {
  buffer: AudioBuffer | null = null
  readonly playbackRate = { value: 1 }
  loop = false
  loopStart = 0
  loopEnd = 0
  started: [when?: number, offset?: number, duration?: number] | null = null
  stopped = false
  /** When a timed stop was asked for, on the context's clock. */
  stopAt: number | null = null
  /** What the node was connected to last. */
  connected: unknown = null
  #ended: (() => void)[] = []

  addEventListener(_type: 'ended', listener: () => void) {
    this.#ended.push(listener)
  }
  connect(destination: unknown) {
    this.connected = destination
  }
  start(...args: [number?, number?, number?]) {
    this.started = args
  }
  stop(when?: number) {
    if (when === undefined) this.stopped = true
    else this.stopAt = when
  }
  /** Plays to the end. */
  end() {
    for (const listener of this.#ended) listener()
  }
}

export class FakeGain implements GainLike {
  readonly gain = { value: 1 }
  /** What the node was connected to. */
  readonly targets: unknown[] = []
  connect(destination: unknown) {
    this.targets.push(destination)
    return destination
  }
}

export class FakeAudioContext implements AudioContextLike {
  state = 'suspended'
  /** Moved by tests to stand for time passing. */
  currentTime = 0
  readonly destination = {}
  readonly sources: FakeAudioSource[] = []
  readonly gains: FakeGain[] = []
  closed = false

  createBuffer(channels: number, frames: number, sampleRate: number): AudioBuffer {
    const data = Array.from({ length: channels }, () => new Float32Array(frames))
    return {
      numberOfChannels: channels,
      length: frames,
      sampleRate,
      duration: frames / sampleRate,
      getChannelData: (channel: number) => data[channel],
    } as unknown as AudioBuffer
  }
  createBufferSource() {
    const source = new FakeAudioSource()
    this.sources.push(source)
    return source
  }
  createGain() {
    const gain = new FakeGain()
    this.gains.push(gain)
    return gain
  }
  async decodeAudioData(): Promise<AudioBuffer> {
    throw new DOMException('fake', 'EncodingError')
  }
  async resume() {
    this.state = 'running'
  }
  async close() {
    this.closed = true
  }
}

/** A synth that records what it was asked to play. */
class FakeSynth implements PatchSynth {
  /** Each patch string given to `playPatch`. */
  readonly patches: string[] = []
  /** The notes started, in order. */
  readonly notes: number[] = []
  readonly sounding = new Set<number>()
  loads = 0
  /** What `load` fails with, if anything. */
  failWith: PatchSynthErrorCode | null = null
  /** While true, `load` stays unresolved until `finishLoading` is called. */
  slow = false
  #waiting: (() => void)[] = []

  async load(): Promise<void> {
    this.loads++
    if (this.slow) await new Promise<void>((resolve) => this.#waiting.push(resolve))
    if (this.failWith) throw new PatchSynthError(this.failWith)
  }
  finishLoading() {
    this.slow = false
    for (const resolve of this.#waiting.splice(0)) resolve()
  }
  playPatch(wire: string) {
    this.patches.push(wire)
  }
  noteOn(note: number) {
    this.notes.push(note)
    this.sounding.add(note)
  }
  noteOff(note: number) {
    this.sounding.delete(note)
  }
  stop() {
    this.sounding.clear()
  }
}

export interface FakeDevice extends Device {
  readonly synth: FakeSynth
  readonly library: MemorySampleLibrary
  readonly patchMeta: MemoryPatchMetaStore
  readonly sampleFavourites: MemorySampleFavouriteStore
  readonly libraryFavourites: MemoryLibraryFavouriteStore
  readonly myPatches: MemoryMyPatchStore
  readonly snapshots: MemorySnapshotStore
  readonly sets: MemorySetStore
  readonly md7: ReturnType<typeof createVirtualMd7>
  readonly midi: VirtualMidiAccess
  /** Files offered as downloads so far. */
  readonly downloads: Download[]
  /** Audio contexts made so far. */
  readonly audio: FakeAudioContext[]
  /** What `openCard` returns next; an `Error` is thrown. */
  card: CardStore | null | Error
  /** What `requestMidi` throws, if anything. */
  midiError: Error | null
  /** Whether `createAudioContext` returns a context. */
  webAudio: boolean
}

interface FakeDeviceOptions {
  card?: CardStore | null
  quota?: number
  /**
   * Before the Sets are first listed or the card handed out, import the card as a Set when there
   * are none, as the emulator seeds its demo Set, so the whole app has a Set to edit.
   */
  seedSet?: boolean
}

export function fakeDevice(options: FakeDeviceOptions = {}): FakeDevice {
  const md7 = createVirtualMd7()
  const midi = new VirtualMidiAccess([md7])
  const device: FakeDevice = {
    kind: 'emulated',
    cardSupport: { picker: true, opfs: true, move: true },
    card: options.card ?? null,
    midiError: null,
    webAudio: true,
    synth: new FakeSynth(),
    audio: [],
    downloads: [],
    md7,
    midi,
    library: new MemorySampleLibrary({ quota: options.quota, now: () => 1_700_000_000_000 }),
    patchMeta: new MemoryPatchMetaStore(),
    sampleFavourites: new MemorySampleFavouriteStore(),
    libraryFavourites: new MemoryLibraryFavouriteStore(),
    myPatches: new MemoryMyPatchStore(),
    snapshots: new MemorySnapshotStore(),
    sets: new MemorySetStore({ now: () => 1_700_000_000_000 }),
    async openCard() {
      if (device.card instanceof Error) throw device.card
      await seed()
      return device.card
    },
    async requestMidi() {
      if (device.midiError) throw device.midiError
      return midi
    },
    download(bytes, fileName, type) {
      device.downloads.push({ bytes, fileName, type })
    },
    createAudioContext() {
      if (!device.webAudio) return null
      const context = new FakeAudioContext()
      device.audio.push(context)
      return context
    },
    emulator: { md7 },
  }
  const list = device.sets.list.bind(device.sets)
  let seeding: Promise<void> | undefined
  const seed = async () => {
    const card = device.card
    if (!options.seedSet || !card || card instanceof Error) return
    const unseeded = { list, put: device.sets.put.bind(device.sets) } as SetStore
    seeding ??= seedSetFromCard(unseeded, device.library, card)
    await seeding
  }
  // Only when seeding: the extra tick would shift the timing of every other test.
  if (options.seedSet) {
    device.sets.list = async () => {
      await seed()
      return list()
    }
  }
  return device
}

/** A `renderHook` wrapper that provides `device`. */
export function withDevice(device: Device) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <DeviceProvider device={device}>{children}</DeviceProvider>
  }
}
