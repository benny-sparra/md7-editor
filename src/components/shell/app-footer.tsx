/**
 * The footer, over the MD-7's two discs, after the page content, or at the bottom of the window when the page is
 * short: where the data lives, the MIDI log, recording a take, a MIDI
 * meter and project links.
 */
import { Circle, CodeXml, MessageCircleWarning, Square } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { MidiRecorder } from '@/hooks/use-midi-recorder'
import type { MonitorActions } from '@/hooks/use-monitor'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/controls'
import { MidiMeter } from '@/components/shell/midi-meter'
import { Toast, useDismissable } from '@/components/ui/toast'

const REPO_URL = 'https://github.com/benny-sparra/md7-editor'

const footerButton = 'inline-flex items-center rounded-xs px-1.5 py-0.5 hover:bg-white/6'

export function AppFooter({
  onOpenLog,
  recorder,
  connected,
  subscribeMidi,
}: {
  onOpenLog: () => void
  recorder: MidiRecorder
  /** Whether the MD-7 is connected; a take can only start then. */
  connected: boolean
  subscribeMidi: MonitorActions['subscribe']
}) {
  const { t } = useTranslation()
  const whyId = useId()
  const { recording, notes, result } = recorder
  const blocked = !recording && !connected
  const [shownResult, dismissResult] = useDismissable(result)
  const links: [string, string, typeof CodeXml][] = [
    [REPO_URL, t('footer.github'), CodeXml],
    [`${REPO_URL}/issues/new`, t('footer.issue'), MessageCircleWarning],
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
        <button
          type="button"
          className={cn(footerButton, 'gap-1.5', blocked && 'opacity-60')}
          aria-disabled={blocked || undefined}
          aria-describedby={blocked ? whyId : undefined}
          onClick={() => {
            if (recording) recorder.stop()
            else if (!blocked) recorder.start()
          }}
        >
          {recording ? (
            <Square size={10} aria-hidden className="fill-current text-error" />
          ) : (
            <Circle size={10} aria-hidden className="fill-current text-error" />
          )}
          {recording ? t('footer.recordStop') : t('footer.record')}
        </button>
        <span id={whyId} hidden>
          {t('footer.recordWhy')}
        </span>
        {recording && <span>{t('footer.recordNotes', { count: notes })}</span>}
        {recording && (
          <Toast icon={<Circle size={14} aria-hidden className="fill-current text-error" />}>
            <p>
              {t('footer.recording')}{' '}
              {/* Shown, not announced: the footer holds the count for a screen reader. */}
              <span aria-hidden>· {t('footer.recordNotes', { count: notes })}</span>
            </p>
            <Button className="mt-2" onClick={recorder.stop}>
              {t('footer.recordStop')}
            </Button>
          </Toast>
        )}
        {shownResult && (
          <Toast
            tone={shownResult === 'empty' ? 'warning' : 'info'}
            onDismiss={dismissResult}
            autoDismiss
          >
            {t(`footer.recordResult.${shownResult}`)}
          </Toast>
        )}
        {/* The MD-7's side grille as a vent, centred in the room between the actions and the links.
            It lights as a meter while the MD-7 sends MIDI. */}
        <MidiMeter subscribe={subscribeMidi} className="hidden h-4 md:mx-auto md:flex" />
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:ml-auto md:ml-0">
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
