/**
 * One Library sample's tags, for the tag picker opened from a slot's or a kit key's menu
 * (docs/plan/tagging.md §4.1): the sample, every tag in the Library, and a way to put a tag on it or
 * take one off. A tag the Library already has keeps the Library's spelling.
 */
import { useCallback, useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { normaliseTags } from '@/lib/workspace/samples-shared'
import { countTags, hasTag, knownTag, removeTag, type TagCount } from '@/lib/workspace/tags'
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

  /** Puts `tag` on the sample or takes it off; resolves to 1 if that changed it, else 0. */
  const tag = useCallback(
    async (given: string, on: boolean) => {
      if (state.status !== 'ready') return 0
      const [typed] = normaliseTags([given])
      if (typed === undefined) return 0
      const name = knownTag(state.tags, typed) ?? typed
      try {
        const sample = await library.get(sampleId)
        if (!sample || hasTag(sample.tags, name) === on) return 0
        await library.update(sampleId, {
          tags: on ? [...sample.tags, name] : removeTag(sample.tags, name),
        })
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
