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
  /** Makes `wire`, an AMY patch string, what the notes play. Call once `load` has resolved. */
  playPatch(wire: string): void
  /** Releases every note that is sounding. */
  stop(): void
}

/** The loaded engine: it takes AMY wire messages. */
export interface AmyEngine {
  send(message: string): void
}

/** The first of AMY's user patch slots, 1024–1055, which it keeps in RAM. */
const USER_PATCH = 1024
const SYNTH = 1
const VOICES = 4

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
      // Stored again every time, so an edited patch replaces the one before.
      send(`K${USER_PATCH}u${wire}`)
      send(`i${SYNTH}K${USER_PATCH}iv${VOICES}Z`)
    },
    noteOn(note) {
      sounding.add(note)
      send(`i${SYNTH}n${note}l1Z`)
    },
    noteOff,
    stop() {
      for (const note of sounding) noteOff(note)
    },
  }
}

/** A synth that makes no sound, for the emulator. */
export function createSilentSynth(): PatchSynth {
  return createAmySynth(() => Promise.resolve({ send: () => {} }))
}
