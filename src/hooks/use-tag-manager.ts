/**
 * Renames, merges and deletes Library tags on every sample that carries them (docs/plan/tagging.md
 * §4), one `changeSample` at a time, with progress to show while it runs.
 */
import { useCallback, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { changeSample } from '@/lib/workspace/change-sample'
import { removeTag, renameTag } from '@/lib/workspace/tags'

/** `rename` onto a tag that already exists is a merge. */
export type TagChange =
  { kind: 'rename' | 'merge'; tag: string; to: string } | { kind: 'delete'; tag: string }

export interface TagManagerState {
  /** The change running, and how many of its samples are done. */
  running: (TagChange & { done: number; total: number }) | null
  /** The last change that finished, and how many samples it changed. */
  finished: (TagChange & { count: number }) | null
  error: DeviceErrorCode | null
}

export interface TagManagerActions {
  /** Applies `change` to every sample with the tag. Resolves whether every one was changed. */
  apply: (change: TagChange) => Promise<boolean>
  dismiss: () => void
}

/**
 * `onChanged` runs after each change, done (`complete`) or stopped by a failure, so lists and
 * filters can catch up.
 */
export function useTagManager(
  onChanged: (change: TagChange, complete: boolean) => Promise<void> | void,
): {
  state: TagManagerState
  actions: TagManagerActions
} {
  const { library } = useDevice()
  const [running, setRunning] = useState<TagManagerState['running']>(null)
  const [finished, setFinished] = useState<TagManagerState['finished']>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const busy = useRef(false)

  const apply = useCallback(
    async (change: TagChange) => {
      if (busy.current) return false
      busy.current = true
      setFinished(null)
      setError(null)
      let count = 0
      let complete = false
      try {
        const samples = await library.list({ tags: [change.tag] })
        setRunning({ ...change, done: 0, total: samples.length })
        for (const sample of samples) {
          await changeSample(library, sample.id, ({ tags }) => ({
            tags:
              change.kind === 'delete'
                ? removeTag(tags, change.tag)
                : renameTag(tags, change.tag, change.to),
          }))
          count++
          setRunning({ ...change, done: count, total: samples.length })
        }
        setFinished({ ...change, count })
        complete = true
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      } finally {
        busy.current = false
        setRunning(null)
        await onChanged(change, complete)
      }
      return complete
    },
    [library, onChanged],
  )

  const actions = useMemo<TagManagerActions>(
    () => ({
      apply,
      dismiss: () => {
        setFinished(null)
        setError(null)
      },
    }),
    [apply],
  )
  return { state: { running, finished, error }, actions }
}
