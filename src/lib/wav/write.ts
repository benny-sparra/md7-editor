/**
 * Writes the canonical MD-7 WAV: RIFF/WAVE with a 44-byte header, format tag 1, 16-bit signed
 * little-endian, mono or stereo. It is the form of the device's own test WAVs and mic takes
 * (ref 06 §4).
 */
import { floatToInt16, tpdfNoise } from '@/lib/wav/dsp'
import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import { WAV_FORMAT } from '@/lib/wav/types'

const HEADER_BYTES = 44
const FMT_PCM_BYTES = 16
const BYTES_PER_SAMPLE = 2

export interface EncodeOptions {
  /** Add TPDF dither before rounding to 16 bits. Default true. */
  dither?: boolean
  /** Source of uniform values in [0, 1) for the dither. Default `Math.random`. */
  random?: () => number
}

/**
 * Encodes planar float channels (full scale ±1) as a canonical MD-7 WAV. Samples are dithered and
 * clipped to the 16-bit range.
 *
 * @throws RangeError for anything but one or two channels of equal length, or a bad sample rate
 */
export function encodeMd7Wav(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: EncodeOptions = {},
): Uint8Array {
  const { dither = true, random = Math.random } = options
  const count = channels.length
  if (count !== 1 && count !== 2) throw new RangeError('The MD-7 plays one or two channels')
  const frames = channels[0].length
  if (channels.some((channel) => channel.length !== frames)) {
    throw new RangeError('Channels must have the same length')
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError('Sample rate must be a positive integer')
  }

  const blockAlign = count * BYTES_PER_SAMPLE
  const dataBytes = frames * blockAlign
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes)
  const view = new DataView(bytes.buffer)
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++) {
      bytes[offset + index] = text.charCodeAt(index)
    }
  }

  ascii(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, FMT_PCM_BYTES, true)
  view.setUint16(20, WAV_FORMAT.pcm, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true)
  ascii(36, 'data')
  view.setUint32(40, dataBytes, true)

  let offset = HEADER_BYTES
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < count; channel++) {
      const noise = dither ? tpdfNoise(random) : 0
      view.setInt16(offset, floatToInt16(channels[channel][frame], noise), true)
      offset += BYTES_PER_SAMPLE
    }
  }
  return bytes
}

/**
 * Whether a file is already in the canonical MD-7 form, so it can be copied to the card byte for
 * byte: a playable 16-bit PCM WAV whose `fmt ` and `data` chunks fill a 44-byte header, with
 * consistent sizes and nothing after the samples. Any sample rate qualifies; callers that want
 * 48 kHz check `readWavInfo(bytes).info.sampleRate` too.
 */
export function isCanonicalMd7Wav(bytes: Uint8Array): boolean {
  const result = readWavInfo(bytes, bytes.length)
  if (result.status !== 'ok' || !md7Playable(result.info).ok) return false
  const { info } = result
  if (info.dataOffset !== HEADER_BYTES || info.dataBytes !== bytes.length - HEADER_BYTES) {
    return false
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const blockAlign = info.channels * BYTES_PER_SAMPLE
  return (
    view.getUint32(4, true) === bytes.length - 8 &&
    String.fromCharCode(...bytes.subarray(12, 16)) === 'fmt ' &&
    view.getUint32(16, true) === FMT_PCM_BYTES &&
    view.getUint32(28, true) === info.sampleRate * blockAlign &&
    view.getUint16(32, true) === blockAlign &&
    info.dataBytes % blockAlign === 0
  )
}
