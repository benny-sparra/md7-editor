/**
 * A line over a waveform at the frame now playing. It follows the audio clock each animation
 * frame by moving its own style, so the waveform doesn't re-render while it plays.
 */
import { useEffect, useRef } from 'react'

interface PlayheadProps {
  /** True while this waveform's audio plays. */
  active: boolean
  /** The frame now playing, or null; from `useAudition().actions.position`. */
  position: () => number | null
  /** Frames in the waveform the line sits over. */
  frames: number
}

export function Playhead({ active, position, frames }: PlayheadProps) {
  const line = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!active) return
    let frame = 0
    const step = () => {
      const at = position()
      const element = line.current
      if (element) {
        element.hidden = at === null
        if (at !== null) element.style.left = `${(at / Math.max(frames, 1)) * 100}%`
      }
      frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [active, position, frames])

  if (!active) return null
  return (
    <div
      ref={line}
      aria-hidden
      data-playhead
      hidden
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
    />
  )
}
