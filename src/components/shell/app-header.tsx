import { Keyboard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { HOME_HREF, isPlainClick, navigateHome } from '@/components/shell/route'

/**
 * The top bar: the name, a read-out in the style of the device's screen with the MIDI link, and
 * beneath it the virtual MD-7 button and the editor settings drop-down.
 */
export function AppHeader({
  monitor,
  deviceOpen,
  onToggleDevice,
  settingsOpen,
  onSettingsOpenChange,
  card,
  set,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  deviceOpen: boolean
  onToggleDevice: () => void
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  card: CardController
  set: SetController
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { connection } = monitor.state
  const connected = connection === 'connected'

  return (
    <header className="relative z-20 border-b border-accent bg-chrome text-chrome-ink">
      {/* The two platters under the header: grooves behind the name and behind the link, each
          breathing slowly, half a beat apart. Still under reduced motion. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="relative mx-auto h-full max-w-6xl">
          <span className="absolute top-1/2 left-[6.5rem] size-[26rem] -translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse" />
          <span className="absolute top-1/2 right-[8rem] size-[26rem] translate-x-1/2 -translate-y-1/2 chrome-grooves motion-safe:animate-groove-pulse motion-safe:[animation-delay:-2.7s]" />
        </div>
      </div>
      <div className="relative mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Md7Wireframe className="h-20 w-44 shrink-0" />
          <h1 className="text-chrome-ink">
            <a
              href={HOME_HREF}
              onClick={(event) => {
                if (!isPlainClick(event)) return
                event.preventDefault()
                navigateHome()
              }}
              className="flex flex-col"
            >
              <span className="text-[2.2rem] leading-none text-accent">
                {t('app.headingDevice')}
              </span>{' '}
              <span className="text-2xl leading-none">{t('app.headingProduct')}</span>
            </a>
          </h1>
        </div>
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto sm:flex-col">
          <div
            className="order-last flex min-w-0 flex-1 items-center gap-2 rounded-sm border border-accent bg-well px-3.5 py-2 text-sm sm:order-none sm:flex-none"
            aria-live="polite"
          >
            <DiscIcon
              size={14}
              turning={connected}
              slow
              muted={!connected}
              className={connected ? 'text-glow' : 'text-chrome-ink-muted'}
            />
            <span className={connected ? 'text-glow' : 'text-chrome-ink-muted'}>
              {t(`app.midi.${connection}`)}
            </span>
          </div>
          <div className="grid flex-1 auto-cols-fr grid-flow-col gap-2 sm:flex-none">
            {device.emulator && (
              <Button
                className="flex-1 justify-center"
                aria-pressed={deviceOpen}
                aria-label={t('app.deviceToggle')}
                title={t('app.deviceToggle')}
                icon={<Keyboard size={16} aria-hidden />}
                onClick={onToggleDevice}
              />
            )}
            <SettingsMenu
              open={settingsOpen}
              onOpenChange={onSettingsOpenChange}
              monitor={monitor}
              card={card}
              set={set}
            />
          </div>
        </div>
      </div>
    </header>
  )
}
