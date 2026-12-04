import { describe, expect, it } from 'vitest'
import { JUNO_AMY_SETUP, JUNO_AMY_STRINGS } from '@/test/fixtures/juno-amy'
import { JUNO_SLIDERS, junoFactoryPatch, type JunoPatch } from './juno'
import { junoToAmy } from './juno-amy'

/** A11 Brass Set 1: 16′ saw, manual PWM, positive VCF envelope, VCA on the envelope, chorus I. */
const brass = junoFactoryPatch(0)
const amy = (changes: Partial<JunoPatch>) => junoToAmy({ ...brass, ...changes })
/** The messages for one osc, in order, without their `v<osc>` prefix. */
const osc = (wire: string, n: number) =>
  wire
    .split('Z')
    .filter((m) => m.startsWith(`v${n}`) && !/^v\dw/.test(m))
    .map((m) => m.slice(2))

describe('junoToAmy', () => {
  it('builds the string upstream juno.py builds for every factory patch', () => {
    expect(JUNO_AMY_STRINGS).toHaveLength(128)
    JUNO_AMY_STRINGS.forEach((expected, i) => {
      expect(junoToAmy(junoFactoryPatch(i)), `patch ${i}`).toBe(JUNO_AMY_SETUP + expected)
    })
  })

  it('pitches the DCO from 440 Hz at 8′, with the sub an octave down', () => {
    const pitches = (range: JunoPatch['range']) =>
      [2, 3, 4].map((n) => osc(amy({ range }), n)[0].match(/f(\d+),/)?.[1])
    expect(pitches(16)).toEqual(['220', '220', '110'])
    expect(pitches(8)).toEqual(['440', '440', '220'])
    expect(pitches(4)).toEqual(['880', '880', '440'])
  })

  it('sets the global chorus off, I or II', () => {
    expect(amy({ chorus: 'off' })).toMatch(/k0Z$/)
    expect(amy({ chorus: 'I' })).toMatch(/k1,,0\.5,0\.5Z$/)
    expect(amy({ chorus: 'II' })).toMatch(/k1,,0\.83,0\.5Z$/)
  })

  it('stands the bus EQ in for the HPF', () => {
    const eq = (hpf: JunoPatch['hpf']) => amy({ hpf }).match(/x([^k]+)k/)?.[1]
    expect([0, 1, 2, 3].map((hpf) => eq(hpf as JunoPatch['hpf']))).toEqual([
      '7,-3,-3',
      '0,0,0',
      '-8,0,0',
      '-15,8,8',
    ])
  })

  it('drives the VCA from the ADSR, or opens it on the gate and leaves the ADSR to the VCF', () => {
    expect(osc(amy({ vcaMode: 'env' }), 0)).toEqual([
      'F179.93,0.677,,5.024,0,0R0.93',
      'a0.85,,1,1,0A30,1,1355,0.354,232,0',
    ])
    expect(osc(amy({ vcaMode: 'gate' }), 0)).toEqual([
      'F179.93,0.677,,0,5.024,0R0.93',
      'a0.85,,1,1,0A0,1,0,1,0,0B30,1,1355,0.354,232,0',
    ])
  })

  it('inverts the VCF envelope, keeping the sign of a zero depth as Python prints it', () => {
    expect(osc(amy({ vcfEnvPolarity: 'negative' }), 0)[0]).toBe('F179.93,0.677,,-5.024,0,0R0.93')
    expect(osc(amy({ vcfEnvPolarity: 'negative', vcfEnv: 0 }), 0)[0]).toBe(
      'F179.93,0.677,,-0,0,0R0.93',
    )
    expect(osc(amy({ vcfEnvPolarity: 'negative', vcaMode: 'gate' }), 0)[0]).toBe(
      'F179.93,0.677,,0,-5.024,0R0.93',
    )
  })

  it('moves the PWM depth between the LFO and the manual duty', () => {
    expect(osc(amy({ pwmSource: 'manual' }), 2)[0]).toContain('d0.902,,,,,0m0')
    expect(osc(amy({ pwmSource: 'lfo' }), 2)[0]).toContain('d0.5,,,,,0.402m0')
  })

  it('switches the pulse and saw on and off, and picks the 12 dB/oct low-pass', () => {
    expect(osc(amy({ pulse: true, saw: false }), 2)[0]).toMatch(/^a1,,0,0/)
    expect(osc(amy({ pulse: true, saw: false }), 3)[0]).toMatch(/^a0,,0,0/)
    expect(amy({ lowPass12: false })).toContain('v0w20c2L1G4Z')
    expect(amy({ lowPass12: true })).toContain('v0w20c2L1G1Z')
  })

  // Expected strings from upstream juno.py fed brass's switches with HPF 2 and every slider at
  // 0 or 127 (and with a negative VCF envelope and the VCA gate).
  it('matches upstream at both ends of every slider', () => {
    const all = (value: number, changes: Partial<JunoPatch> = {}) =>
      amy({ ...Object.fromEntries(JUNO_SLIDERS.map((name) => [name, value])), hpf: 2, ...changes })
    const tail = 'Zx-8,0,0k1,,0.5,0.5Z'
    const dco = (mod: string, duty: string, level: string) =>
      `Zv2a0,,0,0f220,1,,,,${mod},1d${duty},,,,,0m0Zv3a1,,0,0f220,1,,,,${mod},1m0` +
      `Zv4a${level},,0,0f110,1,,,,${mod},1m0Zv5a${level},,0,0`
    expect(all(127)).toBe(
      `${JUNO_AMY_SETUP}v1f20.195A5991,1.0,10000,0${dco('0.03', '1', '1')}` +
        `Zv0F84288,1,,11,0,1.25R11.2Zv0a1,,1,1,0A1022,1,142057,1,23282,0${tail}`,
    )
    expect(all(0)).toBe(
      `${JUNO_AMY_SETUP}v1f0.5A5,1.0,10000,0${dco('0', '0.5', '0')}` +
        `Zv0F13,0,,0,0,0R0.7Zv0a0,,1,1,0A6,1,0,0,0,0${tail}`,
    )
    const inverted = { vcfEnvPolarity: 'negative', vcaMode: 'gate' } as const
    expect(all(127, inverted)).toContain(
      'Zv0F84288,1,,0,-11,1.25R11.2Zv0a1,,1,1,0A0,1,0,1,0,0B1022,',
    )
    expect(all(0, inverted)).toContain('Zv0F13,0,,0,-0,0R0.7Zv0a0,,1,1,0A0,1,0,1,0,0B6,1,0,0,0,0Z')
  })
})
