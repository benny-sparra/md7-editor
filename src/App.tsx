import { Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { FirmwareToast } from '@/components/gated/firmware-toast'
import { AppFooter } from '@/components/shell/app-footer'
import { AppHeader } from '@/components/shell/app-header'
import { AppNav } from '@/components/shell/app-nav'
import { LoadBoundary } from '@/components/shell/load-boundary'
import { MidiLogDialog } from '@/components/shell/midi-log-dialog'
import { useRoute } from '@/components/shell/route'
import {
  GatedScreen,
  ImportScope,
  KitScreen,
  ParamsScreen,
  PatchesScreen,
  SamplesScreen,
  ScreenMirrorWindow,
  SetsScreen,
  SoundDesignWindow,
} from '@/components/shell/screens'
import { UnsupportedNotice } from '@/components/shell/unsupported-notice'
import { UpdateNotice } from '@/components/shell/update-notice'
import { VirtualMd7Panel } from '@/components/shell/virtual-md7-panel'
import { ScreenLoading } from '@/components/shell/screen-loading'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/components/messages'
import { Toast, ToastRegion } from '@/components/ui/toast'
import { useCard } from '@/hooks/use-card'
import { useCardStatus } from '@/hooks/use-card-status'
import { useSet } from '@/hooks/use-set'
import { useSets } from '@/hooks/use-sets'
import { useMonitor } from '@/hooks/use-monitor'
import { usePatchOutput, type ChosenPatch } from '@/hooks/use-patch-output'
import { useTurningFavicon } from '@/hooks/use-turning-favicon'
import { useDevice } from '@/lib/device/device-provider'

export default function App() {
  const { t } = useTranslation()
  const device = useDevice()
  const sets = useSets()
  // A first visit starts with a set holding an example drum kit, so every screen works, and
  // makes a sound, before the user has to learn what a set is. Only checked once, on load: deleting
  // the last set leaves none until the next visit.
  const [checkedForSets, setCheckedForSets] = useState(false)
  const set = useSet(sets, { waiting: !checkedForSets })
  const card = useCard(sets.actions)
  const standings = useCardStatus(card.state, sets.state.sets, set.state.record)
  // The real device waits for Connect MIDI unless access was granted before, so the browser
  // doesn't prompt on load.
  const monitor = useMonitor({ autoConnect: device.kind === 'emulated' })
  useTurningFavicon(monitor.state.connection === 'connected')
  const [route, navigate] = useRoute()
  // The first screen is in the page's HTML already (src/prerender.tsx), so only later ones enter.
  const [shownRoute, setShownRoute] = useState(route)
  const [moved, setMoved] = useState(false)
  if (route !== shownRoute) {
    setShownRoute(route)
    setMoved(true)
  }
  const importing = route === 'samples' || route === 'kit'
  // Once wanted, the Import dialog stays mounted, so its queue and tray outlast a change of screen.
  const [importWanted, setImportWanted] = useState(importing)
  if (importing && !importWanted) setImportWanted(true)
  const [logOpen, setLogOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // The starter Set takes a moment to make, and the app may be gone by the time it is.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // The ref stops Strict Mode's second effect run making it twice.
  const askedForSets = useRef(false)
  const { status: setsStatus, sets: setList, error: setsError } = sets.state
  const { createStarter } = sets.actions
  useEffect(() => {
    if (setsStatus !== 'ready' || askedForSets.current) return
    askedForSets.current = true
    // A list that couldn't be read looks empty, but isn't known to be.
    const starter = setList.length === 0 && !setsError ? createStarter(t('sets.firstName')) : null
    void Promise.resolve(starter).finally(() => {
      if (mounted.current) setCheckedForSets(true)
    })
  }, [setsStatus, setList, setsError, createStarter, t])

  // The emulator opens its demo card straight away, so there is something to edit on arrival.
  // The ref stops Strict Mode's second effect run opening it twice.
  const autoOpened = useRef(false)
  const { open: openCard } = card.actions
  useEffect(() => {
    if (device.kind !== 'emulated' || autoOpened.current) return
    autoOpened.current = true
    void openCard()
  }, [device.kind, openCard])

  // The "Sound design" window floats over every screen.
  const [soundOpen, setSoundOpen] = useState(false)
  const soundButton = useRef<HTMLButtonElement>(null)
  const closeSound = () => {
    setSoundOpen(false)
    soundButton.current?.focus()
  }
  // The monitor screen is gone (its link is in the editor settings); old `/monitor` links go to Kit.
  // The card lives on Home now, so old `/card` links go there.
  useEffect(() => {
    if (route === 'monitor') navigate('kit', { replace: true })
    if (route === 'card') navigate('home', { replace: true })
    // The MD-7's sound is a window now; old `/sound` links open it over Synth.
    if (route === 'sound') {
      setSoundOpen(true)
      navigate('patches', { replace: true })
    }
  }, [route, navigate])
  // The virtual MD-7 floats over the screen, so it starts closed; the header button opens it.
  const [deviceOpen, setDeviceOpen] = useState(false)
  // The "MD-7 Screen" window floats too.
  const [screenOpen, setScreenOpen] = useState(false)

  // The patch last chosen on Synth and where it plays, kept while other screens are open.
  const [chosenPatch, setChosenPatch] = useState<ChosenPatch | null>(null)
  const patchOutput = usePatchOutput({
    // None until the Synth screen has said which.
    patch: chosenPatch?.silent ? null : chosenPatch,
    switchShown: route === 'patches',
    cardBusy: card.state.busy !== null,
    monitor,
  })

  // A new screen starts at the top, as a new page would. Newer Chromium returns a promise from
  // `scrollTo`, which an effect must not return.
  useEffect(() => {
    window.scrollTo?.(0, 0)
  }, [route])

  const screen = (
    <main
      id="main"
      tabIndex={-1}
      // Keyed on the screen so each arrival plays the enter animation.
      key={route}
      // Tints the screen's accent to match its bar in the nav (see `data-tone` in index.css).
      data-tone={route}
      className={cn(
        'flex min-w-0 flex-1 flex-col pb-(--device-pad,0px)',
        moved && 'motion-safe:animate-enter',
      )}
    >
      <LoadBoundary>
        <Suspense fallback={<ScreenLoading />}>
          {route === 'home' && (
            <SetsScreen
              sets={sets}
              set={set}
              card={card}
              standings={standings}
              onOpenGuide={() => setScreenOpen(true)}
            />
          )}
          {route === 'samples' && <SamplesScreen card={card} sets={sets} set={set} />}
          {route === 'kit' && (
            <KitScreen
              set={set}
              monitor={monitor.state}
              subscribeMidi={monitor.actions.subscribe}
            />
          )}
          {route === 'patches' && (
            <PatchesScreen
              card={card}
              set={set}
              chosenPatch={chosenPatch}
              output={patchOutput}
              monitor={monitor}
              onChoosePatch={setChosenPatch}
            />
          )}
          {route === 'settings' && <ParamsScreen monitor={monitor} />}
          {route === 'effects' && <GatedScreen />}
        </Suspense>
      </LoadBoundary>
    </main>
  )

  return (
    <ToastRegion>
      {/* Home shows every Set error; an edit not applied is also said wherever it was made. */}
      {route !== 'home' && set.state.error?.action === 'conflict' && (
        <Toast tone="error" onDismiss={set.actions.clearError}>
          {t('sets.errorAction.conflict')} {errorMessage(t, set.state.error.code)}
        </Toast>
      )}
      <FirmwareToast monitor={monitor.state} />
      <UpdateNotice flush={set.actions.flush} />
      <div className="flex min-h-screen flex-col">
        <a
          href="#main"
          // Move focus without adding `#main` to the address.
          onClick={(event) => {
            event.preventDefault()
            document.getElementById('main')?.focus()
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:p-2"
        >
          {t('app.skip')}
        </a>
        <AppHeader
          monitor={monitor}
          deviceOpen={deviceOpen}
          onToggleDevice={() => setDeviceOpen(!deviceOpen)}
          screenOpen={screenOpen}
          onToggleScreen={() => setScreenOpen(!screenOpen)}
          soundOpen={soundOpen}
          onToggleSound={() => setSoundOpen(!soundOpen)}
          soundButtonRef={soundButton}
          settingsOpen={settingsOpen}
          onSettingsOpenChange={setSettingsOpen}
          card={card}
          sets={sets}
          set={set}
          standings={standings}
        />
        <AppNav route={route} monitor={monitor} onShowSettings={() => setSettingsOpen(true)} />
        <UnsupportedNotice />
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pt-6 pb-10">
          <LoadBoundary resetKey={route}>
            {importWanted ? (
              <Suspense fallback={<ScreenLoading />}>
                <ImportScope card={card} set={set} dropHere={importing} autoSlot={route === 'kit'}>
                  {screen}
                </ImportScope>
              </Suspense>
            ) : (
              screen
            )}
          </LoadBoundary>
        </div>
        <AppFooter route={route} onOpenLog={() => setLogOpen(true)} />
        <MidiLogDialog
          open={logOpen}
          log={monitor.log}
          input={
            monitor.state.inputs.find((input) => input.id === monitor.state.selectedId)?.name ?? ''
          }
          onClose={() => setLogOpen(false)}
        />
        {soundOpen && (
          <LoadBoundary floating>
            <Suspense fallback={null}>
              <SoundDesignWindow monitor={monitor} onClose={closeSound} />
            </Suspense>
          </LoadBoundary>
        )}
        {screenOpen && (
          <LoadBoundary floating>
            <Suspense fallback={null}>
              <ScreenMirrorWindow
                monitor={monitor}
                slots={set.state.info.slots}
                onClose={() => setScreenOpen(false)}
              />
            </Suspense>
          </LoadBoundary>
        )}
        {device.emulator && deviceOpen && (
          <VirtualMd7Panel md7={device.emulator.md7} onClose={() => setDeviceOpen(false)} />
        )}
      </div>
    </ToastRegion>
  )
}
