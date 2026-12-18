/**
 * The emulator's MD-7 screen for the mirror: while a host subscribes, it tours the modes, one every
 * few seconds, as someone pressing Fn would. It sends the demo trees as objects; a host that asks
 * for pixels gets each mode's colour with the text in white, in four shades at most, so it encodes
 * as the firmware's tiles do.
 */
import {
  beatSamplerTree,
  demoTree,
  drumLooperTree,
  sequencerTree,
  settingsTree,
} from '@/lib/screen/demo'
import { rgbToRgb565 } from '@/lib/screen/tile'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@/lib/screen/tree'
import type { FakeMd7, FakeScreen } from '@/lib/sysex/fake-md7'

/** How long each mode shows. */
const TOUR_MS = 3000

/** Board A's mode and page numbers (spec §7), with a few labels each. */
const TOUR: Omit<FakeScreen, 'pixels' | 'tree'>[] = [
  { mode: 0, page: 1, row: 0x7f, text: 'FREE PLAY\nDemo Patch\nFILT\nRES' },
  { mode: 2, page: 6, row: 0x7f, text: 'DRUM LOOPER\nBAR 1\nREC' },
  { mode: 3, page: 11, row: 0x7f, text: 'BEAT & SAMPLER\nPATCH\nEMPTY' },
  { mode: 4, page: 7, row: 0x7f, text: 'SEQUENCER\nTRACK 1\nSTOP' },
  { mode: 7, page: 4, row: 2, text: 'SETTINGS\nBrightness\nMIDI channel\nUSB MIDI' },
]

const TREES = [demoTree, drumLooperTree, beatSamplerTree, sequencerTree, settingsTree]

const COLOURS: [number, number, number][] = [
  [20, 40, 90],
  [90, 30, 30],
  [30, 80, 40],
  [80, 60, 20],
  [50, 50, 50],
]

function draw(index: number, text: string): Uint16Array {
  const [r, g, b] = COLOURS[index % COLOURS.length]
  const background = rgbToRgb565(r, g, b)
  const pixels = new Uint16Array(SCREEN_WIDTH * SCREEN_HEIGHT).fill(background)
  const canvas =
    typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(SCREEN_WIDTH, SCREEN_HEIGHT)
  const context = canvas?.getContext('2d')
  if (!context) return pixels
  context.fillStyle = '#000'
  context.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  context.fillStyle = '#fff'
  context.font = 'bold 18px sans-serif'
  text.split('\n').forEach((line, i) => context.fillText(line, 12, 28 + i * 26))
  const { data } = context.getImageData(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  // Anti-aliased edges become one of three shades between the background and white.
  const shades = [1, 2, 3].map((step) =>
    rgbToRgb565(r + ((255 - r) * step) / 3, g + ((255 - g) * step) / 3, b + ((255 - b) * step) / 3),
  )
  for (let i = 0; i < pixels.length; i++) {
    const level = Math.round((data[4 * i] / 255) * 3)
    if (level > 0) pixels[i] = shades[level - 1]
  }
  return pixels
}

/** Starts the tour when a host subscribes, and stops it when the host stops. */
export function tourScreen(md7: FakeMd7): void {
  let timer: ReturnType<typeof setInterval> | undefined
  let at = 0
  const show = () => {
    const screen = TOUR[at % TOUR.length]
    md7.showScreen({ ...screen, pixels: draw(at, screen.text), tree: TREES[at % TREES.length]() })
  }
  show()
  md7.onScreenSubscribe = ({ state, tiles }) => {
    clearInterval(timer)
    timer = undefined
    if (!state && !tiles) return
    timer = setInterval(() => {
      at++
      show()
    }, TOUR_MS)
  }
}
