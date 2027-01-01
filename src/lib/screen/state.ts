/**
 * The screen mirror's `SCREEN_STATE` notice (spec §7): which mode and page Board A shows, the
 * highlighted row where the page has one, and the text of every visible label, one per line. It is
 * the picture's text alternative, and it tells the guide where the MD-7 is.
 *
 * Mode and page are Board A's enum numbers. Numbers this editor doesn't know (newer firmware) stay
 * numbers, so the text still reads.
 */
import type { GuidePage } from './guide'

/** Board A's modes, by number. Its menu calls `free-play` Synthesizer since firmware 1.0.5. */
const DEVICE_MODES = [
  'free-play',
  'chord',
  'looper',
  'beat-sampler',
  'sequencer',
  'turntable',
  'midi',
  'settings',
] as const
type DeviceModeName = (typeof DEVICE_MODES)[number]

/** Board A's pages, by number. */
const DEVICE_PAGES = [
  'boot',
  'main',
  'effects',
  'motor-assign',
  'settings',
  'sound-browser',
  'looper',
  'sequencer',
  'turntable',
  'turntable-files',
  'midi',
  'beat-sampler',
  'sd-browser',
  'trim',
  'mic',
  'diagnostics',
  'firmware',
  'mode-menu',
] as const
type DevicePageName = (typeof DEVICE_PAGES)[number]

/** `7F`: the page has no highlighted row. */
const NO_ROW = 0x7f
/** The firmware sends at most 424 bytes; anything longer is cut, not trusted. */
const MAX_TEXT = 424
const MAX_LINES = 64

export interface ScreenState {
  mode: DeviceModeName | number
  page: DevicePageName | number
  /** The highlighted row, from 0, or `null`. */
  row: number | null
  /** The visible labels in drawing order, blank ones left out. */
  lines: string[]
}

export interface RawScreenState {
  mode: number
  page: number
  row: number
  text: string
}

/** Turns a `SCREEN_STATE` notice into names and lines, dropping anything unprintable. */
export function parseScreenState({ mode, page, row, text }: RawScreenState): ScreenState {
  const lines = text
    .slice(0, MAX_TEXT)
    .split('\n')
    // Control characters (and the replacement for broken UTF-8) never belong on screen.
    .map((line) => line.replace(/[\p{Cc}�]/gu, '').trim())
    .filter(Boolean)
    .slice(0, MAX_LINES)
  return {
    mode: DEVICE_MODES[mode] ?? mode,
    page: DEVICE_PAGES[page] ?? page,
    row: row === NO_ROW ? null : row,
    lines,
  }
}

const GUIDE_FOR_MODE: Partial<Record<DeviceModeName, GuidePage>> = {
  'free-play': 'free-play',
  looper: 'drum-looper',
  'beat-sampler': 'beat-sampler',
  sequencer: 'sequencer',
  turntable: 'turntable',
  midi: 'midi',
  settings: 'settings',
}

/**
 * The guide page for what the MD-7 shows, or `null` where no page fits (Chord mode, the mode menu,
 * the boot screen) and the guide should stay where it is.
 */
export function guidePageFor(state: ScreenState): GuidePage | null {
  if (state.page === 'settings') return 'settings'
  if (state.page === 'mode-menu' || state.page === 'boot' || typeof state.mode === 'number') {
    return null
  }
  return GUIDE_FOR_MODE[state.mode] ?? null
}

/** The mode number to ask the MD-7 for to show a guide page (`MODE_SET`). */
export function deviceModeFor(page: GuidePage): number {
  return DEVICE_MODES.findIndex((mode) => GUIDE_FOR_MODE[mode] === page)
}

/** The pages the guide's notes are about. The rest, such as the sound browser, have none. */
const HELP_PAGES: readonly (DevicePageName | number)[] = [
  'main',
  'looper',
  'beat-sampler',
  'sequencer',
  'turntable',
  'midi',
  'settings',
]

/** The notes that fit exactly what the MD-7 shows, or `null` where there are none. */
export function helpPageFor(state: ScreenState): GuidePage | null {
  return HELP_PAGES.includes(state.page) ? guidePageFor(state) : null
}
