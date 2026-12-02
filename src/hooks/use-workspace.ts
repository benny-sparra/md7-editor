/**
 * The local workspace: storage use, persistence, and the manifests seen on a card. The snapshot
 * list follows the device's snapshot store, so it updates when a save keeps a manifest.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { CardSnapshot, StorageUsage } from '@/lib/workspace/types'

export interface WorkspaceState {
  /** `null` until first read. */
  usage: StorageUsage | null
  /** Snapshots of `cardLabel`, newest first. */
  snapshots: CardSnapshot[]
  error: DeviceErrorCode | null
}

export interface WorkspaceActions {
  refresh: () => Promise<void>
  /** Asks the browser not to evict the workspace. Resolves whether it agreed. */
  requestPersistence: () => Promise<boolean>
}

/** `cardLabel` picks whose snapshots to list; leave it out when no card is open. */
export function useWorkspace(cardLabel?: string | null): {
  state: WorkspaceState
  actions: WorkspaceActions
} {
  const { library, snapshots: snapshotStore } = useDevice()
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [snapshots, setSnapshots] = useState<CardSnapshot[]>([])
  const [error, setError] = useState<DeviceErrorCode | null>(null)

  const refresh = useCallback(async () => {
    setError(null)
    try {
      const [nextUsage, nextSnapshots] = await Promise.all([
        library.usage(),
        cardLabel ? snapshotStore.list(cardLabel) : Promise.resolve([]),
      ])
      setUsage(nextUsage)
      setSnapshots(nextSnapshots)
    } catch (failure) {
      setError(toDeviceErrorCode(failure))
    }
  }, [library, snapshotStore, cardLabel])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // A snapshot added anywhere, such as by `useCard.save()`, refreshes the list.
  useEffect(() => snapshotStore.subscribe(() => void refresh()), [snapshotStore, refresh])

  const requestPersistence = useCallback(async () => {
    const granted = await library.requestPersistence()
    await refresh()
    return granted
  }, [library, refresh])

  const actions = useMemo(() => ({ refresh, requestPersistence }), [refresh, requestPersistence])
  return { state: { usage, snapshots, error }, actions }
}
