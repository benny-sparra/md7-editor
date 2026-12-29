import { StrictMode, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { i18nReady } from './i18n'
import { DeviceProvider } from '@/lib/device/device-provider'
import { loadDevice } from '@/lib/device/load-device'
import { startPageViews } from '@/lib/device/page-views'
import { startOffline } from '@/lib/offline/app-worker'
import { LoadBoundary } from '@/components/shell/load-boundary'
import { currentRoute } from '@/components/shell/route'
import { preloadScreen } from '@/components/shell/screens'
import App from './App.tsx'

startPageViews()
startOffline()

const root = document.getElementById('root')!

/**
 * Hands the page over from the first frame in the HTML, whose controls do nothing and so are inert,
 * in the same moment the app takes its place.
 */
function FirstFrameEnd() {
  useLayoutEffect(() => {
    root.inert = false
    document.documentElement.removeAttribute('data-first-frame')
  }, [])
  return null
}

/**
 * Once the first frame in the HTML is on screen, so scripts that arrive early don't hold it up. A
 * tab in the background paints nothing, so there it doesn't wait.
 */
const framePainted = new Promise<void>((resolve) => {
  if (document.hidden) resolve()
  else requestAnimationFrame(() => setTimeout(resolve))
})

// The locale, the emulator when it's on, and the screen the address asks for each load as their own
// chunk. What is drawn then takes the place of the first frame in the HTML (src/prerender.tsx).
void Promise.all([i18nReady, loadDevice(), preloadScreen(currentRoute()), framePainted]).then(
  ([, device]) => {
    createRoot(root).render(
      <StrictMode>
        <FirstFrameEnd />
        <DeviceProvider device={device}>
          <LoadBoundary>
            <App />
          </LoadBoundary>
        </DeviceProvider>
      </StrictMode>,
    )
  },
)
