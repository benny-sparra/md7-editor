/* oxlint-disable no-underscore-dangle -- Cloudflare's script names its global `__cfBeacon`. */
/**
 * Counts page views with Cloudflare Web Analytics (see PRIVACY.md). Only a build given
 * `VITE_CF_BEACON_TOKEN` counts, which is set in Cloudflare's build settings alone, so dev
 * servers, tests and forks load nothing. Nor does a visitor who opted out.
 */

const SCRIPT_URL = 'https://static.cloudflareinsights.com/beacon.min.js'
const CHOICE_KEY = 'md7:page-views'

declare global {
  interface Window {
    /** The beacon's settings. It reads them before each report, and sends nothing without them. */
    __cfBeacon?: object
  }
}

let script: HTMLScriptElement | undefined
let paused: object | undefined

const token = () => import.meta.env.VITE_CF_BEACON_TOKEN?.trim() ?? ''

/** Whether this build counts page views at all, so there is something to opt out of. */
export function canCountPageViews(): boolean {
  return token() !== ''
}

/** The visitor's choice; until they make one, the browser's Do Not Track setting decides. */
export function countsPageViews(): boolean {
  let choice: string | null = null
  try {
    choice = globalThis.localStorage?.getItem(CHOICE_KEY) ?? null
  } catch {
    // Storage is blocked: go by Do Not Track.
  }
  return choice === null ? navigator.doNotTrack !== '1' : choice === 'on'
}

/** Loads the beacon, which counts this page and each change of screen, if this visit counts. */
export function startPageViews(): void {
  if (!canCountPageViews() || !countsPageViews()) return
  if (paused) {
    window.__cfBeacon = paused
    paused = undefined
  }
  if (script) return
  script = document.createElement('script')
  // The beacon finds its settings on this element, and a module may load under require-corp.
  script.type = 'module'
  script.src = SCRIPT_URL
  script.dataset.cfBeacon = JSON.stringify({ token: token() })
  document.head.append(script)
}

/** Keeps the visitor's choice for later visits and applies it to this one at once. */
export function setCountsPageViews(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(CHOICE_KEY, on ? 'on' : 'off')
  } catch {
    // Storage is blocked: the choice lasts for this visit.
  }
  if (on) {
    startPageViews()
    return
  }
  if (window.__cfBeacon) {
    paused = window.__cfBeacon
    delete window.__cfBeacon
  } else {
    // Still loading: without its element the beacon finds no settings and stops.
    script?.remove()
    script = undefined
  }
}
