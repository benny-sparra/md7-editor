/**
 * Draws each screen's first frame at build time, for `scripts/prerender.ts` to put in that screen's
 * HTML: the page then shows its header and headings before any script arrives. `main.tsx` replaces
 * it with the same frame, drawn live. Only the build runs this; it isn't in the bundle.
 */
import i18n from 'i18next'
import { prerender } from 'react-dom/static'

import App from '@/App'
import { NAV_ROUTES, routeHref, type Route } from '@/components/shell/route'
import { preloadScreen } from '@/components/shell/screens'
import { i18nReady } from '@/i18n'
import { fallbackLocale } from '@/i18n/locale'
import { DeviceProvider } from '@/lib/device/device-provider'
import { createRealDevice } from '@/lib/device/real-device'

/** The screens with an address of their own; `public/_redirects` sends the old addresses to them. */
export const PRERENDERED_ROUTES: readonly Route[] = [...NAV_ROUTES, 'effects', 'settings']

export async function renderScreen(route: Route): Promise<string> {
  await Promise.all([i18nReady, preloadScreen(route)])
  // Node reports the build machine's language, which the page mustn't depend on.
  await i18n.changeLanguage(fallbackLocale)
  // Node has no `location`, which is where the app reads its screen from.
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { pathname: routeHref(route), search: '', hash: '' },
  })
  // Node can't open a card folder, so the frame holds the notice that says so. `public/first-frame.js`
  // hides it in browsers that can.
  let failure: unknown
  const { prelude } = await prerender(
    <DeviceProvider device={createRealDevice()}>
      <App />
    </DeviceProvider>,
    {
      // React would leave out whatever threw and carry on, publishing a page with a hole in it.
      onError: (error) => {
        failure ??= error
      },
      // Everything in its place: a larger page would otherwise be put together by inline scripts,
      // which the security policy blocks.
      progressiveChunkSize: Number.POSITIVE_INFINITY,
    },
  )
  const html = await new Response(prelude).text()
  if (failure) throw failure
  if (html.includes('<script')) throw new Error(`The first frame of ${route} holds a script`)
  return html
}
