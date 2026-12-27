import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { i18nReady } from './i18n'
import { DeviceProvider } from '@/lib/device/device-provider'
import { loadDevice } from '@/lib/device/load-device'
import { startPageViews } from '@/lib/device/page-views'
import App from './App.tsx'

startPageViews()

// The emulator, when on, loads as its own chunk alongside the locale.
void Promise.all([i18nReady, loadDevice()]).then(([, device]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <DeviceProvider device={device}>
        <App />
      </DeviceProvider>
    </StrictMode>,
  )
})
