/**
 * Backing up the whole workspace to one file and restoring it (docs/plan/workspace-backup.md). The
 * header keeps this for as long as the app is open, so closing the settings doesn't stop it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { SetController } from '@/hooks/use-set'
import { writeActiveId } from '@/hooks/use-sets'
import { persistStorage } from '@/lib/device/browser-status'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { OpenBackup } from '@/lib/workspace/backup'

/** Says, across the reload that ends a restore, that there was one. */
const RESTORED_KEY = 'md7-editor.restored'

/** Whether the page has just reloaded after a restore. */
function wasRestored(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(RESTORED_KEY) === 'true'
  } catch {
    return false
  }
}

function markRestored(on: boolean) {
  try {
    if (on) globalThis.sessionStorage?.setItem(RESTORED_KEY, 'true')
    else globalThis.sessionStorage?.removeItem(RESTORED_KEY)
  } catch {
    // Without storage the page only reloads without saying why.
  }
}

interface BackupState {
  /** False on the emulator, whose workspace isn't kept. */
  available: boolean
  /** What is running. */
  busy: 'create' | 'open' | 'restore' | null
  /** How far along it is, from 0 to 1. */
  progress: number
  /** The backup just downloaded. */
  created: { name: string; leftOut: readonly string[] } | null
  /** A backup chosen to restore, waiting for a yes. */
  opened: Pick<OpenBackup, 'createdAt' | 'samples' | 'sets' | 'patches'> | null
  /** The page has just reloaded after a restore. */
  restored: boolean
  error: { action: 'create' | 'open' | 'restore'; code: DeviceErrorCode } | null
}

interface BackupActions {
  /** Downloads a backup of everything. */
  create: () => Promise<void>
  /** Reads and checks a backup, and changes nothing. */
  open: (file: Blob) => Promise<void>
  /** Adds what the opened backup holds, then reloads the page. */
  restore: () => Promise<void>
  /** Forgets the opened backup. */
  cancel: () => void
  /** Clears the last result or error. */
  dismiss: () => void
}

export interface BackupController {
  state: BackupState
  actions: BackupActions
}

/** `reload` is for tests. */
export function useBackup(
  set: SetController,
  reload: () => void = () => globalThis.location.reload(),
): BackupController {
  const device = useDevice()
  const { backup } = device
  const [busy, setBusy] = useState<BackupState['busy']>(null)
  const [progress, setProgress] = useState(0)
  const [created, setCreated] = useState<BackupState['created']>(null)
  const [opened, setOpened] = useState<OpenBackup | null>(null)
  const [restored, setRestored] = useState(wasRestored)
  const [error, setError] = useState<BackupState['error']>(null)
  // The latest of each, so the actions stay the same between renders.
  const latest = useRef({ set, reload })
  latest.current = { set, reload }

  useEffect(() => markRestored(false), [])

  const dismiss = useCallback(() => {
    setCreated(null)
    setRestored(false)
    setError(null)
  }, [])

  /** Runs one action at a time, reporting its failure. */
  const run = useCallback(
    async (action: NonNullable<BackupState['busy']>, work: () => Promise<void>) => {
      dismiss()
      setProgress(0)
      setBusy(action)
      try {
        await work()
      } catch (failure) {
        setError({ action, code: toDeviceErrorCode(failure) })
      }
      setBusy(null)
    },
    [dismiss],
  )

  const create = useCallback(
    () =>
      run('create', async () => {
        if (!backup) return
        const { state, actions } = latest.current.set
        // Edits not saved yet belong in it.
        await actions.flush()
        const { file, name, leftOut } = await (await backup()).create(state.id, setProgress)
        device.download(file, name, file.type)
        setCreated({ name, leftOut })
      }),
    [backup, device, run],
  )

  const open = useCallback(
    (file: Blob) =>
      run('open', async () => {
        if (backup) setOpened(await (await backup()).open(file))
      }),
    [backup, run],
  )

  const restore = useCallback(
    () =>
      run('restore', async () => {
        if (!opened) return
        await latest.current.set.actions.flush()
        const active = await opened.restore(setProgress)
        await persistStorage()
        await latest.current.set.actions.flush()
        if (active !== null) writeActiveId(active)
        markRestored(true)
        latest.current.reload()
      }),
    [opened, run],
  )

  const cancel = useCallback(() => {
    setOpened(null)
    setError(null)
  }, [])

  const actions = useMemo(
    () => ({ create, open, restore, cancel, dismiss }),
    [create, open, restore, cancel, dismiss],
  )
  return {
    state: { available: backup !== null, busy, progress, created, opened, restored, error },
    actions,
  }
}
