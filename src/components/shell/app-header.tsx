import { Keyboard, SlidersVertical } from 'lucide-react'
import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { ScreenTile } from '@/components/shell/screen-tile'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { followLink, routeHref } from '@/components/shell/route'
import { SetSwitcher } from '@/components/sets/set-switcher'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId } from '@/lib/sets/types'
import { cn } from '@/lib/utils'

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
 * The top bar: the name, then on the right the "MD-7 Screen" window's tile beside the active Set's
 * switcher, which sits above the buttons for Sound design, the virtual MD-7 and the editor settings.
 * The MIDI link is in the nav's row below (`app-nav.tsx`).
 */
export function AppHeader({
  monitor,
  deviceOpen,
  onToggleDevice,
  screenOpen,
  onToggleScreen,
  soundOpen,
  onToggleSound,
  soundButtonRef,
  settingsOpen,
  onSettingsOpenChange,
  card,
  sets,
  set,
  standings,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  deviceOpen: boolean
  onToggleDevice: () => void
  screenOpen: boolean
  onToggleScreen: () => void
  soundOpen: boolean
  onToggleSound: () => void
  /** Where focus goes back to as the Sound design window closes. */
  soundButtonRef: Ref<HTMLButtonElement>
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  card: CardController
  sets: SetsController
  set: SetController
  standings: ReadonlyMap<SetId, SetOnCard>
}) {
  const { t } = useTranslation()
  const device = useDevice()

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
        <div className="flex w-full items-center justify-center gap-3 sm:w-auto">
          {/* The drawing is the first thing to go, so the rest stays on one line. */}
          <div className="hidden shrink-0 min-[850px]:block">
            <Md7Wireframe className="h-20 w-36 lg:w-44" />
          </div>
          {/* As tall as the screen tile and the Set column beside it. */}
          <h1 className="flex items-stretch gap-5 text-chrome-ink sm:h-[5.375rem]">
            <SideSlot />
            <a
              href={routeHref('home')}
              onClick={(event) => followLink(event, 'home')}
              className="flex flex-col justify-center sm:gap-2.5"
            >
              <span className="text-[2.2rem] leading-none text-accent sm:text-[2.7rem]">
                {t('app.headingDevice')}
              </span>{' '}
              <span className="text-2xl leading-none sm:text-[1.9rem]">
                {t('app.headingProduct')}
              </span>
            </a>
            <SideSlot />
          </h1>
        </div>
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
          <ScreenTile open={screenOpen} onToggle={onToggleScreen} />
          {/* As wide as the buttons need in this language, and never narrower than this. The Set's
              own name doesn't count, so the header doesn't shift as sets with longer names are
              picked. The emulator's extra button needs more. */}
          <div
            className={cn(
              'flex flex-1 gap-2 max-sm:min-w-0 sm:flex-none sm:flex-col',
              device.emulator ? 'sm:min-w-64' : 'sm:min-w-52',
            )}
          >
            <div className="min-w-0 flex-1 sm:w-0 sm:min-w-full sm:flex-none">
              <SetSwitcher sets={sets} set={set} card={card} standings={standings} />
            </div>
            <div className="flex gap-2">
              <Button
                ref={soundButtonRef}
                className="justify-center sm:flex-1"
                aria-pressed={soundOpen}
                title={t('soundDesign.title')}
                icon={<SlidersVertical size={16} aria-hidden />}
                onClick={onToggleSound}
              >
                <span className="max-sm:sr-only">{t('soundDesign.title')}</span>
              </Button>
              {device.emulator && (
                <Button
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
      </div>
    </header>
  )
}
