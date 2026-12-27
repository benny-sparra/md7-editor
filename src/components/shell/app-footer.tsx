/**
 * The footer, over the MD-7's two discs, after the page content, or at the bottom of the window when the page is
 * short: where the data lives, the MIDI log and project links.
 */
import { CodeXml, MessageCircleWarning, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { followLink, routeHref, type Route } from './route'

const REPO_URL = 'https://github.com/benny-sparra/md7-editor'

const footerButton = 'inline-flex items-center rounded-xs px-1.5 py-0.5 hover:bg-white/6'

export function AppFooter({ route, onOpenLog }: { route: Route; onOpenLog: () => void }) {
  const { t } = useTranslation()
  const links: [string, string, typeof CodeXml][] = [
    [REPO_URL, t('footer.github'), CodeXml],
    [`${REPO_URL}/issues/new`, t('footer.issue'), MessageCircleWarning],
    [`${REPO_URL}/blob/main/PRIVACY.md`, t('footer.privacy'), ShieldCheck],
  ]
  return (
    <footer className="relative border-t border-accent chrome text-xs">
      {/* The MD-7's two discs under the footer, M0 on the left and M1 on the right: the same
          platter grooves as the header, held still. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="relative mx-auto h-full max-w-6xl">
          <span className="absolute top-1/2 left-[7rem] size-[12rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves" />
          <span className="absolute top-1/2 right-[7rem] size-[12rem] translate-x-1/2 -translate-y-1/2 chrome-grooves" />
        </div>
      </div>
      <div className="relative mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-5">
        <p>{t('footer.local')}</p>
        <span aria-hidden className="hidden h-3 w-px bg-border-strong sm:block" />
        <button type="button" className={footerButton} onClick={onOpenLog}>
          {t('footer.log')}
        </button>
        <span aria-hidden className="hidden h-3 w-px bg-border-strong sm:block" />
        <a
          href={routeHref('settings')}
          aria-current={route === 'settings' ? 'page' : undefined}
          className={`${footerButton} aria-[current=page]:text-heading aria-[current=page]:underline`}
          onClick={(event) => followLink(event, 'settings')}
        >
          {t('nav.settings')}
        </a>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:ml-auto">
          {links.map(([href, label, Icon]) => (
            <li key={href}>
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 hover:underline"
              >
                <Icon size={14} aria-hidden />
                {label}
                <span className="sr-only">{t('common.newTab')}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  )
}
