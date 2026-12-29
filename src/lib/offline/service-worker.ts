/**
 * The service worker that lets the editor open with no connection. `scripts/offline.ts` bundles it
 * as `/sw.js` and gives it the build's file list; `app-worker.ts` is the page's side of it.
 *
 * Each version of the site has its own worker and its own cache, filled in one go when the worker
 * installs, and a page is only ever answered from one of them. A new version waits until every tab
 * is closed, the user asks for it (`ACTIVATE`), or the only tab is reloaded. Tabs still open on the
 * old one then keep getting its files, as its cache stays until they have gone.
 *
 * Later versions of the page and the worker have to understand each other, so don't change what the
 * messages mean or how the caches are named.
 */

/** What the build tells its worker. */
export interface OfflineBuild {
  /** Differs between any two builds that aren't the same files. */
  version: string
  /** Every file kept for offline use: its address and its `integrity`. */
  files: readonly (readonly [path: string, integrity: string])[]
  /** Old addresses, with the page that answers each (`public/_redirects`). */
  moved: Readonly<Record<string, string>>
  /** The AMY engine's files, kept once a patch has been played. */
  engine: readonly string[]
}

/** From the page: take over from the version before. */
export const ACTIVATE = 'activate'
/** From the page: it has opened, so older versions' files may no longer be needed. */
export const OPENED = 'opened'

const APP_CACHE = 'md7-app-'
const ENGINE_CACHE = 'md7-engine'

/** The part of `ServiceWorkerGlobalScope` used here: the project's types are the page's. */
interface ExtendableEvent extends Event {
  waitUntil(work: Promise<unknown>): void
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request & { readonly isReloadNavigation?: boolean }
  respondWith(response: Promise<Response>): void
}
interface WorkerEvents {
  install: ExtendableEvent
  activate: ExtendableEvent
  message: ExtendableEvent & { readonly data: unknown }
  fetch: FetchEvent
}
export interface WorkerScope {
  readonly location: { readonly origin: string }
  readonly caches: CacheStorage
  readonly registration: Pick<ServiceWorkerRegistration, 'installing' | 'waiting' | 'unregister'>
  readonly clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly unknown[]>
    claim(): Promise<void>
  }
  fetch(request: Request): Promise<Response>
  skipWaiting(): Promise<void>
  addEventListener<Name extends keyof WorkerEvents>(
    type: Name,
    listener: (event: WorkerEvents[Name]) => void,
  ): void
}

/** A response's `Vary` is about the network; each cache holds one answer per address. */
const MATCH = { ignoreVary: true }

const openTabs = async (scope: WorkerScope) =>
  (await scope.clients.matchAll({ type: 'window', includeUncontrolled: true })).length

