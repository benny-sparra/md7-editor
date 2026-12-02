import { Suspense, lazy, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AppFooter } from '@/components/shell/app-footer'
import { AppHeader } from '@/components/shell/app-header'
import { AppNav } from '@/components/shell/app-nav'
import { MidiLogDialog } from '@/components/shell/midi-log-dialog'
import { useRoute } from '@/components/shell/route'
import { UnsupportedNotice } from '@/components/shell/unsupported-notice'
import { VirtualMd7Panel } from '@/components/shell/virtual-md7-panel'
import { useCard } from '@/hooks/use-card'
import { useMonitor } from '@/hooks/use-monitor'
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
const MonitorWindow = lazy(() =>
  import('@/components/monitor/monitor-window').then((m) => ({ default: m.MonitorWindow })),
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
  const card = useCard()
  // The real device asks for MIDI from the monitor window, so the browser doesn't prompt on load.
  const monitor = useMonitor({ autoConnect: device.kind === 'emulated' })
  const [route, navigate] = useRoute()
  const [logOpen, setLogOpen] = useState(false)
  const [monitorOpen, setMonitorOpen] = useState(false)

  // The monitor was a screen; old `#monitor` links open its window over the Card screen.
  useEffect(() => {
    if (route !== 'monitor') return
    setMonitorOpen(true)
    navigate('card')
  }, [route, navigate])
  // The virtual MD-7 floats over the screen, so it starts closed on phone-sized windows.
  const [deviceOpen, setDeviceOpen] = useState(
    () => window.matchMedia?.('(min-width: 768px)').matches ?? true,
  )

  // A new screen starts at the top, as a new page would. Newer Chromium returns a promise from
  // `scrollTo`, which an effect must not return.
  useEffect(() => {
    window.scrollTo?.(0, 0)
  }, [route])

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        // The hash names the screen, so move focus without changing it.
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:p-2"
      >
        {t('app.skip')}
      </a>
      <AppHeader
        card={card}
        monitor={monitor.state}
        deviceOpen={deviceOpen}
        onToggleDevice={() => setDeviceOpen(!deviceOpen)}
        monitorOpen={monitorOpen}
        onToggleMonitor={() => setMonitorOpen(!monitorOpen)}
      />
      <UnsupportedNotice />
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-6 pb-10 md:flex-row">
        <AppNav route={route} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-(--device-pad,0px)">
          <Suspense fallback={<ScreenLoading />}>
            {route === 'card' && <CardScreen card={card} />}
            {route === 'samples' && <SamplesScreen card={card} />}
            {route === 'kit' && <KitScreen card={card} monitor={monitor.state} />}
            {route === 'patches' && <PatchesScreen />}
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
      {monitorOpen && (
        <Suspense fallback={null}>
          <MonitorWindow monitor={monitor} onClose={() => setMonitorOpen(false)} />
        </Suspense>
      )}
      {device.emulator && deviceOpen && (
        <VirtualMd7Panel md7={device.emulator.md7} onClose={() => setDeviceOpen(false)} />
      )}
    </div>
  )
}
