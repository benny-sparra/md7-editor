/** Reads a slot's audio from the Library sample the Set binds it to, as a waveform overview. */
import { useEffect, useMemo, useState } from 'react'

import { ownValue } from '@/lib/own-value'
import type { SlotRecord } from '@/lib/card/types'
import { computePeaks, type Peaks } from '@/lib/wav/peaks'
import type { WavInfo } from '@/lib/wav/types'
import type { AudioSource, SetController } from './use-set'

/**
 * `peaks` is null until the audio is read. `failed` means there is nothing to draw: the Set has
 * no sample for the file, it can't be read or isn't a readable WAV (`wav` null).
 *
 * Keeps the file's audio, so `buckets` can change as the user zooms. For a list, use `useTilePeaks`.
 */
export function usePeaks(
  set: SetController,
  record: SlotRecord,
  wav: WavInfo | null | undefined,
  buckets: number,
) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [failed, setFailed] = useState(false)
  const { source, files } = set.state
  const path = record.file
  // Read again only when the sample behind the path changes.
  const sampleId = ownValue(files, path.toLowerCase())

  useEffect(() => {
    let live = true
    setBytes(null)
    setFailed(false)
    if (sampleId === undefined) return
    void (async () => {
      try {
        const data = await source.read(path)
        if (live) setBytes(data)
      } catch {
        if (live) setFailed(true)
      }
    })()
    return () => {
      live = false
    }
  }, [source, path, sampleId])

  const peaks = useMemo(
    () => (bytes && wav ? computePeaks(bytes, wav, buckets) : null),
    [bytes, wav, buckets],
  )
  return { peaks, failed: failed || sampleId === undefined || wav === null }
}

/** Tiles' outlines by sample and width. A Library sample's audio never changes. */
const outlines = new WeakMap<AudioSource, Map<string, Peaks>>()

/** The last tile to read its audio: each waits for the one before. */
let queue: Promise<void> = Promise.resolve()

/**
 * `usePeaks` for one of many tiles, where a full Set's audio would run to hundreds of megabytes. It
 * keeps only the outline, and the tiles read their files one at a time.
 */
export function useTilePeaks(
  set: SetController,
  record: SlotRecord,
  wav: WavInfo | null | undefined,
  buckets: number,
) {
  const { source, files } = set.state
  const path = record.file
  const sampleId = ownValue(files, path.toLowerCase())
  const key = sampleId !== undefined && wav ? `${buckets} ${sampleId}` : null
  const [read, setRead] = useState<{ key: string; peaks: Peaks | null } | null>(null)
  const known = key === null ? undefined : outlines.get(source)?.get(key)

  useEffect(() => {
    if (key === null || !wav || outlines.get(source)?.has(key)) return
    let live = true
    queue = queue.then(async () => {
      // Gone, by a search or a change of screen, before its turn came.
      if (!live) return
      let peaks: Peaks | null = null
      try {
        peaks = computePeaks(await source.read(path), wav, buckets)
        const drawn = outlines.get(source) ?? new Map<string, Peaks>()
        outlines.set(source, drawn.set(key, peaks))
      } catch {
        // Nothing to draw.
      }
      if (live) setRead({ key, peaks })
    })
    return () => {
      live = false
    }
  }, [source, path, wav, buckets, key])

  const mine = read?.key === key ? read : null
  return {
    peaks: known ?? mine?.peaks ?? null,
    failed: (mine !== null && !mine.peaks) || sampleId === undefined || wav === null,
  }
}
