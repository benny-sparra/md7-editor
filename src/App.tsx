import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AppFooter } from '@/components/shell/app-footer'
import { AppHeader } from '@/components/shell/app-header'
import { AppNav } from '@/components/shell/app-nav'
import type { ScreenWindowView } from '@/components/screen/screen-mirror-window'
import { MidiLogDialog } from '@/components/shell/midi-log-dialog'
import { useRoute } from '@/components/shell/route'
import { UnsupportedNotice } from '@/components/shell/unsupported-notice'
import { VirtualMd7Panel } from '@/components/shell/virtual-md7-panel'
import { ToastRegion } from '@/components/ui/toast'
import { useCard } from '@/hooks/use-card'
import { useSet } from '@/hooks/use-set'
import { useSets } from '@/hooks/use-sets'
import { useMonitor } from '@/hooks/use-monitor'
import { useTurningFavicon } from '@/hooks/use-turning-favicon'
import { useDevice } from '@/lib/device/device-provider'
import type { KeyboardPatch } from '@/components/patches/patch-keyboard'

// Each screen is its own chunk, loaded when first visited, so the main chunk stays small.
const SetsScreen = lazy(() =>
  import('@/components/sets/sets-screen').then((m) => ({ default: m.SetsScreen })),
)
const SamplesScreen = lazy(() =>
  import('@/components/samples/samples-screen').then((m) => ({ default: m.SamplesScreen })),
)
const KitScreen = lazy(() =>
  import('@/components/kit/kit-screen').then((m) => ({ default: m.KitScreen })),
)
const PatchesScreen = lazy(() =>
  import('@/components/patches/patches-screen').then((m) => ({ default: m.PatchesScreen })),
)
const ScreenMirrorWindow = lazy(() =>
  import('@/components/screen/screen-mirror-window').then((m) => ({
    default: m.ScreenMirrorWindow,
  })),
)
const PatchKeyboard = lazy(() =>
  import('@/components/patches/patch-keyboard').then((m) => ({ default: m.PatchKeyboard })),
)
const GatedScreen = lazy(() =>
  import('@/components/gated/gated-screen').then((m) => ({ default: m.GatedScreen })),
)

function ScreenLoading() {
  const { t } = useTranslation()
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t('app.loadingScreen')}
    </p>
  )
}

