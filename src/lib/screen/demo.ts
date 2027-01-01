/**
 * Sample pages for the guide, in the record format Board A's console prints (see
 * `tree.ts`). They are drawn for this editor, not captures.
 */
import { SCREEN_HEIGHT, SCREEN_WIDTH, TreeReader, type ScreenTree } from './tree'

export interface DemoObject {
  parent: number
  cls: 'O' | 'L' | 'N' | 'A' | 'B'
  box: [number, number, number, number]
  radius?: number
  border?: [number, string]
  background?: string
  font?: number
  textColour?: string
  align?: 0 | 1 | 2 | 3
  extras?: string
  text?: string
  points?: [number, number][]
}

const INK = 'e8e6e1'
const DIM = '6a6f7c'

function knob(
  objects: DemoObject[],
  x: number,
  y: number,
  caption: string,
  value: string,
  angle: number,
  colour: string,
) {
  objects.push(
    {
      parent: 1,
      cls: 'L',
      box: [x, y, x + 35, y + 12],
      font: 12,
      textColour: colour,
      align: 2,
      text: caption,
    },
    {
      parent: 1,
      cls: 'A',
      box: [x + 2, y + 14, x + 33, y + 45],
      extras: `0,${angle},0,270,135,3,${colour},255,3,2a2d36,255`,
    },
    {
      parent: 1,
      cls: 'L',
      box: [x, y + 48, x + 35, y + 60],
      font: 12,
      textColour: colour,
      align: 2,
      text: value,
    },
  )
}

/** What the sample Free Play page shows, by parameter id. */
export interface DemoSound {
  name: string
  patch: number
  bend: number
  mod: number
  filterCutoff: number
  filterResonance: number
  filterEnv: number
  keyTracking: number
  speakerVolume: number
  octave: number
}

const DEMO_SOUND: DemoSound = {
  name: 'Demo Patch',
  patch: 1,
  bend: 0,
  mod: 0,
  filterCutoff: 127,
  filterResonance: 64,
  filterEnv: 64,
  keyTracking: 64,
  speakerVolume: 80,
  octave: 0,
}

/** The octave meter's lit colours, from two down to two up. */
const OCTAVES = ['640064', '001eb4', '787878', 'b4b400', 'c83c00']

/** The sample Free Play page as a list of objects, parent first. */
function demoObjects(sound: DemoSound = DEMO_SOUND): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '08090c',
    },
    {
      parent: 0,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0d0f14',
      radius: 8,
    },
    { parent: 1, cls: 'O', box: [4, 3, 88, 19], radius: 4, border: [1, '4fb8e8'] },
    {
      parent: 2,
      cls: 'L',
      box: [6, 4, 86, 18],
      font: 14,
      textColour: '4fb8e8',
      align: 2,
      text: 'FREE PLAY',
    },
    {
      parent: 1,
      cls: 'L',
      box: [100, 3, 300, 19],
      font: 14,
      textColour: INK,
      align: 1,
      text: sound.name,
    },
    {
      parent: 1,
      cls: 'L',
      box: [304, 4, 334, 18],
      font: 12,
      textColour: DIM,
      text: `#${sound.patch}`,
    },
  ]
  const turn = (value: number) => Math.round((270 * value) / 127)
  const dial = (x: number, y: number, caption: string, value: number, colour: string) =>
    knob(objects, x, y, caption, String(value), turn(value), colour)
  const bend = `${sound.bend < 0 ? '' : '+'}${sound.bend}`
  knob(objects, 96, 22, 'BND', bend, turn((sound.bend + 127) / 2), 'f0a030')
  dial(136, 22, 'MOD', sound.mod, 'e060c0')
  dial(176, 22, 'FILT', sound.filterCutoff, '4fb8e8')
  dial(216, 22, 'RES', sound.filterResonance, 'a08af0')
  dial(96, 82, 'ENV', sound.filterEnv, 'f07090')
  dial(136, 82, 'KBD', sound.keyTracking, '50d890')
  const wave: [number, number][] = []
  for (let x = 0; x <= 78; x += 3) wave.push([x, Math.round(24 + 16 * Math.sin(x / 7))])
  objects.push(
    {
      parent: 1,
      cls: 'N',
      box: [6, 30, 86, 80],
      extras: `${wave.length},2,40d0b0,1,255`,
      points: wave,
    },
    {
      parent: 1,
      cls: 'L',
      box: [340, 24, 422, 38],
      font: 14,
      textColour: DIM,
      align: 2,
      text: 'SPK VOL',
    },
    {
      parent: 1,
      cls: 'A',
      box: [362, 42, 399, 79],
      extras: `0,${Math.round(2.7 * sound.speakerVolume)},0,270,135,4,3cc8f0,255,4,2a2d36,255`,
    },
    {
      parent: 1,
      cls: 'L',
      box: [340, 82, 422, 96],
      font: 14,
      textColour: '3cc8f0',
      align: 2,
      text: `${sound.speakerVolume}%`,
    },
    {
      parent: 1,
      cls: 'B',
      box: [260, 120, 330, 126],
      radius: 3,
      background: '2a2d36',
      extras: '60,0,100,50d890',
    },
    ...OCTAVES.map((colour, step): DemoObject => {
      const lit = step === sound.octave + 2
      return {
        parent: 1,
        cls: 'O',
        box: [4 + step * 17, 124, 19 + step * 17, 141],
        radius: 3,
        border: [1, lit ? 'ffffff' : '2a3448'],
        background: lit ? colour : '000000',
      }
    }),
  )
  return objects
}

