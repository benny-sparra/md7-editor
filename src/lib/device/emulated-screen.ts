/**
 * The emulator's MD-7 screen for the mirror. It starts in Free Play and shows whichever mode the
 * editor switches it to; Free Play, Drum Looper, MIDI / USB and Settings show its own values. It
 * sends the demo trees as objects; a host that asks for pixels gets each mode's colour with the text
 * in white, in four shades at most, so it encodes as the firmware's tiles do.
 */
import { LOOPER, LOOPER_DRUMS } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import {
  beatSamplerTree,
  demoTree,
  drumLooperTree,
  midiTree,
  sequencerTree,
  settingsTree,
  turntableTree,
} from '@/lib/screen/demo'
import { rgbToRgb565 } from '@/lib/screen/tile'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '@/lib/screen/tree'
import type { FakeMd7, FakeScreen } from '@/lib/sysex/fake-md7'

/** Board A's mode and page numbers (spec §7), with a few labels each. */
const SCREENS: Omit<FakeScreen, 'pixels' | 'tree'>[] = [
  { mode: 0, page: 1, row: 0x7f, text: 'FREE PLAY\nDemo Patch\nFILT\nRES' },
  { mode: 2, page: 6, row: 0x7f, text: 'DRUM LOOPER\nBAR 1\nREC' },
  { mode: 3, page: 11, row: 0x7f, text: 'BEAT & SAMPLER\nPATCH\nEMPTY' },
  { mode: 4, page: 7, row: 0x7f, text: 'SEQUENCER\nTRACK 1\nSTOP' },
  { mode: 5, page: 8, row: 0x7f, text: 'TURNTABLE\nNO WAV FILES' },
  { mode: 6, page: 10, row: 0x7f, text: 'MIDI / USB\nUSB\nReady' },
  { mode: 7, page: 4, row: 2, text: 'SETTINGS\nBrightness\nMIDI channel\nUSB MIDI' },
]

/** Free Play with the virtual MD-7's own sound on it. */
function freePlayTree({ params }: FakeMd7) {
  const value = (id: string) => params.get(id) ?? 0
  const patch = value('patch')
  return demoTree({
    name: FACTORY_PATCHES[patch]?.name ?? '- reserved -',
    patch,
    bend: value('bend'),
    mod: value('mod'),
    filterCutoff: value('filterCutoff'),
    filterResonance: value('filterResonance'),
    filterEnv: value('filterEnv'),
    keyTracking: value('keyTracking'),
    speakerVolume: value('speakerVolume'),
    octave: value('octave'),
  })
}

function looperPageTree({ params }: FakeMd7) {
  const value = (def: ParamDef) => params.get(def.id) ?? def.default
  return drumLooperTree({
    steps: LOOPER.steps.map(value),
    playing: value(LOOPER.playing),
    tempo: value(LOOPER.tempo),
    names: LOOPER.voices.map(({ sound }) => LOOPER_DRUMS[value(sound)] ?? `${value(sound)}`),
  })
}

function midiPageTree({ params }: FakeMd7) {
  const value = (id: string) => params.get(id) ?? 0
  return midiTree({
    bluetoothMidi: value('bluetoothMidi'),
    usbMidi: value('usbMidi'),
    midiChannel: value('midiChannel'),
    m0Control: value('m0Control'),
    m0Feature: value('m0Feature'),
    m1Control: value('m1Control'),
    m1Feature: value('m1Feature'),
  })
}

function settingsPageTree({ params }: FakeMd7) {
  const value = (id: string) => params.get(id) ?? 0
  return settingsTree({
    usbAudio: value('usbAudio'),
    dualOut: value('dualOut'),
    ledBrightness: value('ledBrightness'),
  })
}

/** Each of `SCREENS`, drawn; the ones that show no values ignore the MD-7. */
const TREES: ((md7: FakeMd7) => ScreenTree)[] = [
  freePlayTree,
  looperPageTree,
  () => beatSamplerTree(),
  () => sequencerTree(),
  () => turntableTree(),
  midiPageTree,
  settingsPageTree,
]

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

/** Puts Free Play on the virtual MD-7's screen, and lets the editor change its mode. */
export function emulateScreen(md7: FakeMd7): void {
  let shown = 0
  const show = (index: number) => {
    shown = index
    const screen = SCREENS[index]
    md7.showScreen({ ...screen, pixels: draw(index, screen.text), tree: TREES[index](md7) })
  }
  show(0)
  md7.onParamChange = () => {
    // After the reply, as the firmware redraws.
    setTimeout(() => md7.showScreen({ tree: TREES[shown](md7) }), 0)
  }
  md7.onModeSet = (mode) => {
    const index = SCREENS.findIndex((screen) => screen.mode === mode)
    if (index < 0) return 'not-found'
    // After the reply, as the firmware does it.
    setTimeout(() => show(index), 0)
  }
}
