import { Monitor, SlidersVertical } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'
import { DetentKnob } from '@/components/ui/disc'
import { NAV_ROUTES, followLink, routeHref, type Route } from './route'

/*
 * The screen index: the MD-7's screens as big words across the top, each led by the left disc as a
 * selector knob turned to that screen's detent (Sets at 12 o'clock, then clockwise). A bar slides
 * under the current one, taking that screen's tone so Pads, Samples and Synth tell apart at a
 * glance. Effects waits on firmware and has no link here (docs/plan/gated-tabs.md). At the end
 * of the row, outside the index, buttons open the "Sound design" and "MD-7 Screen" windows.
 */

type Live = (typeof NAV_ROUTES)[number]

// Literal class names so Tailwind finds them.
const TONE: Partial<Record<Route, { bar: string; text: string }>> = {
  // Sets keeps signal orange.
  samples: { bar: 'bg-tone-samples', text: 'text-tone-samples' },
  kit: { bar: 'bg-tone-kit', text: 'text-tone-kit' },
  patches: { bar: 'bg-tone-patches', text: 'text-tone-patches' },
}

export function AppNav({
  route,
  soundOpen,
  onToggleSound,
  soundButtonRef,
  learnOpen,
  onToggleLearn,
}: {
  route: Route
  soundOpen: boolean
  onToggleSound: () => void
  /** Where focus goes back to as the Sound design window closes. */
  soundButtonRef: Ref<HTMLButtonElement>
  learnOpen: boolean
  onToggleLearn: () => void
}) {
  const { t } = useTranslation()
  const listRef = useRef<HTMLDivElement>(null)
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null)
  // The screen whose knob last spun and a count: the count keys its knob so each spin starts afresh.
  const [spin, setSpin] = useState<{ name: Route; count: number } | null>(null)
  const turn = (name: Route) => setSpin((last) => ({ name, count: (last?.count ?? 0) + 1 }))

  // Spin the new screen's knob however the screen changed: this index, the name in the header, or
  // the browser's back and forward. Not on first load.
  const [shown, setShown] = useState(route)
  if (route !== shown) {
    setShown(route)
    if ((NAV_ROUTES as readonly Route[]).includes(route)) turn(route)
  }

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
    // The links change width without the list doing so, as a font loads or the language changes.
    for (const link of list.querySelectorAll('a')) observer.observe(link)
    return () => observer.disconnect()
  }, [route])

  const link = (name: Live, index: number) => (
    <a
      key={name}
      href={routeHref(name)}
      onClick={(event) => {
        // A click on the current screen changes no route, so spin its knob here.
        if (name === route) turn(name)
        followLink(event, name)
      }}
      aria-current={name === route ? 'page' : undefined}
      className={cn(
        'group flex items-baseline gap-1.5 py-3 font-display text-2xl leading-none font-bold tracking-[0.03em] whitespace-nowrap uppercase transition-colors',
        name === route ? 'text-heading' : 'text-muted-foreground hover:text-heading',
      )}
    >
      <DetentKnob
        key={spin?.name === name ? spin.count : 0}
        position={index}
        detents={NAV_ROUTES.length}
        size={22}
        className={cn(
          'self-center',
          spin?.name === name && 'motion-safe:animate-knob-spin',
          name === route ? (TONE[name]?.text ?? 'text-accent') : 'text-muted-foreground',
        )}
      />
      {t(`nav.${name}`)}
    </a>
  )

  return (
    <div className="border-b border-border bg-chrome">
      <div className="mx-auto flex max-w-6xl items-center">
        <nav aria-label={t('nav.label')} className="min-w-0 flex-1">
          <div ref={listRef} className="relative flex items-end gap-x-6 overflow-x-auto px-4">
            {NAV_ROUTES.map((name, index) => link(name, index))}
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
        <Button
          ref={soundButtonRef}
          className="mr-2 shrink-0"
          aria-pressed={soundOpen}
          title={t('soundDesign.title')}
          icon={<SlidersVertical size={16} aria-hidden />}
          onClick={onToggleSound}
        >
          <span className="sr-only md:not-sr-only">{t('soundDesign.title')}</span>
        </Button>
        <Button
          className="mr-4 shrink-0"
          aria-pressed={learnOpen}
          title={t('screen.guide.title')}
          icon={<Monitor size={16} aria-hidden />}
          onClick={onToggleLearn}
        >
          <span className="sr-only md:not-sr-only">{t('screen.guide.title')}</span>
        </Button>
      </div>
    </div>
  )
}
