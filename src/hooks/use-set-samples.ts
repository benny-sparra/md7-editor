/**
 * The Library samples behind the active Set's card files (`SetRecord.files`), by id, for the Kit
 * screen's tag crates (docs/plan/tagging.md §8). Read again whenever the Set's files change, and on
 * `reload`, such as after tagging a key's sample.
 */
import { useCallback, useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import type { LibrarySample } from '@/lib/workspace/types'

import type { SetController } from './use-set'

export function useSetSamples(set: SetController): {
  samples: ReadonlyMap<string, LibrarySample>
  reload: () => void
} {
  const { library } = useDevice()
  const { files } = set.state
  const [samples, setSamples] = useState<ReadonlyMap<string, LibrarySample>>(new Map())
  const [asked, setAsked] = useState(0)

  useEffect(() => {
    let live = true
    const ids = new Set(Object.values(files))
    library
      .list()
      .then((all) => {
        if (!live) return
        setSamples(
          new Map(all.flatMap((sample) => (ids.has(sample.id) ? [[sample.id, sample]] : []))),
        )
      })
      // Without the Library the crates are only All, Favourites and Unused.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [library, files, asked])

  const reload = useCallback(() => setAsked((count) => count + 1), [])
  return { samples, reload }
}
