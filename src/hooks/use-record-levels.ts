/**
 * How loud each of a record's samples is through its length, read from the Library's MD-7 copies.
 * A sample's id is its content's hash, so what's read is kept for the session. Every record's
 * samples are read one at a time, so a page of Sets doesn't hold many files in memory at once.
 */
import { useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { RECORD_POINTS, recordLevels } from '@/lib/sets/record-art'
import { computePeaks } from '@/lib/wav/peaks'
import type { SampleLibrary } from '@/lib/workspace/types'

interface Shelf {
  levels: Map<string, readonly number[]>
  /** The reads so far, which the next one waits for. */
  reads: Promise<void>
}

const shelves = new WeakMap<SampleLibrary, Shelf>()

function shelfFor(library: SampleLibrary) {
  let shelf = shelves.get(library)
  if (!shelf) shelves.set(library, (shelf = { levels: new Map(), reads: Promise.resolve() }))
  return shelf
}

/** Reads the samples not read yet, after any reads already waiting, while `wanted` says so. */
function readLevels(library: SampleLibrary, ids: readonly string[], wanted: () => boolean) {
  const shelf = shelfFor(library)
  for (const id of ids) {
    shelf.reads = shelf.reads.then(async () => {
      if (!wanted() || shelf.levels.has(id)) return
      try {
        const sample = await library.get(id)
        if (!sample) return
        const bytes = await library.readMd7(id)
        shelf.levels.set(id, recordLevels(computePeaks(bytes, sample.md7.info, RECORD_POINTS)))
      } catch {
        // An even groove says there's nothing to draw.
      }
    })
  }
  return shelf.reads
}

/** The levels read so far, by sample id. A sample that can't be read is left out. */
export function useRecordLevels(
  sampleIds: readonly (string | null)[],
): ReadonlyMap<string, readonly number[]> {
  const { library } = useDevice()
  const { levels } = shelfFor(library)
  const [, setRead] = useState(0)
  const wanted = [...new Set(sampleIds)].filter((id) => id !== null).join(' ')

  useEffect(() => {
    let live = true
    const ids = wanted.split(' ').filter((id) => id && !levels.has(id))
    if (ids.length === 0) return
    void readLevels(library, ids, () => live).then(() => {
      if (live) setRead((count) => count + 1)
    })
    return () => {
      live = false
    }
  }, [library, levels, wanted])

  return levels
}
