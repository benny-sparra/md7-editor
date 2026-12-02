/**
 * The aluminium footer: where the data lives, the MIDI log and the virtual MD-7, and project links.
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

const footerButton = 'inline-flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 hover:bg-black/10'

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
    <footer className="mt-8 border-t border-black/50 metal text-xs">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <p className="flex items-center gap-1.5">
          <HardDriveDownload size={14} aria-hidden />
          {t('footer.local')}
        </p>
        <span aria-hidden className="hidden h-3 w-px bg-black/25 sm:block" />
        <button type="button" className={footerButton} onClick={onOpenLog}>
          <ScrollText size={14} aria-hidden />
          {t('footer.log')}
          <span className="font-mono font-medium">{logCount}</span>
        </button>
        {emulator && (
          <button
            type="button"
            aria-pressed={deviceOpen}
            className={cn(footerButton, deviceOpen && 'bg-black/10')}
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
