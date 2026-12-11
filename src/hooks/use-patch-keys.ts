/**
 * Holds notes on a patch for as long as the on-screen keyboard's keys are held, playing them as
 * Play does (see `./patch-notes`) or wherever the caller sends them. Every note is released when
 * the window loses focus or the keyboard goes.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { PATCH_PREVIEW_SUPPORTED, type NoteSender } from '@/lib/patches/preview'
import { toSynthErrorCode, type PatchSynthErrorCode } from '@/lib/patches/synth'
import { openPatchNotes } from './patch-notes'

/** How long a note lasts when the key was let go before the synth could start it. */
export const SHORT_NOTE_MS = 400

export interface PatchKeys {
  /** The MIDI notes whose keys are down. */
  held: readonly number[]
  /** The browser's synth is loading, before it can play. */
  loading: boolean
  error: PatchSynthErrorCode | null
  /**
   * Starts MIDI note `note` on `to`: a patch's AMY string, or what opens another place to play
   * it, null if that isn't there. It sounds until `release`. Call from a user gesture.
   */
  press: (note: number, to: string | (() => Promise<NoteSender | null>)) => Promise<void>
  release: (note: number) => void
  releaseAll: () => void
}

interface Press {
  /** Stops the note, once it is sounding. */
  off?: () => void
}

export function usePatchKeys({ deviceSupported = PATCH_PREVIEW_SUPPORTED } = {}): PatchKeys {
  const device = useDevice()
  const [held, setHeld] = useState<readonly number[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<PatchSynthErrorCode | null>(null)
  const presses = useRef(new Map<number, Press>())
  const mounted = useRef(true)

  const release = useCallback((note: number) => {
    const press = presses.current.get(note)
    if (!press) return
    presses.current.delete(note)
    press.off?.()
    setHeld([...presses.current.keys()])
  }, [])

  const releaseAll = useCallback(() => [...presses.current.keys()].forEach(release), [release])

  const press = useCallback(
    async (note: number, to: string | (() => Promise<NoteSender | null>)) => {
      if (presses.current.has(note)) return
      const own: Press = {}
      presses.current.set(note, own)
      setHeld([...presses.current.keys()])
      setError(null)
      try {
        const notes =
          typeof to === 'string'
            ? await openPatchNotes(device, to, {
                deviceSupported,
                onLoading: () => setLoading(true),
                cancelled: () => !mounted.current,
              })
            : await to()
        if (!mounted.current) return
        if (!notes) return release(note)
        setLoading(false)
        notes.noteOn(note)
        if (presses.current.get(note) === own) {
          own.off = () => notes.noteOff(note)
        } else {
          // Let go while the synth was loading: a short note, so the first tap is still heard.
          setTimeout(() => {
            if (!presses.current.has(note)) notes.noteOff(note)
          }, SHORT_NOTE_MS)
        }
      } catch (failure) {
        setLoading(false)
        setError(toSynthErrorCode(failure))
        release(note)
      }
    },
    [device, deviceSupported, release],
  )

  useEffect(() => {
    mounted.current = true
    window.addEventListener('blur', releaseAll)
    return () => {
      mounted.current = false
      window.removeEventListener('blur', releaseAll)
      releaseAll()
    }
  }, [releaseAll])

  return { held, loading, error, press, release, releaseAll }
}
