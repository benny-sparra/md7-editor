import {
  attackMs,
  cutoffHz,
  decayReleaseMs,
  filterEnvOctaves,
  filterLfoOctaves,
  resonanceQ,
} from './scaling'
import type { FirmwareRequirement, ParamDef, ParamDisplay, ParamUnit } from './types'

/** An on/off parameter: shown as a lamp button, not a dropdown. */
export const isToggle = (def: ParamDef) =>
  def.min === 0 && def.max === 1 && def.options?.length === 2

const OFF = 'params.option.off'
const ON = 'params.option.on'
const TOGGLE = [OFF, ON] as const

/** Board A → C UART commands used below (ref 03 command table). */
const CMD_PITCH_BEND = 0x4d
const CMD_SET_SPEAKER_VOL = 0x3f
const CMD_SET_HP_VOL = 0x40
const CMD_SET_USB_AUDIO = 0x53
const CMD_SET_USB_VOL = 0x54
const CMD_MIDI_CFG = 0x7c
const CMD_SET_DUAL_OUT = 0x89

/** The SysEx parameter pages the firmware has (spec §5). */
export const PAGE_SOUND = 0
export const PAGE_SETTINGS = 1
export const PAGE_MIDI = 2
export const PAGE_VOLUMES = 3
export const PAGE_LOOPER = 4

const EFFECTS_NEEDS: readonly FirmwareRequirement[] = ['boardCEffects', 'midiInput']
const SETTINGS_NEEDS: readonly FirmwareRequirement[] = ['settingsPage']

function round(value: number, fractionDigits: number): number {
  const scale = 10 ** fractionDigits
  return Math.round(value * scale) / scale
}

type Formatter = (v: number) => ParamDisplay

const plain: Formatter = (v) => ({ kind: 'number', value: v, fractionDigits: 0 })

function scaled(
  convert: (v: number) => number,
  unit: ParamUnit,
  fractionDigits: number,
  signed = false,
): Formatter {
  return (v) => ({
    kind: 'number',
    value: round(convert(v), fractionDigits),
    unit,
    fractionDigits,
    signed,
  })
}

function percentOf(max: number): Formatter {
  return scaled((v) => (v * 100) / max, 'percent', 0)
}

type ParamSpec = Omit<ParamDef, 'format' | 'requires' | 'group'> & {
  readonly format?: Formatter
}

/** Fills in the shared fields and wraps the formatter so raw values are clamped to the range. */
function define(
  group: ParamDef['group'],
  requires: readonly FirmwareRequirement[],
  spec: ParamSpec,
): ParamDef {
  const options = spec.options
  const inner: Formatter =
    spec.format ?? (options ? (v) => ({ kind: 'option', labelKey: options[v - spec.min] }) : plain)
  return {
    ...spec,
    group,
    requires: spec.address ? [] : requires,
    format: (raw) => inner(Math.min(spec.max, Math.max(spec.min, Math.round(raw)))),
  }
}

const sound = (spec: ParamSpec) => define('sound', [], spec)
const effect = (spec: ParamSpec) => define('effects', EFFECTS_NEEDS, spec)
const setting = (spec: ParamSpec) => define('settings', SETTINGS_NEEDS, spec)
const setParam = (paramId: number) => ({ kind: 'setParam', paramId }) as const
const command = (code: number) => ({ kind: 'command', command: code }) as const
const onSound = (id: number) => ({ page: PAGE_SOUND, id })
const onSettings = (id: number) => ({ page: PAGE_SETTINGS, id })
const onMidi = (id: number) => ({ page: PAGE_MIDI, id })
const onVolumes = (id: number) => ({ page: PAGE_VOLUMES, id })

/**
 * The 12 Free Play M1 roles in AUX3 menu order (`m1_role_t`, ref 05 §2.4). Defaults are Board
 * A's `s_pval` start values; units follow Board C's scaling (ref 04 §2, §5).
 */