/** The Drum Looper's rows, top to bottom: name, its width, colour and the steps with a hit. */
const VOICES: [string, number, string, number[]][] = [
  ['Kick', 31, '00ffcc', [1, 5, 9, 13]],
  ['Snare', 42, 'ff4466', [5, 13]],
  ['CHH', 32, 'ffd93d', [1, 3, 5, 7, 9, 11, 13, 15]],
  ['OHH', 34, 'ffaa00', []],
  ['HiTom', 45, 'c77dff', []],
  ['LoTom', 47, '7b4fff', []],
  ['Clap', 32, 'ff6b35', []],
]

/** What the Drum Looper page shows that can be changed. */
interface DemoLooper {
  /** For each step, a bit for each voice that plays on it. */
  steps: readonly number[]
  playing: number
  tempo: number
  names: readonly string[]
}

const DEMO_LOOPER: DemoLooper = {
  steps: Array.from({ length: 16 }, (_, step) =>
    VOICES.reduce((mask, [, , , hits], voice) => mask | (+hits.includes(step + 1) << voice), 0),
  ),
  playing: 0,
  tempo: 120,
  names: VOICES.map(([name]) => name),
}

/** The Drum Looper on step 16, laid out as the device reports it: paused, as it opens. */
function drumLooperObjects({ steps, playing, tempo, names }: DemoLooper): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0a0a0e',
    },
  ]
  const heading = (x1: number, x2: number, colour: string, words: string, align: 0 | 2 = 0) =>
    objects.push({
      parent: 0,
      cls: 'L',
      box: [x1, 2, x2, 19],
      font: 16,
      textColour: colour,
      align,
      text: words,
    })
  heading(0, 108, '00ffcc', 'Drum Looper')
  heading(232, 273, 'cccccc', `${tempo}`, 2)
  heading(270, 307, 'cccccc', 'BPM')
  heading(320, 345, 'cccccc', '16', 2)
  heading(345, 414, playing ? '00ff44' : 'ff3333', playing ? 'PLAY' : 'PAUSE', 2)
  VOICES.forEach(([, width, colour], row) => {
    const y = 23 + row * 17
    const line = objects.length
    objects.push(
      {
        parent: 0,
        cls: 'O',
        box: [0, y, 425, y + 16],
        border: [1, '334455'],
        background: '000000',
      },
      {
        parent: line,
        cls: 'L',
        box: [2, y + 1, 1 + width, y + 16],
        textColour: colour,
        text: names[row],
      },
    )
    for (let step = 1; step <= 16; step++) {
      const x = 58 + (step - 1) * 23
      objects.push({
        parent: 0,
        cls: 'O',
        box: [x, y, x + 22, y + 16],
        radius: 5,
        border: [1, '334455'],
        background: (steps[step - 1] >> row) & 1 ? colour : step === 16 ? '1e3a2e' : '000000',
      })
    }
  })
  // The lines between bars.
  for (const x of [149, 241, 333]) {
    objects.push({ parent: 0, cls: 'O', box: [x, 23, x, SCREEN_HEIGHT - 1], background: 'cccccc' })
  }
  return objects
}

