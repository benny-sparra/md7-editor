/** Reads a slot's audio from the Library sample the Set binds it to, as a waveform overview. */
import { useEffect, useMemo, useState } from 'react'

import { ownValue } from '@/lib/own-value'
import type { SlotRecord } from '@/lib/card/types'
import { computePeaks } from '@/lib/wav/peaks'
import type { WavInfo } from '@/lib/wav/types'
import type { SetController } from './use-set'

/**
 * `peaks` is null until the audio is read. `failed` means there is nothing to draw: the Set has
 * no sample for the file, it can't be read or isn't a readable WAV (`wav` null).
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
