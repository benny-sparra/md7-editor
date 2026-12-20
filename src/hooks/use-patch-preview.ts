/**
 * Plays a patch's preview phrase, one patch at a time (see `@/lib/patches/preview`): in the
 * browser's synth, or wherever the caller sends it, such as a connected MD-7.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { PATCH_PREVIEW_SUPPORTED, playPatchPreview, type NoteSender } from '@/lib/patches/preview'
import { toSynthErrorCode, type PatchSynthErrorCode } from '@/lib/patches/synth'
import { openPatchNotes } from './patch-notes'

type PlayOn = string | (() => Promise<NoteSender | null>)

export interface PatchPreview {
  /** The factory patch whose preview is loading or playing. */
  playing: number | null
  /** The browser's synth is loading, before it can play. */
  loading: boolean
  error: PatchSynthErrorCode | null
  /**
   * Plays `patch` on `to`: its AMY string, for the browser's synth, or what opens another place
   * to play it, null if that isn't there. Call from a user gesture.
   */
  play: (patch: number, to: PlayOn) => Promise<void>
  stop: () => void
}

export function usePatchPreview({ deviceSupported = PATCH_PREVIEW_SUPPORTED } = {}): PatchPreview {
  const device = useDevice()
  const [playing, setPlaying] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<PatchPreview['error']>(null)
  const stopNotes = useRef<(() => void) | null>(null)
  // Counts every stop, so a play that was still waiting for MIDI or the synth gives up.
  const stops = useRef(0)

  const stop = useCallback(() => {
    stops.current++
    stopNotes.current?.()
    stopNotes.current = null
    setPlaying(null)
    setLoading(false)
  }, [])

  useEffect(() => stop, [stop])

  const play = useCallback(
    async (patch: number, to: PlayOn) => {
      stop()
      setError(null)
      const turn = stops.current
      const stopped = () => turn !== stops.current
      const ended = () => {
        stopNotes.current = null
        setPlaying(null)
      }
      setPlaying(patch)
      try {
        const notes =
          typeof to === 'string'
            ? await openPatchNotes(device, to, {
                deviceSupported,
                onLoading: () => setLoading(true),
                cancelled: stopped,
              })
            : await to()
        if (stopped()) return
        // The MD-7 has gone.
        if (!notes) return ended()
        setLoading(false)
        stopNotes.current = playPatchPreview(notes, ended)
      } catch (failure) {
        if (stopped()) return
        setLoading(false)
        setError(toSynthErrorCode(failure))
        ended()
      }
    },
    [device, deviceSupported, stop],
  )

  return { playing, loading, error, play, stop }
}