/** The Beat & Sampler's keys: the white ones' left edges, then the black ones'. */
const WHITE_KEYS = [6, 58, 110, 162, 214, 266, 318, 370]
const BLACK_KEYS = [38, 90, 194, 246, 298]

/** The Beat & Sampler with an empty kit and A♯ chosen, laid out as the device reports it. */
function beatSamplerObjects(): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0a0a0e',
    },
  ]
  const text = (
    box: DemoObject['box'],
    font: number,
    textColour: string,
    words: string,
    parent = 0,
    align: 0 | 2 = 0,
  ) => objects.push({ parent, cls: 'L', box, font, textColour, align, text: words })
  text([1, 0, 125, 15], 14, '00ffcc', 'BEAT & SAMPLER')
  text([6, 17, 421, 31], 12, '7a7f8c', 'AUX1: Load WAV to Patch  AUX2: Assign Patch to Keys')
  text([6, 124, 107, 139], 14, '00ffcc', '-')
  text([110, 124, 265, 139], 14, '42506a', '- EMPTY -')
  text([272, 125, 421, 139], 12, '42506a', '-')
  for (const x of WHITE_KEYS) {
    const key = objects.length
    objects.push({
      parent: 0,
      cls: 'O',
      box: [x, 38, x + 49, 121],
      radius: 3,
      border: [1, '8c919d'],
      background: 'fffdf6',
    })
    text([x + 3, 100, x + 46, 114], 12, '9aa0ac', '-', key, 2)
  }
  for (const x of BLACK_KEYS) {
    const key = objects.length
    const chosen = x === 298
    objects.push({
      parent: 0,
      cls: 'O',
      box: [x, 38, x + 37, 87],
      radius: 3,
      border: [1, chosen ? '00ffcc' : '000000'],
      background: chosen ? '11382e' : '0b0d12',
    })
    text([x + 3, 69, x + 34, 83], 12, '66707f', '-', key, 2)
  }
  return objects
}

/** The Sequencer's tracks: text colour, badge fill, badge edge and bar-count colour. */
const TRACKS = [
  ['2be2ff', '0f4f5a', 'ffffff', '20a8be'],
  ['8bff57', '182d0f', '519633', '67be40'],
  ['7c93ff', '15192d', '485696', '5c6dbe'],
  ['d06bff', '24122d', '7a3e96', '9a4fbe'],
] as const

/** The Sequencer, stopped and empty with track 1 chosen, laid out as the device reports it. */
function sequencerObjects(): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '060912',
    },
  ]
  const text = (
    box: DemoObject['box'],
    textColour: string,
    words: string,
    { font = 14, parent = 0, align = 0 as DemoObject['align'] } = {},
  ) => objects.push({ parent, cls: 'L', box, font, textColour, align, text: words })
  /** A rounded badge, and its place in the list for the label inside it. */
  const badge = (box: DemoObject['box'], edge: string, background: string, width = 2) =>
    objects.push({ parent: 0, cls: 'O', box, radius: 4, border: [width, edge], background }) - 1

  const effect = badge([2, 2, 77, 19], 'ffb43d', '37260d')
  text([8, 3, 71, 18], 'ffb43d', 'FX PITCH', { parent: effect, align: 2 })
  const stop = badge([82, 2, 145, 19], '93a0b8', '111a2c')
  text([88, 3, 139, 18], 'f6faff', 'STOP', { parent: stop, align: 2 })
  text([150, 3, 179, 19], 'f6faff', '1', { align: 3 })
  text([182, 3, 215, 19], '5a6a88', '/4')
  text([300, 3, 425, 20], 'f6faff', '120 BPM 4/4 QNT', { align: 3 })
  TRACKS.forEach(([colour, fill, edge, dim], index) => {
    const y = 27 + index * 30
    const track = badge([2, y, 23, y + 19], edge, fill, index === 0 ? 2 : 1)
    text([3, y + 2, 22, y + 17], 'f6faff', `N${index + 1}`, { parent: track, align: 2 })
    text([30, y + 1, 109, y + 18], colour, '#000', { font: 16 })
    text([116, y + 4, 157, y + 17], dim, 'OCT+0', { font: 12 })
    text([158, y + 4, 217, y + 17], dim, '1 BAR', { font: 12, align: 3 })
    for (let step = 0; step < 4; step++) {
      const x = 226 + step * 30
      objects.push({
        parent: 0,
        cls: 'O',
        box: [x, y, x + 29, y + 19],
        radius: 5,
        border: [1, '334455'],
        background: step === 0 ? '1e3a2e' : '000000',
      })
    }
  })
  return objects
}

