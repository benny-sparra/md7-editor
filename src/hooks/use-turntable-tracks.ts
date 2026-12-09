/**
 * Copies Library samples to the open card's root, where the Turntable finds them (ref 05 §7). The
 * copies are written straight to the card, not to the Set: no manifest names them, so applying a
 * Set never touches them.
 */
import { useCallback, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { writeTurntableTracks, type TrackSource } from '@/lib/device/turntable-tracks'
import type { CardController } from './use-card'

export interface TurntableTracksState {
  /** `closed` when no card is open. */
  card: 'closed' | 'read-only' | 'ready'
  busy: boolean
  /** What the last copy did; `left` tracks didn't fit in the root's 32 listed entries. */
  result: { written: number; left: number } | null
  error: DeviceErrorCode | null
}

export interface TurntableTracksActions {
  /** Copies `samples` to the card root; resolves to the ids now on the card. */
  send: (samples: readonly TrackSource[]) => Promise<string[]>
  openCard: () => void
  dismiss: () => void
}

export function useTurntableTracks(card: CardController): {
  state: TurntableTracksState
  actions: TurntableTracksActions
} {
  const { library } = useDevice()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TurntableTracksState['result']>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const { store } = card.state
  const { rescan, open } = card.actions

  const send = useCallback(
    async (samples: readonly TrackSource[]) => {
      if (!store?.writable || samples.length === 0) return []
      setBusy(true)
      setResult(null)
      setError(null)
      const written: string[] = []
      try {
        const plan = await writeTurntableTracks(
          store,
          samples,
          (id) => library.readMd7(id),
          (track) => written.push(track.id),
        )
        setResult({ written: written.length, left: plan.left.length })
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      } finally {
        setBusy(false)
        // The card listing changed, even after a failure part-way through.
        if (written.length > 0) await rescan()
      }
      return written
    },
    [library, rescan, store],
  )

  const openCard = useCallback(() => void open(), [open])
  const dismiss = useCallback(() => {
    setResult(null)
    setError(null)
  }, [])

  return {
    state: {
      card:
        card.state.status !== 'ready' || !store ? 'closed' : store.writable ? 'ready' : 'read-only',
      busy,
      result,
      error,
    },
    actions: { send, openCard, dismiss },
  }
}
