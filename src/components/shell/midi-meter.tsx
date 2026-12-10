/**
 * The footer's vent as a level meter for what the MD-7 sends. It marks the slots itself rather
 * than holding state, so a stream of messages never re-renders anything. With reduced motion the
 * marks have no style and the vent stays at rest.
 */
import { useEffect, useRef } from 'react'

import type { MonitorActions } from '@/hooks/use-monitor'
import { fallLevel, litSlots, raiseLevel } from '@/lib/midi/level'
import { Grille } from '@/components/ui/grille'

const SLOTS = 12

export function MidiMeter({
  subscribe,
  className,
}: {
  subscribe: MonitorActions['subscribe']
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let level = 0
    let drawnAt = 0
    let frame = 0
    const draw = () => {
      const lit = litSlots(level, SLOTS)
      Array.from(ref.current?.children ?? []).forEach((slot, index) => {
        slot.toggleAttribute('data-lit', index < lit)
      })
    }
    const tick = () => {
      const now = performance.now()
      level = fallLevel(level, now - drawnAt)
      drawnAt = now
      draw()
      frame = level > 0 ? requestAnimationFrame(tick) : 0
    }
    const unsubscribe = subscribe((event) => {
      const raised = raiseLevel(level, event)
      if (raised === level) return
      level = raised
      // Drawn at once, so the peak shows before it starts to fall.
      draw()
      if (!frame) {
        drawnAt = performance.now()
        frame = requestAnimationFrame(tick)
      }
    })
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [subscribe])

  return <Grille ref={ref} slots={SLOTS} className={className} />
}
