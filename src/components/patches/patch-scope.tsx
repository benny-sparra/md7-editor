/**
 * A patch's wave, as the scope on the MD-7's screen draws it. While the browser's synth plays, it
 * moves with the sound; when that has died away it eases back to the wave worked out from the
 * patch's settings. With reduced motion it stays still. Decoration: the caller hides it from
 * assistive technology.
 */
import { useEffect, useRef } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { SCOPE_INPUT, scopeTrace } from '@/lib/patches/waveform'

const POINTS = 300
/**
 * AMY leaves room for many notes at once, so one alone is drawn larger, and `tanh` rounds off what
 * would then go past the edges.
 */
const GAIN = 10
/** Quieter than this is silence. */
const SILENCE = 0.002
/** How long silence lasts before the still wave comes back, and before the scope stops looking. */
const REST_MS = 250
const STOP_MS = 4000
/** How quickly the line joins the sound, and goes back to the still wave (time constants). */
const EASE_IN_MS = 40
const EASE_OUT_MS = 200

function pathOf(heights: readonly number[]) {
  return heights.map((y, i) => `${i ? 'L' : 'M'}${i} ${(50 - y * 46).toFixed(1)}`).join('')
}

const resample = (samples: readonly number[]) =>
  Array.from(
    { length: POINTS },
    (_, i) => samples[Math.round((i * (samples.length - 1)) / (POINTS - 1))],
  )

export function PatchScope({ samples }: { samples: readonly number[] }) {
  const { synth } = useDevice()
  const line = useRef<SVGPathElement>(null)
  const still = useRef<readonly number[]>([])

  useEffect(() => {
    still.current = resample(samples)
    line.current?.setAttribute('d', pathOf(still.current))
  }, [samples])

  useEffect(() => {
    const output = new Float32Array(SCOPE_INPUT)
    let frame = 0
    let heard = 0
    let before = 0
    /** 0 is the still wave, 1 what's heard. */
    let live = 0
    const draw = (now: number) => {
      const reading = synth.readOutput(output)
      if (reading && output.some((sample) => Math.abs(sample) > SILENCE)) heard = now
      const quiet = now - heard
      const resting = quiet > REST_MS
      const step = 1 - Math.exp(-Math.max(0, now - before) / (resting ? EASE_OUT_MS : EASE_IN_MS))
      before = now
      live += ((resting ? 0 : 1) - live) * step
      if (resting && live < 0.005) live = 0
      const trace = scopeTrace(output, POINTS)
      line.current?.setAttribute(
        'd',
        pathOf(
          still.current.map((y, i) => {
            const sound = Math.tanh(trace[i] * GAIN)
            return y + (sound - y) * live
          }),
        ),
      )
      // A slow attack starts silent, so it keeps looking for a while.
      frame = reading && (live > 0 || quiet < STOP_MS) ? requestAnimationFrame(draw) : 0
    }
    const stopListening = synth.onNote(() => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      heard = Math.max(heard, performance.now() - REST_MS)
      if (frame !== 0) return
      before = performance.now()
      frame = requestAnimationFrame(draw)
    })
    return () => {
      stopListening()
      cancelAnimationFrame(frame)
    }
  }, [synth])

  return (
    <svg
      viewBox={`0 0 ${POINTS - 1} 100`}
      preserveAspectRatio="none"
      className="absolute inset-0 m-auto h-3/5 w-[min(90%,26rem)] overflow-visible stroke-heading"
      fill="none"
    >
      <path ref={line} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
