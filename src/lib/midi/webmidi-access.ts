/**
 * `MidiAccess` over the browser's Web MIDI API, through the `webmidi` package.
 *
 * The MD-7 sends no SysEx (ref 02 §4), so access is requested without it: Chrome then shows a
 * lighter prompt, or none.
 */
import { WebMidi, type Input, type MessageEvent, type Output } from 'webmidi'

import {
  MidiAccessError,
  type MidiAccess,
  type MidiInputInfo,
  type MidiMessageListener,
  type MidiOutputInfo,
} from '@/lib/midi/midi-access'

/** DOMException names browsers use when the user or a policy refuses MIDI access. */
const REFUSED = new Set(['NotAllowedError', 'SecurityError'])

interface Subscription {
  inputId: string
  listener: MidiMessageListener
  input: Input | null
  detach: () => void
}

function errorName(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'name' in error
    ? String(error.name)
    : undefined
}

function portInfo(port: Input | Output): MidiInputInfo {
  return {
    id: port.id,
    name: port.name,
    manufacturer: port.manufacturer,
    state: port.state === 'connected' ? 'connected' : 'disconnected',
  }
}

export class WebMidiAccess implements MidiAccess {
  private readonly subscriptions = new Set<Subscription>()
  private readonly inputListeners = new Set<() => void>()
  private readonly onPortsChanged = () => {
    // Web MIDI hands out a new port object when a device comes back, so re-attach listeners.
    for (const subscription of this.subscriptions) this.attach(subscription)
    for (const listener of this.inputListeners) listener()
  }

  private constructor() {
    WebMidi.addListener('portschanged', this.onPortsChanged)
  }

  /**
   * Asks the browser for MIDI access, without SysEx. Rejects with a `MidiAccessError`:
   * `insecure-context` outside HTTPS or localhost, `unsupported` when the browser has no Web MIDI,
   * `permission-denied` when the prompt or a policy refuses it.
   */
  static async open(): Promise<WebMidiAccess> {
    if (!globalThis.isSecureContext) throw new MidiAccessError('insecure-context')
    if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') {
      throw new MidiAccessError('unsupported')
    }
    try {
      await WebMidi.enable({ sysex: false })
    } catch (error) {
      const code = REFUSED.has(errorName(error) ?? '') ? 'permission-denied' : 'unsupported'
      throw new MidiAccessError(code, { cause: error })
    }
    return new WebMidiAccess()
  }

  inputs(): MidiInputInfo[] {
    return WebMidi.inputs.map(portInfo)
  }

  outputs(): MidiOutputInfo[] {
    return WebMidi.outputs.map(portInfo)
  }

  send(outputId: string, bytes: Uint8Array): void {
    WebMidi.getOutputById(outputId)?.send(bytes)
  }

  onInputsChanged(listener: () => void): () => void {
    this.inputListeners.add(listener)
    return () => this.inputListeners.delete(listener)
  }

  listen(inputId: string, listener: MidiMessageListener): () => void {
    const subscription: Subscription = { inputId, listener, input: null, detach: () => {} }
    this.subscriptions.add(subscription)
    this.attach(subscription)
    return () => {
      subscription.detach()
      this.subscriptions.delete(subscription)
    }
  }

  /** Stops listening and releases every port. */
  async close(): Promise<void> {
    WebMidi.removeListener('portschanged', this.onPortsChanged)
    for (const subscription of this.subscriptions) subscription.detach()
    this.subscriptions.clear()
    this.inputListeners.clear()
    await WebMidi.disable()
  }

  private attach(subscription: Subscription): void {
    const input = WebMidi.getInputById(subscription.inputId) || null
    if (input === subscription.input) return
    subscription.detach()
    subscription.input = input
    subscription.detach = () => {}
    if (!input) return
    const handler = (event: MessageEvent) => {
      subscription.listener(Uint8Array.from(event.message.data), event.timestamp)
    }
    input.addListener('midimessage', handler)
    subscription.detach = () => input.removeListener('midimessage', handler)
  }
}
