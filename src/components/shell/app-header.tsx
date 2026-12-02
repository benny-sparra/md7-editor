import { Keyboard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { SettingsMenu } from '@/components/shell/settings-menu'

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
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  deviceOpen: boolean
  onToggleDevice: () => void
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { connection } = monitor.state
  const connected = connection === 'connected'

  return (
    <header className="relative z-20 border-b border-accent chrome-lines">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Md7Wireframe className="h-20 w-44 shrink-0" />
          <h1 className="flex flex-col text-chrome-ink">
            <span className="text-[2.2rem] leading-none text-accent">{t('app.headingDevice')}</span>{' '}
            <span className="text-2xl leading-none">{t('app.headingProduct')}</span>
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
            />
          </div>
        </div>
      </div>
    </header>
  )
}
