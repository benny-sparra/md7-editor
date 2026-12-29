import { describe, expect, it } from 'vitest'

import { dx7FactoryVoice, type Dx7Voice } from './dx7'
import { junoFactoryPatch } from './juno'
import { dx7Waveform, junoWaveform, SCOPE_INPUT, scopeTrace } from './waveform'

const spans = (samples: readonly number[]) => [Math.min(...samples), Math.max(...samples)]
/** Upward crossings of the middle. */
const turns = (samples: readonly number[]) =>
  samples.filter((sample, i) => i > 0 && samples[i - 1] < 0 && sample >= 0).length

describe('scopeTrace', () => {
  const tone = (shift: number) =>
    Array.from({ length: SCOPE_INPUT }, (_, i) => Math.sin((2 * Math.PI * (i + shift)) / 200))

  it('holds a steady note still, wherever it is in its turn', () => {
    const first = scopeTrace(tone(0), 128)
    expect(first).toHaveLength(128)
    scopeTrace(tone(77), 128).forEach((sample, i) => expect(sample).toBeCloseTo(first[i], 1))
  })

  it('draws silence flat', () => {
    expect(new Set(scopeTrace(new Float32Array(SCOPE_INPUT), 128))).toEqual(new Set([0]))
  })
})

/** Each factory patch's two waveforms, by its number in the bank. Worked out once: it's slow. */
const factoryWaveforms = new Map<number, { juno: number[]; dx7: number[] }>()
function factoryWaveform(index: number) {
  const made = factoryWaveforms.get(index) ?? {
    juno: junoWaveform(junoFactoryPatch(index)),
    dx7: dx7Waveform(dx7FactoryVoice(128 + index)),
  }
  factoryWaveforms.set(index, made)
  return made
}

// A test for each quarter, so none has long to run when the computer is busy.
describe.each([0, 32, 64, 96])('waveforms of factory patches from %i', (first) => {
  const patches = Array.from({ length: 32 }, (_, i) => first + i)

  it('fill the drawing for every patch that sounds, with no bad numbers', () => {
    for (const index of patches) {
      const { juno, dx7 } = factoryWaveform(index)
      expect([...juno, ...dx7].every(Number.isFinite)).toBe(true)
      for (const samples of [juno, dx7]) {
        const [low, high] = spans(samples)
        // A few Juno patches are silent, or only their filter's own whistle.
        if (samples === juno && low === 0 && high === 0) continue
        expect(low).toBeCloseTo(-1)
        expect(high).toBeCloseTo(1)
      }
    }
  })

  it('loop without a seam, even with noise or operators out of tune', () => {
    const steps = (samples: readonly number[]) =>
      samples.map((sample, i) => Math.abs(samples[(i + 1) % samples.length] - sample))
    for (const index of patches) {
      for (const samples of Object.values(factoryWaveform(index))) {
        const all = steps(samples)
        expect(all.at(-1)).toBeLessThanOrEqual(Math.max(...all.slice(0, -1)) + 1e-9)
      }
    }
  })
})

describe('waveforms', () => {
  it('draws a Juno saw rounder as the filter closes, and nothing with the VCA shut', () => {
    const saw = {
      ...junoFactoryPatch(0),
      range: 8 as const,
      saw: true,
      pulse: false,
      dcoSub: 0,
      dcoNoise: 0,
      vcfEnv: 0,
      vcfRes: 0,
      vcfFreq: 127,
    }
    const steepest = (samples: readonly number[]) =>
      Math.max(...samples.slice(1).map((sample, i) => Math.abs(sample - samples[i])))
    expect(steepest(junoWaveform(saw))).toBeGreaterThan(
      4 * steepest(junoWaveform({ ...saw, vcfFreq: 40 })),
    )
    // An octave up has twice the turns.
    const round = { ...saw, vcfFreq: 40 }
    const octave = turns(junoWaveform({ ...round, range: 4 })) / turns(junoWaveform(round))
    expect(octave).toBeGreaterThan(1.7)
    expect(octave).toBeLessThan(2.3)
    expect(spans(junoWaveform({ ...saw, vcaLevel: 0 }))).toEqual([0, 0])
  })

  it('draws a lone DX7 carrier as a sine, and a modulated one as something else', () => {
    const factory = dx7FactoryVoice(128)
    const voice = (modulator: number): Dx7Voice => ({
      ...factory,
      algorithm: 1,
      feedback: 0,
      operators: factory.operators.map((op, i) => ({
        ...op,
        mode: 'ratio',
        coarse: 1,
        fine: 0,
        detune: 7,
        outputLevel: i === 0 ? 99 : i === 1 ? modulator : 0,
      })),
    })
    const sine = dx7Waveform(voice(0))
    sine.forEach((sample, i) => expect(sample).toBeCloseTo(Math.sin((2 * Math.PI * i) / 120), 1))
    const bent = dx7Waveform(voice(90))
    expect(Math.max(...bent.map((sample, i) => Math.abs(sample - sine[i])))).toBeGreaterThan(0.5)
  })
})
