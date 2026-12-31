// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createOffline } from './app-worker'
import { ACTIVATE, OPENED } from './service-worker'

class FakeWorker extends EventTarget {
  postMessage = vi.fn()
}

class FakeRegistration extends EventTarget {
  active: FakeWorker | null = null
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  update = vi.fn(async () => {})

  /** A new worker starts to install. */
  find() {
    this.installing = new FakeWorker()
    this.dispatchEvent(new Event('updatefound'))
  }
  move(from: 'installing' | 'waiting', to: 'waiting' | 'active' | null) {
    const worker = this[from]!
    this[from] = null
    if (to) this[to] = worker
    worker.dispatchEvent(new Event('statechange'))
  }
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null
  registration = new FakeRegistration()
  register = vi.fn(async () => this.registration)
  changeController() {
    this.controller = new FakeWorker()
    this.dispatchEvent(new Event('controllerchange'))
  }
}

let container: FakeContainer
const reload = vi.fn()
const start = async () => {
  const offline = createOffline(reload)
  await offline.start(container as unknown as ServiceWorkerContainer)
  return offline
}

/** A browser that has opened the editor before. */
const returning = () => {
  container.controller = new FakeWorker()
  container.registration.active = container.controller
}

beforeEach(() => {
  container = new FakeContainer()
  reload.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('offline', () => {
  it('stays off where the browser has no service workers', async () => {
    const offline = createOffline(reload)
    await offline.start(undefined)
    expect(offline.getState()).toEqual({ status: 'off', update: 'none' })
  })

  it('says when the first visit has been kept, without calling it an update', async () => {
    const offline = await start()
    const { registration } = container
    expect(container.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' })
    registration.find()
    expect(offline.getState().status).toBe('saving')
    registration.move('installing', 'waiting')
    expect(offline.getState()).toEqual({ status: 'saving', update: 'none' })
    registration.move('waiting', 'active')
    container.changeController()
    expect(offline.getState()).toEqual({ status: 'ready', update: 'none' })
  })

  it('says when the files couldn’t be kept', async () => {
    const offline = await start()
    container.registration.find()
    container.registration.move('installing', null)
    expect(offline.getState().status).toBe('failed')
  })

  it('is still ready when registering fails with a worker already here', async () => {
    returning()
    container.register.mockRejectedValue(new TypeError('offline'))
    expect((await start()).getState()).toEqual({ status: 'ready', update: 'none' })
  })

  it('reports a new version and loads it only when asked', async () => {
    returning()
    const listener = vi.fn()
    const offline = await start()
    expect(container.controller!.postMessage).toHaveBeenCalledWith(OPENED)
    offline.subscribe(listener)
    container.registration.find()
    container.registration.move('installing', 'waiting')
    expect(offline.getState()).toEqual({ status: 'ready', update: 'waiting' })
    expect(listener).toHaveBeenCalledTimes(1)
    const { waiting } = container.registration
    expect(waiting!.postMessage).not.toHaveBeenCalled()

    const loaded = offline.load()
    void offline.load()
    expect(waiting!.postMessage).toHaveBeenCalledExactlyOnceWith(ACTIVATE)
    expect(reload).not.toHaveBeenCalled()
    container.changeController()
    await loaded
    expect(reload).toHaveBeenCalledTimes(1)
    expect(offline.getState().update).toBe('waiting')
  })

  it('reloads anyway when the new worker doesn’t take over', async () => {
    vi.useFakeTimers()
    returning()
    container.registration.waiting = new FakeWorker()
    const offline = await start()
    const loaded = offline.load()
    await vi.advanceTimersByTimeAsync(3000)
    await loaded
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('says so, and doesn’t reload, when another tab loads the new version', async () => {
    returning()
    const offline = await start()
    container.changeController()
    expect(offline.getState().update).toBe('taken-over')
    expect(reload).not.toHaveBeenCalled()
    await offline.load()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('looks for a new version when a tab left open is come back to, at most hourly', async () => {
    vi.useFakeTimers()
    returning()
    await start()
    const comeBack = () => document.dispatchEvent(new Event('visibilitychange'))
    comeBack()
    expect(container.registration.update).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60 * 60 * 1000)
    comeBack()
    comeBack()
    expect(container.registration.update).toHaveBeenCalledTimes(1)
  })
})
