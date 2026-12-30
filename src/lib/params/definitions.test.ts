import { describe, expect, it } from 'vitest'
import {
  EFFECTS_PARAMS,
  LOOPER,
  LOOPER_DRUMS,
  LOOPER_PARAMS,
  PAGE_LOOPER,
  PAGE_MIDI,
  PAGE_SETTINGS,
  PAGE_SOUND,
  PAGE_VOLUMES,
  SETTINGS_PARAMS,
  SOUND_PARAMS,
} from './definitions'
import {
  attackMs,
  cutoffHz,
  decayReleaseMs,
  filterEnvOctaves,
  filterLfoOctaves,
  resonanceQ,
} from './scaling'
import type { ParamDef } from './types'

const ALL = [...SOUND_PARAMS, ...EFFECTS_PARAMS, ...SETTINGS_PARAMS, ...LOOPER_PARAMS]
const byId = (id: string): ParamDef => {
  const param = ALL.find((p) => p.id === id)
  if (!param) throw new Error(`no param ${id}`)
  return param
}
const shown = (id: string, raw: number) => byId(id).format(raw)

describe('engine scaling (ref 04 §2)', () => {
  it('maps cutoff 0..127 to 65 Hz .. ~12 kHz', () => {
    expect(cutoffHz(0)).toBe(65)
    expect(cutoffHz(127)).toBeCloseTo(65 * 2 ** 7.53, 6)
    expect(cutoffHz(127)).toBeCloseTo(12013, 0)
    expect(cutoffHz(64)).toBeCloseTo(65 * 2 ** ((64 * 7.53) / 127), 6)
  })

  it('maps resonance to Q 0.70 .. ~10.9', () => {
    expect(resonanceQ(0)).toBeCloseTo(0.7, 10)
    expect(resonanceQ(32)).toBeCloseTo(1.4, 10)
    expect(resonanceQ(64)).toBeCloseTo(2.8, 10)
    expect(resonanceQ(127)).toBeCloseTo(10.96, 2)
  })

  it('maps envelope times', () => {
    expect(attackMs(0)).toBe(0)
    expect(attackMs(127)).toBe(2000)
    expect(decayReleaseMs(127)).toBe(3000)
    expect(decayReleaseMs(64)).toBeCloseTo(1511.81, 2)
  })

  it('maps filter depths in octaves', () => {
    expect(filterEnvOctaves(127)).toBe(5)
    expect(filterLfoOctaves(127)).toBe(2)
  })
})

describe('formatters', () => {
  it('shows units rounded for display', () => {
    expect(shown('filterCutoff', 0)).toMatchObject({ kind: 'number', value: 65, unit: 'hz' })
    expect(shown('filterCutoff', 127)).toMatchObject({ value: 12013, unit: 'hz' })
    expect(shown('filterResonance', 64)).toMatchObject({ value: 2.8, unit: 'q' })
    expect(shown('filterResonance', 127)).toMatchObject({ value: 10.96, unit: 'q' })
    expect(shown('attack', 127)).toMatchObject({ value: 2000, unit: 'ms' })
    expect(shown('decay', 64)).toMatchObject({ value: 1512, unit: 'ms' })
    expect(shown('release', 127)).toMatchObject({ value: 3000, unit: 'ms' })
    expect(shown('sustain', 127)).toMatchObject({ value: 100, unit: 'percent' })
    expect(shown('filterEnv', 64)).toMatchObject({ value: 2.52, unit: 'octaves' })
  })

  it('names the filter types LP12, LP24, BP, HP', () => {
    expect([0, 1, 2, 3].map((v) => shown('filterType', v))).toEqual([
      { kind: 'option', labelKey: 'params.option.filterType.lp12' },
      { kind: 'option', labelKey: 'params.option.filterType.lp24' },
      { kind: 'option', labelKey: 'params.option.filterType.bp' },
      { kind: 'option', labelKey: 'params.option.filterType.hp' },
    ])
  })

  it('shows vibrato 0 as off and bend as signed', () => {
    expect(shown('vibrato', 0)).toEqual({ kind: 'option', labelKey: 'params.option.off' })
    expect(shown('vibrato', 30)).toMatchObject({ kind: 'number', value: 30 })
    expect(shown('bend', -127)).toMatchObject({ value: -127, signed: true })
  })

  it('clamps and rounds raw values to the range', () => {
    expect(shown('filterCutoff', 500)).toEqual(shown('filterCutoff', 127))
    expect(shown('filterType', 9)).toEqual(shown('filterType', 3))
    expect(shown('midiChannel', 0)).toMatchObject({ value: 1 })
    expect(shown('attack', 126.6)).toEqual(shown('attack', 127))
  })
})