/** The Turntable with no WAV on the card, laid out as the device reports it. */
function turntableObjects(): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '000000',
    },
  ]
  const panel = (
    box: DemoObject['box'],
    background: string,
    radius = 0,
    border?: DemoObject['border'],
  ) => objects.push({ parent: 0, cls: 'O', box, background, radius, border })
  const text = (
    box: DemoObject['box'],
    textColour: string,
    words: string,
    font: number,
    align: DemoObject['align'],
  ) => objects.push({ parent: 0, cls: 'L', box, textColour, font, align, text: words })
  /** A circle of this radius; without a fill it is only its edge. */
  const circle = (x: number, y: number, r: number, edge: string, background?: string) =>
    panel([x - r, y - r, x + r, y + r], background as string, 32767, [1, edge])

  panel([0, 0, 427, 25], '1c1c1c')
  text([2, 4, 131, 20], '1e7cf2', 'Turntable', 14, 1)
  text([84, 5, 396, 19], '9c9c9c', 'AUX1 NEXT  AUX2 FILES  AUX3 PLAY/STOP', 12, 3)
  panel([401, 1, 424, 24], 'c8c8c8', 4, [1, '3a3a3a'])
  panel([405, 14, 412, 21], '333333', 32767)
  panel([2, 28, 277, 141], '272727', 6)
  text([11, 31, 270, 56], 'ffffff', 'NO WAV FILES', 20, 1)
  panel([11, 59, 270, 59], '3c3c3c')
  text([24, 61, 163, 80], 'ffffff', 'POS --', 16, 1)
  text([11, 63, 270, 79], '9c9c9c', 'NO WAV', 12, 3)
  panel([11, 83, 270, 83], '3c3c3c')
  panel([11, 89, 270, 96], '1a1a1a', 4)
  panel([5, 87, 16, 98], 'f6f6f6', 32767)
  text([11, 109, 120, 124], '9c9c9c', 'PITCH  (M0)', 12, 1)
  text([121, 99, 270, 122], 'ffffff', '0%', 22, 3)
  panel([11, 129, 270, 136], '1a1a1a', 4)
  panel([135, 127, 146, 138], 'f6f6f6', 32767)
  panel([282, 28, 425, 141], '141414', 6)
  objects.push({
    parent: 0,
    cls: 'A',
    box: [305, 36, 404, 135],
    extras: '0,0,0,360,270,4,1e7cf2,255,4,2c2c2c,255',
  })
  circle(355, 86, 43, '5a5a5a', '060606')
  circle(355, 86, 36, '2e2e2e')
  circle(355, 86, 30, '242424')
  circle(355, 86, 12, '4a4a4a', 'c4c4c4')
  circle(355, 86, 3, '3a3a3a', 'b4b4b4')
  return objects
}

/** What the MIDI / USB page draws, by parameter. */
interface DemoMidi {
  bluetoothMidi: number
  usbMidi: number
  midiChannel: number
  m0Control: number
  m0Feature: number
  m1Control: number
  m1Feature: number
}

