import { useCallback, useEffect, useSyncExternalStore } from 'react'

import type { SetActions } from '@/hooks/use-set'
import { offline, type OfflineState } from '@/lib/offline/app-worker'

/** How offline use stands, and `load`, which saves the Set and moves this tab to the new version. */
export function useOffline(
  flush: SetActions['flush'],
): OfflineState & { load: () => Promise<void> } {
  const state = useSyncExternalStore(offline.subscribe, offline.getState, offline.getState)

  // The new version may be about to upgrade the database, after which this tab can't save.
  const takenOver = state.update === 'taken-over'
  useEffect(() => {
    if (takenOver) void flush()
  }, [takenOver, flush])

  const load = useCallback(async () => {
    // What couldn't be saved is reported where the Set's errors are, and the page stays.
    if (await flush()) await offline.load()
  }, [flush])

  return { ...state, load }
}
