/** Reads a slot's file from the card and reduces it to a waveform overview. */
import { useEffect, useMemo, useState } from 'react'

import type { SlotRecord } from '@/lib/card/types'
import { computePeaks } from '@/lib/wav/peaks'
import type { WavInfo } from '@/lib/wav/types'
import type { CardController } from './use-card'

/**
 * `peaks` is null until the file is read. `failed` means there is nothing to draw: the file is
 * missing, can't be read or isn't a readable WAV (`wav` null).
 */
export function usePeaks(
  card: CardController,
  record: SlotRecord,
  wav: WavInfo | null | undefined,
  buckets: number,
) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [failed, setFailed] = useState(false)
  const { store, entries } = card.state
  const path = entries.find((entry) => entry.path.toLowerCase() === record.file.toLowerCase())?.path

  useEffect(() => {
    let live = true
    setBytes(null)
    setFailed(false)
    if (!store || !path) return
    void (async () => {
      try {
        const data = await store.read(path)
        if (live) setBytes(data)
      } catch {
        if (live) setFailed(true)
      }
    })()
    return () => {
      live = false
    }
  }, [store, path])

  const peaks = useMemo(
    () => (bytes && wav ? computePeaks(bytes, wav, buckets) : null),
    [bytes, wav, buckets],
  )
  return { peaks, failed: failed || !path || wav === null }
}