export function serveOffline(scope: WorkerScope, build: OfflineBuild): void {
  const { caches, registration } = scope
  const current = APP_CACHE + build.version
  const files = new Set(build.files.map(([path]) => path))
  const moved = new Map(Object.entries(build.moved))

  /** Fetches every file, or none: one that is missing or from another deployment fails the lot. */
  const install = async () => {
    const cache = await caches.open(current)
    try {
      await cache.addAll(
        build.files.map(
          ([path, integrity]) =>
            new Request(new URL(path, scope.location.origin), {
              integrity,
              redirect: 'error',
              // Files in assets/ are named for what they hold. The rest change under the same name.
              cache: path.startsWith('/assets/') ? 'default' : 'reload',
            }),
        ),
      )
    } catch (error) {
      await caches.delete(current)
      throw error
    }
  }

  /** Deletes other versions' files, unless more than `tabs` are open and may be using them. */
  const prune = async (tabs: number) => {
    const names = await caches.keys()
    // A version on its way in has a cache too, and it isn't an old one.
    if (registration.installing || registration.waiting || (await openTabs(scope)) > tabs) return
    await Promise.all(
      names
        .filter((name) => name.startsWith(APP_CACHE) && name !== current)
        .map((name) => caches.delete(name)),
    )
    if (!names.includes(ENGINE_CACHE)) return
    const engine = await caches.open(ENGINE_CACHE)
    const kept = await engine.keys()
    await Promise.all(
      kept
        .filter(({ url }) => !build.engine.includes(new URL(url).pathname))
        .map((request) => engine.delete(request)),
    )
  }

  const fromApp = (path: string) => caches.match(path, { ...MATCH, cacheName: current })

  const openPage = async ({ request }: FetchEvent, path: string): Promise<Response> => {
    // Reloading the only tab moves it to the version that is waiting, as closing it would. This is
    // also the way out of a release too broken to offer its own update. The waiting worker can't
    // take over until this answer is given, so the answer is to ask again.
    const { waiting } = registration
    if (waiting && request.isReloadNavigation && (await openTabs(scope)) <= 1) {
      // A worker takes no target origin.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      waiting.postMessage(ACTIVATE)
      return new Response('', { headers: { 'Content-Type': 'text/html', Refresh: '0' } })
    }
    const address = path.replace(/\/+$/, '') || '/'
    const page = moved.get(address) ?? address
    const kept = files.has(page) ? await fromApp(page) : undefined
    if (kept) return kept
    try {
      return await scope.fetch(request)
    } catch (error) {
      const missing = await fromApp('/404')
      if (!missing) throw error
      return new Response(missing.body, { status: 404, headers: missing.headers })
    }
  }

  /** AMY's folder is named for its version, so whatever is kept is right for any page. */
  const openEngine = async (event: FetchEvent, path: string): Promise<Response> => {
    const kept = await caches.match(path, { ...MATCH, cacheName: ENGINE_CACHE })
    if (kept) return kept
    const response = await scope.fetch(event.request)
    if (response.status === 200) {
      const copy = response.clone()
      const keep = async () => (await caches.open(ENGINE_CACHE)).put(path, copy)
      // With no room left it plays all the same, and is fetched again next time.
      event.waitUntil(keep().catch(() => undefined))
    }
    return response
  }

  scope.addEventListener('install', (event) => event.waitUntil(install()))

  scope.addEventListener('activate', (event) => {
    event.waitUntil(prune(0).then(() => scope.clients.claim()))
  })

  scope.addEventListener('message', (event) => {
    if (event.data === ACTIVATE) event.waitUntil(scope.skipWaiting())
    if (event.data === OPENED) event.waitUntil(prune(1))
  })

  // Anything not answered here goes to the network as if there were no worker: other origins (page
  // view reports among them), anything but a GET, and addresses this build doesn't know.
  scope.addEventListener('fetch', (event) => {
    const { request } = event
    const { origin, pathname } = new URL(request.url)
    if (request.method !== 'GET' || origin !== scope.location.origin) return
    if (request.mode === 'navigate') {
      event.respondWith(openPage(event, pathname))
    } else if (files.has(pathname)) {
      event.respondWith(fromApp(pathname).then((kept) => kept ?? scope.fetch(request)))
    } else if (pathname.startsWith('/assets/')) {
      // From a tab still on an older version. The name says what the file holds, so any copy will do.
      event.respondWith(caches.match(pathname, MATCH).then((kept) => kept ?? scope.fetch(request)))
    } else if (pathname.startsWith('/amy/')) {
      event.respondWith(openEngine(event, pathname))
    }
  })
}

/**
 * The worker that replaces the one above to take it out of people's browsers, with its caches, after
 * a bad release (docs/deployment.md). It takes over at once and answers nothing, so the site then
 * comes from the network. The user's own data isn't in these caches.
 */
export function removeOffline(scope: WorkerScope): void {
  const { caches, clients, registration } = scope
  const remove = async () => {
    const names = await caches.keys()
    await Promise.all(
      names
        .filter((name) => name.startsWith(APP_CACHE) || name === ENGINE_CACHE)
        .map((name) => caches.delete(name)),
    )
    // Open tabs stop asking the old worker now, rather than when they are next loaded.
    await clients.claim()
    await registration.unregister()
  }
  scope.addEventListener('install', (event) => event.waitUntil(scope.skipWaiting()))
  scope.addEventListener('activate', (event) => event.waitUntil(remove()))
}
