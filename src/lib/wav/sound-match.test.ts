import { describe, expect, it } from 'vitest'

import { drum, type DrumVoice } from '@/test/fixtures/drums'
import { soundFeatures } from '@/lib/wav/features'
import {
  bySound,
  roleByRules,
  roleBySound,
  soundDistance,
  SOUND_THRESHOLDS,
  type ConfirmedSound,
} from '@/lib/wav/sound-match'
import type { SampleRole } from '@/lib/workspace/types'

const RATES = [22_050, 32_000, 44_100, 48_000, 88_200, 96_000]
const measure = (voice: DrumVoice, rate = 48_000) => soundFeatures([drum(voice, rate)], rate)!

/** The five drum roles, each voice at six sample rates: six samples a role. */
const ROLES: [DrumVoice, SampleRole][] = [
  ['kick', 'kick'],
  ['snare', 'snare'],
  ['clap', 'clap'],
  ['closedHat', 'closed-hat'],
  ['openHat', 'open-hat'],
]
const confirmed: ConfirmedSound[] = ROLES.flatMap(([voice, role]) =>
  RATES.map((rate) => ({ features: measure(voice, rate), role })),
)

describe('soundDistance', () => {
  it('is nothing between a sound and itself, and symmetric', () => {
    const kick = measure('kick')
    const hat = measure('closedHat')
    const distance = soundDistance([kick, hat, measure('snare')])
    expect(distance(kick, kick)).toBe(0)
    expect(distance(kick, hat)).toBeCloseTo(distance(hat, kick), 12)
  })
})

describe('bySound', () => {
  it('orders samples from the closest-sounding', () => {
    const others = (['openHat', 'kick', 'snare', 'closedHat'] as DrumVoice[]).map((voice) => ({
      id: voice,
      features: measure(voice, 44_100),
    }))
    const order = bySound(measure('closedHat'), others)
    expect(order[0]).toBe('closedHat')
    expect(order.at(-1)).toBe('kick')
  })

  it('finds one sound alike at two sample rates', () => {
    const others = [
      { id: 'open, same rate', features: measure('openHat', 32_000) },
      { id: 'closed, other rate', features: measure('closedHat', 44_100) },
    ]
    expect(bySound(measure('closedHat', 32_000), others)[0]).toBe('closed, other rate')
  })
})

describe('roleByRules', () => {
  it.each(ROLES)('gives the generated %s its role', (voice, role) => {
    for (const rate of RATES) expect(roleByRules(measure(voice, rate))).toBe(role)
  })

  it('holds back on what it cannot tell', () => {
    expect(roleByRules(measure('congaLow'))).toBeUndefined()
    expect(roleByRules(measure('cowbell'))).toBeUndefined()
  })
})

describe('roleBySound', () => {
  it('lets the nearest confirmed samples vote', () => {
    for (const [voice, role] of ROLES) {
      // The rules would say otherwise: the vote wins for a role with enough samples.
      expect(roleBySound(measure(voice, 64_000), confirmed)).toBe(role)
    }
  })

  it('weights the vote by closeness, and holds back when it is split or far', () => {
    const kick = measure('kick')
    const hats = RATES.map((rate) => ({
      features: measure('closedHat', rate),
      role: 'closed-hat' as const,
    }))
    const kicks = RATES.slice(0, 5).map((rate) => ({
      features: measure('kick', rate),
      role: 'kick' as const,
    }))
    // Five kicks and six hats: the five nearest are the kicks.
    expect(roleBySound(kick, [...hats, ...kicks])).toBe('kick')
    // Far from everything confirmed: no vote, and the rules don't cover a conga.
    expect(roleBySound(measure('congaLow'), [...hats, ...kicks])).toBeUndefined()
    // A vote too even to trust.
    expect(roleBySound(kick, [...hats, ...kicks], { ...SOUND_THRESHOLDS, minShare: 1.01 })).toBe(
      undefined,
    )
  })

  it('falls back on the rules for a role with too few confirmed samples', () => {
    const few = confirmed
      .filter(({ role }) => role !== 'clap')
      .concat({
        features: measure('clap'),
        role: 'clap',
      })
    expect(roleBySound(measure('clap', 44_100), few)).toBe('clap')
    // With no one confirmed at all, the rules alone.
    expect(roleBySound(measure('openHat'), [])).toBe('open-hat')
  })

  it('keeps a neighbouring role from winning while the sample’s own has too few to vote', () => {
    const hats = RATES.slice(0, 4).map((rate) => ({
      features: measure('closedHat', rate),
      role: 'closed-hat' as const,
    }))
    const open = RATES.map((rate) => ({
      features: measure('openHat', rate),
      role: 'open-hat' as const,
    }))
    expect(roleBySound(measure('closedHat', 64_000), [...hats, ...open])).toBe('closed-hat')
  })

  it('never lets the rules overrule a role that has enough samples to vote', () => {
    // Every kick confirmed, but the vote can't pass: the rules may not say kick either.
    const strict = { ...SOUND_THRESHOLDS, maxDistance: -1 }
    expect(roleBySound(measure('kick'), confirmed, strict)).toBeUndefined()
  })
})
