import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { byteStreamFixtures } from '@/lib/midi/fixtures'
import { MD7_PORT_NAMES } from '@/lib/midi/midi-access'
import { initialMd7MonitorState, md7MonitorReducer } from '@/lib/midi/md7-state'
import { MidiParser } from '@/lib/midi/parse'
import { createVirtualMd7, VirtualMidiAccess, type Timers } from '@/lib/midi/virtual-md7'

/** Records every message from one input of an access as plain arrays. */
function record(access: VirtualMidiAccess, inputId: string) {
  const messages: number[][] = []
  const timestamps: number[] = []
  const stop = access.listen(inputId, (bytes, timestamp) => {
    expect(bytes).toBeInstanceOf(Uint8Array)
    messages.push([...bytes])
    timestamps.push(timestamp)
  })
  return { messages, timestamps, stop }
}

describe('createVirtualMd7', () => {
  it('uses the real port names and starts connected on channel 1', () => {
    const usb = createVirtualMd7()
    const ble = createVirtualMd7({ transport: 'ble', channel: 16 })
    expect(usb.input).toEqual({
      id: 'virtual-md7-usb',
      name: MD7_PORT_NAMES.usb,
      manufacturer: 'MD-7',
      state: 'connected',
    })
    expect(usb.channel).toBe(1)
    expect(ble.input.name).toBe(MD7_PORT_NAMES.ble)
    expect(ble.channel).toBe(16)
  })

  it('sends the firmware byte sequences for press, release and panic', () => {
    let clock = 10
    const md7 = createVirtualMd7({ now: () => clock++ })
    const access = new VirtualMidiAccess([md7])
    const { messages, timestamps } = record(access, md7.input.id)

    md7.press(60, 101)
    md7.release(60)
    md7.channel = 16
    md7.press(72)
    md7.allNotesOff()

    expect(messages).toEqual([
      [0x90, 60, 101],
      [0xb0, 105, 101],
      [0x80, 60, 0],
      [0xb0, 105, 0],
      [0x9f, 72, 100],
      [0xbf, 105, 100],
      [0xbf, 123, 0],
    ])
    expect(timestamps).toEqual([10, 11, 12, 13, 14, 15, 16])
  })

  it('rejects out-of-range values', () => {
    const md7 = createVirtualMd7()
    expect(() => md7.press(128)).toThrow(RangeError)
    expect(() => md7.press(60, 0)).toThrow(RangeError)
    expect(() => md7.release(-1)).toThrow(RangeError)
    expect(() => {
      md7.channel = 17
    }).toThrow(RangeError)
    expect(() => createVirtualMd7({ defaultVelocity: 0 })).toThrow(RangeError)
  })

  it('sends nothing while disconnected and reports state changes', () => {
    const md7 = createVirtualMd7()
    const access = new VirtualMidiAccess([md7])
    const changes = vi.fn()
    access.onInputsChanged(changes)
    const { messages } = record(access, md7.input.id)

    md7.disconnect()
    md7.disconnect()
    expect(changes).toHaveBeenCalledTimes(1)
    expect(access.inputs()[0].state).toBe('disconnected')
    md7.press(60)
    expect(messages).toEqual([])

    md7.reconnect()
    expect(changes).toHaveBeenCalledTimes(2)
    expect(access.inputs()[0].state).toBe('connected')
    md7.press(60)
    expect(messages).toHaveLength(2)
  })
})

