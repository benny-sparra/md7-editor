import { describe, expect, it } from 'vitest'
import { DX7_AMY_STRINGS } from '@/test/fixtures/dx7-amy'
import { dx7FactoryVoice, type Dx7Voice } from './dx7'
import { dx7ToAmy } from './dx7-amy'

/** Patch 128, DX7 BRASS 1. */
const brass = dx7FactoryVoice(128)
type Operator = Dx7Voice['operators'][number]

/** Replaces operator `n` (1..6) of the voice. */
const withOp = (n: number, changes: Partial<Operator>, voice: Dx7Voice = brass): Dx7Voice => ({
  ...voice,
  operators: voice.operators.map((op, i) => (i === n - 1 ? { ...op, ...changes } : op)),
})
const withLfo = (changes: Partial<Dx7Voice['lfo']>, voice: Dx7Voice = brass): Dx7Voice => ({
  ...voice,
  lfo: { ...voice.lfo, ...changes },
})

/** The messages for one osc, without their `v<osc>` prefix. */
const osc = (wire: string, n: number) =>
  wire
    .split('Z')
    .find((m) => m.startsWith(`v${n}`))!
    .slice(`v${n}`.length)

/** Operator `n` (1..6) sits on osc `8 - n`. */
const opOsc = (wire: string, n: number) => osc(wire, 8 - n)

