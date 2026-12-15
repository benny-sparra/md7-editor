/**
 * A software MD-7 for tests and the dev emulator, and a `MidiAccess` that hosts it.
 *
 * It sends exactly what the firmware's `midi_out.c` sends (ref 02 §4): one message per call,
 * never running status.
 */
import {
  MD7_PORT_NAMES,
  type Md7Script,
  type Md7ScriptStep,
  type MidiAccess,
  type MidiInputInfo,
  type MidiMessageListener,
  type MidiOutputInfo,
  type VirtualMd7,
} from '@/lib/midi/midi-access'
import { CC_ALL_NOTES_OFF, CC_VELOCITY_MIRROR } from '@/lib/midi/parse'

/** Timer functions `play` uses, so tests can pass fakes. Defaults to the global ones. */
export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown
}

export interface VirtualMd7Options {
  transport?: 'usb' | 'ble'
  id?: string
  /** 1..16; defaults to 1, the firmware default. */
  channel?: number
  /** Velocity `press` uses when none is given. */
  defaultVelocity?: number
  /** Timestamp source for sent messages. Defaults to `performance.now`. */
  now?: () => number
  timers?: Timers
}

/** What `VirtualMidiAccess` needs from a hosted device. */
export interface VirtualMidiDevice {
  readonly input: MidiInputInfo
  /** Subscribes to sent messages and state changes. Returns an unsubscribe function. */
  connect(port: VirtualPortListener): () => void
  /** Hears what a host sends to this device, such as SysEx. Set by whatever gives it ears. */
  receive?: (bytes: Uint8Array) => void
}

interface VirtualPortListener {
  message: MidiMessageListener
  stateChange(): void
}

export type VirtualMd7Device = VirtualMd7 &
  VirtualMidiDevice & {
    /** Sends any message, for what `press` and `release` don't cover. */
    emit(...bytes: number[]): void
  }

const DEFAULT_VELOCITY = 100