describe('VirtualMidiAccess', () => {
  it('hosts several devices and routes messages by input id', () => {
    const usb = createVirtualMd7()
    const ble = createVirtualMd7({ transport: 'ble' })
    const access = new VirtualMidiAccess([usb, ble])
    expect(access.inputs().map((input) => input.name)).toEqual([
      MD7_PORT_NAMES.usb,
      MD7_PORT_NAMES.ble,
    ])
    const fromUsb = record(access, usb.input.id)
    const fromBle = record(access, ble.input.id)
    usb.press(60)
    ble.allNotesOff()
    expect(fromUsb.messages).toHaveLength(2)
    expect(fromBle.messages).toEqual([[0xb0, 123, 0]])
  })

  it('adds and removes devices, and unsubscribes listeners', () => {
    const access = new VirtualMidiAccess()
    const changes = vi.fn()
    const unsubscribe = access.onInputsChanged(changes)
    const md7 = createVirtualMd7()
    const { messages, stop } = record(access, md7.input.id)

    access.add(md7)
    expect(changes).toHaveBeenCalledTimes(1)
    expect(() => access.add(md7)).toThrow('duplicate virtual input id')
    md7.press(60)
    stop()
    md7.press(61)
    expect(messages).toHaveLength(2)

    access.remove(md7)
    access.remove(md7)
    expect(changes).toHaveBeenCalledTimes(2)
    expect(access.inputs()).toEqual([])

    const again = record(access, md7.input.id)
    md7.press(62)
    expect(again.messages).toEqual([])
    unsubscribe()
    access.add(md7)
    expect(changes).toHaveBeenCalledTimes(2)
  })

  it('gives each listener its own copy of the bytes', () => {
    const md7 = createVirtualMd7()
    const access = new VirtualMidiAccess([md7])
    const seen: Uint8Array[] = []
    access.listen(md7.input.id, (bytes) => {
      bytes[0] = 0
      seen.push(bytes)
    })
    access.listen(md7.input.id, (bytes) => seen.push(bytes))
    md7.allNotesOff()
    expect([...seen[1]]).toEqual([0xb0, 123, 0])
  })
})

describe('play', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe.each(byteStreamFixtures)('fixture: $name', (fixture) => {
    it('sends the fixture bytes at the scripted times', async () => {
      const md7 = createVirtualMd7({ channel: fixture.channel, now: () => Date.now() })
      const access = new VirtualMidiAccess([md7])
      const { messages } = record(access, md7.input.id)
      const start = Date.now()

      const done = md7.play(fixture.script)
      const last = Math.max(...fixture.script.map((step) => step.at))
      await vi.advanceTimersByTimeAsync(last - 1)
      expect(messages.length).toBeLessThan(fixture.messages.length)
      await vi.advanceTimersByTimeAsync(1)
      await done

      expect(messages).toEqual(fixture.messages)
      expect(Date.now() - start).toBe(last)
    })

    it('drives the parser and monitor state the same way as the raw bytes', async () => {
      const md7 = createVirtualMd7({ channel: fixture.channel })
      const access = new VirtualMidiAccess([md7])
      const parser = new MidiParser()
      let state = initialMd7MonitorState
      const received: (readonly number[])[] = []
      access.listen(md7.input.id, (bytes) => {
        for (const event of parser.push(bytes)) {
          received.push(event.bytes)
          state = md7MonitorReducer(state, { type: 'event', event })
        }
      })
      const done = md7.play(fixture.script)
      await vi.runAllTimersAsync()
      await done

      const expected = fixture.messages
        .flatMap((message) => new MidiParser().push(message))
        .reduce(
          (acc, event) => md7MonitorReducer(acc, { type: 'event', event }),
          initialMd7MonitorState,
        )
      expect(received).toEqual(
        fixture.messages.flatMap((message) => new MidiParser().push(message)).map((e) => e.bytes),
      )
      expect(state.noteCount).toBe(expected.noteCount)
    })
  })

  it('runs steps in time order, keeping script order for ties', async () => {
    const md7 = createVirtualMd7()
    const access = new VirtualMidiAccess([md7])
    const { messages } = record(access, md7.input.id)
    const done = md7.play([
      { at: 20, release: 60 },
      { at: 10, press: 61 },
      { at: 10, press: 60 },
    ])
    await vi.runAllTimersAsync()
    await done
    expect(messages.filter((message) => message[1] !== 105)).toEqual([
      [0x90, 61, 100],
      [0x90, 60, 100],
      [0x80, 60, 0],
    ])
  })

  it('resolves at once for an empty script and rejects when a step fails', async () => {
    const md7 = createVirtualMd7()
    await expect(md7.play([])).resolves.toBeUndefined()
    const failed = md7.play([
      { at: 0, press: 200 },
      { at: 5, press: 60 },
    ])
    const outcome = failed.then(
      () => 'resolved',
      (error: unknown) => error,
    )
    await vi.runAllTimersAsync()
    expect(await outcome).toBeInstanceOf(RangeError)
  })

  it('uses injected timers', async () => {
    const calls: number[] = []
    const timers: Timers = {
      setTimeout(callback, ms) {
        calls.push(ms)
        callback()
      },
    }
    const md7 = createVirtualMd7({ timers })
    await md7.play([
      { at: 30, allNotesOff: true },
      { at: -5, reconnect: true },
    ])
    expect(calls).toEqual([0, 30])
  })
})
