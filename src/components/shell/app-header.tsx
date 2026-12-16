import { Keyboard } from 'lucide-react'
import { useId, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import type { SetsController } from '@/hooks/use-sets'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { Button } from '@/components/ui/controls'
import { HeaderMidiStatus } from '@/components/shell/header-midi-status'
import { KeysIcon } from '@/components/shell/keys-icon'
import { Md7Wireframe } from '@/components/shell/md7-wireframe'
import { MidiMeters } from '@/components/shell/midi-meter'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { followLink, routeHref } from '@/components/shell/route'
import { SetSwitcher } from '@/components/sets/set-switcher'
import type { SetOnCard } from '@/lib/sets/drift'
import type { SetId } from '@/lib/sets/types'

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
 * The top bar: the name, then on the right a box headed MIDI (the link's state, or a button to
 * connect it, over the in and out meters) beside the active Set's switcher, which sits above the
 * keyboard and virtual MD-7 buttons and the editor settings drop-down.
 */
export function AppHeader({
  monitor,
  keyboardOpen,
  onToggleKeyboard,
  keyboardButtonRef,
  deviceOpen,
  onToggleDevice,
  settingsOpen,
  onSettingsOpenChange,
  card,
  sets,
  set,
  standings,
}: {
  monitor: { state: MonitorState; actions: MonitorActions }
  keyboardOpen: boolean
  onToggleKeyboard: () => void
  /** Where focus goes back to as the keyboard closes. */
  keyboardButtonRef: Ref<HTMLButtonElement>
  deviceOpen: boolean
  onToggleDevice: () => void
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  card: CardController
  sets: SetsController
  set: SetController
  standings: ReadonlyMap<SetId, SetOnCard>
}) {
  const { t } = useTranslation()
  const device = useDevice()
  const midiHeadingId = useId()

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
          <div className="hidden shrink-0 md:block">
            <Md7Wireframe className="h-20 w-36 lg:w-44" />
          </div>
          {/* As tall as the MIDI box and the Set column beside it. */}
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
        <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row">
          {/* Everything about MIDI in one place. A fixed width, so it doesn't shift as the
              link's state changes. A phone has no room for it, so the editor settings offer the
              connection there instead. */}
          <div
            role="group"
            aria-labelledby={midiHeadingId}
            className="hidden w-44 flex-col justify-center gap-1 rounded-sm border border-field-edge bg-well px-3 py-1 sm:flex"
          >
            <span
              id={midiHeadingId}
              className="font-display text-[10px]/3 font-semibold tracking-[0.16em] text-chrome-ink-muted uppercase"
            >
              {t('app.midi.heading')}
            </span>
            <HeaderMidiStatus monitor={monitor} onShowSettings={() => onSettingsOpenChange(true)} />
            <MidiMeters subscribeIn={monitor.actions.subscribe} />
          </div>
          <div className="flex gap-2 sm:flex-col">
            {/* A fixed width, so the header doesn't shift as sets with longer names are picked. */}
            <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">
              <SetSwitcher sets={sets} set={set} card={card} standings={standings} />
            </div>
            <div className="grid flex-1 auto-cols-fr grid-flow-col gap-2 sm:flex-none">
              <Button
                ref={keyboardButtonRef}
                className="flex-1 justify-center"
                aria-pressed={keyboardOpen}
                aria-label={t('app.keyboardToggle')}
                title={t('app.keyboardToggle')}
                icon={<KeysIcon />}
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
