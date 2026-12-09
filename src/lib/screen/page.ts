/**
 * Which MD-7 page a widget tree shows, so the screen mirror can show help for it. Board A's console
 * has no "which page" query, so this reads the page's own labels (titles and fixed captions in
 * `md7_display/main/ui/*.c` and `main/modes/*.c`), and falls back to the mode the firmware last
 * logged switching to ("Mode switch: A → B", `main/core/synthesizer_app.c`).
 */
import { screenTexts, type ScreenTree } from './tree'

const SCREEN_PAGES = [
  'free-play',
  'drum-looper',
  'beat-sampler',
  'sequencer',
  'turntable',
  'midi',
  'settings',
  'mode-menu',
  'sound-browser',
  'unknown',
] as const

export type ScreenPage = (typeof SCREEN_PAGES)[number]

/** `synthesizer_app_mode_name` and the mode menu's row names. */
const MODE_NAMES: Record<string, ScreenPage> = {
  'Free Play': 'free-play',
  Looper: 'drum-looper',
  'Drum Looper': 'drum-looper',
  'Beat & Sampler': 'beat-sampler',
  Sequencer: 'sequencer',
  Turntable: 'turntable',
  'MIDI / USB': 'midi',
  Settings: 'settings',
}

const MENU_ROWS = [
  'Free Play',
  'Drum Looper',
  'Beat & Sampler',
  'Sequencer',
  'Turntable',
  'MIDI / USB',
  'Settings',
]

/** Labels only one page draws. Overlays come first: they are drawn over a page. */
const SIGNATURES: [ScreenPage, (texts: Set<string>, all: string[]) => boolean][] = [
  ['mode-menu', (texts) => MENU_ROWS.filter((name) => texts.has(name)).length >= 3],
  [
    'sound-browser',
    (texts, all) => texts.has('Sound FX') || all.some((t) => t.startsWith('M0 select')),
  ],
  [
    'turntable',
    (texts) => ['Turntable', 'Turntable Files', 'WAV LIBRARY'].some((t) => texts.has(t)),
  ],
  ['midi', (texts) => texts.has('MIDI / USB')],
  [
    'settings',
    (texts) => ['Disc Notch Zero', 'LED Bright', 'Diagnostics'].some((t) => texts.has(t)),
  ],
  [
    'sequencer',
    (texts, all) =>
      ['MASTER SETTINGS', 'LOOP BARS', 'TIME SIGNATURE'].some((t) => texts.has(t)) ||
      all.some((t) => t.startsWith('M0 TRACK')),
  ],
  ['beat-sampler', (texts) => texts.has('BEAT & SAMPLER')],
  ['drum-looper', (texts) => texts.has('Drum Looper')],
  // Free Play's knob captions, under the disc-mode badge (FREE PLAY, STRUM or ARP).
  ['free-play', (texts) => texts.has('FILT') && texts.has('RES') && texts.has('KBD')],
]

/** The page a tree shows, or `fallback` (the last logged mode) when no label settles it. */
export function pageFromTree(tree: ScreenTree, fallback: ScreenPage = 'unknown'): ScreenPage {
  const all = screenTexts(tree)
  const texts = new Set(all)
  return SIGNATURES.find(([, matches]) => matches(texts, all))?.[0] ?? fallback
}

/** The mode a console log line says Board A switched to, or null. */
export function modeFromLog(line: string): ScreenPage | null {
  const match = /Mode switch: .+ (?:→|->) (.+?)\s*$/.exec(line)
  if (!match?.[1]) return null
  return MODE_NAMES[match[1]] ?? 'unknown'
}
