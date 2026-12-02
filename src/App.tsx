import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { CardScreen } from '@/components/card/card-screen'
import { GatedScreen } from '@/components/gated/gated-screen'
import { KitScreen } from '@/components/kit/kit-screen'
import { MonitorScreen } from '@/components/monitor/monitor-screen'
import { PatchesScreen } from '@/components/patches/patches-screen'
import { SamplesScreen } from '@/components/samples/samples-screen'
import { AppHeader } from '@/components/shell/app-header'
import { AppNav } from '@/components/shell/app-nav'
import { useRoute } from '@/components/shell/route'
import { UnsupportedNotice } from '@/components/shell/unsupported-notice'
import { VirtualMd7Panel } from '@/components/shell/virtual-md7-panel'
import { useCard } from '@/hooks/use-card'
import { useMonitor } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'

export default function App() {
  const { t } = useTranslation()
  const device = useDevice()
  const card = useCard()
  // The real device asks for MIDI from the monitor screen, so the browser doesn't prompt on load.
  const monitor = useMonitor({ autoConnect: device.kind === 'emulated' })
  const [route] = useRoute()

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
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:bg-surface focus:p-2"
      >
        {t('app.skip')}
      </a>
      <AppHeader card={card} monitor={monitor.state} />
      <UnsupportedNotice />
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 md:flex-row">
        <AppNav route={route} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1">
          {route === 'card' && <CardScreen card={card} />}
          {route === 'samples' && <SamplesScreen card={card} />}
          {route === 'kit' && <KitScreen card={card} monitor={monitor.state} />}
          {route === 'patches' && <PatchesScreen />}
          {route === 'monitor' && <MonitorScreen monitor={monitor} />}
          {(route === 'sound' || route === 'effects' || route === 'settings') && (
            <GatedScreen group={route} />
          )}
        </main>
      </div>
      {device.emulator && <VirtualMd7Panel md7={device.emulator.md7} />}
    </div>
  )
}
