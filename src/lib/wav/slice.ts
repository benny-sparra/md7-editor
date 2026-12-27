/**
 * Slice points (docs/plan/loop-slicing.md §5): a sorted list of the first frame of each piece. A
 * piece runs to the next point, the last one to the end of the loop. Audio before the first point
 * is in no piece. Pure functions returning new lists or codes.
 */
import { KIT_KEYS } from '@/lib/card/types'
import { MIN_SLICE_SECONDS, pickOnsets, strongest, type Onset } from '@/lib/wav/onsets'
import type { FrameRange } from '@/lib/wav/types'

/** One piece per kit key at most (§5.3). */
export const MAX_PIECES = KIT_KEYS

/** Why a point can't be added or removed. */
export type SliceIssueCode =
  /** There are already as many pieces as kit keys. */
  | 'slice.too-many'
  /** The point would make a piece shorter than the shortest slice. */
  | 'slice.too-close'
  /** The only piece can't be removed. */
  | 'slice.last-piece'

/** The shortest piece, in frames, at `sampleRate`. */
export const minSliceFrames = (sampleRate: number) => Math.round(MIN_SLICE_SECONDS * sampleRate)

/** The frames each piece covers. */
export function pieceRanges(points: readonly number[], frames: number): FrameRange[] {
  return points.map((start, index) => ({ start, end: points[index + 1] ?? frames }))
}

/**
 * The points detection gives at `sensitivity`: the hits that count, cut to the `MAX_PIECES` most
 * salient (§5.3). `found` is how many hits counted before the cut. With no hits, the whole loop
 * is one piece.
 */
export function detectedPoints(
  onsets: readonly Onset[],
  sensitivity: number,
): { points: number[]; found: number } {
  const picked = pickOnsets(onsets, sensitivity)
  const points = strongest(picked, MAX_PIECES).map((onset) => onset.frame)
  return { points: points.length > 0 ? points : [0], found: picked.length }
}

/** How far a zero crossing may pull an equal point: past this the parts stop sounding equal. */
const EQUAL_SNAP_SECONDS = 0.01

/** The most equal parts `frames` can be cut into without one shorter than `minGap`; at least 1. */
export const maxEqualPieces = (frames: number, minGap: number) =>
  Math.min(Math.max(Math.floor(frames / minGap), 1), MAX_PIECES)

/**
 * The points that cut the loop into `count` equal parts from frame 0, held to 1–`maxEqualPieces`.
 * Each is rounded from its exact place, so rounding never adds up along the loop.
 */
export function equalPoints(count: number, frames: number, minGap: number): number[] {
  const pieces = Math.min(Math.max(Math.round(count), 1), maxEqualPieces(frames, minGap))
  return Array.from({ length: pieces }, (_, index) => Math.round((index * frames) / pieces))
}

/**
 * Equal points moved to the zero crossings `snap` finds. A point whose crossing is too far away
 * stays where it is, so there are always as many parts as asked for: too far is 10 ms, or less
 * when two neighbours moving towards each other would leave a piece shorter than `minGap`.
 */
export function snapEqualPoints(
  points: readonly number[],
  frames: number,
  sampleRate: number,
  snap: (frame: number) => number,
): number[] {
  const shortest = Math.min(...pieceRanges(points, frames).map(({ start, end }) => end - start))
  const spare = Math.floor((shortest - minSliceFrames(sampleRate)) / 2)
  const reach = Math.min(Math.round(EQUAL_SNAP_SECONDS * sampleRate), spare)
  return points.map((point) => {
    const snapped = snap(point)
    return Math.abs(snapped - point) <= reach ? snapped : point
  })
}

/** Adds a point at `frame`, or says why it can't be. */
export function addPoint(
  points: readonly number[],
  frame: number,
  frames: number,
  minGap: number,
): number[] | SliceIssueCode {
  if (points.length >= MAX_PIECES) return 'slice.too-many'
  const at = Math.round(frame)
  if (at < 0 || frames - at < minGap) return 'slice.too-close'
  if (points.some((point) => Math.abs(point - at) < minGap)) return 'slice.too-close'
  return [...points, at].sort((a, b) => a - b)
}

/** The frames point `index` may move between, keeping every piece at least `minGap` long. */
export function pointLimits(
  points: readonly number[],
  index: number,
  frames: number,
  minGap: number,
): FrameRange {
  const before = points[index - 1]
  const after = points[index + 1] ?? frames
  return { start: before === undefined ? 0 : before + minGap, end: Math.max(0, after - minGap) }
}

/** Moves point `index` to `frame`, held inside `pointLimits`. */
export function movePoint(
  points: readonly number[],
  index: number,
  frame: number,
  frames: number,
  minGap: number,
): number[] {
  const { start, end } = pointLimits(points, index, frames, minGap)
  const next = [...points]
  next[index] = Math.min(Math.max(Math.round(frame), start), Math.max(start, end))
  return next
}

/** Removes point `index`, joining its piece to the one before. */
export function removePoint(points: readonly number[], index: number): number[] | SliceIssueCode {
  if (points.length <= 1) return 'slice.last-piece'
  return points.filter((_, other) => other !== index)
}

/**
 * Where splitting piece `index` puts its new point: the most salient hit inside it that leaves
 * both halves long enough, else its middle. Says why when the piece can't be split.
 */
export function splitPoint(
  points: readonly number[],
  index: number,
  frames: number,
  onsets: readonly Onset[],
  minGap: number,
): number | SliceIssueCode {
  if (points.length >= MAX_PIECES) return 'slice.too-many'
  const start = points[index]
  const end = points[index + 1] ?? frames
  if (end - start < minGap * 2) return 'slice.too-close'
  const inside = onsets.filter(
    (onset) => onset.frame >= start + minGap && onset.frame <= end - minGap,
  )
  if (inside.length > 0) return strongest(inside, 1)[0].frame
  return Math.round((start + end) / 2)
}
