import { Keyboard, Piano, ScreenShare } from 'lucide-react'
import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { DiscIcon } from '@/components/ui/disc'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { followLink, routeHref } from '@/components/shell/route'
import { SetSwitcher } from '@/components/sets/set-switcher'

/**
 * One of the two vertical slots on the MD-7's sides, cut into the chrome either side of the name:
 * decoration, so it is hidden from assistive technology.
 */
function SideSlot() {
  return (
    <span aria-hidden className="w-1.5 shrink-0 rounded-full border border-field-edge bg-well" />
  )
}

/**
 * The top bar: the name with the MIDI link's state beneath it, and on the right the active Set's
 * switcher above the keyboard, virtual MD-7 and MD-7 screen buttons and the editor settings
 * drop-down.
 */
export function AppHeader({
  monitor,
  keyboardOpen,
  onToggleKeyboard,
  keyboardButtonRef,
  deviceOpen,
  onToggleDevice,
  screenOpen,
  onToggleScreen,
  settingsOpen,
  onSettingsOpenChange,
  card,
  sets,
  set,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  keyboardOpen: boolean
  onToggleKeyboard: () => void
  /** Where focus goes back to as the keyboard closes. */
  keyboardButtonRef: Ref<HTMLButtonElement>
  deviceOpen: boolean
  onToggleDevice: () => void
  screenOpen: boolean
  onToggleScreen: () => void
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  card: CardController
  sets: SetsController
  set: SetController
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const { connection } = monitor.state
  const connected = connection === 'connected'

  return (
    <header className="relative z-20 border-b border-accent bg-chrome text-chrome-ink">
      {/* The two platters under the header: grooves behind the name and behind the Set, each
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
          <div className="flex flex-col gap-2">
            <h1 className="flex items-stretch gap-5 text-chrome-ink">
              <SideSlot />
              <a
                href={routeHref('home')}
                onClick={(event) => followLink(event, 'home')}
                className="flex flex-col"
              >
                <span className="text-[2.2rem] leading-none text-accent">
                  {t('app.headingDevice')}
                </span>{' '}
                <span className="text-2xl leading-none">{t('app.headingProduct')}</span>
              </a>
              <SideSlot />
            </h1>
            <p className="flex items-center gap-2 text-sm" aria-live="polite">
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
            </p>
          </div>
        </div>
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto sm:flex-col">
          {/* A fixed width, so the header doesn't shift as sets with longer names are picked. */}
          <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
            <SetSwitcher sets={sets} set={set} />
          </div>
          <div className="grid flex-1 auto-cols-fr grid-flow-col gap-2 sm:flex-none">
            <Button
              ref={keyboardButtonRef}
              className="flex-1 justify-center"
              aria-pressed={keyboardOpen}
              aria-label={t('app.keyboardToggle')}
              title={t('app.keyboardToggle')}
              icon={<Piano size={16} aria-hidden />}
              onClick={onToggleKeyboard}
            />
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
            <Button
              className="flex-1 justify-center"
              aria-pressed={screenOpen}
              aria-label={t('app.screenToggle')}
              title={t('app.screenToggle')}
              icon={<ScreenShare size={16} aria-hidden />}
              onClick={onToggleScreen}
            />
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
