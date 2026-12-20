/**
 * The browser's own synth, for hearing a patch with no MD-7: AMY, the MD-7's sound engine, built
 * for the browser (docs/plan/amy-in-browser.md). This module decides what is sent to it;
 * `amy-engine.ts` loads it. What it plays is the patch as AMY plays it, not a recording of the
 * MD-7 (§6 there).
 */
import type { NoteSender } from './preview'

/** Why the synth couldn't play. Components turn these codes into text. */
export type PatchSynthErrorCode =
  /** The page isn't cross-origin isolated, which AMY's shared memory needs. */
  | 'synth.not-isolated'
  /** The engine's files couldn't be loaded or compiled. */
  | 'synth.load-failed'
  /** The engine loaded, but audio didn't start. */
  | 'synth.start-failed'

export class PatchSynthError extends Error {
  readonly code: PatchSynthErrorCode

  constructor(code: PatchSynthErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'PatchSynthError'
    this.code = code
  }
}

/** The code of whatever `PatchSynth.load` rejected with. */
export function toSynthErrorCode(failure: unknown): PatchSynthErrorCode {
  return failure instanceof PatchSynthError ? failure.code : 'synth.load-failed'
}

export interface PatchSynth extends NoteSender {
  /**
   * Loads the engine and starts audio on the first call; later calls resolve at once. Call from a
   * user gesture. Rejects with a `PatchSynthError`, and the next call tries again.
   */
  load(): Promise<void>
  /**
   * Makes `wire`, an AMY patch string, what the notes play. A different patch releases the notes
   * of the one before; the one already loaded is left alone, so held notes carry on. Call once
   * `load` has resolved.
   */
  playPatch(wire: string): void
  /** Releases every note that is sounding. */
  stop(): void
  /** Calls `listener` as each note starts. Returns what stops that. */
  onNote(listener: () => void): () => void
  /** Fills `into` with the latest of what's heard, or returns false with nothing to read. */
  readOutput(into: Float32Array<ArrayBuffer>): boolean
}

/** The loaded engine: it takes AMY wire messages. */
export interface AmyEngine {
  send(message: string): void
  /** As `PatchSynth.readOutput`. */
  readOutput(into: Float32Array<ArrayBuffer>): boolean
}

/** The first of AMY's user patch slots, 1024–1055, which it keeps in RAM. */
const USER_PATCH = 1024
const SYNTH = 1
const VOICES = 4
/** Flat EQ and no chorus. Both are global, and only the Juno strings set them. */
const EFFECTS_OFF = 'x0,0,0k0Z'

/**
 * The MD-7's strings are for its older AMY, which reads the 0 Hz base on a DX7 patch's algorithm
 * osc as "follow the note". The browser's newer AMY reads it as 0 Hz and no note sounds, so it
 * gets 440, AMY's reference pitch, as AMY's own converter now writes.
 */
const forBrowserAmy = (wire: string) => wire.replace('f0,1,0,1,0,', 'f440,1,0,1,0,')

/** A `PatchSynth` over AMY, which `loadEngine` loads when first asked. */
export function createAmySynth(loadEngine: () => Promise<AmyEngine>): PatchSynth {
  let engine: AmyEngine | null = null
  let loading: Promise<void> | null = null
  const sounding = new Set<number>()
  const send = (message: string) => engine?.send(message)
  const noteOff = (note: number) => {
    sounding.delete(note)
    send(`i${SYNTH}n${note}l0Z`)
  }
  const stop = () => {
    for (const note of sounding) noteOff(note)
  }
  let patch: string | null = null
  const listeners = new Set<() => void>()
  return {
    load() {
      loading ??= loadEngine().then(
        (loaded) => {
          engine = loaded
        },
        (failure: unknown) => {
          loading = null
          throw failure
        },
      )
      return loading
    },
    playPatch(wire) {
      // Loading a patch resets its voices, cutting off whatever they're playing.
      if (wire === patch || !engine) return
      stop()
      patch = wire
      // So a DX7 patch doesn't keep the effects of the Juno patch before it.
      send(EFFECTS_OFF)
      // An edited patch has a different string, so it replaces the one before.
      send(`K${USER_PATCH}u${forBrowserAmy(wire)}`)
      send(`i${SYNTH}K${USER_PATCH}iv${VOICES}Z`)
    },
    noteOn(note) {
      sounding.add(note)
      send(`i${SYNTH}n${note}l1Z`)
      for (const listener of listeners) listener()
    },
    noteOff,
    stop,
    onNote(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readOutput: (into) => engine?.readOutput(into) ?? false,
  }
}

/** A synth that makes no sound, for the emulator. */
export function createSilentSynth(): PatchSynth {
  return createAmySynth(() => Promise.resolve({ send: () => {}, readOutput: () => false }))
}
