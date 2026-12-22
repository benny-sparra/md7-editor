/**
 * The two MIDI level meters at the end of the nav's row, in and out, drawn as the MD-7's grille. A meter marks its
 * slots itself rather than holding state, so a stream of messages never re-renders anything. With
 * reduced motion the marks have no style and it stays at rest.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions } from '@/hooks/use-monitor'
import { fallLevel, litSlots, raiseLevel } from '@/lib/midi/level'
import { subscribeSentMidi } from '@/lib/midi/sent'
import { cn } from '@/lib/utils'
import { Grille } from '@/components/ui/grille'

const SLOTS = 8

/** Both meters, labelled. Decoration: the connection state beside them is what's announced. */
export function MidiMeters({
  subscribeIn,
  className,
}: {
  subscribeIn: MonitorActions['subscribe']
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <div
      aria-hidden
      className={cn(
        'grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 pr-px text-[0.6875rem]/3 whitespace-nowrap text-chrome-ink-muted',
        className,
      )}
    >
      <span>{t('app.meter.in')}</span>
      <MidiMeter subscribe={subscribeIn} className="h-2.5 justify-between" />
      <span>{t('app.meter.out')}</span>
      <MidiMeter subscribe={subscribeSentMidi} className="h-2.5 justify-between" />
    </div>
  )
}

function MidiMeter({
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
