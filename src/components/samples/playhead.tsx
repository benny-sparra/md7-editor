/**
 * A line over a waveform at the frame now playing. It follows the audio clock each animation
 * frame by moving its own style, so the waveform doesn't re-render while it plays.
 */
import { useEffect, useRef, type RefObject } from 'react'

interface PlayheadProps {
  /** True while this waveform's audio plays. */
  active: boolean
  /** The frame now playing, or null; from `useAudition().actions.position`. */
  position: () => number | null
  /** Frames in the waveform the line sits over. */
  frames: number
  /** A layer over the waveform to show only as far as it has played, from the frame `start`. */
  played?: RefObject<HTMLElement | null>
  start?: number
}

export function Playhead({ active, position, frames, played, start = 0 }: PlayheadProps) {
  const line = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!active) return
    const layer = played?.current
    let frame = 0
    const percentOf = (at: number) => (at / Math.max(frames, 1)) * 100
    // Open above, below and before the start, so a halo isn't cut off there.
    const left = start > 0 ? `${percentOf(start)}%` : '-2rem'
    const step = () => {
      const at = position()
      const element = line.current
      if (element) {
        element.hidden = at === null
        const percent = percentOf(at ?? 0)
        if (at !== null) element.style.left = `${percent}%`
        if (layer) {
          layer.style.clipPath = `inset(-2rem ${100 - percent}% -2rem ${left})`
        }
      }
      frame = requestAnimationFrame(step)
    }
    step()
    return () => {
      cancelAnimationFrame(frame)
      if (layer) layer.style.clipPath = ''
    }
  }, [active, position, frames, played, start])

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
