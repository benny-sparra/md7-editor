/** Screens addressed by the URL hash (`#samples`), so the query string keeps `?emulator=`. */
import { useCallback, useSyncExternalStore } from 'react'

const ROUTES = [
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

function read(): Route {
  const hash = globalThis.location?.hash.replace(/^#\/?/, '') ?? ''
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : DEFAULT_ROUTE
}

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): [Route, (route: Route) => void] {
  const route = useSyncExternalStore(subscribe, read, () => DEFAULT_ROUTE)
  const navigate = useCallback((next: Route) => {
    window.location.hash = next
  }, [])
  return [route, navigate]
}
