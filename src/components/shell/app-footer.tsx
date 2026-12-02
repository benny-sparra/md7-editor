/**
 * The footer: where the data lives, the MIDI log and the virtual MD-7, project links, and the line
 * saying the editor is unofficial.
 */
import {
  CodeXml,
  HardDriveDownload,
  Keyboard,
  MessageCircleWarning,
  ScrollText,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

const REPO_URL = 'https://github.com/benny-sparra/md7-editor'

const footerButton =
  'inline-flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 hover:bg-raised hover:text-heading'

export function AppFooter({
  logCount,
  onOpenLog,
  emulator,
  deviceOpen,
  onToggleDevice,
}: {
  logCount: number
  onOpenLog: () => void
  emulator: boolean
  deviceOpen: boolean
  onToggleDevice: () => void
}) {
  const { t } = useTranslation()
  const links: [string, string, typeof CodeXml][] = [
    [REPO_URL, t('footer.github'), CodeXml],
    [`${REPO_URL}/issues/new`, t('footer.issue'), MessageCircleWarning],
  ]
  return (
    <footer className="mt-8 border-t border-border bg-well text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <p className="flex items-center gap-1.5">
          <HardDriveDownload size={14} aria-hidden />
          {t('footer.local')}
        </p>
        <span aria-hidden className="hidden h-3 w-px bg-border-strong sm:block" />
        <button type="button" className={footerButton} onClick={onOpenLog}>
          <ScrollText size={14} aria-hidden />
          {t('footer.log')}
          <span className="font-mono text-glow">{logCount}</span>
        </button>
        {emulator && (
          <button
            type="button"
            aria-pressed={deviceOpen}
            className={cn(footerButton, deviceOpen && 'text-glow')}
            onClick={onToggleDevice}
          >
            <Keyboard size={14} aria-hidden />
            {t('footer.device')}
          </button>
        )}
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:ml-auto">
          {links.map(([href, label, Icon]) => (
            <li key={href}>
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-heading hover:underline"
              >
                <Icon size={14} aria-hidden />
                {label}
                <span className="sr-only">{t('common.newTab')}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-6xl px-4 py-2 text-muted-foreground">
          {t('footer.disclaimer')}
        </p>
      </div>
    </footer>
  )
}
