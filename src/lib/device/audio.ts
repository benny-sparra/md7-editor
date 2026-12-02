/**
 * Turning WAV bytes into Web Audio buffers and the MD-7's trim and tuning into playback settings
 * (docs/v1-spec.md §5.3).
 */
import { KIT_FIRST_NOTE } from '@/lib/card/types'
import { WAV_FORMAT, type WavInfo } from '@/lib/wav/types'
import type { AudioContextLike } from './types'

/**
 * Builds an `AudioBuffer` from a 16-bit PCM WAV directly, keeping its native rate, so trim frames
 * map to seconds exactly. Other formats go through `decodeAudioData`. Rejects if decoding fails.
 */
export async function wavToAudioBuffer(
  context: AudioContextLike,
  bytes: Uint8Array,
  info: WavInfo,
): Promise<AudioBuffer> {
  if (info.formatTag !== WAV_FORMAT.pcm || info.bitsPerSample !== 16 || info.channels < 1) {
    return context.decodeAudioData(bytes.slice().buffer)
  }
  const blockAlign = info.channels * 2
  const available = Math.max(0, Math.floor((bytes.length - info.dataOffset) / blockAlign))
  const frames = Math.min(info.frames, available)
  const buffer = context.createBuffer(info.channels, Math.max(frames, 1), info.sampleRate)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let channel = 0; channel < info.channels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let frame = 0; frame < frames; frame++) {
      data[frame] = view.getInt16(info.dataOffset + frame * blockAlign + channel * 2, true) / 32_768
    }
  }
  return buffer
}

/**
 * The firmware plays `base_note` as a transpose from native speed (60 = unchanged, 72 = an octave
 * up) plus `fine_cents` (ref 06 §6).
 */
export function playbackRate(baseNote: number, fineCents: number): number {
  return 2 ** ((baseNote - KIT_FIRST_NOTE) / 12 + fineCents / 1200)
}

/** Trim in frames (`end` exclusive, 0 = end of file) as Web Audio's start offset and duration. */
export function trimSeconds(
  start: number,
  end: number,
  frames: number,
  sampleRate: number,
): { offset: number; duration: number } {
  const last = end === 0 || end > frames ? frames : end
  const first = Math.min(Math.max(start, 0), last)
  return { offset: first / sampleRate, duration: (last - first) / sampleRate }
}
