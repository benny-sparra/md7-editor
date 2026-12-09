/**
 * Plays a patch's preview notes, one patch at a time (see `@/lib/patches/preview`): on the MD-7
 * once its firmware plays notes sent over MIDI and one is connected, and otherwise in the
 * browser's synth.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { findMd7Inputs } from '@/lib/midi/detect'
import { PATCH_PREVIEW_SUPPORTED, midiNotes, playPatchPreview } from '@/lib/patches/preview'
import { toSynthErrorCode, type PatchSynthErrorCode } from '@/lib/patches/synth'

export interface PatchPreview {
  /** The MD-7 can be played over MIDI, so every patch has a Play, whatever the browser can play. */
  deviceSupported: boolean
  /** The patch whose preview is loading or playing. */
  playing: number | null
  /** The browser's synth is loading, before it can play. */
  loading: boolean
  error: DeviceErrorCode | PatchSynthErrorCode | null
  /**
   * Plays patch `index`. `wire` is the patch as an AMY string for the browser's synth, or null
   * when there is none, as for banks the browser can't play yet. Call from a user gesture.
   */
  play: (index: number, wire: string | null) => Promise<void>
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
    async (index: number, wire: string | null) => {
      stop()
      setError(null)
      const turn = stops.current
      const stopped = () => turn !== stops.current
      const ended = () => {
        stopNotes.current = null
        setPlaying(null)
      }
      setPlaying(index)

      if (deviceSupported) {
        try {
          const midi = await device.requestMidi()
          if (stopped()) return
          // Outputs carry the same port names as inputs, so the input matcher finds them too.
          const output = findMd7Inputs(midi.outputs())[0]?.input
          if (output) {
            const notes = midiNotes((bytes) => midi.send(output.id, bytes))
            stopNotes.current = playPatchPreview(notes, ended)
            return
          }
        } catch (failure) {
          if (stopped()) return
          // With no MIDI there may still be the browser to play it in.
          if (wire === null) {
            setError(toDeviceErrorCode(failure))
            ended()
            return
          }
        }
      }
      if (wire === null) return ended()

      const { synth } = device
      try {
        setLoading(true)
        await synth.load()
        if (stopped()) return
        setLoading(false)
        synth.playPatch(wire)
        const cancel = playPatchPreview(synth, ended)
        stopNotes.current = () => {
          cancel()
          synth.stop()
        }
      } catch (failure) {
        if (stopped()) return
        setLoading(false)
        setError(toSynthErrorCode(failure))
        ended()
      }
    },
    [device, deviceSupported, stop],
  )

  return { deviceSupported, playing, loading, error, play, stop }
}