export default function App() {
  const { t } = useTranslation()
  const device = useDevice()
  const sets = useSets()
  const set = useSet(sets)
  const card = useCard(sets.actions)
  // The real device waits for Connect MIDI unless access was granted before, so the browser
  // doesn't prompt on load.
  const monitor = useMonitor({ autoConnect: device.kind === 'emulated' })
  useTurningFavicon(monitor.state.connection === 'connected')
  const [route, navigate] = useRoute()
  const [logOpen, setLogOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // A first visit starts with a set matching a new MD-7 (no samples, an empty kit), so every
  // screen works before the user has to learn what a set is. Only checked once, on load: deleting
  // the last set leaves none until the next visit.
  const checkedForSets = useRef(false)
  const { status: setsStatus, sets: setList, error: setsError } = sets.state
  const { create: createSet } = sets.actions
  useEffect(() => {
    if (setsStatus !== 'ready' || checkedForSets.current) return
    checkedForSets.current = true
    // A list that couldn't be read looks empty, but isn't known to be.
    if (setList.length === 0 && !setsError) void createSet(t('sets.firstName'))
  }, [setsStatus, setList, setsError, createSet, t])

  // The emulator opens its demo card straight away, so there is something to edit on arrival.
  // The ref stops Strict Mode's second effect run opening it twice.
  const autoOpened = useRef(false)
  const { open: openCard } = card.actions
  useEffect(() => {
    if (device.kind !== 'emulated' || autoOpened.current) return
    autoOpened.current = true
    void openCard()
  }, [device.kind, openCard])

  // The monitor screen is gone (its link is in the editor settings); old `/monitor` links go to Kit.
  // The card lives on Home now, so old `/card` links go there.
  useEffect(() => {
    if (route === 'monitor') navigate('kit', { replace: true })
    if (route === 'card') navigate('home', { replace: true })
  }, [route, navigate])
  // The virtual MD-7 floats over the screen, so it starts closed; the header button opens it.
  const [deviceOpen, setDeviceOpen] = useState(false)
  // The MD-7 screen mirror floats too, and only talks to the device once Connect is pressed.
  // It holds the tab shown, or null while closed.
  const [screenView, setScreenView] = useState<ScreenWindowView | null>(null)

  // The keyboard floats over every screen, playing the patch last chosen on Patches.
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [keyboardPatch, setKeyboardPatch] = useState<KeyboardPatch | null>(null)
  const keyboardButton = useRef<HTMLButtonElement>(null)
  const closeKeyboard = () => {
    setKeyboardOpen(false)
    keyboardButton.current?.focus()
  }

  // A new screen starts at the top, as a new page would. Newer Chromium returns a promise from
  // `scrollTo`, which an effect must not return.
  useEffect(() => {
    window.scrollTo?.(0, 0)
  }, [route])

  return (
    <ToastRegion>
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
          keyboardOpen={keyboardOpen}
          onToggleKeyboard={() => setKeyboardOpen(!keyboardOpen)}
          keyboardButtonRef={keyboardButton}
          deviceOpen={deviceOpen}
          onToggleDevice={() => setDeviceOpen(!deviceOpen)}
          screenOpen={screenView !== null}
          onToggleScreen={() => setScreenView(screenView ? null : 'live')}
          settingsOpen={settingsOpen}
          onSettingsOpenChange={setSettingsOpen}
          card={card}
          sets={sets}
          set={set}
        />
        <AppNav
          route={route}
          learnOpen={screenView === 'learn'}
          onToggleLearn={() => setScreenView(screenView === 'learn' ? null : 'learn')}
        />
        <UnsupportedNotice />
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pt-6 pb-10">
          <main
            id="main"
            tabIndex={-1}
            // Keyed on the screen so each arrival plays the enter animation.
            key={route}
            // Tints the screen's accent to match its bar in the nav (see `data-tone` in index.css).
            data-tone={route}
            className="flex min-w-0 flex-1 flex-col pb-(--device-pad,0px) motion-safe:animate-enter"
          >
            <Suspense fallback={<ScreenLoading />}>
              {route === 'home' && <SetsScreen sets={sets} set={set} card={card} />}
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
                  monitor={monitor.state}
                  subscribeMidi={monitor.actions.subscribe}
                  onKeyboardPatch={setKeyboardPatch}
                />
              )}
              {(route === 'sound' || route === 'effects' || route === 'settings') && (
                <GatedScreen group={route} />
              )}
            </Suspense>
          </main>
        </div>
        <AppFooter onOpenLog={() => setLogOpen(true)} />
        <MidiLogDialog
          open={logOpen}
          log={monitor.state.monitor.log}
          input={
            monitor.state.inputs.find((input) => input.id === monitor.state.selectedId)?.name ?? ''
          }
          onClose={() => setLogOpen(false)}
        />
        {keyboardOpen && (
          <Suspense fallback={null}>
            <PatchKeyboard
              patch={keyboardPatch}
              monitor={monitor.state}
              subscribeMidi={monitor.actions.subscribe}
              onClose={closeKeyboard}
            />
          </Suspense>
        )}
        {screenView && (
          <Suspense fallback={null}>
            <ScreenMirrorWindow
              view={screenView}
              onViewChange={setScreenView}
              onClose={() => setScreenView(null)}
            />
          </Suspense>
        )}
        {device.emulator && deviceOpen && (
          <VirtualMd7Panel md7={device.emulator.md7} onClose={() => setDeviceOpen(false)} />
        )}
      </div>
    </ToastRegion>
  )
}
