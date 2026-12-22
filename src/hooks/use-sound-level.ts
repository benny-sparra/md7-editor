/**
 * Puts how loud the browser is playing on an element as CSS variables, for what's inside to light
 * up with: `--heard` is the level now (0 to 1), and `--heard-later` and `--heard-last` are the same
 * a moment behind, so light can spread. Set straight on the element, so nothing re-renders. They
 * aren't set with reduced motion, so give each a fallback of 0.
 */
import { useEffect, type RefObject } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { HEARD_INPUT, followPeak, heardPeak, onSound, peakOf } from '@/lib/device/heard'
import { SCOPE_GAIN } from '@/lib/patches/waveform'

/** Each variable, and how far behind the sound it runs. */
const VARIABLES = [
  ['--heard', 0],
  ['--heard-later', 75],
  ['--heard-last', 150],
] as const
const LONGEST_DELAY_MS = 150
/** How long silence lasts before it stops looking, so a slow attack or a gap is still seen. */
const STOP_MS = 4000
/** The longest step between frames, so a tab coming back into view doesn't jump. */
const MAX_STEP_MS = 100

export function useSoundLevel(element: RefObject<HTMLElement | null>) {
  const { synth } = useDevice()

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const samples = new Float32Array(HEARD_INPUT)
    let trail: { at: number; level: number }[] = []
    let frame = 0
    let before = 0
    let heard = 0
    let level = 0

    const draw = (now: number) => {
      const elapsed = Math.min(Math.max(0, now - before), MAX_STEP_MS)
      before = now
      let peak = heardPeak(samples)
      if (synth.readOutput(samples)) {
        peak = Math.max(peak, Math.tanh(peakOf(samples) * SCOPE_GAIN))
      }
      level = followPeak(level, peak, elapsed)
      if (level > 0) heard = now
      trail.push({ at: now, level })
      while (trail.length > 1 && trail[1].at <= now - LONGEST_DELAY_MS) trail.shift()
      for (const [name, delay] of VARIABLES) {
        const then = trail.findLast(({ at }) => at <= now - delay)
        element.current?.style.setProperty(name, (then?.level ?? 0).toFixed(3))
      }
      frame = now - heard < STOP_MS ? requestAnimationFrame(draw) : 0
    }
    const start = () => {
      if (reduced?.matches) return
      heard = performance.now()
      if (frame) return
      before = heard
      frame = requestAnimationFrame(draw)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
      level = 0
      trail = []
      for (const [name] of VARIABLES) element.current?.style.removeProperty(name)
    }
    const onPreference = () => {
      if (reduced?.matches) stop()
    }
    const stopSounds = onSound(start)
    const stopNotes = synth.onNote(start)
    reduced?.addEventListener('change', onPreference)
    return () => {
      stopSounds()
      stopNotes()
      reduced?.removeEventListener('change', onPreference)
      cancelAnimationFrame(frame)
    }
  }, [element, synth])
}
