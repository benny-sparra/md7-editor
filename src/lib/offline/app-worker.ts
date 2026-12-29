/**
 * The page's side of offline use: registers the service worker (`service-worker.ts`) and says how
 * it stands. A new version is only ever reported. Nothing here reloads the page until `load`.
 */
import { ACTIVATE, OPENED } from './service-worker'

export interface OfflineState {
  /** Whether the editor opens with no connection. `off` where no worker is used. */
  status: 'off' | 'saving' | 'ready' | 'failed'
  /**
   * `waiting` when a newer version is here to be loaded, `taken-over` when another tab has loaded
   * it. This tab carries on as it is, on its own version's files.
   */
  update: 'none' | 'waiting' | 'taken-over'
}

/** A tab left open asks for a new version when it's come back to, at most this often. */
const CHECK_MS = 60 * 60 * 1000
/** How long the new worker may take to take over before the page is reloaded regardless. */
const TAKE_OVER_MS = 3000

export function createOffline(reload: () => void = () => globalThis.location.reload()) {
  let state: OfflineState = { status: 'off', update: 'none' }
  let workers: ServiceWorkerContainer | undefined
  let registration: ServiceWorkerRegistration | undefined
  let loading: Promise<void> | undefined
  const listeners = new Set<() => void>()

  const set = (next: Partial<OfflineState>) => {
    const changed = { ...state, ...next }
    if (changed.status === state.status && changed.update === state.update) return
    state = changed
    listeners.forEach((listener) => listener())
  }

  /** Reads where the registration has got to. */
  const read = ({ active, installing, waiting }: ServiceWorkerRegistration) => {
    if (active) set({ status: 'ready' })
    else set({ status: installing || waiting ? 'saving' : 'failed' })
    // The first worker of all also waits for a moment, with none before it.
    if (active && waiting && state.update === 'none') set({ update: 'waiting' })
  }

  const watch = (found: ServiceWorkerRegistration) => {
    const follow = () => {
      found.installing?.addEventListener('statechange', () => read(found))
      read(found)
    }
    found.addEventListener('updatefound', follow)
    follow()

    let checked = Date.now()
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - checked < CHECK_MS) return
      checked = Date.now()
      // With no connection there is nothing newer to find.
      found.update().catch(() => undefined)
    })
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },

    /** Registers the worker. Rejects nothing: without one the editor works, but only online. */
    async start(container: ServiceWorkerContainer | undefined) {
      if (!container) return
      workers = container
      let controlled = Boolean(container.controller)
      container.addEventListener('controllerchange', () => {
        // The first worker takes on the tabs already open, which isn't an update.
        if (controlled && !loading) set({ update: 'taken-over' })
        controlled = true
      })
      container.controller?.postMessage(OPENED)
      set({ status: 'saving' })
      try {
        registration = await container.register('/sw.js', { updateViaCache: 'none' })
        watch(registration)
      } catch {
        // Offline already, or the browser keeps no site data: an earlier worker may still serve us.
        set({ status: container.controller ? 'ready' : 'failed' })
      }
    },

    /** Loads the new version, which reloads the page. Save the user's edits first. */
    load(): Promise<void> {
      const takeOver = async () => {
        const waiting = registration?.waiting
        if (waiting && workers) {
          const container = workers
          await new Promise<void>((resolve) => {
            container.addEventListener('controllerchange', () => resolve(), { once: true })
            setTimeout(resolve, TAKE_OVER_MS)
            // A worker takes no target origin.
            // oxlint-disable-next-line unicorn/require-post-message-target-origin
            waiting.postMessage(ACTIVATE)
          })
        }
        reload()
      }
      return (loading ??= takeOver())
    },
  }
}

export const offline = createOffline()

/** Starts once the page has loaded, so keeping the files doesn't hold up showing it. */
export function startOffline(): void {
  // The dev server's files change under the same names, and a build can be made without a worker.
  if (import.meta.env.DEV || import.meta.env.VITE_OFFLINE === 'off') return
  const start = () => void offline.start(globalThis.navigator?.serviceWorker)
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}
