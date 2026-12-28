/**
 * Converts any audio the browser can decode into a canonical MD-7 WAV (docs/v1-spec.md §5.2).
 *
 * Decoding and resampling use Web Audio, which jsdom lacks, so this file stays thin: the sample
 * maths is in `dsp.ts` and the encoder in `write.ts`. Chromium can't decode AIFF, so `aiff.ts`
 * does, and Web Audio only resamples it.
 */
import { decodeAiff, isAiff } from '@/lib/wav/aiff'
import { dbToLinear, mixToMono, normalisePeak, trimSilence } from '@/lib/wav/dsp'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'
import { encodeMd7Wav, type EncodeOptions } from '@/lib/wav/write'

/** Native rate of the MD-7's engine and mic (ref 06 §4). */
const MD7_SAMPLE_RATE = 48_000
const CD_SAMPLE_RATE = 44_100

export interface ConvertOptions extends EncodeOptions {
  /** Keep a 44 100 Hz WAV at 44 100 Hz instead of resampling it to 48 000 Hz. */
  keep44100?: boolean
  /** Mix to one channel. Sources with more than two channels are always mixed to mono. */
  mono?: boolean
  /** Scale so the loudest sample reaches `normalisePeakDb` (default 0 dBFS). */
  normalise?: boolean
  normalisePeakDb?: number
  /** Remove leading and trailing silence below `silenceThresholdDb` (default -60 dBFS). */
  trimSilence?: boolean
  silenceThresholdDb?: number
}

type ConvertErrorCode =
  /** The browser has no Web Audio. */
  | 'no-web-audio'
  /** The browser couldn't decode the file. */
  | 'decode-failed'
  /** Nothing is left to write: the file has no samples, or only silence was trimmed away. */
  | 'empty'

export type ConvertResult =
  { status: 'ok'; bytes: Uint8Array; info: WavInfo } | { status: 'error'; code: ConvertErrorCode }

/** The rate to write audio at `sourceRate`: 48 kHz, unless a 44.1 kHz source is kept. */
const targetRate = (sourceRate: number | null, keep44100: boolean) =>
  keep44100 && sourceRate === CD_SAMPLE_RATE ? CD_SAMPLE_RATE : MD7_SAMPLE_RATE

/**
 * A WAV file's rate, from its header. `decodeAudioData` reports samples at its context's rate, so
 * for other formats the browser decodes, the source rate isn't known.
 */
function wavRate(input: ArrayBuffer): number | null {
  const header = readWavInfo(new Uint8Array(input, 0, Math.min(input.byteLength, 65_536)))
  return header.status === 'ok' ? header.info.sampleRate : null
}

/** Renders `channels` through an `OfflineAudioContext` at `sampleRate`, which resamples them. */
async function resample(
  channels: Float32Array[],
  sourceRate: number,
  sampleRate: number,
): Promise<Float32Array[]> {
  const frames = Math.ceil((channels[0].length * sampleRate) / sourceRate)
  const context = new OfflineAudioContext(channels.length, frames, sampleRate)
  const buffer = context.createBuffer(channels.length, channels[0].length, sourceRate)
  channels.forEach((channel, index) => buffer.getChannelData(index).set(channel))
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  const rendered = await context.startRendering()
  return channels.map((_, index) => rendered.getChannelData(index))
}

/** Audio ready to write: one array per channel at `sampleRate`. */
interface Decoded {
  channels: Float32Array[]
  sampleRate: number
}

async function decodeWithWebAudio(input: ArrayBuffer, keep44100: boolean): Promise<Decoded | null> {
  const sampleRate = targetRate(wavRate(input), keep44100)
  const context = new OfflineAudioContext(1, 1, sampleRate)
  try {
    // `decodeAudioData` detaches the buffer it is given, so hand it a copy.
    const decoded = await context.decodeAudioData(input.slice(0))
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) =>
      decoded.getChannelData(index),
    )
    if (decoded.sampleRate === sampleRate) return { channels, sampleRate }
    return { channels: await resample(channels, decoded.sampleRate, sampleRate), sampleRate }
  } catch {
    return null
  }
}

async function decodeAiffFile(input: Uint8Array, keep44100: boolean): Promise<Decoded | null> {
  const aiff = decodeAiff(input)
  if (aiff.status !== 'ok') return null
  const sampleRate = targetRate(aiff.sampleRate, keep44100)
  if (aiff.sampleRate === sampleRate || aiff.channels[0].length === 0) {
    return { channels: aiff.channels, sampleRate }
  }
  try {
    return { channels: await resample(aiff.channels, aiff.sampleRate, sampleRate), sampleRate }
  } catch {
    // Web Audio refuses rates outside 3–768 kHz.
    return null
  }
}

/** Decodes `input` and writes it as a canonical MD-7 WAV at 48 kHz (or 44.1 kHz if kept). */
export async function convertToMd7(
  input: ArrayBuffer,
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  if (typeof OfflineAudioContext === 'undefined') return { status: 'error', code: 'no-web-audio' }

  const keep44100 = options.keep44100 ?? false
  const source = new Uint8Array(input)
  const decoded = isAiff(source)
    ? await decodeAiffFile(source, keep44100)
    : await decodeWithWebAudio(input, keep44100)
  if (decoded === null) return { status: 'error', code: 'decode-failed' }

  const { sampleRate } = decoded
  let channels = decoded.channels
  if (options.mono || channels.length > 2) channels = [mixToMono(channels)]
  if (options.trimSilence) {
    channels = trimSilence(channels, dbToLinear(options.silenceThresholdDb ?? -60))
  }
  if (options.normalise)
    channels = normalisePeak(channels, dbToLinear(options.normalisePeakDb ?? 0))
  if (channels[0].length === 0) return { status: 'error', code: 'empty' }

  const bytes = encodeMd7Wav(channels, sampleRate, options)
  const header = readWavInfo(bytes)
  if (header.status !== 'ok') throw new Error('The encoder wrote an unreadable WAV')
  return { status: 'ok', bytes, info: header.info }
}
