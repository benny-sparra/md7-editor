// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findMd7Inputs } from '@/lib/midi/detect'
import { MD7_PORT_NAMES, MidiAccessError } from '@/lib/midi/midi-access'
import { WebMidiAccess } from '@/lib/midi/webmidi-access'

/** Just enough of the Web MIDI API for `webmidi` to work against. */
class FakeInput {
  readonly type = 'input'
  state: 'connected' | 'disconnected' = 'connected'
  connection: 'open' | 'closed' | 'pending' = 'closed'
  onmidimessage: ((event: { data: Uint8Array; timeStamp: number }) => void) | null = null
  onstatechange: (() => void) | null = null
  readonly version = '1'

  readonly id: string
  readonly name: string
  readonly manufacturer: string

  constructor(id: string, name: string, manufacturer = 'MD-7') {
    this.id = id
    this.name = name
    this.manufacturer = manufacturer
  }

  async open() {
    this.connection = 'open'
  }
  async close() {
    this.connection = 'closed'
  }
  send(bytes: number[], timeStamp: number) {
    this.onmidimessage?.({ data: Uint8Array.from(bytes), timeStamp })
  }
}

class FakeMidiAccess {
  readonly inputs = new Map<string, FakeInput>()
  readonly outputs = new Map()
  readonly sysexEnabled = false
  onstatechange: ((event: { port: FakeInput; timeStamp: number }) => void) | undefined

  plug(input: FakeInput) {
    this.inputs.set(input.id, input)
    input.state = 'connected'
    input.connection = 'open'
    this.onstatechange?.({ port: input, timeStamp: 0 })
  }
  unplug(input: FakeInput) {
    this.inputs.delete(input.id)
    input.state = 'disconnected'
    input.connection = 'pending'
    this.onstatechange?.({ port: input, timeStamp: 0 })
  }
}

let opened: WebMidiAccess | null = null

async function open() {
  opened = await WebMidiAccess.open()
  return opened
}

function stubRequest(implementation: (options: unknown) => Promise<unknown>) {
  const request = vi.fn(implementation)
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: request, configurable: true })
  return request
}

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true)
})

afterEach(async () => {
  await opened?.close()
  opened = null
  Reflect.deleteProperty(navigator, 'requestMIDIAccess')
  vi.unstubAllGlobals()
})

describe('WebMidiAccess.open', () => {
  it('fails with insecure-context outside a secure context', async () => {
    vi.stubGlobal('isSecureContext', false)
    stubRequest(async () => new FakeMidiAccess())
    await expect(WebMidiAccess.open()).rejects.toMatchObject({ code: 'insecure-context' })
  })

  it('fails with unsupported when the browser has no Web MIDI', async () => {
    const error = await WebMidiAccess.open().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(MidiAccessError)
    expect(error).toMatchObject({ code: 'unsupported' })
  })

  it.each(['NotAllowedError', 'SecurityError'])(
    'fails with permission-denied when the request rejects with %s',
    async (name) => {
      const refusal = new DOMException('refused', name)
      stubRequest(async () => {
        throw refusal
      })
      const error = await WebMidiAccess.open().catch((caught: unknown) => caught)
      expect(error).toMatchObject({ code: 'permission-denied', cause: refusal })
    },
  )

  it('fails with unsupported for any other failure', async () => {
    stubRequest(async () => {
      throw new DOMException('no', 'NotSupportedError')
    })
    await expect(WebMidiAccess.open()).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('asks for access with SysEx', async () => {
    const request = stubRequest(async () => new FakeMidiAccess())
    await open()
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ sysex: true }))
  })
})

describe('WebMidiAccess', () => {
  let fake: FakeMidiAccess
  let usb: FakeInput

  beforeEach(() => {
    fake = new FakeMidiAccess()
    usb = new FakeInput('usb-1', MD7_PORT_NAMES.usb)
    fake.inputs.set(usb.id, usb)
    fake.inputs.set('kbd', new FakeInput('kbd', 'Keyboard', 'Acme'))
    stubRequest(async () => fake)
  })

  it('lists inputs', async () => {
    const access = await open()
    expect(access.inputs()).toEqual([
      { id: 'usb-1', name: MD7_PORT_NAMES.usb, manufacturer: 'MD-7', state: 'connected' },
      { id: 'kbd', name: 'Keyboard', manufacturer: 'Acme', state: 'connected' },
    ])
    expect(findMd7Inputs(access.inputs()).map((match) => match.input.id)).toEqual(['usb-1'])
  })

  it('delivers each message with its timestamp to listeners of that input', async () => {
    const access = await open()
    const listener = vi.fn()
    const stop = access.listen('usb-1', listener)
    access.listen('missing', listener)

    usb.send([0x90, 60, 100], 12.5)
    usb.send([0xb0, 1, 100], 13)
    expect(listener.mock.calls).toEqual([
      [Uint8Array.from([0x90, 60, 100]), 12.5],
      [Uint8Array.from([0xb0, 1, 100]), 13],
    ])

    stop()
    usb.send([0x80, 60, 0], 14)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('reports ports appearing and disappearing, and keeps listening after a replug', async () => {
    const access = await open()
    const changes = vi.fn()
    const unsubscribe = access.onInputsChanged(changes)
    const listener = vi.fn()
    access.listen('usb-1', listener)

    fake.unplug(usb)
    expect(changes).toHaveBeenCalledTimes(1)
    expect(access.inputs().map((input) => input.id)).toEqual(['kbd'])

    // A replug can hand out a new port object with the same id.
    const replugged = new FakeInput('usb-1', MD7_PORT_NAMES.usb)
    fake.plug(replugged)
    expect(changes).toHaveBeenCalledTimes(2)
    replugged.send([0xb0, 123, 0], 20)
    expect(listener).toHaveBeenCalledWith(Uint8Array.from([0xb0, 123, 0]), 20)

    unsubscribe()
    fake.unplug(replugged)
    expect(changes).toHaveBeenCalledTimes(2)
  })
})