function assertRange(value: number, min: number, max: number, what: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${what} must be an integer from ${min} to ${max}: ${value}`)
  }
}

export function createVirtualMd7(options: VirtualMd7Options = {}): VirtualMd7Device {
  const transport = options.transport ?? 'usb'
  const info: Omit<MidiInputInfo, 'state'> = {
    id: options.id ?? `virtual-md7-${transport}`,
    name: MD7_PORT_NAMES[transport],
    // The USB descriptor's manufacturer string (ref 02 §1).
    manufacturer: 'MD-7',
  }
  const now = options.now ?? (() => performance.now())
  const timers: Timers = options.timers ?? { setTimeout: (cb, ms) => globalThis.setTimeout(cb, ms) }
  const defaultVelocity = options.defaultVelocity ?? DEFAULT_VELOCITY
  assertRange(defaultVelocity, 1, 127, 'velocity')
  const ports = new Set<VirtualPortListener>()
  let connected = true
  let channel = 1

  const send = (...bytes: number[]) => {
    if (!connected) return
    const message = Uint8Array.from(bytes)
    const timestamp = now()
    for (const port of ports) port.message(message, timestamp)
  }
  const setState = (next: boolean) => {
    if (connected === next) return
    connected = next
    for (const port of ports) port.stateChange()
  }

  const device: VirtualMd7Device = {
    get input(): MidiInputInfo {
      return { ...info, state: connected ? 'connected' : 'disconnected' }
    },
    get channel() {
      return channel
    },
    set channel(value: number) {
      assertRange(value, 1, 16, 'channel')
      channel = value
    },
    press(note, velocity = defaultVelocity) {
      assertRange(note, 0, 127, 'note')
      assertRange(velocity, 1, 127, 'velocity')
      send(0x90 | (channel - 1), note, velocity)
      send(0xb0 | (channel - 1), CC_VELOCITY_MIRROR, velocity)
    },
    release(note) {
      assertRange(note, 0, 127, 'note')
      send(0x80 | (channel - 1), note, 0)
      send(0xb0 | (channel - 1), CC_VELOCITY_MIRROR, 0)
    },
    allNotesOff() {
      send(0xb0 | (channel - 1), CC_ALL_NOTES_OFF, 0)
    },
    emit: send,
    disconnect() {
      setState(false)
    },
    reconnect() {
      setState(true)
    },
    play(script) {
      return playScript(device, script, timers)
    },
    connect(port) {
      ports.add(port)
      return () => ports.delete(port)
    },
  }
  if (options.channel !== undefined) device.channel = options.channel
  return device
}

function runStep(device: VirtualMd7, step: Md7ScriptStep): void {
  if ('press' in step) device.press(step.press, step.velocity)
  else if ('release' in step) device.release(step.release)
  else if ('allNotesOff' in step) device.allNotesOff()
  else if ('channel' in step) device.channel = step.channel
  else if ('disconnect' in step) device.disconnect()
  else device.reconnect()
}

/**
 * Runs each step `at` ms after the call (never synchronously); steps with the same `at` run in
 * script order. Rejects with the first step that throws.
 */
async function playScript(device: VirtualMd7, script: Md7Script, timers: Timers): Promise<void> {
  const steps = script
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.at - b.step.at || a.index - b.index)
  const delay = (ms: number) => new Promise<void>((resolve) => timers.setTimeout(resolve, ms))
  let elapsed = 0
  for (const [index, { step }] of steps.entries()) {
    const at = Math.max(0, step.at)
    if (index === 0 || at > elapsed) {
      await delay(at - elapsed)
      elapsed = at
    }
    runStep(device, step)
  }
}

/** A `MidiAccess` whose inputs are virtual devices, for tests and the dev emulator. */
export class VirtualMidiAccess implements MidiAccess {
  private readonly devices = new Map<string, VirtualMidiDevice>()
  private readonly disconnectors = new Map<string, () => void>()
  private readonly inputListeners = new Set<() => void>()
  private readonly messageListeners = new Map<string, Set<MidiMessageListener>>()

  constructor(devices: readonly VirtualMidiDevice[] = []) {
    for (const device of devices) this.attach(device)
  }

  inputs(): MidiInputInfo[] {
    return [...this.devices.values()].map((device) => device.input)
  }

  onInputsChanged(listener: () => void): () => void {
    this.inputListeners.add(listener)
    return () => this.inputListeners.delete(listener)
  }

  listen(inputId: string, listener: MidiMessageListener): () => void {
    let listeners = this.messageListeners.get(inputId)
    if (!listeners) {
      listeners = new Set()
      this.messageListeners.set(inputId, listeners)
    }
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  /** Each device takes MIDI on a port with the same name as the one it sends on. */
  outputs(): MidiOutputInfo[] {
    // As in a browser, an unplugged device's output is gone.
    return this.inputs().filter((port) => port.state === 'connected')
  }

  /** Every message sent to a connected device, oldest first. It acts on none of them. */
  readonly sent: Uint8Array[] = []

  send(outputId: string, bytes: Uint8Array): void {
    const device = this.devices.get(outputId)
    if (device?.input.state !== 'connected') return
    // A device that listens handles it; the rest is only kept for tests to look at.
    if (device.receive) device.receive(bytes)
    else this.sent.push(bytes)
  }

  /** Plugs a device in, as a host sees a new port appear. */
  add(device: VirtualMidiDevice): void {
    this.attach(device)
    this.inputsChanged()
  }

  /** Unplugs a device so its port disappears from `inputs()`. */
  remove(device: VirtualMidiDevice): void {
    const id = device.input.id
    if (this.devices.get(id) !== device) return
    this.disconnectors.get(id)?.()
    this.disconnectors.delete(id)
    this.devices.delete(id)
    this.inputsChanged()
  }

  private attach(device: VirtualMidiDevice): void {
    const id = device.input.id
    if (this.devices.has(id)) throw new Error(`duplicate virtual input id: ${id}`)
    this.devices.set(id, device)
    this.disconnectors.set(
      id,
      device.connect({
        message: (bytes, timestamp) => {
          for (const listener of this.messageListeners.get(id) ?? []) {
            // Each listener gets its own copy, as each Web MIDI event carries its own array.
            listener(bytes.slice(), timestamp)
          }
        },
        stateChange: () => this.inputsChanged(),
      }),
    )
  }

  private inputsChanged(): void {
    for (const listener of this.inputListeners) listener()
  }
}
