import { describe, expect, it } from 'vitest'
import { EFFECTS_PARAMS, SETTINGS_PARAMS, SOUND_PARAMS } from './definitions'
import {
  attackMs,
  cutoffHz,
  decayReleaseMs,
  filterEnvOctaves,
  filterLfoOctaves,
  resonanceQ,
} from './scaling'
import type { ParamDef } from './types'

const ALL = [...SOUND_PARAMS, ...EFFECTS_PARAMS, ...SETTINGS_PARAMS]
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
    expect(SOUND_PARAMS.map((p) => [p.id, p.wire])).toEqual([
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
    expect(Object.fromEntries(SOUND_PARAMS.map((p) => [p.id, p.default]))).toEqual({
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

  it('keeps every parameter disabled until the firmware supports it', () => {
    for (const p of ALL) {
      expect(p.available).toBe(false)
      expect(p.requires.length).toBeGreaterThan(0)
    }
  })

  it('has unique ids, valid ranges and i18n keys rather than text', () => {
    expect(new Set(ALL.map((p) => p.id)).size).toBe(ALL.length)
    for (const p of ALL) {
      expect(p.labelKey).toMatch(/^params\.[a-zA-Z0-9]+$/)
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
    ])
    for (const p of enumerated) {
      const options = p.options ?? []
      expect(options).toHaveLength(p.max - p.min + 1)
      for (const key of options) expect(key).toMatch(/^params\.option\.[a-zA-Z0-9.]+$/)
    }
  })
})
