/**
 * Waveform overviews: the lowest and highest sample in each of a number of equal frame ranges,
 * across all channels, for waveform views and trim editing.
 */
import { WAV_FORMAT, type WavInfo } from '@/lib/wav/types'

export interface Peaks {
  /** Per bucket, full scale at ±1. Buckets with no samples hold 0. */
  min: Float32Array
  max: Float32Array
}

type SampleReader = (view: DataView, offset: number) => number

function sampleReader(info: WavInfo): SampleReader | null {
  if (info.formatTag === WAV_FORMAT.float && info.bitsPerSample === 32) {
    return (view, offset) => view.getFloat32(offset, true)
  }
  if (info.formatTag !== WAV_FORMAT.pcm) return null
  switch (info.bitsPerSample) {
    case 8:
      return (view, offset) => (view.getUint8(offset) - 128) / 128
    case 16:
      return (view, offset) => view.getInt16(offset, true) / 32_768
    case 24:
      return (view, offset) =>
        ((view.getInt8(offset + 2) << 16) |
          (view.getUint8(offset + 1) << 8) |
          view.getUint8(offset)) /
        8_388_608
    case 32:
      return (view, offset) => view.getInt32(offset, true) / 2_147_483_648
    default:
      return null
  }
}

/**
 * Computes `buckets` min/max pairs over the file's frames. `bytes` may be cut short: frames past
 * its end are left out, so their buckets hold 0. Formats the app can't read give all zeros.
 */
export function computePeaks(bytes: Uint8Array, info: WavInfo, buckets: number): Peaks {
  const count = Math.max(0, Math.floor(buckets))
  const peaks: Peaks = { min: new Float32Array(count), max: new Float32Array(count) }
  const read = sampleReader(info)
  const bytesPerSample = info.bitsPerSample / 8
  const blockAlign = info.channels * bytesPerSample
  if (read === null || count === 0 || blockAlign === 0 || info.frames === 0) return peaks

  const available = Math.floor((bytes.length - info.dataOffset) / blockAlign)
  const frames = Math.max(0, Math.min(info.frames, available))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  for (let bucket = 0; bucket < count; bucket++) {
    const start = Math.floor((bucket * info.frames) / count)
    const end = Math.min(frames, Math.floor(((bucket + 1) * info.frames) / count))
    if (start >= end) continue
    let min = Infinity
    let max = -Infinity
    for (let frame = start; frame < end; frame++) {
      const base = info.dataOffset + frame * blockAlign
      for (let channel = 0; channel < info.channels; channel++) {
        const value = read(view, base + channel * bytesPerSample)
        if (value < min) min = value
        if (value > max) max = value
      }
    }
    peaks.min[bucket] = min
    peaks.max[bucket] = max
  }
  return peaks
}

/** Like `computePeaks`, for planar float channels already decoded, such as an edit's result. */
export function channelPeaks(channels: readonly Float32Array[], buckets: number): Peaks {
  const count = Math.max(0, Math.floor(buckets))
  const peaks: Peaks = { min: new Float32Array(count), max: new Float32Array(count) }
  const frames = channels[0]?.length ?? 0
  if (count === 0 || frames === 0) return peaks
  for (let bucket = 0; bucket < count; bucket++) {
    const start = Math.floor((bucket * frames) / count)
    const end = Math.floor(((bucket + 1) * frames) / count)
    if (start >= end) continue
    let min = Infinity
    let max = -Infinity
    for (const channel of channels) {
      for (let frame = start; frame < end; frame++) {
        const value = channel[frame]
        if (value < min) min = value
        if (value > max) max = value
      }
    }
    peaks.min[bucket] = min
    peaks.max[bucket] = max
  }
  return peaks
}

/**
 * An SVG path for `peaks` in a `0 0 <buckets> 100` view box: one vertical stroke per bucket from
 * its highest to its lowest sample, at least half a unit long so silence still draws a line.
 */
export function peaksPath(peaks: Peaks): string {
  const parts: string[] = []
  for (let index = 0; index < peaks.min.length; index++) {
    const top = 50 - peaks.max[index] * 50
    const bottom = 50 - peaks.min[index] * 50
    parts.push(`M${index + 0.5} ${top.toFixed(2)}V${Math.max(bottom, top + 0.5).toFixed(2)}`)
  }
  return parts.join('')
}
