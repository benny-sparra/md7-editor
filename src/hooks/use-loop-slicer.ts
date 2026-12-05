/**
 * Slicing a Library loop into a kit (docs/plan/loop-slicing.md): its hits, the slice points the
 * user adjusts, and making the pieces into Library samples on consecutive kit keys.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { planKitPlacement, type PlaceIssueCode } from '@/lib/card/model'
import { sliceFolder, sliceName } from '@/lib/device/card-file-name'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { applyEdit, decodePcm16, snapToZeroCrossing } from '@/lib/wav/edit'
import { findOnsets, type Onset } from '@/lib/wav/onsets'
import { readWavInfo } from '@/lib/wav/read'
import {
  addPoint,
  detectedPoints,
  minSliceFrames,
  movePoint,
  pieceRanges,
  pointLimits,
  removePoint,
  splitPoint,
  type SliceIssueCode,
} from '@/lib/wav/slice'
import type { EditOp, FrameRange } from '@/lib/wav/types'
import { encodeMd7Wav } from '@/lib/wav/write'
import type { LibrarySample } from '@/lib/workspace/types'
import { usePlaceOnKit, type PlaceResult } from './use-place-on-kit'
import type { SetController } from './use-set'
import type { SlotsActions } from './use-slots'

/** Sensitivity the slicer opens at, 0–100. */
const DEFAULT_SENSITIVITY = 50

const cropOf = (range: FrameRange): EditOp => ({ kind: 'crop', range })

interface Loop {
  bytes: Uint8Array
  channels: Float32Array[]
  onsets: Onset[]
}

export interface LoopSlicerState {
  status: 'loading' | 'ready' | 'failed'
  sampleRate: number
  frames: number
  /** The loop's audio, planar. Empty until loaded. */
  channels: readonly Float32Array[]
  sensitivity: number
  /** Points move to the nearest zero crossing. */
  snap: boolean
  /** The first frame of each piece, sorted. */
  points: readonly number[]
  pieces: readonly FrameRange[]
  /** How many hits counted at this sensitivity, before the cut to one per key. */
  found: number
  /** The points were changed by hand since they were detected. */
  edited: boolean
  /** The shortest piece, in frames. */
  minGap: number
  /** Where the pieces would go, or why they can't. */
  placement: { slots: number[]; keys: number[] } | PlaceIssueCode
  making: boolean
  error: DeviceErrorCode | null
}

export interface LoopSlicerActions {
  /** Re-detects the points at a new sensitivity, replacing any changes made by hand. */
  setSensitivity: (sensitivity: number) => void
  setSnap: (snap: boolean) => void
  /**
   * Moves point `index` towards `frame`, snapped when snap is on. When the point was at `from` and
   * snapping would put it back there, it moves to `frame` itself, so a key press always moves it.
   */
  move: (index: number, frame: number, from?: number) => void
  add: (frame: number) => SliceIssueCode | null
  /** Joins piece `index` to the one before. */
  remove: (index: number) => SliceIssueCode | null
  /** Splits piece `index` at its strongest hit, or in its middle. Returns the new point's index. */
  split: (index: number) => number | SliceIssueCode
  /** Piece `index` as WAV bytes, for audition. */
  pieceWav: (index: number) => Uint8Array | null
  /** Makes the pieces Library samples and places them on the kit from C4. */
  make: () => Promise<PlaceResult | PlaceIssueCode | null>
}