export const SOUND_PARAMS: readonly ParamDef[] = [
  sound({
    id: 'bend',
    address: onSound(0),
    labelKey: 'params.bend',
    min: -127,
    max: 127,
    default: 0,
    // Pitch bend is its own 14-bit command, not a CMD_SET_PARAM id (ref 05 §2.4). Its unit in
    // the engine is suspect (ref 04 §2), so it is shown raw.
    wire: command(CMD_PITCH_BEND),
    format: (v) => ({ kind: 'number', value: v, fractionDigits: 0, signed: true }),
  }),
  sound({
    id: 'mod',
    address: onSound(1),
    labelKey: 'params.mod',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x16), // PARAM_FILTER_MOD: LFO → cutoff, ± octaves
    format: scaled(filterLfoOctaves, 'octaves', 2),
  }),
  sound({
    id: 'filterCutoff',
    address: onSound(2),
    labelKey: 'params.filterCutoff',
    min: 0,
    max: 127,
    default: 127,
    wire: setParam(0x06), // PARAM_FILTER_CUTOFF
    format: scaled(cutoffHz, 'hz', 0),
  }),
  sound({
    id: 'filterResonance',
    address: onSound(3),
    labelKey: 'params.filterResonance',
    min: 0,
    max: 127,
    default: 64,
    wire: setParam(0x07), // PARAM_FILTER_RES
    format: scaled(resonanceQ, 'q', 2),
  }),
  sound({
    id: 'filterEnv',
    address: onSound(4),
    labelKey: 'params.filterEnv',
    min: 0,
    max: 127,
    default: 64,
    wire: setParam(0x14), // PARAM_FILTER_ENV: EG → cutoff
    format: scaled(filterEnvOctaves, 'octaves', 2),
  }),
  sound({
    id: 'keyTracking',
    address: onSound(5),
    labelKey: 'params.keyTracking',
    min: 0,
    max: 127,
    default: 64,
    wire: setParam(0x15), // PARAM_FILTER_KBD: v / 127 of full tracking
    format: percentOf(127),
  }),
  sound({
    id: 'filterType',
    address: onSound(6),
    labelKey: 'params.filterType',
    // The wire carries the zone 0..3 (Board A's internal `zone·32+16` never leaves it);
    // the default 48 is zone 1, LP24 (ref 05 §2.4).
    min: 0,
    max: 3,
    default: 1,
    options: [
      'params.option.filterType.lp12',
      'params.option.filterType.lp24',
      'params.option.filterType.bp',
      'params.option.filterType.hp',
    ],
    wire: setParam(0x13), // PARAM_FILTER_TYPE
  }),
  sound({
    id: 'vibrato',
    address: onSound(7),
    labelKey: 'params.vibrato',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x0e), // PARAM_VIBRATO: 0 = off. Depth unit is suspect (ref 04 §2): raw.
    format: (v) => (v === 0 ? { kind: 'option', labelKey: OFF } : plain(v)),
  }),
  sound({
    id: 'attack',
    address: onSound(8),
    labelKey: 'params.attack',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x0f), // PARAM_ADSR_ATTACK
    format: scaled(attackMs, 'ms', 0),
  }),
  sound({
    id: 'decay',
    address: onSound(9),
    labelKey: 'params.decay',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x10), // PARAM_ADSR_DECAY
    format: scaled(decayReleaseMs, 'ms', 0),
  }),
  sound({
    id: 'sustain',
    address: onSound(10),
    labelKey: 'params.sustain',
    min: 0,
    max: 127,
    default: 127,
    wire: setParam(0x11), // PARAM_ADSR_SUSTAIN: level v / 127
    format: percentOf(127),
  }),
  sound({
    id: 'release',
    address: onSound(11),
    labelKey: 'params.release',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x12), // PARAM_ADSR_RELEASE
    format: scaled(decayReleaseMs, 'ms', 0),
  }),
  sound({
    id: 'patch',
    address: onSound(12),
    labelKey: 'params.patch',
    min: 0,
    max: 359, // 258 and up are the user sample slots
    default: 0,
    wire: { kind: 'boardA' },
  }),
  sound({
    id: 'octave',
    address: onSound(13),
    labelKey: 'params.octave',
    min: -2,
    max: 2,
    default: 0,
    wire: { kind: 'boardB' }, // the M0 disc is the octave knob
    format: (v) => ({ kind: 'number', value: v, fractionDigits: 0, signed: true }),
  }),
  sound({
    id: 'arpBpm',
    address: onSound(14),
    labelKey: 'params.arpBpm',
    min: 40,
    max: 240,
    default: 120,
    wire: { kind: 'boardA' },
    format: scaled((v) => v, 'bpm', 0),
  }),
]

/**
 * `PARAM_FX_*` (ref 03 `param_id_t`). Board C drops all five today (ref 04 §5) and no UI on the
 * device reaches them (ref 05 §2.5), so there is no meaningful default or unit: raw 0..127.
 */
