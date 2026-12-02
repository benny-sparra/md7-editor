/**
 * Converts any audio the browser can decode into a canonical MD-7 WAV (docs/v1-spec.md §5.2).
 *
 * Decoding and resampling use Web Audio, which jsdom lacks, so this file stays thin: the sample
 * maths is in `dsp.ts` and the encoder in `write.ts`.
 */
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

/**
 * The rate to convert to. `decodeAudioData` reports samples at its context's rate, so the source
 * rate is only known for WAV files, from their header; other formats go to 48 kHz.
 */
function targetRate(input: ArrayBuffer, keep44100: boolean): number {
  if (!keep44100) return MD7_SAMPLE_RATE
  const header = readWavInfo(new Uint8Array(input, 0, Math.min(input.byteLength, 65_536)))
  return header.status === 'ok' && header.info.sampleRate === CD_SAMPLE_RATE
    ? CD_SAMPLE_RATE
    : MD7_SAMPLE_RATE
}

/** Renders a buffer through an `OfflineAudioContext` at `sampleRate`, which resamples it. */
async function resample(buffer: AudioBuffer, sampleRate: number): Promise<AudioBuffer> {
  const frames = Math.ceil((buffer.length * sampleRate) / buffer.sampleRate)
  const context = new OfflineAudioContext(buffer.numberOfChannels, frames, sampleRate)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  return context.startRendering()
}

async function decode(input: ArrayBuffer, sampleRate: number): Promise<AudioBuffer | null> {
  const context = new OfflineAudioContext(1, 1, sampleRate)
  try {
    // `decodeAudioData` detaches the buffer it is given, so hand it a copy.
    const decoded = await context.decodeAudioData(input.slice(0))
    return decoded.sampleRate === sampleRate ? decoded : await resample(decoded, sampleRate)
  } catch {
    return null
  }
}

/** Decodes `input` and writes it as a canonical MD-7 WAV at 48 kHz (or 44.1 kHz if kept). */
export async function convertToMd7(
  input: ArrayBuffer,
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  if (typeof OfflineAudioContext === 'undefined') return { status: 'error', code: 'no-web-audio' }

  const sampleRate = targetRate(input, options.keep44100 ?? false)
  const buffer = await decode(input, sampleRate)
  if (buffer === null) return { status: 'error', code: 'decode-failed' }

  let channels: Float32Array[] = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
    buffer.getChannelData(index),
  )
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
