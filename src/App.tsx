import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AppFooter } from '@/components/shell/app-footer'
import { AppHeader } from '@/components/shell/app-header'
import { AppNav } from '@/components/shell/app-nav'
import { MidiLogDialog } from '@/components/shell/midi-log-dialog'
import { useRoute } from '@/components/shell/route'
import { UnsupportedNotice } from '@/components/shell/unsupported-notice'
import { VirtualMd7Panel } from '@/components/shell/virtual-md7-panel'
import { useCard } from '@/hooks/use-card'
import { useSet } from '@/hooks/use-set'
import { useSets } from '@/hooks/use-sets'
import { useMonitor } from '@/hooks/use-monitor'
import { useTurningFavicon } from '@/hooks/use-turning-favicon'
import { useDevice } from '@/lib/device/device-provider'

// Each screen is its own chunk, loaded when first visited, so the main chunk stays small.
const CardScreen = lazy(() =>
  import('@/components/card/card-screen').then((m) => ({ default: m.CardScreen })),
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
  // The real device asks for MIDI from the Kit screen, so the browser doesn't prompt on load.
  const monitor = useMonitor({ autoConnect: device.kind === 'emulated' })
  useTurningFavicon(monitor.state.connection === 'connected')
  const [route, navigate] = useRoute()
  const [logOpen, setLogOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // The emulator opens its demo card straight away, so there is something to edit on arrival.
  // The ref stops Strict Mode's second effect run opening it twice.
  const autoOpened = useRef(false)
  const { open: openCard } = card.actions
  useEffect(() => {
    if (device.kind !== 'emulated' || autoOpened.current) return
    autoOpened.current = true
    void openCard()
  }, [device.kind, openCard])

  // SET4 replaces this with the Card screen's "Import as new Set" offer. Until then a card opened
  // while no Set is active is imported, so the Samples and Kit screens have a Set to edit.
  const { importAsSet } = card.actions
  const cardReady = card.state.status === 'ready' && card.state.busy === null
  const noSet = sets.state.status === 'ready' && sets.state.activeId === null
  const imported = useRef<string | null>(null)
  useEffect(() => {
    const label = card.state.label
    if (!cardReady || !noSet || label === null || imported.current === label) return
    imported.current = label
    void importAsSet()
  }, [cardReady, noSet, card.state.label, importAsSet])

  // The monitor screen is gone (its link is in the editor settings); old `/monitor` links go to Kit.
  useEffect(() => {
    if (route === 'monitor') navigate('kit', { replace: true })
  }, [route, navigate])
  // The virtual MD-7 floats over the screen, so it starts closed; the header button opens it.
  const [deviceOpen, setDeviceOpen] = useState(false)

  // A new screen starts at the top, as a new page would. Newer Chromium returns a promise from
  // `scrollTo`, which an effect must not return.
  useEffect(() => {
    window.scrollTo?.(0, 0)
  }, [route])

  return (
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
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
        card={card}
        set={set}
      />
      <AppNav route={route} />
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
            {route === 'card' && <CardScreen card={card} set={set} />}
            {route === 'samples' && <SamplesScreen card={card} set={set} />}
            {route === 'kit' && (
              <KitScreen
                card={card}
                set={set}
                monitor={monitor.state}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}
            {route === 'patches' && <PatchesScreen card={card} set={set} />}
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
        onClose={() => setLogOpen(false)}
      />
      {device.emulator && deviceOpen && (
        <VirtualMd7Panel md7={device.emulator.md7} onClose={() => setDeviceOpen(false)} />
      )}
    </div>
  )
}
