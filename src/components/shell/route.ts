/**
 * Screens addressed by the URL path (`/samples`), so the query string keeps `?emulator=`. Home is
 * the root (`/`), and any path that isn't a screen opens it. The patch open in the Synth screen's
 * editor is in the query string too, so its address is one the host already serves. The host must serve the editor at each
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

/** The query parameter with the patch the Synth screen's editor is open on. */
const EDIT = 'edit'
/** Marks a history entry made by opening a patch from the list, which is then one step back. */
const FROM_LIST = 'md7:from-list'

/** The address's query string with `patch` open in the editor, or with none. */
function searchWith(patch: number | null) {
  const query = new URLSearchParams(window.location.search)
  query.delete(EDIT)
  if (patch !== null) query.set(EDIT, String(patch))
  const text = query.toString()
  return text && `?${text}`
}

/**
 * The number of the patch the address opens in the editor (`/patches?edit=12`), or null. It may be
 * a patch that doesn't exist.
 */
function currentPatchEdit(): number | null {
  if (currentRoute() !== 'patches') return null
  const value = new URLSearchParams(globalThis.location?.search ?? '').get(EDIT)
  return value !== null && /^\d{1,3}$/.test(value) ? Number(value) : null
}

export function usePatchEdit(): number | null {
  return useSyncExternalStore(subscribe, currentPatchEdit, currentPatchEdit)
}

/** Opens a patch in the editor. `replace` is for moving on from another that is open. */
export function openPatchEdit(patch: number, { replace = false } = {}) {
  // Asked twice before the screen has changed.
  if (currentPatchEdit() === patch) return
  const url = `${routeHref('patches')}${searchWith(patch)}`
  if (replace) window.history.replaceState(window.history.state, '', url)
  else {
    // The Synth screen puts the scroll back itself. The browser would do it before the screen has
    // changed, for the list's entry and for this one, which takes the setting from it.
    window.history.scrollRestoration = 'manual'
    window.history.pushState(FROM_LIST, '', url)
  }
  window.dispatchEvent(new Event(CHANGE))
}

/** Goes back to the list of patches, as the browser's Back button does. */
export function closePatchEdit() {
  if (window.history.state === FROM_LIST) window.history.back()
  else navigate('patches', { replace: true })
}

/** Moves to a screen, keeping the query string. `replace` leaves no history entry behind. */
export function navigate(route: Route, { replace = false } = {}) {
  const url = `${routeHref(route)}${searchWith(null)}`
  if (replace) window.history.replaceState(null, '', url)
  else {
    window.history.pushState(null, '', url)
    window.history.scrollRestoration = 'auto'
  }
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
