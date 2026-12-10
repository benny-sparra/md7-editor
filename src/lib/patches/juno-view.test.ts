import { describe, expect, it } from 'vitest'

import { JUNO_SLIDERS, decodeJuno, junoFactoryPatch } from './juno'
import {
  junoAttackMs,
  junoCutoffHz,
  junoDecayMs,
  junoEnvelopeAt,
  junoEnvelopePoints,
  junoLfoDelayMs,
  junoLfoRateHz,
  junoPanel,
  junoReleaseMs,
  junoResonanceQ,
  setJunoSwitch,
  type JunoSliderView,
  type JunoSwitchView,
} from './juno-view'

/** Sliders 0, 8, 16 … 120 in byte order; 8′, pulse, chorus I; PWM manual, env −, gate, HPF 2. */
const BYTES = [...JUNO_SLIDERS.map((_, i) => i * 8), 0b0100_1010, 0b0000_1111]

const controls = (patch = decodeJuno(BYTES)) => junoPanel(patch).flatMap((s) => s.controls)
const find = (id: string) => controls().find((c) => c.id === id)
const slider = (id: string) => find(id) as JunoSliderView
const switchView = (id: string) => find(id) as JunoSwitchView

describe('Juno scaling (ref 08 §1.2)', () => {
  it('follows the engine’s formulas at each end of the slider', () => {
    expect(junoLfoRateHz(0)).toBeCloseTo(0.5)
    expect(junoLfoRateHz(127)).toBeCloseTo(0.6 * 2 ** 5.08 - 0.1)
    expect(junoLfoDelayMs(0)).toBeCloseTo(5)
    expect(junoCutoffHz(0)).toBeCloseTo(13)
    expect(junoResonanceQ(0)).toBeCloseTo(0.7)
    expect(junoResonanceQ(127)).toBeCloseTo(11.2)
    expect(junoAttackMs(0)).toBe(6)
    expect(junoAttackMs(127)).toBe(1022)
    expect(junoDecayMs(0)).toBe(0)
    expect(junoReleaseMs(0)).toBe(0)
  })
})

describe('junoPanel', () => {
  it('lays the patch out in Juno-106 panel order', () => {
    const panel = junoPanel(decodeJuno(BYTES))
    expect(panel.map((section) => section.id)).toEqual([
      'lfo',
      'dco',
      'hpf',
      'vcf',
      'vca',
      'env',
      'chorus',
    ])
    expect(panel.find((s) => s.id === 'dco')?.controls.map((c) => c.id)).toEqual([
      'range',
      'dcoLfo',
      'dcoPwm',
      'pwmSource',
      'pulse',
      'saw',
      'dcoSub',
      'dcoNoise',
    ])
  })

  it('shows every slider once, with its raw value', () => {
    const sliders = controls().filter((c): c is JunoSliderView => c.kind === 'slider')
    expect(sliders.map((s) => s.id).sort()).toEqual([...JUNO_SLIDERS].sort())
    for (const s of sliders) expect(s.raw).toBe(JUNO_SLIDERS.indexOf(s.id) * 8)
  })

  it('selects each switch’s position from the patch', () => {
    const position = (id: string) => switchView(id).position
    expect(position('range')).toBe(1) // 16′, 8′, 4′
    expect(position('pulse')).toBe(1)
    expect(position('saw')).toBe(0)
    expect(position('pwmSource')).toBe(1)
    expect(position('vcfEnvPolarity')).toBe(1)
    expect(position('vcaMode')).toBe(1)
    expect(position('hpf')).toBe(2)
    expect(position('chorus')).toBe(1) // off, I, II
    expect(switchView('chorus').options).toEqual([
      'patches.juno.option.chorusoff',
      'patches.juno.option.chorusI',
      'patches.juno.option.chorusII',
    ])
  })

  it('gives values in engine units, switching long times to seconds', () => {
    // Attack 11 × 8 = 88: 6 + 704 ms. Decay 12 × 8 = 96: 80 × 2^8.16 − 80 ≈ 22.8 s.
    expect(slider('envAttack').display).toEqual({
      kind: 'number',
      value: 710,
      unit: 'ms',
      fractionDigits: 0,
    })
    expect(slider('envDecay').display).toMatchObject({
      unit: 'seconds',
      fractionDigits: 1,
    })
    expect(slider('lfoRate').display).toEqual({
      kind: 'number',
      value: 0.5,
      unit: 'hz',
      fractionDigits: 2,
    })
    expect(slider('vcaLevel').display).toMatchObject({
      value: 63,
      unit: 'percent',
    })
  })

  it('reads every factory patch with each switch on a real position', () => {
    const unset = Array.from({ length: 128 }, (_, index) =>
      controls(junoFactoryPatch(index))
        .filter((c) => c.kind === 'switch' && c.position < 0)
        .map((c) => `${index} ${c.id}`),
    ).flat()
    expect(unset).toEqual([])
  })
})

describe('setJunoSwitch', () => {
  it('moves each switch to each of its positions and no further', () => {
    const patch = junoFactoryPatch(0)
    const switches = junoPanel(patch).flatMap((section) =>
      section.controls.filter((control) => control.kind === 'switch'),
    )
    expect(switches).toHaveLength(8)
    for (const control of switches) {
      control.options.forEach((_, position) => {
        const moved = junoPanel(setJunoSwitch(patch, control.id, position))
          .flatMap((section) => section.controls)
          .find((other) => other.id === control.id)
        expect(moved).toMatchObject({ position })
      })
      expect(setJunoSwitch(patch, control.id, 9)).toBe(patch)
    }
  })
})

describe('junoEnvelopePoints and junoEnvelopeAt', () => {
  const envelope = { envAttack: 20, envDecay: 60, envSustain: 90, envRelease: 40 }

  it('reads back the settings from the corners it draws', () => {
    junoEnvelopePoints(envelope).forEach(({ x, y }, point) => {
      expect({ ...envelope, ...junoEnvelopeAt(envelope, point, x, y) }).toEqual(envelope)
    })
  })

  it('keeps a corner dragged far outside the drawing within the sliders’ range', () => {
    expect(junoEnvelopeAt(envelope, 1, -1000, -1000)).toEqual({ envDecay: 0, envSustain: 127 })
    expect(junoEnvelopeAt(envelope, 3, 1000, 1000)).toEqual({ envRelease: 127 })
  })
})
