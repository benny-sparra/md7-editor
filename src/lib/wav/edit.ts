/**
 * Destructive sample edits (docs/plan/sample-editing.md §3–4): pure functions over planar float
 * channels, so an edit is plain data (`EditOp`) and a draft is its source plus a list of them.
 *
 * Every function returns new arrays and never changes the ones it is given, so a render can share
 * untouched channels with its source.
 */
import { dbToLinear, mixToMono, peak } from '@/lib/wav/dsp'
import { WAV_FORMAT, type EditOp, type FrameRange, type WavInfo } from '@/lib/wav/types'

/** Why an edit can't be applied. */
export type EditIssueCode =
  /** The range has no frames. */
  | 'edit.range-empty'
  /** The range isn't whole frames inside the audio. */
  | 'edit.range-outside'
  /** A gain or level that isn't a finite number, or a normalise target above 0 dBFS. */
  | 'edit.value-invalid'
  /** The edit would leave no audio. */
  | 'edit.empty'

/** Frames either side of a position that `snapToZeroCrossing` searches. */
const SNAP_WINDOW = 4_096

const INT16_FULL_SCALE = 32_767

const frameCount = (channels: readonly Float32Array[]) => channels[0]?.length ?? 0

/**
 * Decodes a 16-bit PCM WAV, the only form the MD-7 plays, to planar floats. Samples are scaled by
 * 1/32 767, the inverse of `encodeMd7Wav`, so audio an edit leaves alone encodes back to the same
 * values. Other formats give null.
 */
export function decodePcm16(bytes: Uint8Array, info: WavInfo): Float32Array[] | null {
  if (info.formatTag !== WAV_FORMAT.pcm || info.bitsPerSample !== 16 || info.channels < 1) {
    return null
  }
  const available = Math.floor((bytes.length - info.dataOffset) / (info.channels * 2))
  const frames = Math.max(0, Math.min(info.frames, available))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const channels = Array.from({ length: info.channels }, () => new Float32Array(frames))
  let offset = info.dataOffset
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      channel[frame] = view.getInt16(offset, true) / INT16_FULL_SCALE
      offset += 2
    }
  }
  return channels
}

const rangeOf = (op: EditOp): FrameRange | undefined => ('range' in op ? op.range : undefined)

/** Whether `op` can be applied to audio `frames` long, as a code, or null when it can. */
export function checkEdit(frames: number, op: EditOp): EditIssueCode | null {
  const range = rangeOf(op)
  if (range) {
    const { start, end } = range
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > frames) {
      return 'edit.range-outside'
    }
    if (start >= end) return 'edit.range-empty'
  }
  if (op.kind === 'gain' && !Number.isFinite(op.db)) return 'edit.value-invalid'
  if (op.kind === 'normalise' && !(Number.isFinite(op.peakDb) && op.peakDb <= 0)) {
    return 'edit.value-invalid'
  }
  if (frames === 0 || editedLength(frames, op) === 0) return 'edit.empty'
  return null
}

/** The length of audio `frames` long after `op`. */
export function editedLength(frames: number, op: EditOp): number {
  if (op.kind === 'crop') return op.range.end - op.range.start
  if (op.kind === 'delete') return frames - (op.range.end - op.range.start)
  return frames
}

/** Copies `channel` and applies `gain(frame)` to the frames in `range`. */
function scale(channel: Float32Array, range: FrameRange, gain: (frame: number) => number) {
  const result = channel.slice()
  for (let frame = range.start; frame < range.end; frame++) result[frame] *= gain(frame)
  return result
}

/** The gain of a fade at position `t` in [0, 1] from silent to full level. */
const fadeCurve = (curve: 'linear' | 'equal-power', t: number) =>
  curve === 'linear' ? t : Math.sin((t * Math.PI) / 2)

/**
 * Applies one edit. Check it with `checkEdit` first: a range outside the audio throws.
 *
 * @throws RangeError when `checkEdit` would report a problem
 */
