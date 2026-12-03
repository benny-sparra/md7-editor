/** Plays the patch preview notes on the MD-7, one patch at a time (see `@/lib/patches/preview`). */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { findMd7Inputs } from '@/lib/midi/detect'
import { PATCH_PREVIEW_SUPPORTED, playPatchPreview } from '@/lib/patches/preview'

export interface PatchPreview {
  supported: boolean
  /** The patch whose preview is playing. */
  playing: number | null
  error: DeviceErrorCode | null
  play: (index: number) => Promise<void>
  stop: () => void
}

export function usePatchPreview(): PatchPreview {
  const device = useDevice()
  const [playing, setPlaying] = useState<number | null>(null)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const stopNotes = useRef<(() => void) | null>(null)

  const stop = useCallback(() => {
    stopNotes.current?.()
    stopNotes.current = null
    setPlaying(null)
  }, [])

  useEffect(() => stop, [stop])

  const play = useCallback(
    async (index: number) => {
      stop()
      setError(null)
      try {
        const midi = await device.requestMidi()
        // Outputs carry the same port names as inputs, so the input matcher finds them too.
        const output = findMd7Inputs(midi.outputs())[0]?.input
        if (!output) return
        setPlaying(index)
        stopNotes.current = playPatchPreview(
          (bytes) => midi.send(output.id, bytes),
          () => {
            stopNotes.current = null
            setPlaying(null)
          },
        )
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
      }
    },
    [device, stop],
  )

  return { supported: PATCH_PREVIEW_SUPPORTED, playing, error, play, stop }
}
