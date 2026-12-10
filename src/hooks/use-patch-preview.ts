/**
 * Plays a patch's preview phrase, one patch at a time (see `@/lib/patches/preview`): on the MD-7
 * once its firmware plays notes sent over MIDI and one is connected, and otherwise in the
 * browser's synth.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { PATCH_PREVIEW_SUPPORTED, playPatchPreview } from '@/lib/patches/preview'
import { toSynthErrorCode, type PatchSynthErrorCode } from '@/lib/patches/synth'
import { openPatchNotes } from './patch-notes'

export interface PatchPreview {
  /** The patch whose preview is loading or playing: a factory number, or one of the user's ids. */
  playing: number | string | null
  /** The browser's synth is loading, before it can play. */
  loading: boolean
  error: PatchSynthErrorCode | null
  /**
   * Plays `patch`. `wire` is the patch as an AMY string, for the browser's synth. Call from
   * a user gesture.
   */
  play: (patch: number | string, wire: string) => Promise<void>
  stop: () => void
}

export function usePatchPreview({ deviceSupported = PATCH_PREVIEW_SUPPORTED } = {}): PatchPreview {
  const device = useDevice()
  const [playing, setPlaying] = useState<number | string | null>(null)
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
    async (patch: number | string, wire: string) => {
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
        const notes = await openPatchNotes(device, wire, {
          deviceSupported,
          onLoading: () => setLoading(true),
          cancelled: stopped,
        })
        if (!notes) return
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
