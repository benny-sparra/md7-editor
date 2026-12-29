/**
 * What the recorder needs from the browser's audio inputs, so its tests can use a fake
 * (`test/fake-inputs.ts`). `browser-inputs.ts` is the real one.
 */

/** Why there's no input to record from, or no take. Components turn these codes into text. */
export type RecordErrorCode =
  /** The browser or the computer refuses the microphone until its settings change. */
  | 'blocked'
  /** The permission prompt was closed or turned down; asking again shows it again. */
  | 'dismissed'
  | 'no-input'
  /** The input is there but can't be opened, most often because another program holds it. */
  | 'busy'
  /** The browser can't record: no `getUserMedia` (a page that isn't secure) or no worklets. */
  | 'unsupported'
  /** The input went away while it was only being listened to. */
  | 'disconnected'
  /** The take stopped before any sound came in. */
  | 'empty'
  | 'failed'

export class RecordError extends Error {
  readonly code: RecordErrorCode

  constructor(code: RecordErrorCode, options?: { cause?: unknown }) {
    super(code, options)
    this.name = 'RecordError'
    this.code = code
  }
}

export interface InputDevice {
  id: string
  /** The browser's own name for it, empty until the microphone is allowed. */
  label: string
}

/** An input that is on. Its samples go to the `onChunk` it was opened with. */
export interface OpenInput {
  id: string
  channels: 1 | 2
  sampleRate: number
  /** Resolves once every sample heard so far has gone to `onChunk`. */
  flush: () => Promise<void>
  /** Lets the input go, which turns off the browser's recording mark. */
  close: () => void
}

export interface InputHandlers {
  onChunk: (channels: Float32Array[]) => void
  /** The input went away by itself: unplugged, or its permission taken back. */
  onEnded: () => void
}

export interface AudioInputs {
  /** What the browser would do if asked for an input, without asking. */
  permission: () => Promise<PermissionState>
  /**
   * Turns an input on: `id`, or the browser's default when it's null or gone. The browser may
   * prompt. Rejects with a `RecordError`.
   */
  open: (id: string | null, handlers: InputHandlers) => Promise<OpenInput>
  list: () => Promise<InputDevice[]>
  /** Calls `listener` when an input is plugged in or out. Returns the way to stop. */
  watch: (listener: () => void) => () => void
}
