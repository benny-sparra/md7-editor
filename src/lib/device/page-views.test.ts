// @vitest-environment jsdom
/* oxlint-disable no-underscore-dangle -- Cloudflare's script names its global `__cfBeacon`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const beacon = () => document.querySelector<HTMLScriptElement>('script[data-cf-beacon]')

/** A fresh copy of the module, as a page load gives. */
async function load() {
  vi.resetModules()
  return import('@/lib/device/page-views')
}

beforeEach(() => vi.stubEnv('VITE_CF_BEACON_TOKEN', 'test-token'))
afterEach(() => {
  vi.unstubAllEnvs()
  Reflect.deleteProperty(navigator, 'doNotTrack')
  localStorage.clear()
  beacon()?.remove()
  delete window.__cfBeacon
})

describe('page views', () => {
  it('loads nothing in a build without a token', async () => {
    vi.stubEnv('VITE_CF_BEACON_TOKEN', '')
    const views = await load()
    views.startPageViews()
    expect(views.canCountPageViews()).toBe(false)
    expect(beacon()).toBeNull()
  })

  it('loads the beacon once, as a module with the token', async () => {
    const views = await load()
    views.startPageViews()
    views.startPageViews()
    expect(document.querySelectorAll('script[data-cf-beacon]')).toHaveLength(1)
    expect(beacon()?.type).toBe('module')
    expect(beacon()?.src).toBe('https://static.cloudflareinsights.com/beacon.min.js')
    expect(JSON.parse(beacon()!.dataset.cfBeacon!)).toEqual({ token: 'test-token' })
  })

  it('follows Do Not Track until the visitor chooses', async () => {
    // jsdom has no Do Not Track of its own.
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true })
    const views = await load()
    views.startPageViews()
    expect(beacon()).toBeNull()
    views.setCountsPageViews(true)
    expect(beacon()).not.toBeNull()
  })

  it('stops at once when the visitor opts out, and stays off on the next visit', async () => {
    const views = await load()
    views.startPageViews()
    const settings = { token: 'test-token' }
    window.__cfBeacon = settings
    views.setCountsPageViews(false)
    expect(window.__cfBeacon).toBeUndefined()
    views.setCountsPageViews(true)
    expect(window.__cfBeacon).toBe(settings)
    views.setCountsPageViews(false)

    beacon()?.remove()
    const nextVisit = await load()
    nextVisit.startPageViews()
    expect(nextVisit.countsPageViews()).toBe(false)
    expect(beacon()).toBeNull()
  })

  it('takes the beacon away when the visitor opts out before it has loaded', async () => {
    const views = await load()
    views.startPageViews()
    views.setCountsPageViews(false)
    expect(beacon()).toBeNull()
  })
})
