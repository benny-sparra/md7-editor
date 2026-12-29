/**
 * Screens addressed by the URL path (`/samples`), so the query string keeps `?emulator=`. Home is
 * the root (`/`), and any path that isn't a screen opens it. The host must serve the editor at each
 * other screen's path: Vite's servers do, and on Cloudflare `public/_redirects` lists them.
 */
import { useEffect, useSyncExternalStore, type MouseEvent } from 'react'

const ROUTES = [
  'home',
  // The old Card screen's address, kept so links to it land on Home.
  'card',
  'samples',
  'kit',
  'patches',
  'monitor',
  // The old Sound screen's address, kept so links to it open its window over Synth (`/patches`).
  'sound',
  'effects',
  'settings',
] as const
export type Route = (typeof ROUTES)[number]

const HOME: Route = 'home'

/** The screens in the nav, in order: each one's place is the detent its knob points at. */
export const NAV_ROUTES = ['home', 'kit', 'samples', 'patches'] as const satisfies readonly Route[]

/** The screens with a path of their own: all but Home, which is the root. */
export const SCREEN_PATHS = ROUTES.filter((route) => route !== HOME)
const BASE = import.meta.env.BASE_URL
const CHANGE = 'md7:route'

function parse(segment: string): Route | undefined {
  const name = segment.replace(/^\/+|\/+$/g, '')
  return (SCREEN_PATHS as readonly string[]).includes(name) ? (name as Route) : undefined
}

/** The screen the address asks for. */
export function currentRoute(): Route {
  const path = globalThis.location?.pathname ?? ''
  return parse(path.startsWith(BASE) ? path.slice(BASE.length) : path) ?? HOME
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
  return route === HOME ? BASE : `${BASE}${route}`
}

/** Moves to a screen, keeping the query string. `replace` leaves no history entry behind. */
export function navigate(route: Route, { replace = false } = {}) {
  const url = `${routeHref(route)}${window.location.search}`
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  window.dispatchEvent(new Event(CHANGE))
}

/** A link's click handler: plain clicks switch screens in place; modified clicks open a new tab. */
export function followLink(event: MouseEvent<HTMLAnchorElement>, route: Route) {
  const { button, metaKey, ctrlKey, shiftKey, altKey } = event
  if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey) return
  event.preventDefault()
  navigate(route)
}

export function useRoute(): [Route, typeof navigate] {
  const route = useSyncExternalStore(subscribe, currentRoute, currentRoute)
  // Old `#patches` links still work: they move to `/patches`.
  useEffect(() => {
    const legacy = parse(window.location.hash.replace(/^#/, ''))
    if (legacy) navigate(legacy, { replace: true })
  }, [])
  return [route, navigate]
}
