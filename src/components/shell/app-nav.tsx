import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { DetentKnob } from '@/components/ui/disc'
import { navigate, routeHref, type Route } from './route'

/*
 * The screen index: the MD-7's screens as big words across the top, each led by the left disc as a
 * selector knob turned to that screen's detent (Sets at 12 o'clock, then clockwise), and the
 * screens that wait on firmware set small at the end. A bar slides under the current
 * one, taking that screen's tone so Card, Samples, Kit and Patches tell apart at a glance.
 */

const LIVE: Route[] = ['sets', 'card', 'samples', 'kit', 'patches']
const GATED: Route[] = ['sound', 'effects', 'settings']

// Literal class names so Tailwind finds them. Gated screens keep signal orange.
const TONE: Partial<Record<Route, { bar: string; text: string }>> = {
  // Sets keeps signal orange, like Card: both are about what lands on a card.
  card: { bar: 'bg-tone-card', text: 'text-tone-card' },
  samples: { bar: 'bg-tone-samples', text: 'text-tone-samples' },
  kit: { bar: 'bg-tone-kit', text: 'text-tone-kit' },
  patches: { bar: 'bg-tone-patches', text: 'text-tone-patches' },
}

function follow(event: MouseEvent<HTMLAnchorElement>, route: Route) {
  // Let modified clicks open a new tab; plain clicks switch screens in place.
  const { button, metaKey, ctrlKey, shiftKey, altKey } = event
  if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey) return
  event.preventDefault()
  navigate(route)
}

export function AppNav({ route }: { route: Route }) {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null)
  // The last clicked screen and a click count: the count keys its knob so each click spins it again.
  const [spin, setSpin] = useState<{ name: Route; count: number } | null>(null)

  // Measure the current link so the bar can slide to it; re-measure when fonts or the width change.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const measure = () => {
      const link = list.querySelector<HTMLElement>('[aria-current="page"]')
      setBar(link ? { left: link.offsetLeft, width: link.offsetWidth } : null)
    }
    measure()
    // On a phone the index scrolls sideways; keep the current screen in view.
    list
      .querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [route])

  const link = (name: Route, index?: number) => (
    <a
      key={name}
      href={routeHref(name)}
      onClick={(event) => {
        if (index !== undefined) setSpin((last) => ({ name, count: (last?.count ?? 0) + 1 }))
        follow(event, name)
      }}
      aria-current={name === route ? 'page' : undefined}
      className={cn(
        'group flex items-baseline gap-1.5 py-3 font-display font-bold tracking-[0.03em] whitespace-nowrap uppercase transition-colors',
        index === undefined ? 'text-sm' : 'text-2xl leading-none',
        name === route
          ? 'text-heading'
          : index === undefined
            ? 'text-muted-foreground/60 hover:text-heading'
            : 'text-muted-foreground hover:text-heading',
      )}
    >
      {index !== undefined && (
        <DetentKnob
          key={spin?.name === name ? spin.count : 0}
          position={index}
          detents={LIVE.length}
          size={22}
          className={cn(
            'self-center',
            spin?.name === name && 'motion-safe:animate-knob-spin',
            name === route ? (TONE[name]?.text ?? 'text-accent') : 'text-muted-foreground',
          )}
        />
      )}
      {t(`nav.${name}`)}
    </a>
  )

  return (
    <nav aria-label={t('nav.label')} className="border-b border-border">
      <div
        ref={listRef}
        className="relative mx-auto flex max-w-6xl items-end gap-x-6 overflow-x-auto px-4"
      >
        {LIVE.map((name, index) => link(name, index))}
        <div className="ml-auto flex items-baseline gap-3 pl-6">
          <span className="font-display text-[10px] font-semibold tracking-[0.16em] whitespace-nowrap text-muted-foreground uppercase">
            {t('nav.gated')}
          </span>
          {GATED.map((name) => link(name))}
        </div>
        {bar && (
          <span
            aria-hidden
            className={cn(
              'pointer-events-none absolute bottom-0 h-[3px] transition-[left,width,background-color] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)] motion-reduce:transition-none',
              TONE[route]?.bar ?? 'bg-accent',
            )}
            style={{ left: bar.left, width: bar.width }}
          />
        )}
      </div>
    </nav>
  )
}
