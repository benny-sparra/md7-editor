/**
 * One Library sample's tags, for the tag picker opened from a slot's or a kit key's menu
 * (docs/plan/tagging.md §4.1): the sample, every tag in the Library, and a way to put a tag on it or
 * take one off. A tag the Library already has keeps the Library's spelling.
 */
import { useCallback, useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { changeSample } from '@/lib/workspace/change-sample'
import { normaliseTags } from '@/lib/workspace/samples-shared'
import { countTags, knownTag, removeTag, type TagCount } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'

export type SampleTagsState =
  | { status: 'loading' }
  | { status: 'ready'; sample: LibrarySample; tags: TagCount[] }
  /** The sample has left the Library since the menu was opened. */
  | { status: 'missing' }
  | { status: 'error'; error: DeviceErrorCode }

export function useSampleTags(sampleId: string) {
  const { library } = useDevice()
  const [state, setState] = useState<SampleTagsState>({ status: 'loading' })

  const load = useCallback(async () => {
    try {
      const all = await library.list()
      const sample = all.find((each) => each.id === sampleId)
      setState(sample ? { status: 'ready', sample, tags: countTags(all) } : { status: 'missing' })
    } catch (failure) {
      setState({ status: 'error', error: toDeviceErrorCode(failure) })
    }
  }, [library, sampleId])

  useEffect(() => {
    void load()
  }, [load])

  /**
   * Puts each tag in `given` (comma-separated) on the sample or takes it off; resolves to 1 if that
   * changed it, else 0.
   */
  const tag = useCallback(
    async (given: string, on: boolean) => {
      if (state.status !== 'ready') return 0
      const names = normaliseTags([given]).map((typed) => knownTag(state.tags, typed) ?? typed)
      if (names.length === 0) return 0
      try {
        const updated = await changeSample(library, sampleId, (sample) => {
          const next = on
            ? normaliseTags([...sample.tags, ...names])
            : names.reduce((left, name) => removeTag(left, name), sample.tags)
          return next.length === sample.tags.length ? null : { tags: next }
        })
        if (!updated) return 0
      } catch (failure) {
        setState({ status: 'error', error: toDeviceErrorCode(failure) })
        return 0
      }
      await load()
      return 1
    },
    [library, load, sampleId, state],
  )

  return { state, tag }
}