const DEMO_MIDI: DemoMidi = {
  bluetoothMidi: 0,
  usbMidi: 1,
  midiChannel: 1,
  m0Control: 0,
  m0Feature: 0,
  m1Control: 0,
  m1Feature: 0,
}
const DISC_FEELS = ['Detents 101', 'Detents 9', 'Free spin', 'Spring return', 'Clicks 24']
const DISC_FEATURES = ['Off', 'Scroll Y', 'Scroll X', 'Pointer X', 'MIDI CC7']

/** MIDI / USB with USB chosen, laid out as the device reports it. */
function midiObjects(midi: DemoMidi): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0a0a0e',
    },
  ]
  const text = (
    box: DemoObject['box'],
    textColour: string,
    words: string,
    font = 16,
    align: DemoObject['align'] = 0,
  ) => objects.push({ parent: 0, cls: 'L', box, textColour, font, align, text: words })

  text([4, 0, 90, 16], '00ffcc', 'MIDI / USB')
  // Greyed while USB is on: only one of them can be.
  const bluetooth = midi.usbMidi ? '3e434e' : '7a7f8c'
  text([4, 13, 84, 30], bluetooth, 'Bluetooth')
  text([112, 14, 203, 29], bluetooth, midi.bluetoothMidi ? 'Advertise' : 'Off', 14, 3)
  text([4, 31, 38, 48], '00ffcc', 'USB')
  text([112, 32, 203, 47], '00ffcc', midi.usbMidi ? 'Ready' : 'Off', 14, 3)
  text([4, 49, 114, 66], '7a7f8c', 'MIDI Channel')
  text([112, 50, 203, 65], 'b8c2d0', String(midi.midiChannel), 14, 3)
  // Wider than the device's labels: the browser's font would cut their ends off.
  text([4, 67, 110, 84], '7a7f8c', 'M0 Control')
  text([4, 85, 110, 102], '7a7f8c', 'M0 Feature')
  text([4, 103, 110, 120], '7a7f8c', 'M1 Control')
  text([4, 121, 110, 138], '7a7f8c', 'M1 Feature')
  // The two discs, each with its two settings under it.
  const discs = [
    [220, midi.m0Control, midi.m0Feature],
    [326, midi.m1Control, midi.m1Feature],
  ]
  for (const [x, feel, feature] of discs) {
    objects.push(
      { parent: 0, cls: 'O', box: [x, 8, x + 95, 103], radius: 32767, border: [2, '46505e'] },
      {
        parent: 0,
        cls: 'N',
        box: [x, 8, x + 95, 103],
        extras: '2,4,b8c2d0,1,255',
        points: [
          [48, 48],
          [46, 7],
        ],
      },
      { parent: 0, cls: 'O', box: [x + 42, 50, x + 54, 62], radius: 32767, background: 'b8c2d0' },
    )
    text([x - 6, 105, x + 101, 120], '7a7f8c', DISC_FEELS[feel], 14, 2)
    text([x - 6, 119, x + 101, 134], '7a7f8c', DISC_FEATURES[feature], 14, 2)
  }
  return objects
}

/** What the Settings page draws, by parameter. */
interface DemoSettings {
  usbAudio: number
  dualOut: number
  ledBrightness: number
}

const DEMO_SETTINGS: DemoSettings = { usbAudio: 0, dualOut: 0, ledBrightness: 100 }

/** The Settings rows, top to bottom: name and value, as firmware 1.0.5 names them. */
const settingsRows = ({ usbAudio, dualOut, ledBrightness }: DemoSettings) => [
  ['USB-Audio', usbAudio ? 'ON' : 'OFF'],
  ['Dual Audio Output', dualOut ? 'ON' : 'OFF'],
  ['LED Brightness', `${ledBrightness}%`],
  ['Set Disc Zero Point', 'AUX1'],
  ['Diagnostics', 'AUX1'],
  ['Firmware Update', 'AUX1'],
  ['Developer', 'AUX1'],
]
const SETTINGS_PITCH = 35

