import { Keyboard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { navigate, routeHref } from '@/components/shell/route'

const READOUT_LABEL =
  'font-display text-[10px] leading-none font-semibold tracking-[0.16em] text-chrome-ink-muted uppercase'

/**
 * The top bar: the name, a read-out in the style of the device's screen with the MIDI link, and,
 * when the card has unsaved edits, a link to the Card screen where Save lives.
 */
export function AppHeader({
  card,
  monitor,
  deviceOpen,
  onToggleDevice,
}: {
  card: CardController
  monitor: MonitorState
  deviceOpen: boolean
  onToggleDevice: () => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { status, dirty } = card.state
  const connected = monitor.connection === 'connected'

  return (
    <header className="relative z-20 border-b border-accent chrome">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Md7Wireframe className="h-20 w-44 shrink-0" />
          <h1 className="flex flex-col text-chrome-ink">
            <span className="text-[2.2rem] leading-none text-accent">{t('app.headingDevice')}</span>{' '}
            <span className="text-2xl leading-none">{t('app.headingProduct')}</span>
          </h1>
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          {device.emulator && (
            <Button
              className="self-stretch"
              aria-pressed={deviceOpen}
              aria-label={t('app.deviceToggle')}
              title={t('app.deviceToggle')}
              icon={<Keyboard size={16} aria-hidden />}
              onClick={onToggleDevice}
            />
          )}
          <dl className="flex rounded-sm border border-accent bg-well">
            <div className="flex flex-col gap-1.5 px-3.5 py-2">
              <dt className={READOUT_LABEL}>{t('app.readout.midi')}</dt>
              <dd className="flex items-center gap-2 text-sm" aria-live="polite">
                <DiscIcon
                  size={14}
                  turning={connected}
                  muted={!connected}
                  className={connected ? 'text-glow' : 'text-chrome-ink-muted'}
                />
                <span className={connected ? 'text-glow' : 'text-chrome-ink-muted'}>
                  {t(`app.midi.${monitor.connection}`)}
                </span>
              </dd>
            </div>
          </dl>
        </div>
        {status === 'ready' && dirty && (
          <a
            href={routeHref('card')}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
              event.preventDefault()
              navigate('card')
            }}
            className="flex items-center gap-2 rounded-sm border border-warning/50 px-3 py-1.5 text-sm text-warning hover:bg-warning/10"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
            {t('app.unsaved')}
          </a>
        )}
      </div>
    </header>
  )
}