export const EFFECTS_PARAMS: readonly ParamDef[] = [
  effect({
    id: 'fxType',
    labelKey: 'params.fxType',
    min: 0,
    max: 5,
    default: 0,
    // `effect_type_t` order (ref 03).
    options: [
      'params.option.fxType.reverb',
      'params.option.fxType.delay',
      'params.option.fxType.chorus',
      'params.option.fxType.filter',
      'params.option.fxType.tremolo',
      'params.option.fxType.flanger',
    ],
    wire: setParam(0x01),
  }),
  effect({
    id: 'fxMix',
    labelKey: 'params.fxMix',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x02),
  }),
  effect({
    id: 'fxTime',
    labelKey: 'params.fxTime',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x03),
  }),
  effect({
    id: 'fxFeedback',
    labelKey: 'params.fxFeedback',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x04),
  }),
  effect({
    id: 'fxRate',
    labelKey: 'params.fxRate',
    min: 0,
    max: 127,
    default: 0,
    wire: setParam(0x05),
  }),
]

const MOTOR_MODES = [
  'params.option.motorMode.detents101',
  'params.option.motorMode.detents9',
  'params.option.motorMode.freeSpin',
  'params.option.motorMode.springReturn',
  'params.option.motorMode.clicks24',
]
const DISC_FEATURES = [
  'params.option.discFeature.off',
  'params.option.discFeature.scrollY',
  'params.option.discFeature.scrollX',
  'params.option.discFeature.pointerX',
  'params.option.discFeature.cc7',
]

/**
 * Board A settings: the MIDI / USB page rows (ref 05 §9), the Settings rows (ref 05 §10) and the
 * output volumes (ref 05 §1.3). The SysEx pages 2 and 3 carry the MIDI rows and the volumes of the
 * mode showing on the MD-7.
 */
export const SETTINGS_PARAMS: readonly ParamDef[] = [
  // BLE and USB MIDI are mutually exclusive; toggling USB reboots Board C (ref 05 §9).
  setting({
    id: 'bluetoothMidi',
    address: onMidi(0),
    labelKey: 'params.bluetoothMidi',
    min: 0,
    max: 1,
    default: 0,
    options: TOGGLE,
    wire: command(CMD_MIDI_CFG),
  }),
  setting({
    id: 'usbMidi',
    address: onMidi(1),
    labelKey: 'params.usbMidi',
    min: 0,
    max: 1,
    default: 0,
    options: TOGGLE,
    wire: command(CMD_MIDI_CFG),
  }),
  setting({
    id: 'midiChannel',
    address: onMidi(2),
    labelKey: 'params.midiChannel',
    min: 1,
    max: 16,
    default: 1,
    wire: command(CMD_MIDI_CFG),
  }),
  setting({
    id: 'm0Control',
    address: onMidi(3),
    labelKey: 'params.m0Control',
    min: 0,
    max: 4,
    default: 0,
    options: MOTOR_MODES,
    wire: { kind: 'boardB' },
  }),
  setting({
    id: 'm0Feature',
    address: onMidi(4),
    labelKey: 'params.m0Feature',
    min: 0,
    max: 4,
    default: 0,
    options: DISC_FEATURES,
    wire: { kind: 'boardA' },
  }),
  setting({
    id: 'm1Control',
    address: onMidi(5),
    labelKey: 'params.m1Control',
    min: 0,
    max: 4,
    default: 0,
    options: MOTOR_MODES,
    wire: { kind: 'boardB' },
  }),
  setting({
    id: 'm1Feature',
    address: onMidi(6),
    labelKey: 'params.m1Feature',
    min: 0,
    max: 4,
    default: 0,
    options: DISC_FEATURES,
    wire: { kind: 'boardA' },
  }),
  setting({
    id: 'speakerVolume',
    address: onVolumes(0),
    labelKey: 'params.speakerVolume',
    min: 0,
    max: 100,
    default: 80,
    wire: command(CMD_SET_SPEAKER_VOL),
    format: percentOf(100),
  }),
  setting({
    id: 'headphoneVolume',
    address: onVolumes(1),
    labelKey: 'params.headphoneVolume',
    min: 0,
    max: 100,
    default: 60,
    wire: command(CMD_SET_HP_VOL),
    format: percentOf(100),
  }),
  setting({
    id: 'usbVolume',
    address: onVolumes(2),
    labelKey: 'params.usbVolume',
    min: 0,
    max: 100,
    default: 100,
    wire: command(CMD_SET_USB_VOL),
    format: percentOf(100),
  }),
  setting({
    id: 'usbAudio',
    address: onSettings(0),
    labelKey: 'params.usbAudio',
    min: 0,
    max: 1,
    default: 0,
    options: TOGGLE,
    wire: command(CMD_SET_USB_AUDIO), // Board C persists it and reboots
  }),
  setting({
    id: 'dualOut',
    address: onSettings(1),
    labelKey: 'params.dualOut',
    min: 0,
    max: 1,
    default: 0,
    options: TOGGLE,
    wire: command(CMD_SET_DUAL_OUT),
  }),
  setting({
    id: 'ledBrightness',
    address: onSettings(2),
    labelKey: 'params.ledBrightness',
    min: 0,
    max: 100,
    default: 80,
    wire: { kind: 'boardA' },
    format: percentOf(100),
  }),
  setting({
    id: 'micGain',
    address: onSettings(3),
    labelKey: 'params.micGain',
    min: 0,
    max: 100,
    default: 80,
    wire: { kind: 'boardA' },
    format: percentOf(100),
  }),
]

