import { Settings, SlidersHorizontal, Sparkles } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'

import { CardIcon, KitIcon, PatchesIcon, SamplesIcon } from '@/components/ui/disc'

import { cn } from '@/lib/utils'
import { navigate, routeHref, type Route } from './route'

// The MD-7's own screens draw on its platter; the gated, generic ones keep Lucide icons.
type NavIcon = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>

const LIVE: [Route, NavIcon][] = [
  ['card', CardIcon],
  ['samples', SamplesIcon],
  ['kit', KitIcon],
  ['patches', PatchesIcon],
]
const GATED: [Route, NavIcon][] = [
  ['sound', SlidersHorizontal],
  ['effects', Sparkles],
  ['settings', Settings],
]

function NavList({ items, current }: { items: [Route, NavIcon][]; current: Route }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-wrap gap-1 md:flex-col">
      {items.map(([route, Icon]) => (
        <li key={route}>
          <a
            href={routeHref(route)}
            onClick={(event) => {
              // Let modified clicks open a new tab; plain clicks switch screens in place.
              const { button, metaKey, ctrlKey, shiftKey, altKey } = event
              if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey) return
              event.preventDefault()
              navigate(route)
            }}
            aria-current={route === current ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-sm px-3 py-1.5 text-sm',
              route === current
                ? 'border border-transparent bg-raised text-heading shadow-[inset_2px_0_0_var(--color-accent)]'
                : 'border border-transparent text-chrome-ink hover:bg-white/6',
            )}
          >
            <Icon
              size={16}
              aria-hidden
              className={route === current ? 'text-glow' : 'text-chrome-ink-muted'}
            />
            {t(`nav.${route}`)}
            {route === current && (
              <span aria-hidden className="ml-auto size-1.5 rounded-full bg-glow" />
            )}
          </a>
        </li>
      ))}
    </ul>
  )
}

export function AppNav({ route }: { route: Route }) {
  const { t } = useTranslation()
  return (
    <nav
      aria-label={t('nav.label')}
      className="flex shrink-0 flex-col gap-3 self-start rounded-sm chrome p-2 md:w-48"
    >
      <NavList items={LIVE} current={route} />
      <div>
        <p className="mb-1 border-t border-border px-3 pt-2 text-xs font-medium text-chrome-ink">
          {t('nav.gated')}
        </p>
        <NavList items={GATED} current={route} />
      </div>
    </nav>
  )
}
