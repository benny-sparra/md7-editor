/**
 * The rings on the Pads screen, for pads struck there or on the MD-7. Taken from each message, so
 * quick taps that come and go between renders still show.
 */
import { useCallback, useEffect, useRef } from 'react'

import type { MonitorActions } from '@/hooks/use-monitor'
import { useRipples } from '@/hooks/use-ripples'
import { keyForNote } from '@/lib/midi/md7-state'

export function usePadRipples(
  pads: readonly { record: unknown }[],
  /** The octave the MD-7 is in, as the monitor has it. */
  deviceOctave: number,
  subscribeMidi: MonitorActions['subscribe'],
) {
  const { ripples, strike: send } = useRipples()
  const latest = useRef({ pads, octave: deviceOctave })
  useEffect(() => {
    latest.current = { pads, octave: deviceOctave }
  }, [pads, deviceOctave])

  /** Sends a ring out from a pad. One with no sample to play stays still. */
  const strike = useCallback(
    (key: number, octave = 0) => {
      if (latest.current.pads[key]?.record) send(key, octave)
    },
    [send],
  )

  useEffect(
    () =>
      subscribeMidi((event) => {
        if (event.type !== 'note-on') return
        const held = keyForNote(event.note, latest.current.octave)
        if (!held) return
        latest.current.octave = held.octave
        strike(held.key, held.octave)
      }),
    [subscribeMidi, strike],
  )

  return { ripples, strike }
}
