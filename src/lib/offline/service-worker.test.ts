import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ACTIVATE,
  OPENED,
  removeOffline,
  serveOffline,
  type OfflineBuild,
  type WorkerScope,
} from './service-worker'

const ORIGIN = 'https://editor.test'
const pathOf = (key: string | URL | Request) =>
  new URL(key instanceof Request ? key.url : key, ORIGIN).pathname

/** Cache Storage as the worker uses it, fetching from `site` as `addAll` does. */
class MemoryCaches {
  readonly held = new Map<string, Map<string, Response>>()
  readonly #site: (request: Request) => Promise<Response>
  constructor(site: (request: Request) => Promise<Response>) {
    this.#site = site
  }

  async open(name: string) {
    const entries = this.held.get(name) ?? new Map<string, Response>()
    this.held.set(name, entries)
    return {
      addAll: async (requests: Request[]) => {
        const found = await Promise.all(requests.map((request) => this.#site(request)))
        if (found.some(({ ok }) => !ok)) throw new TypeError('Request failed')
        requests.forEach((request, index) => entries.set(pathOf(request), found[index]!))
      },
      put: async (key: string, response: Response) => void entries.set(pathOf(key), response),
      keys: async () => [...entries.keys()].map((path) => new Request(ORIGIN + path)),
      delete: async (key: Request) => entries.delete(pathOf(key)),
    }
  }

  async match(key: string, { cacheName }: { cacheName?: string } = {}) {
    for (const [name, entries] of this.held) {
      if (cacheName !== undefined && name !== cacheName) continue
      const found = entries.get(pathOf(key))
      if (found) return found.clone()
    }
    return undefined
  }

  keys = async () => [...this.held.keys()]
  delete = async (name: string) => this.held.delete(name)
}

const build = (version: string, changes: Partial<OfflineBuild> = {}): OfflineBuild => ({
  version,
  files: [
    ['/', 'sha256-home'],
    ['/404', 'sha256-404'],
    ['/kit', 'sha256-kit'],
    [`/assets/${version}.js`, 'sha256-js'],
  ],
  moved: { '/card': '/', '/monitor': '/kit' },
  engine: ['/amy/new/amy.js'],
  ...changes,
})

/** A browser with one worker, and a site that names what it serves. */
function browser() {
  let online = true
  const broken = new Set<string>()
  const network = vi.fn(async (request: Request) => {
    if (!online) throw new TypeError('Failed to fetch')
    const path = pathOf(request)
    return new Response(`network ${path}`, {
      status: broken.has(path) ? 404 : 200,
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin' },
    })
  })
  const caches = new MemoryCaches(network)
  const listeners = new Map<string, (event: never) => void>()
  const registration = {
    installing: null as object | null,
    waiting: null as { postMessage: (message: unknown) => void } | null,
    unregister: vi.fn(async () => true),
  }
  const tabs: object[] = []
  const claim = vi.fn(async () => {})
  const skipWaiting = vi.fn(async () => {})
  const scope = {
    location: { origin: ORIGIN },
    caches,
    registration,
    clients: { matchAll: async () => tabs, claim },
    fetch: network,
    skipWaiting,
    addEventListener: (type: string, listener: (event: never) => void) =>
      listeners.set(type, listener),
  } as unknown as WorkerScope

  const run = async (type: string, fields: object = {}) => {
    const work: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    listeners.get(type)?.({
      ...fields,
      waitUntil: (promise: Promise<unknown>) => work.push(promise),
      respondWith: (promise: Promise<Response>) => (answer = promise),
    } as never)
    const response = await answer
    await Promise.all(work)
    return response
  }
  /** Asks for an address, as a page (`navigate`) or for one. Undefined when left to the network. */
  const get = (
    path: string,
    { navigate = false, reload = false, method = 'GET' } = {},
  ): Promise<Response | undefined> => {
    const request = new Request(new URL(path, ORIGIN), { method })
    if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' })
    if (reload) Object.defineProperty(request, 'isReloadNavigation', { value: true })
    return run('fetch', { request })
  }
  return {
    scope,
    caches,
    registration,
    tabs,
    claim,
    skipWaiting,
    network,
    broken,
    run,
    get,
    goOffline: () => (online = false),
    names: () => [...caches.held.keys()].sort(),
  }
}

let web: ReturnType<typeof browser>
beforeEach(() => {
  web = browser()
})

describe('serveOffline', () => {
  it('keeps every file when it installs, checking each against the build', async () => {
    serveOffline(web.scope, build('one'))
    await web.run('install')
    expect(web.network.mock.calls.map(([request]) => pathOf(request))).toEqual([
      '/',
      '/404',
      '/kit',
      '/assets/one.js',
    ])
    const requests = web.network.mock.calls.map(([request]) => request)
    expect(requests[0]).toMatchObject({
      integrity: 'sha256-home',
      cache: 'reload',
      redirect: 'error',
    })
    // Named for what it holds, so the copy the page has just loaded will do.
    expect(requests[3]!.cache).toBe('default')
    expect(web.skipWaiting).not.toHaveBeenCalled()
  })

  it('keeps nothing when a file is missing, as in the middle of a deployment', async () => {
    serveOffline(web.scope, build('one'))
    web.broken.add('/assets/one.js')
    await expect(web.run('install')).rejects.toThrow(TypeError)
    expect(web.names()).toEqual([])
  })

  describe('once installed', () => {
    beforeEach(async () => {
      serveOffline(web.scope, build('one'))
      await web.run('install')
      web.network.mockClear()
      web.goOffline()
    })

    it.each([
      ['/', '/'],
      ['/?emulator=1', '/'],
      ['/kit', '/kit'],
      ['/kit/', '/kit'],
      ['/card', '/'],
      ['/monitor', '/kit'],
    ])('opens %s offline, with its headers', async (address, page) => {
      const response = await web.get(address, { navigate: true })
      expect(await response!.text()).toBe(`network ${page}`)
      expect(response!.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin')
      expect(web.network).not.toHaveBeenCalled()
    })

    it('says an unknown address is not found', async () => {
      const response = await web.get('/constructor', { navigate: true })
      expect(response!.status).toBe(404)
      expect(await response!.text()).toBe('network /404')
    })

    it('leaves everything else to the network', async () => {
      expect(await web.get('https://cloudflareinsights.com/cdn-cgi/rum')).toBeUndefined()
      expect(await web.get('https://static.cloudflareinsights.com/beacon.min.js')).toBeUndefined()
      expect(await web.get('/cdn-cgi/rum', { method: 'POST' })).toBeUndefined()
      expect(await web.get('/cdn-cgi/trace')).toBeUndefined()
      expect(await web.get('/', { method: 'POST' })).toBeUndefined()
      expect(await web.get('/sw.js')).toBeUndefined()
    })
  })

  it('keeps the AMY engine from its first use, not before', async () => {
    serveOffline(web.scope, build('one'))
    await web.run('install')
    expect(web.names()).toEqual(['md7-app-one'])
    await web.get('/amy/new/amy.js')
    web.goOffline()
    expect(await (await web.get('/amy/new/amy.js'))!.text()).toBe('network /amy/new/amy.js')
    await expect(web.get('/amy/new/amy.wasm')).rejects.toThrow('Failed to fetch')
  })

  it('does not keep an engine file that is missing', async () => {
    serveOffline(web.scope, build('one'))
    web.broken.add('/amy/new/amy.js')
    expect((await web.get('/amy/new/amy.js'))!.status).toBe(404)
    expect(web.names()).toEqual([])
  })

  describe('replacing an older version', () => {
    beforeEach(async () => {
      const old = browser()
      serveOffline(old.scope, build('old', { engine: ['/amy/old/amy.js'] }))
      await old.run('install')
      await old.get('/amy/old/amy.js')
      for (const [name, entries] of old.caches.held) web.caches.held.set(name, entries)
      serveOffline(web.scope, build('new'))
      await web.run('install')
    })

    it('waits for the page to ask before it takes over', async () => {
      expect(web.skipWaiting).not.toHaveBeenCalled()
      await web.run('message', { data: 'anything else' })
      expect(web.skipWaiting).not.toHaveBeenCalled()
      await web.run('message', { data: ACTIVATE })
      expect(web.skipWaiting).toHaveBeenCalled()
    })

    it('drops the old files when no tab is open', async () => {
      await web.run('activate')
      expect(web.names()).toEqual(['md7-app-new', 'md7-engine'])
      expect(web.caches.held.get('md7-engine')!.size).toBe(0)
      expect(web.claim).toHaveBeenCalled()
    })

    it('still answers a tab on the old version, until it is gone', async () => {
      web.tabs.push({}, {})
      await web.run('activate')
      await web.run('message', { data: OPENED })
      web.goOffline()
      expect(await (await web.get('/assets/old.js'))!.text()).toBe('network /assets/old.js')
      // Only files named for their contents: a page itself is never an older one.
      expect(await (await web.get('/', { navigate: true }))!.text()).toBe('network /')

      web.tabs.pop()
      await web.run('message', { data: OPENED })
      expect(web.names()).toEqual(['md7-app-new', 'md7-engine'])
    })

    it('leaves alone the files of a version still on its way in', async () => {
      web.registration.installing = {}
      await web.run('message', { data: OPENED })
      expect(web.names()).toContain('md7-app-old')
    })
  })

  describe('with a newer version waiting', () => {
    const postMessage = vi.fn()
    beforeEach(async () => {
      postMessage.mockClear()
      serveOffline(web.scope, build('one'))
      await web.run('install')
      web.registration.waiting = { postMessage }
      web.tabs.push({})
    })

    it('moves to it when the only tab is reloaded', async () => {
      const response = await web.get('/kit', { navigate: true, reload: true })
      expect(postMessage).toHaveBeenCalledWith(ACTIVATE)
      expect(response!.headers.get('Refresh')).toBe('0')
    })

    it('stays when another tab is open, or the page is opened rather than reloaded', async () => {
      const opened = await web.get('/kit', { navigate: true })
      expect(await opened!.text()).toBe('network /kit')
      web.tabs.push({})
      const reloaded = await web.get('/kit', { navigate: true, reload: true })
      expect(await reloaded!.text()).toBe('network /kit')
      expect(postMessage).not.toHaveBeenCalled()
    })
  })
})

describe('removeOffline', () => {
  it('takes over at once, clears its caches and unregisters, answering nothing', async () => {
    await web.caches.open('md7-app-one')
    await web.caches.open('md7-engine')
    await web.caches.open('something-else')
    removeOffline(web.scope)
    await web.run('install')
    expect(web.skipWaiting).toHaveBeenCalled()
    await web.run('activate')
    expect(web.names()).toEqual(['something-else'])
    expect(web.registration.unregister).toHaveBeenCalled()
    expect(await web.get('/', { navigate: true })).toBeUndefined()
  })
})