export function applyEdit(channels: readonly Float32Array[], op: EditOp): Float32Array[] {
  const frames = frameCount(channels)
  const issue = checkEdit(frames, op)
  if (issue) throw new RangeError(issue)
  const whole = { start: 0, end: frames }
  const range = rangeOf(op) ?? whole

  switch (op.kind) {
    case 'crop':
      return channels.map((channel) => channel.slice(range.start, range.end))
    case 'delete':
      return channels.map((channel) => {
        const result = new Float32Array(frames - (range.end - range.start))
        result.set(channel.subarray(0, range.start))
        result.set(channel.subarray(range.end), range.start)
        return result
      })
    case 'silence':
      return channels.map((channel) => scale(channel, range, () => 0))
    case 'gain': {
      const gain = dbToLinear(op.db)
      return channels.map((channel) => scale(channel, range, () => gain))
    }
    case 'normalise': {
      const loudest = peak(channels.map((channel) => channel.subarray(range.start, range.end)))
      if (loudest === 0) return [...channels]
      const gain = dbToLinear(op.peakDb) / loudest
      return channels.map((channel) => scale(channel, range, () => gain))
    }
    case 'fade': {
      // The fade reaches silence on its outer frame: the first of a fade in, the last of a fade out.
      const span = Math.max(range.end - range.start - 1, 1)
      const position = (frame: number) =>
        op.direction === 'in' ? (frame - range.start) / span : (range.end - 1 - frame) / span
      return channels.map((channel) =>
        scale(channel, range, (frame) => fadeCurve(op.curve, position(frame))),
      )
    }
    case 'reverse':
      return channels.map((channel) => {
        const result = channel.slice()
        result.subarray(range.start, range.end).reverse()
        return result
      })
    case 'dc':
      return channels.map((channel) => {
        let sum = 0
        for (const value of channel) sum += value
        const mean = sum / channel.length
        return channel.map((value) => value - mean)
      })
    case 'mono':
      return channels.length === 1 ? [...channels] : [mixToMono(channels)]
  }
}

/** Applies `ops` in order to `source`. */
export function renderEdits(
  source: readonly Float32Array[],
  ops: readonly EditOp[],
): Float32Array[] {
  return ops.reduce<Float32Array[]>((channels, op) => applyEdit(channels, op), [...source])
}

/**
 * Whether saving needs dither: only edits that change levels leave values between 16-bit steps.
 * Cutting, moving and silencing keep the source's exact values, so those are written as they are.
 */
export const needsDither = (ops: readonly EditOp[]) =>
  ops.some((op) => ['gain', 'normalise', 'fade', 'dc', 'mono'].includes(op.kind))

/** Whether the audio goes past full scale, so saving it would clip. */
export const clips = (channels: readonly Float32Array[]) => peak(channels) > 1

/**
 * A slot's trim after `op` (§4.3). `trim.end` 0 means the end of the file, before and after.
 * Returns null when no trimmed audio is left, and the trim should reset to the whole file.
 */
export function mapTrim(op: EditOp, frames: number, trim: FrameRange): FrameRange | null {
  const length = editedLength(frames, op)
  let start = trim.start
  let end = trim.end === 0 ? frames : trim.end

  if (op.kind === 'reverse' && !op.range) {
    ;[start, end] = [frames - end, frames - start]
  } else if (op.kind === 'delete') {
    const { start: from, end: to } = op.range
    const move = (frame: number) =>
      frame <= from ? frame : frame >= to ? frame - (to - from) : from
    start = move(start)
    end = move(end)
  } else if (op.kind === 'crop') {
    const { start: from, end: to } = op.range
    const move = (frame: number) => Math.min(Math.max(frame, from), to) - from
    start = move(start)
    end = move(end)
  }

  if (start >= end) return null
  return { start, end: end === length ? 0 : end }
}

/**
 * Carries a trim through every edit in turn, from audio `frames` long. `reset` is true when an
 * edit left no trimmed audio and the trim went back to the whole file.
 */
export function mapTrimThrough(
  frames: number,
  ops: readonly EditOp[],
  trim: FrameRange,
): { trim: FrameRange; reset: boolean } {
  let current = trim
  let length = frames
  let reset = false
  for (const op of ops) {
    const next = mapTrim(op, length, current)
    if (next === null) reset = true
    current = next ?? { start: 0, end: 0 }
    length = editedLength(length, op)
  }
  return { trim: current, reset }
}

/**
 * The frame boundary nearest `frame` where the mono mix crosses zero: where the frame before and the
 * frame at the boundary have opposite signs, or the frame at the boundary is exactly zero. The ends of the
 * audio count as crossings. Returns `frame` when there is none within a few thousand frames.
 */
export function snapToZeroCrossing(channels: readonly Float32Array[], frame: number): number {
  const frames = frameCount(channels)
  const at = Math.min(Math.max(Math.round(frame), 0), frames)
  if (at === 0 || at === frames) return at
  const from = Math.max(at - SNAP_WINDOW, 1)
  const to = Math.min(at + SNAP_WINDOW, frames - 1)
  const mono = mixToMono(channels.map((channel) => channel.subarray(from - 1, to + 1)))
  const value = (boundary: number) => mono[boundary - from + 1]
  const crosses = (boundary: number) =>
    value(boundary) === 0 || value(boundary - 1) * value(boundary) < 0

  for (let distance = 0; distance <= SNAP_WINDOW; distance++) {
    if (at - distance >= from && crosses(at - distance)) return at - distance
    if (at + distance <= to && crosses(at + distance)) return at + distance
  }
  return at
}