export function useLoopSlicer(
  sample: LibrarySample,
  set: SetController,
  slotActions: SlotsActions,
  options: { snap?: boolean } = {},
): { state: LoopSlicerState; actions: LoopSlicerActions } {
  const { library } = useDevice()
  const place = usePlaceOnKit(set, slotActions)
  const { info } = sample.md7
  const sampleRate = info.sampleRate
  const minGap = minSliceFrames(sampleRate)
  const [status, setStatus] = useState<LoopSlicerState['status']>('loading')
  const [loop, setLoop] = useState<Loop | null>(null)
  const [sensitivity, setSensitivityState] = useState(DEFAULT_SENSITIVITY)
  const [snap, setSnapState] = useState(options.snap ?? true)
  // Read when a loop loads, so toggling snap doesn't reload it.
  const snapOnLoad = useRef(snap)
  snapOnLoad.current = snap
  const [points, setPoints] = useState<number[]>([0])
  const [found, setFound] = useState(0)
  const [detected, setDetected] = useState<readonly number[]>([0])
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const frames = loop?.channels[0]?.length ?? 0

  /** Snaps each point and drops any that land within the shortest slice of the one before. */
  const snapAll = useCallback(
    (channels: readonly Float32Array[], raw: readonly number[], on: boolean) => {
      if (!on) return [...raw]
      const result: number[] = []
      for (const point of raw) {
        const snapped = snapToZeroCrossing(channels, point)
        if (result.length === 0 || snapped - result[result.length - 1] >= minGap) {
          result.push(snapped)
        }
      }
      return result
    },
    [minGap],
  )

  const detect = useCallback(
    (current: Loop, level: number, on: boolean) => {
      const result = detectedPoints(current.onsets, level)
      const next = snapAll(current.channels, result.points, on)
      setPoints(next)
      setDetected(next)
      setFound(result.found)
    },
    [snapAll],
  )

  useEffect(() => {
    let live = true
    setStatus('loading')
    setLoop(null)
    setError(null)
    void (async () => {
      let bytes: Uint8Array
      try {
        bytes = await library.readMd7(sample.id)
      } catch (failure) {
        if (!live) return
        setError(toDeviceErrorCode(failure))
        setStatus('failed')
        return
      }
      const header = readWavInfo(bytes, bytes.length)
      const channels = header.status === 'ok' ? decodePcm16(bytes, header.info) : null
      if (!live) return
      if (!channels || channels[0].length === 0) {
        setError('wav.unreadable')
        setStatus('failed')
        return
      }
      const next = { bytes, channels, onsets: findOnsets(channels, sampleRate) }
      setLoop(next)
      detect(next, DEFAULT_SENSITIVITY, snapOnLoad.current)
      setSensitivityState(DEFAULT_SENSITIVITY)
      setStatus('ready')
    })()
    return () => {
      live = false
    }
  }, [detect, library, sample.id, sampleRate])

  const setSensitivity = useCallback(
    (level: number) => {
      setSensitivityState(level)
      if (loop) detect(loop, level, snap)
    },
    [detect, loop, snap],
  )

  const setSnap = useCallback((on: boolean) => setSnapState(on), [])

  const snapped = useCallback(
    (frame: number) => (snap && loop ? snapToZeroCrossing(loop.channels, frame) : frame),
    [loop, snap],
  )

  const move = useCallback(
    (index: number, frame: number, from?: number) => {
      setPoints((current) => {
        if (index < 0 || index >= current.length) return current
        const { start, end } = pointLimits(current, index, frames, minGap)
        const limit = (value: number) => Math.min(Math.max(Math.round(value), start), end)
        const raw = limit(frame)
        let value = limit(snapped(raw))
        if (value === from) value = raw
        return movePoint(current, index, value, frames, minGap)
      })
    },
    [frames, minGap, snapped],
  )

  const add = useCallback(
    (frame: number) => {
      const next = addPoint(points, snapped(frame), frames, minGap)
      if (typeof next === 'string') return next
      setPoints(next)
      return null
    },
    [frames, minGap, points, snapped],
  )

  const remove = useCallback(
    (index: number) => {
      const next = removePoint(points, index)
      if (typeof next === 'string') return next
      setPoints(next)
      return null
    },
    [points],
  )

  const split = useCallback(
    (index: number) => {
      const at = splitPoint(points, index, frames, loop?.onsets ?? [], minGap)
      if (typeof at === 'string') return at
      const next = addPoint(points, snapped(at), frames, minGap)
      if (typeof next === 'string') return next
      setPoints(next)
      return index + 1
    },
    [frames, loop, minGap, points, snapped],
  )

  const pieces = useMemo(() => pieceRanges(points, frames), [frames, points])

  const pieceWav = useCallback(
    (index: number) => {
      const range = pieces[index]
      if (!loop || !range) return null
      return encodeMd7Wav(applyEdit(loop.channels, cropOf(range)), sampleRate, { dither: false })
    },
    [loop, pieces, sampleRate],
  )

  const make = useCallback(async () => {
    if (!loop || making) return null
    setMaking(true)
    setError(null)
    try {
      const ids: string[] = []
      for (const [index, range] of pieces.entries()) {
        const crop = cropOf(range)
        // A crop keeps the loop's exact values, so no dither.
        const md7 = encodeMd7Wav(applyEdit(loop.channels, crop), sampleRate, { dither: false })
        const header = readWavInfo(md7, md7.length)
        if (header.status !== 'ok') throw new Error('The encoder wrote an unreadable WAV')
        const name = sliceName(sample.name, index)
        const piece = await library.add({
          name,
          fileName: `${name}.wav`,
          original: loop.bytes,
          originalInfo: info,
          md7,
          md7Info: header.info,
          // The loop's tags and its name, so a sliced loop stays together and filters back out.
          tags: [...sample.tags, sample.name],
          derivedFrom: { name: sample.name, edits: [crop] },
        })
        ids.push(piece.id)
      }
      return await place(ids, { folder: sliceFolder(sample.name, set.state.paths, ids.length) })
    } catch (failure) {
      setError(toDeviceErrorCode(failure))
      return null
    } finally {
      setMaking(false)
    }
  }, [
    info,
    library,
    loop,
    making,
    pieces,
    place,
    sample.name,
    sample.tags,
    sampleRate,
    set.state.paths,
  ])

  const placement = useMemo(
    () => planKitPlacement(set.state.info, points.length),
    [points.length, set.state.info],
  )

  const state = useMemo<LoopSlicerState>(
    () => ({
      status,
      sampleRate,
      frames,
      channels: loop?.channels ?? [],
      sensitivity,
      snap,
      points,
      pieces,
      found,
      edited: points !== detected,
      minGap,
      placement,
      making,
      error,
    }),
    [
      detected,
      error,
      found,
      frames,
      loop,
      making,
      minGap,
      pieces,
      placement,
      points,
      sampleRate,
      sensitivity,
      snap,
      status,
    ],
  )

  const actions = useMemo<LoopSlicerActions>(
    () => ({ setSensitivity, setSnap, move, add, remove, split, pieceWav, make }),
    [add, make, move, pieceWav, remove, setSensitivity, setSnap, split],
  )
  return { state, actions }
}