/** Settings with a row chosen, which the list scrolls to the middle, as firmware 1.0.5 lays it out. */
function settingsObjects(settings: DemoSettings, chosen: number): DemoObject[] {
  const rows = settingsRows(settings)
  const length = rows.length * SETTINGS_PITCH
  const middle = Math.round((chosen + 0.5) * SETTINGS_PITCH - SCREEN_HEIGHT / 2)
  const scroll = Math.min(Math.max(middle, 0), length - SCREEN_HEIGHT)
  const top = (row: number) => row * SETTINGS_PITCH - scroll
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0a0a0e',
    },
    // The window on the list, then the whole list, then the bar behind the chosen row.
    { parent: 0, cls: 'O', box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1] },
    { parent: 1, cls: 'O', box: [0, -scroll, SCREEN_WIDTH - 1, length - scroll - 1] },
    {
      parent: 2,
      cls: 'O',
      box: [2, top(chosen) + 2, 421, top(chosen) + 32],
      radius: 6,
      border: [1, '00ffcc'],
      background: '123a2c',
    },
  ]
  rows.forEach(([name, value], index) => {
    const y = top(index) + 5
    // The MD-7 leaves out a row that is wholly out of sight.
    if (y + 23 < 0 || y >= SCREEN_HEIGHT) return
    const text = { parent: 2, cls: 'L', font: 22 } as const
    const textColour = index === chosen ? '00ffcc' : '7a7f8c'
    objects.push(
      { ...text, box: [10, y, 270, y + 23], textColour, text: name },
      { ...text, box: [274, y, 413, y + 23], textColour, align: 3, text: value },
    )
  })
  const thumb = Math.round((scroll * 56) / (length - SCREEN_HEIGHT))
  objects.push({
    parent: 0,
    cls: 'O',
    box: [424, 2 + thumb, 426, 83 + thumb],
    radius: 2,
    background: '2f7f6c',
  })
  return objects
}

/** A sample page as `tre` prints it. */
export function demoTreeDump(objects: DemoObject[] = demoObjects()): string {
  const lines = ['', '#TREE']
  objects.forEach((o, index) => {
    const [x1, y1, x2, y2] = o.box
    const [bw, bc] = o.border ?? [0, '000000']
    lines.push(
      [
        '#O',
        index,
        o.parent,
        o.cls,
        x1,
        y1,
        x2,
        y2,
        o.radius ?? 0,
        bw,
        bc,
        255,
        o.background ?? '000000',
        o.background ? 255 : 0,
        255,
        `m${o.font ?? 14}`,
        o.textColour ?? INK,
        o.align ?? 0,
        0,
        o.extras ?? '',
        o.text ?? '',
      ].join('|'),
    )
    if (o.points) lines.push(`#P|${index},${o.points.flat().join(',')}`)
  })
  lines.push(`#ENDTREE ${objects.length}`, '')
  return lines.join('\r\n')
}

export function readDump(dump: string): ScreenTree {
  for (const event of new TreeReader().push(dump)) {
    if (event.type === 'tree') return event.tree
  }
  return { nodes: [] }
}

/** The sample Free Play page as a tree, for the guide and the emulator. */
export const demoTree = (sound?: DemoSound): ScreenTree =>
  readDump(demoTreeDump(demoObjects(sound)))

/** The sample Drum Looper page as a tree, for the guide. */
export const drumLooperTree = (looper = DEMO_LOOPER): ScreenTree =>
  readDump(demoTreeDump(drumLooperObjects(looper)))

/** The sample Beat & Sampler page as a tree, for the guide. */
export const beatSamplerTree = (): ScreenTree => readDump(demoTreeDump(beatSamplerObjects()))

/** The sample Sequencer page as a tree, for the guide. */
export const sequencerTree = (): ScreenTree => readDump(demoTreeDump(sequencerObjects()))

/** The sample Turntable page as a tree, for the guide. */
export const turntableTree = (): ScreenTree => readDump(demoTreeDump(turntableObjects()))

/** The sample MIDI / USB page as a tree, for the guide. */
export const midiTree = (midi = DEMO_MIDI): ScreenTree => readDump(demoTreeDump(midiObjects(midi)))

/** The sample Settings page as a tree, for the guide and the emulator. */
export const settingsTree = (settings = DEMO_SETTINGS, chosen = 0): ScreenTree =>
  readDump(demoTreeDump(settingsObjects(settings, chosen)))
