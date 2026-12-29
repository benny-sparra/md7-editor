import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { browserInputs } from './browser-inputs'
import type { InputHandlers } from './inputs'

// jsdom has neither media devices nor Web Audio, so these stand in for them. The Playwright
// journey (e2e/record.e2e.ts) runs the real ones.
class FakeTrack extends EventTarget {
  readyState = 'live'
  settings: MediaTrackSettings = { deviceId: 'interface', channelCount: 2 }
  stop = vi.fn()
  getSettings = () => this.settings
}

let track: FakeTrack
let port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: () => void }
let nodeOptions: AudioWorkletNodeOptions
let microphone: PermissionState
const getUserMedia = vi.fn()
const addModule = vi.fn()
const closeContext = vi.fn()
const handlers = () => ({ onChunk: vi.fn(), onEnded: vi.fn() }) satisfies InputHandlers

beforeEach(() => {
  track = new FakeTrack()
  microphone = 'prompt'
  port = { onmessage: null, postMessage: vi.fn() }
  addModule.mockReset().mockResolvedValue(undefined)
  closeContext.mockReset().mockResolvedValue(undefined)
  getUserMedia
    .mockReset()
    .mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] })
  vi.stubGlobal('navigator', {
    permissions: { query: async () => ({ state: microphone }) },
    mediaDevices: {
      getUserMedia,
      enumerateDevices: async () => [
        { kind: 'audioinput', deviceId: 'default', label: 'Default - Mic' },
        { kind: 'audioinput', deviceId: 'communications', label: 'Communications - Mic' },
        { kind: 'audiooutput', deviceId: 'speakers', label: 'Speakers' },
        { kind: 'videoinput', deviceId: 'camera', label: 'Camera' },
      ],
    },
  })
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running'
      sampleRate: number
      destination = {}
      audioWorklet = { addModule }
      close = closeContext
      resume = async () => {}
      createMediaStreamSource = () => ({ connect: () => {} })
      constructor(options: AudioContextOptions) {
        this.sampleRate = options.sampleRate!
      }
    },
  )
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = port
      connect = () => {}
      addEventListener = () => {}
      constructor(_context: unknown, _name: string, options: AudioWorkletNodeOptions) {
        nodeOptions = options
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('browserInputs', () => {
  it('asks for the plain input: stereo, with the browser’s voice processing off', async () => {
    const input = await browserInputs.open('interface', handlers())
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { ideal: 'interface' },
        channelCount: { ideal: 2 },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    expect(input).toMatchObject({ id: 'interface', channels: 2, sampleRate: 48_000 })
  })

  it('hands over chunks, says when they have all come, and lets everything go', async () => {
    const { onChunk, onEnded } = handlers()
    track.settings = { deviceId: 'default', channelCount: 1 }
    const input = await browserInputs.open(null, { onChunk, onEnded })
    expect(input.channels).toBe(1)
    expect(nodeOptions).toMatchObject({ channelCount: 1, processorOptions: { channels: 1 } })
    const channels = [Float32Array.of(1)]
    port.onmessage?.({ data: { type: 'chunk', channels } })
    expect(onChunk).toHaveBeenCalledWith(channels)

    const flushed = input.flush()
    port.onmessage?.({ data: { type: 'flushed' } })
    await flushed

    input.close()
    expect(track.stop).toHaveBeenCalled()
    expect(closeContext).toHaveBeenCalled()
    // Its own end isn't the input going away.
    track.dispatchEvent(new Event('ended'))
    expect(onEnded).not.toHaveBeenCalled()
  })

  it('says when the input goes away by itself', async () => {
    const given = handlers()
    await browserInputs.open(null, given)
    track.dispatchEvent(new Event('ended'))
    expect(given.onEnded).toHaveBeenCalledTimes(1)
  })

  it('doesn’t wait for ever for samples from an audio thread that has gone', async () => {
    vi.useFakeTimers()
    const input = await browserInputs.open(null, handlers())
    const flushed = input.flush()
    await vi.advanceTimersByTimeAsync(1000)
    await expect(flushed).resolves.toBeUndefined()
    vi.useRealTimers()
  })

  it.each([
    ['NotAllowedError', 'Permission dismissed', 'prompt', 'dismissed'],
    ['NotAllowedError', 'Permission denied', 'denied', 'blocked'],
    ['NotAllowedError', 'Permission denied by system', 'granted', 'blocked'],
    ['NotFoundError', '', 'prompt', 'no-input'],
    ['NotReadableError', '', 'granted', 'busy'],
    ['TypeError', '', 'granted', 'failed'],
  ] as const)('turns %s (%s, %s) into %s', async (name, message, state, code) => {
    microphone = state
    getUserMedia.mockRejectedValue(new DOMException(message, name))
    await expect(browserInputs.open(null, handlers())).rejects.toMatchObject({ code })
  })

  it('lets the microphone go when the rest can’t be set up', async () => {
    addModule.mockRejectedValue(new Error('blocked by policy'))
    await expect(browserInputs.open(null, handlers())).rejects.toMatchObject({ code: 'failed' })
    expect(track.stop).toHaveBeenCalled()
    expect(closeContext).toHaveBeenCalled()

    addModule.mockResolvedValue(undefined)
    track.readyState = 'ended'
    await expect(browserInputs.open(null, handlers())).rejects.toMatchObject({
      code: 'disconnected',
    })
  })

  it('says a page that isn’t secure, or an old browser, can’t record', async () => {
    vi.stubGlobal('navigator', {})
    await expect(browserInputs.open(null, handlers())).rejects.toMatchObject({
      code: 'unsupported',
    })
    expect(await browserInputs.permission()).toBe('prompt')
  })

  it('lists each audio input once', async () => {
    expect(await browserInputs.list()).toEqual([{ id: 'default', label: 'Default - Mic' }])
  })
})