export const LOOPER_STEPS = 16

/**
 * The drums the Drum Looper has built in, by number, in the MD-7's own words. Its voices start as
 * the first seven. Numbers from 258 are the user sample slots; those between are nothing.
 */
export const LOOPER_DRUMS: readonly string[] = (
  'Kick Snare CHH OHH HiTom LoTom Clap Crash Ride Cowbell Cabasa ' +
  'SideStk ElecSnr HiFloor PedalHH LoMidTm Chinese RideBl HiAgogo LoAgogo Maracas'
).split(' ')

/** The beat of an MD-7 that has never saved one: bit v is voice v, from the top row. */
const FACTORY_BEAT = [5, 0, 4, 0, 7, 0, 4, 0, 5, 0, 4, 0, 7, 0, 4, 0]

/** The Drum Looper page's ids come in runs, one for each step or voice. */
function looper(id: number, spec: Omit<ParamSpec, 'address' | 'wire'>): ParamDef {
  return define('looper', [], {
    ...spec,
    address: { page: PAGE_LOOPER, id },
    wire: { kind: 'boardA' },
  })
}

const signedAbout =
  (centre: number): Formatter =>
  (v) => ({ kind: 'number', value: v - centre, fractionDigits: 0, signed: true })

export interface LooperVoice {
  readonly sound: ParamDef
  readonly volume: ParamDef
  readonly pan: ParamDef
  readonly pitch: ParamDef
}

/** The Drum Looper's own values, which the MD-7 changes only while it shows that mode. */
export const LOOPER = {
  /** One per step, a bit for each voice that plays on it. */
  steps: FACTORY_BEAT.map((beat, step) =>
    looper(step, {
      id: `looperStep${step + 1}`,
      labelKey: 'params.looper.pattern',
      min: 0,
      max: 127,
      default: beat,
    }),
  ),
  playing: looper(16, {
    id: 'looperPlaying',
    labelKey: 'params.looper.playing',
    min: 0,
    max: 1,
    default: 0,
    options: TOGGLE,
  }),
  tempo: looper(17, {
    id: 'looperTempo',
    labelKey: 'params.looper.tempo',
    min: 60,
    max: 400,
    default: 120,
    format: scaled((v) => v, 'bpm', 0),
  }),
  /** The first step's share of each pair. Firmware from before it leaves it out of the page. */
  swing: looper(46, {
    id: 'looperSwing',
    labelKey: 'params.looper.swing',
    min: 50,
    max: 75,
    default: 50,
    format: percentOf(100),
  }),
  voices: Array.from({ length: 7 }, (_, voice): LooperVoice => ({
    sound: looper(18 + voice, {
      id: `looperSound${voice + 1}`,
      labelKey: 'params.looper.sound',
      min: 0,
      max: 359,
      default: voice,
    }),
    volume: looper(25 + voice, {
      id: `looperVolume${voice + 1}`,
      labelKey: 'params.looper.volume',
      min: 0,
      max: 127,
      default: 100,
      format: percentOf(127),
    }),
    pan: looper(32 + voice, {
      id: `looperPan${voice + 1}`,
      labelKey: 'params.looper.pan',
      min: 0,
      max: 127,
      default: 64,
      format: signedAbout(64),
    }),
    pitch: looper(39 + voice, {
      id: `looperPitch${voice + 1}`,
      labelKey: 'params.looper.pitch',
      min: -12,
      max: 12,
      default: 0,
      format: signedAbout(0),
    }),
  })),
}

export const LOOPER_PARAMS: readonly ParamDef[] = [
  ...LOOPER.steps,
  LOOPER.playing,
  LOOPER.tempo,
  LOOPER.swing,
  ...LOOPER.voices.flatMap((voice) => [voice.sound, voice.volume, voice.pan, voice.pitch]),
]
