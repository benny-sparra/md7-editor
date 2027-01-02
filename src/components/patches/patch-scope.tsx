/**
 * A patch's wave, as the scope on the MD-7's screen draws it. At rest it's the wave worked out from
 * the patch's settings, drifting slowly past; while the browser's synth plays, it moves with the
 * sound, then eases back. With reduced motion it stays still. Decoration: the caller hides it from
 * assistive technology.
 */
import { useCallback, useEffect, useRef } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { SCOPE_GAIN, SCOPE_INPUT, WAVE_WINDOW, scopeTrace } from '@/lib/patches/waveform'
import { WaveGlow } from './wave-glow'

/** How far the resting wave drifts, in samples a second: a turn of the note every six or so. */
const DRIFT = 20
/** Quieter than this is silence. */
const SILENCE = 0.002
/** How long silence lasts before the patch's wave comes back, and before the scope stops looking. */
const REST_MS = 250
const STOP_MS = 4000
/** How quickly the line joins the sound, and goes back to the patch's wave (time constants). */
const EASE_IN_MS = 40
const EASE_OUT_MS = 200
/** The longest step between frames, so a tab coming back into view doesn't jump. */
const MAX_STEP_MS = 100

/**
 * The stretch of the loop in view, `offset` samples along. The points move with the wave rather
 * than sampling it afresh, so sharp corners don't shimmer.
 */
function wavePath(wave: readonly number[], offset: number, live = 0, sound?: readonly number[]) {
  const first = Math.floor(offset)
  const shift = offset - first
  let path = ''
  for (let i = 0; i < WAVE_WINDOW; i++) {
    const rest = wave[(first + i) % wave.length]
    const y = sound ? rest + (Math.tanh(sound[i] * SCOPE_GAIN) - rest) * live : rest
    path += `${i ? 'L' : 'M'}${(i - shift).toFixed(2)} ${(50 - y * 46).toFixed(1)}`
  }
  return path
}

export function PatchScope({ wave }: { wave: readonly number[] }) {
  const { synth } = useDevice()
  const line = useRef<SVGPathElement>(null)
  const glow = useRef<SVGGElement>(null)
  const shown = useRef(wave)
  const offset = useRef(0)

  /** Draws the line, and the halo along it. */
  const trace = useCallback((d: string) => {
    line.current?.setAttribute('d', d)
    for (const path of glow.current?.children ?? []) path.setAttribute('d', d)
  }, [])

  useEffect(() => {
    shown.current = wave
    trace(wavePath(wave, offset.current))
  }, [wave, trace])

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const output = new Float32Array(SCOPE_INPUT)
    let frame = 0
    let before = 0
    /** Whether a note may still be sounding, and when it was last heard. */
    let listening = false
    let heard = 0
    /** 0 is the patch's wave, 1 what's heard. */
    let live = 0

    const draw = (now: number) => {
      const elapsed = Math.min(Math.max(0, now - before), MAX_STEP_MS)
      before = now
      offset.current = (offset.current + (elapsed / 1000) * DRIFT) % shown.current.length
      if (listening) {
        const reading = synth.readOutput(output)
        if (reading && output.some((sample) => Math.abs(sample) > SILENCE)) heard = now
        const quiet = now - heard
        const resting = quiet > REST_MS
        const step = 1 - Math.exp(-elapsed / (resting ? EASE_OUT_MS : EASE_IN_MS))
        live += ((resting ? 0 : 1) - live) * step
        if (resting && live < 0.005) live = 0
        // A slow attack starts silent, so it keeps looking for a while.
        listening = reading && (live > 0 || quiet < STOP_MS)
        if (!listening) live = 0
      }
      trace(
        wavePath(
          shown.current,
          offset.current,
          live,
          live > 0 ? scopeTrace(output, WAVE_WINDOW) : undefined,
        ),
      )
      frame = requestAnimationFrame(draw)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      if (reduced?.matches) {
        listening = false
        live = 0
        trace(wavePath(shown.current, offset.current))
        return
      }
      before = performance.now()
      frame = requestAnimationFrame(draw)
    }
    start()
    reduced?.addEventListener('change', start)
    const stopListening = synth.onNote(() => {
      if (reduced?.matches) return
      heard = Math.max(heard, performance.now() - REST_MS)
      listening = true
    })
    return () => {
      stopListening()
      reduced?.removeEventListener('change', start)
      cancelAnimationFrame(frame)
    }
  }, [synth, trace])

  return (
    <svg
      viewBox={`0 0 ${WAVE_WINDOW - 1} 100`}
      preserveAspectRatio="none"
      className="absolute inset-0 m-auto h-3/5 w-[min(90%,26rem)] overflow-visible stroke-glow [view-transition-name:patch-wave]"
      fill="none"
    >
      <path ref={line} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <WaveGlow ref={glow} />
    </svg>
  )
}
