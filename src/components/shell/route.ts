/**
 * Screens addressed by the URL path (`/samples`), so the query string keeps `?emulator=`. The host
 * must serve the editor at each screen's path: Vite's servers do, and on Cloudflare
 * `public/_redirects` lists them.
 */
import { useEffect, useSyncExternalStore } from 'react'

export const ROUTES = [
  'sets',
  'card',
  'samples',
  'kit',
  'patches',
  'monitor',
  'sound',
  'effects',
  'settings',
] as const
export type Route = (typeof ROUTES)[number]

const DEFAULT_ROUTE: Route = 'card'
const BASE = import.meta.env.BASE_URL
const CHANGE = 'md7:route'

function parse(segment: string): Route | undefined {
  const name = segment.replace(/^\/+|\/+$/g, '')
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : undefined
}

function read(): Route {
  const path = globalThis.location?.pathname ?? ''
  return parse(path.startsWith(BASE) ? path.slice(BASE.length) : path) ?? DEFAULT_ROUTE
}

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener)
  window.addEventListener(CHANGE, listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener(CHANGE, listener)
  }
}

export function routeHref(route: Route): string {
  return `${BASE}${route}`
}

/** Moves to a screen, keeping the query string. `replace` leaves no history entry behind. */
export function navigate(route: Route, { replace = false } = {}) {
  const url = `${routeHref(route)}${window.location.search}`
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  window.dispatchEvent(new Event(CHANGE))
}

export function useRoute(): [Route, typeof navigate] {
  const route = useSyncExternalStore(subscribe, read, () => DEFAULT_ROUTE)
  // Old `#patches` links still work: they move to `/patches`.
  useEffect(() => {
    const legacy = parse(window.location.hash.replace(/^#/, ''))
    if (legacy) navigate(legacy, { replace: true })
  }, [])
  return [route, navigate]
}
