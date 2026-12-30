/**
 * The browser's audio inputs: `getUserMedia`, its device list, and a Web Audio graph that hands
 * over raw samples (docs/plan/recording.md §3). Kept thin; `recorder.ts` has the behaviour.
 */
import {
  RecordError,
  type AudioInputs,
  type InputHandlers,
  type OpenInput,
  type RecordErrorCode,
} from './inputs'
// `no-inline` keeps it a file of its own: the Content Security Policy refuses a `data:` script.
import processorUrl from './capture-processor.js?url&no-inline'

/** The MD-7's own rate, so a take needs no converting. Web Audio resamples other inputs to it. */
const SAMPLE_RATE = 48_000
/** How long to wait for a take's last samples, in case the audio thread has already gone. */
const FLUSH_MS = 500

type FromProcessor = { type: 'chunk'; channels: Float32Array[] } | { type: 'flushed' }

async function permission(): Promise<PermissionState> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' })).state
  } catch {
    // The browser won't say, so it's treated as one that asks.
    return 'prompt'
  }
}

async function refusal(error: unknown): Promise<RecordErrorCode> {
  const { name, message } = error as DOMException
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      // Chromium says "Permission denied by system" when it's the computer that refuses.
      return message.includes('system') || (await permission()) === 'denied'
        ? 'blocked'
        : 'dismissed'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no-input'
    case 'NotReadableError':
    case 'AbortError':
      return 'busy'
    default:
      return 'failed'
  }
}

async function open(id: string | null, handlers: InputHandlers): Promise<OpenInput> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    throw new RecordError('unsupported')
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(id ? { deviceId: { ideal: id } } : {}),
        channelCount: { ideal: 2 },
        // Made for calls: they duck, gate and pump an instrument.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
  } catch (cause) {
    throw new RecordError(await refusal(cause), { cause })
  }

  let context: AudioContext | undefined
  let onEnded: (() => void) | null = handlers.onEnded
  const close = () => {
    onEnded = null
    for (const track of stream.getTracks()) track.stop()
    if (context && context.state !== 'closed') void context.close().catch(() => undefined)
  }

  try {
    const [track] = stream.getAudioTracks()
    const settings = track.getSettings()
    const channels = settings.channelCount === 1 ? 1 : 2
    context = new AudioContext({ sampleRate: SAMPLE_RATE })
    await context.audioWorklet.addModule(processorUrl)
    const capture = new AudioWorkletNode(context, 'md7-capture', {
      channelCount: channels,
      channelCountMode: 'explicit',
      processorOptions: { channels },
    })
    let flushed: (() => void) | null = null
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Setting it also starts the port.
    capture.port.onmessage = ({ data }: MessageEvent<FromProcessor>) => {
      if (data.type === 'chunk') handlers.onChunk(data.channels)
      else flushed?.()
    }
    capture.addEventListener('processorerror', () => onEnded?.())
    track.addEventListener('ended', () => onEnded?.())
    context.createMediaStreamSource(stream).connect(capture)
    // Its output is silent. Connected so that every browser keeps it running.
    capture.connect(context.destination)
    await context.resume()
    // It may have been pulled out while the graph was being made, before anyone was listening.
    if (track.readyState === 'ended') throw new RecordError('disconnected')

    return {
      id: settings.deviceId ?? '',
      channels,
      sampleRate: context.sampleRate,
      flush: () =>
        new Promise((resolve) => {
          const timer = setTimeout(resolve, FLUSH_MS)
          flushed = () => {
            clearTimeout(timer)
            resolve()
          }
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A port has none.
          capture.port.postMessage('flush')
        }),
      close,
    }
  } catch (cause) {
    close()
    throw cause instanceof RecordError ? cause : new RecordError('failed', { cause })
  }
}

export const browserInputs: AudioInputs = {
  permission,
  open,
  async list() {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices
      .filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId !== 'communications')
      .map(({ deviceId, label }) => ({ id: deviceId, label }))
  },
  watch(listener) {
    const { mediaDevices } = navigator
    mediaDevices?.addEventListener('devicechange', listener)
    return () => mediaDevices?.removeEventListener('devicechange', listener)
  },
}
