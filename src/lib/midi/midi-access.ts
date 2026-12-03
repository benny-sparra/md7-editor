/**
 * MIDI interfaces. Owned by WP0; WP4 implements them (`WebMidiAccess`, `VirtualMidiAccess`,
 * `VirtualMd7`).
 *
 * Current MD-7 firmware only sends MIDI (docs/reference/02-external-interfaces.md §4). Outputs are
 * here for features that wait on firmware which accepts MIDI, such as the patch preview.
 */

/** Port names the MD-7 uses (ref 02 §1–2). Hosts may decorate them. */
export const MD7_PORT_NAMES = {
  usb: 'MD-7 MIDI + HID',
  ble: 'MD-7 MIDI',
} as const

export interface MidiInputInfo {
  id: string
  name: string
  manufacturer: string
  state: 'connected' | 'disconnected'
}

/** An output port; the same details as an input. */
export type MidiOutputInfo = MidiInputInfo

export type MidiMessageListener = (bytes: Uint8Array, timestamp: number) => void

export interface MidiAccess {
  inputs(): MidiInputInfo[]
  /** Called when ports appear, disappear or change state. Returns an unsubscribe function. */
  onInputsChanged(listener: () => void): () => void
  /** Receives every complete message from one input. Returns an unsubscribe function. */
  listen(inputId: string, listener: MidiMessageListener): () => void
  outputs(): MidiOutputInfo[]
  /** Sends one complete message to an output now. Does nothing if the port has gone. */
  send(outputId: string, bytes: Uint8Array): void
}

export type MidiAccessErrorCode = 'unsupported' | 'permission-denied' | 'insecure-context'

export class MidiAccessError extends Error {
  readonly code: MidiAccessErrorCode

  constructor(code: MidiAccessErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'MidiAccessError'
    this.code = code
  }
}

/** One step of a scripted performance on a virtual MD-7. */
export type Md7ScriptStep =
  | { at: number; press: number; velocity?: number }
  | { at: number; release: number }
  | { at: number; allNotesOff: true }
  | { at: number; channel: number }
  | { at: number; disconnect: true }
  | { at: number; reconnect: true }

/** Steps with `at` in milliseconds from the start, in any order. */
export type Md7Script = Md7ScriptStep[]

/**
 * A software MD-7 that sends exactly what the firmware's `midi_out.c` sends (ref 02 §4):
 * note on followed by `Bn 01 vel`, note off followed by `Bn 01 00`, panic `Bn 7B 00`.
 */
export interface VirtualMd7 {
  readonly input: MidiInputInfo
  /** 1..16, as set on the device's MIDI / USB page. */
  channel: number
  press(note: number, velocity?: number): void
  release(note: number): void
  allNotesOff(): void
  disconnect(): void
  reconnect(): void
  play(script: Md7Script): Promise<void>
}
