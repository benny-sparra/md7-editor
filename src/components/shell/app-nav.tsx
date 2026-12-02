import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { navigate, routeHref, type Route } from './route'

/*
 * The screen index: the MD-7's screens as big numbered words across the top, like a printed track
 * list, and the screens that wait on firmware set small at the end. An orange bar slides under the
 * current one.
 */

const LIVE: Route[] = ['card', 'samples', 'kit', 'patches']
const GATED: Route[] = ['sound', 'effects', 'settings']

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
      onClick={(event) => follow(event, name)}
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
        <span
          aria-hidden
          className={cn(
            'font-mono text-[10px] font-normal tracking-normal',
            name === route ? 'text-accent' : 'text-muted-foreground',
          )}
        >
          {String(index + 1).padStart(2, '0')}
        </span>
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
            className="pointer-events-none absolute bottom-0 h-[3px] bg-accent transition-[left,width] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)] motion-reduce:transition-none"
            style={{ left: bar.left, width: bar.width }}
          />
        )}
      </div>
    </nav>
  )
}
