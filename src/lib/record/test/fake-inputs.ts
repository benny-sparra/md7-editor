/** Audio inputs for tests: `hear` plays samples into the open one, `unplug` takes it away. */
import type { AudioInputs, InputDevice, InputHandlers, OpenInput } from '../inputs'

export class FakeInputs implements AudioInputs {
  state: PermissionState = 'granted'
  devices: InputDevice[] = [
    { id: 'default', label: 'Default - Built-in Microphone' },
    { id: 'interface', label: 'Audio interface' },
  ]
  channels: 1 | 2 = 2
  sampleRate = 48_000
  /** Rejects the next open with this. */
  failWith: Error | null = null
  /** The next open waits for this, as it would for the browser's prompt. */
  gate: Promise<void> = Promise.resolve()
  /** Samples that only arrive with the flush. */
  tail: Float32Array[] | null = null
  /** The ids asked for, in order. */
  readonly asked: (string | null)[] = []
  /** Inputs on now. A test of releasing the microphone checks it's back to 0. */
  on = 0

  #handlers: InputHandlers | null = null
  readonly #watchers = new Set<() => void>()

  readonly permission = async () => this.state

  readonly open = async (id: string | null, handlers: InputHandlers): Promise<OpenInput> => {
    this.asked.push(id)
    await this.gate
    if (this.failWith) {
      const failure = this.failWith
      this.failWith = null
      throw failure
    }
    this.on++
    this.#handlers = handlers
    let closed = false
    return {
      id: this.devices.some((device) => device.id === id) ? id! : this.devices[0].id,
      channels: this.channels,
      sampleRate: this.sampleRate,
      flush: async () => {
        if (this.tail) handlers.onChunk(this.tail)
      },
      close: () => {
        if (!closed) this.on--
        closed = true
      },
    }
  }

  readonly list = async () => [...this.devices]

  readonly watch = (listener: () => void) => {
    this.#watchers.add(listener)
    return () => void this.#watchers.delete(listener)
  }

  /** `seconds` of a steady `level` on every channel, in chunks as the worklet sends them. */
  hear(seconds: number, level = 0.25) {
    for (let left = Math.round(seconds * this.sampleRate); left > 0; left -= 1024) {
      const chunk = () => new Float32Array(Math.min(left, 1024)).fill(level)
      this.#handlers?.onChunk(Array.from({ length: this.channels }, chunk))
    }
  }

  /** One chunk with its own samples in each channel. */
  hearChunk(...channels: number[][]) {
    this.#handlers?.onChunk(channels.map((samples) => Float32Array.from(samples)))
  }

  /** The browser says the input has ended. */
  end() {
    this.#handlers?.onEnded()
  }

  /** `id` leaves the device list, and only that says so. */
  unplug(id: string) {
    this.devices = this.devices.filter((device) => device.id !== id)
    for (const watcher of this.#watchers) watcher()
  }
}