describe('dx7ToAmy', () => {
  it('builds the string upstream fm.py builds for every factory voice', () => {
    expect(DX7_AMY_STRINGS).toHaveLength(128)
    DX7_AMY_STRINGS.forEach((expected, i) => {
      expect(dx7ToAmy(dx7FactoryVoice(128 + i)), `patch ${128 + i}`).toBe(expected)
    })
  })

  it('lays out eight oscs: operators 6..1 on 2..7, the LFO on 1, the algorithm on 0', () => {
    const order = dx7ToAmy(brass)
      .split('Z')
      .filter(Boolean)
      .map((m) => m[1])
    expect(order).toEqual(['2', '3', '4', '5', '6', '7', '1', '0'])
    expect(osc(dx7ToAmy(brass), 0)).toMatch(/^w8a1,0,1,0,0,0f0,1,0,1,0,.*L1O2,3,4,5,6,7o\d+$/)
  })

  it('sets the algorithm from 1..32', () => {
    expect(osc(dx7ToAmy({ ...brass, algorithm: 1 }), 0)).toMatch(/o1$/)
    expect(osc(dx7ToAmy({ ...brass, algorithm: 32 }), 0)).toMatch(/o32$/)
  })

  it('sets feedback to 0.00125 × 2^fb', () => {
    const feedback = (fb: number) =>
      osc(dx7ToAmy({ ...brass, feedback: fb }), 0).match(/b([^A]+)A/)![1]
    expect([0, 1, 2, 3, 7].map(feedback)).toEqual(['0.00125', '0.0025', '0.005', '0.01', '0.16'])
  })

  it('sets each operator output level to 2 × 2^((L − 99)/8)', () => {
    const amp = (level: number) =>
      opOsc(dx7ToAmy(withOp(1, { outputLevel: level })), 1).match(/^a([^,]+),/)![1]
    expect(amp(99)).toBe('2')
    expect(amp(91)).toBe('1')
    expect(amp(75)).toBe('0.25')
    expect(amp(0)).toBe(String(Number((2 * 2 ** (-99 / 8)).toFixed(6))))
  })

  it('sets a ratio operator to coarse × (1 + (fine + (detune − 7)/8)/100), coarse 0 being 0.5', () => {
    const ratio = (coarse: number, fine = 0, detune = 7) =>
      opOsc(dx7ToAmy(withOp(2, { mode: 'ratio', coarse, fine, detune })), 2).match(/I([^Z]+)$/)![1]
    expect(ratio(1)).toBe('1')
    expect(ratio(3)).toBe('3')
    expect(ratio(0)).toBe('0.5')
    expect(ratio(2, 50)).toBe('3')
    expect(ratio(1, 0, 15 - 1)).toBe('1.00875')
    expect(ratio(1, 0, 0)).toBe('0.99125')
    expect(opOsc(dx7ToAmy(withOp(2, { mode: 'ratio', coarse: 1 })), 2)).not.toMatch(/f\d/)
  })

  it('sets a fixed-frequency operator to 10^((coarse & 3) + (fine + (detune − 7)/8)/100) Hz', () => {
    const hz = (coarse: number, fine = 0, detune = 7) =>
      opOsc(dx7ToAmy(withOp(3, { mode: 'fixed', coarse, fine, detune })), 3)
    expect(hz(0)).toMatch(/f1P/)
    expect(hz(1)).toMatch(/f10P/)
    expect(hz(2)).toMatch(/f100P/)
    expect(hz(3)).toMatch(/f1000P/)
    expect(hz(5)).toMatch(/f10P/) // only the low two bits count
    expect(hz(2, 50)).toMatch(/f316\.227766P/)
    expect(hz(1)).not.toMatch(/I\d/)
  })

  it('maps the LFO waves and speeds', () => {
    const wave = (w: number) => osc(dx7ToAmy(withLfo({ wave: w })), 1).match(/^w(\d)/)![1]
    expect([0, 1, 2, 3, 4, 5].map(wave)).toEqual(['4', '2', '3', '1', '0', '5'])
    const speed = (s: number) => osc(dx7ToAmy(withLfo({ speed: s })), 1).match(/f([^P]+)P/)![1]
    expect(['0', '30', '64', '70', '99'].map((s) => speed(Number(s)))).toEqual([
      '0.064',
      '5',
      '10.666667',
      '16.666667',
      '50.29',
    ])
  })

  it('scales pitch modulation by sensitivity and depth, and amp modulation by operator', () => {
    const pitch = (pms: number, depth: number) =>
      osc(dx7ToAmy(withLfo({ pitchModSensitivity: pms, pitchModDepth: depth })), 0).match(
        /f0,1,0,1,0,([^b]+)b/,
      )![1]
    expect(pitch(0, 99)).toBe('0')
    expect(pitch(1, 99)).toBe('0.05')
    expect(pitch(3, 99)).toBe(String(Number(((0.6 * 1.7 ** 2 * 99) / 1188).toFixed(6))))
    const amp = (ams: number) =>
      opOsc(dx7ToAmy(withOp(1, { ampModSensitivity: ams }, withLfo({ ampModDepth: 99 }))), 1).match(
        /^a[^,]+,0,0,1,0,([^P]+)P/,
      )![1]
    expect(amp(0)).toBe('0')
    expect(amp(1)).toBe('1')
    expect(amp(3)).toBe('1')
  })

  it('drops the parameters the MD-7 engine never receives', () => {
    const base = dx7ToAmy(brass)
    const dropped: Dx7Voice = {
      ...brass,
      transpose: 0,
      oscillatorSync: !brass.oscillatorSync,
      lfo: { ...brass.lfo, delay: 99, sync: !brass.lfo.sync },
      operators: brass.operators.map((op) => ({
        ...op,
        rateScaling: 7,
        velocitySensitivity: 7,
        levelScaling: {
          breakPoint: 99,
          leftDepth: 99,
          rightDepth: 99,
          leftCurve: 3,
          rightCurve: 3,
        },
      })),
    }
    expect(dx7ToAmy(dropped)).toBe(base)
    expect(dx7ToAmy({ ...brass, name: 'RENAMED' })).toBe(base)
  })

  it('stays well formed for out-of-range bytes', () => {
    const hostile: Dx7Voice = {
      ...brass,
      algorithm: 255,
      feedback: 255,
      transpose: 255,
      pitchEnvelope: { rates: [255, -5, NaN, 1e9], levels: [255, 255, -1, Infinity] },
      lfo: {
        speed: 255,
        delay: 255,
        pitchModDepth: 255,
        ampModDepth: 255,
        sync: true,
        wave: 255,
        pitchModSensitivity: 255,
      },
      operators: brass.operators.map((op) => ({
        ...op,
        envelope: { rates: [255, 255, 255, 255], levels: [255, 0, 255, 255] },
        outputLevel: 255,
        coarse: 255,
        fine: 255,
        detune: 255,
        ampModSensitivity: 255,
      })),
    }
    const wire = dx7ToAmy(hostile)
    expect(wire).not.toMatch(/NaN|Infinity|undefined|e[+-]\d/)
    expect(wire).toMatch(/^(v\d[^Zv]*(?:v[^Z]*)?Z){8}$/)
    expect(wire.length).toBeLessThan(2000)
    expect(wire).toMatch(/o32Z$/)
    const negative = dx7ToAmy({ ...brass, algorithm: -3, feedback: -1 })
    expect(negative).toMatch(/o1Z$/)
    expect(negative).toContain('b0.00125A')
  })
})