describe('definitions', () => {
  it('has the 12 M1 roles in AUX3 order with their CMD_SET_PARAM ids (ref 05 §2.4)', () => {
    expect(SOUND_PARAMS.slice(0, 12).map((p) => [p.id, p.wire])).toEqual([
      ['bend', { kind: 'command', command: 0x4d }],
      ['mod', { kind: 'setParam', paramId: 0x16 }],
      ['filterCutoff', { kind: 'setParam', paramId: 0x06 }],
      ['filterResonance', { kind: 'setParam', paramId: 0x07 }],
      ['filterEnv', { kind: 'setParam', paramId: 0x14 }],
      ['keyTracking', { kind: 'setParam', paramId: 0x15 }],
      ['filterType', { kind: 'setParam', paramId: 0x13 }],
      ['vibrato', { kind: 'setParam', paramId: 0x0e }],
      ['attack', { kind: 'setParam', paramId: 0x0f }],
      ['decay', { kind: 'setParam', paramId: 0x10 }],
      ['sustain', { kind: 'setParam', paramId: 0x11 }],
      ['release', { kind: 'setParam', paramId: 0x12 }],
    ])
  })

  it('uses Board A defaults', () => {
    expect(Object.fromEntries(SOUND_PARAMS.slice(0, 12).map((p) => [p.id, p.default]))).toEqual({
      bend: 0,
      mod: 0,
      filterCutoff: 127,
      filterResonance: 64,
      filterEnv: 64,
      keyTracking: 64,
      filterType: 1,
      vibrato: 0,
      attack: 0,
      decay: 0,
      sustain: 127,
      release: 0,
    })
  })

  it('covers PARAM_FX_* 0x01..0x05', () => {
    expect(EFFECTS_PARAMS.map((p) => p.wire)).toEqual(
      [1, 2, 3, 4, 5].map((paramId) => ({ kind: 'setParam', paramId })),
    )
  })

  it('addresses the pages the firmware has, ids as md7_protocol.h lists them', () => {
    const page = (number: number) =>
      ALL.filter((p) => p.address?.page === number)
        .sort((a, b) => a.address!.id - b.address!.id)
        .map((p) => [p.address!.id, p.id, p.min, p.max])
    expect(page(PAGE_SOUND)).toEqual([
      [0, 'bend', -127, 127],
      [1, 'mod', 0, 127],
      [2, 'filterCutoff', 0, 127],
      [3, 'filterResonance', 0, 127],
      [4, 'filterEnv', 0, 127],
      [5, 'keyTracking', 0, 127],
      [6, 'filterType', 0, 3],
      [7, 'vibrato', 0, 127],
      [8, 'attack', 0, 127],
      [9, 'decay', 0, 127],
      [10, 'sustain', 0, 127],
      [11, 'release', 0, 127],
      [12, 'patch', 0, 359],
      [13, 'octave', -2, 2],
      [14, 'arpBpm', 40, 240],
    ])
    expect(page(PAGE_SETTINGS)).toEqual([
      [0, 'usbAudio', 0, 1],
      [1, 'dualOut', 0, 1],
      [2, 'ledBrightness', 0, 100],
      [3, 'micGain', 0, 100],
    ])
    expect(page(PAGE_MIDI)).toEqual([
      [0, 'bluetoothMidi', 0, 1],
      [1, 'usbMidi', 0, 1],
      [2, 'midiChannel', 1, 16],
      [3, 'm0Control', 0, 4],
      [4, 'm0Feature', 0, 4],
      [5, 'm1Control', 0, 4],
      [6, 'm1Feature', 0, 4],
    ])
    expect(page(PAGE_VOLUMES)).toEqual([
      [0, 'speakerVolume', 0, 100],
      [1, 'headphoneVolume', 0, 100],
      [2, 'usbVolume', 0, 100],
    ])
    const run = (from: number, count: number, id: string, min: number, max: number) =>
      Array.from({ length: count }, (_, i) => [from + i, `${id}${i + 1}`, min, max])
    expect(page(PAGE_LOOPER)).toEqual([
      ...run(0, 16, 'looperStep', 0, 127),
      [16, 'looperPlaying', 0, 1],
      [17, 'looperTempo', 60, 400],
      ...run(18, 7, 'looperSound', 0, 359),
      ...run(25, 7, 'looperVolume', 0, 127),
      ...run(32, 7, 'looperPan', 0, 127),
      ...run(39, 7, 'looperPitch', -12, 12),
      [46, 'looperSwing', 50, 75],
    ])
  })

  it('says what every parameter without an address is waiting for', () => {
    for (const p of ALL) expect(p.requires.length > 0).toBe(p.address === undefined)
  })

  it('has unique ids, valid ranges and i18n keys rather than text', () => {
    expect(new Set(ALL.map((p) => p.id)).size).toBe(ALL.length)
    for (const p of ALL) {
      expect(p.labelKey).toMatch(/^params\.(looper\.)?[a-zA-Z0-9]+$/)
      expect(p.default).toBeGreaterThanOrEqual(p.min)
      expect(p.default).toBeLessThanOrEqual(p.max)
      p.format(p.min)
      p.format(p.max)
    }
  })

  it('has one option key per raw value for enumerated parameters', () => {
    const enumerated = ALL.filter((p) => p.options)
    expect(enumerated.map((p) => p.id)).toEqual([
      'filterType',
      'fxType',
      'bluetoothMidi',
      'usbMidi',
      'm0Control',
      'm0Feature',
      'm1Control',
      'm1Feature',
      'usbAudio',
      'dualOut',
      'looperPlaying',
    ])
    for (const p of enumerated) {
      const options = p.options ?? []
      expect(options).toHaveLength(p.max - p.min + 1)
      for (const key of options) expect(key).toMatch(/^params\.option\.[a-zA-Z0-9.]+$/)
    }
  })
})

describe('the Drum Looper', () => {
  it('has the MD-7’s 21 drums, and starts with its first seven and its own beat', () => {
    expect(LOOPER_DRUMS).toHaveLength(21)
    expect(LOOPER.voices.map(({ sound }) => LOOPER_DRUMS[sound.default])).toEqual(
      'Kick Snare CHH OHH HiTom LoTom Clap'.split(' '),
    )
    const hits = (voice: number) =>
      LOOPER.steps.flatMap(({ default: beat }, step) => ((beat >> voice) & 1 ? [step + 1] : []))
    expect(hits(0)).toEqual([1, 5, 9, 13])
    expect(hits(1)).toEqual([5, 13])
    expect(hits(2)).toEqual([1, 3, 5, 7, 9, 11, 13, 15])
  })

  it('shows pan and pitch either side of the middle', () => {
    expect(shown('looperPan1', 0)).toMatchObject({ value: -64, signed: true })
    expect(shown('looperPan1', 64)).toMatchObject({ value: 0 })
    expect(shown('looperPitch7', -12)).toMatchObject({ value: -12, signed: true })
  })
})
