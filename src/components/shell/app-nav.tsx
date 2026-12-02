import {
  Activity,
  Disc3,
  FolderOpen,
  Grid3x3,
  Library,
  Settings,
  SlidersHorizontal,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import type { Route } from './route'

const LIVE: [Route, LucideIcon][] = [
  ['card', FolderOpen],
  ['samples', Library],
  ['kit', Grid3x3],
  ['patches', Disc3],
  ['monitor', Activity],
]
const GATED: [Route, LucideIcon][] = [
  ['sound', SlidersHorizontal],
  ['effects', Sparkles],
  ['settings', Settings],
]

function NavList({ items, current }: { items: [Route, LucideIcon][]; current: Route }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-wrap gap-1 md:flex-col">
      {items.map(([route, Icon]) => (
        <li key={route}>
          <a
            href={`#${route}`}
            aria-current={route === current ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-sm px-3 py-1.5 text-sm',
              route === current
                ? 'well text-heading'
                : 'border border-transparent hover:bg-raised hover:text-heading',
            )}
          >
            <Icon
              size={16}
              aria-hidden
              className={route === current ? 'text-glow' : 'text-muted-foreground'}
            />
            {t(`nav.${route}`)}
            {route === current && (
              <span
                aria-hidden
                className="ml-auto size-1.5 rounded-full bg-glow shadow-[0_0_6px_var(--color-glow)]"
              />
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
    <nav aria-label={t('nav.label')} className="flex shrink-0 flex-col gap-4 md:w-48">
      <NavList items={LIVE} current={route} />
      <div>
        <p className="mb-1 px-3 text-xs text-muted-foreground">{t('nav.gated')}</p>
        <NavList items={GATED} current={route} />
      </div>
    </nav>
  )
}
