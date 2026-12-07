import { describe, expect, it } from 'vitest'

import { KIT_KEYS } from '@/lib/card/types'
import type { SampleRole } from '@/lib/workspace/types'
import {
  KIT_TEMPLATES,
  nextSwap,
  planKitFill,
  seededRandom,
  type FillCandidate,
} from './kit-templates'

const GM = KIT_TEMPLATES['general-midi']

const kit = (...entries: [string, SampleRole | undefined][]): FillCandidate[] =>
  entries.map(([id, role]) => ({ id, ...(role ? { role } : {}) }))

const seeded = seededRandom

describe('KIT_TEMPLATES', () => {
  it('names a role for each of the 13 keys, hats on the black keys', () => {
    for (const template of Object.values(KIT_TEMPLATES)) {
      expect(template).toHaveLength(KIT_KEYS)
      // F#4, G#4 and A#4 are keys 6, 8 and 10.
      expect([template[6], template[8], template[10]]).toEqual([
        'closed-hat',
        'closed-hat',
        'open-hat',
      ])
    }
  })
})

describe('planKitFill', () => {
  it('takes the next sample of each key’s role, using each once, in the source’s order', () => {
    const plan = planKitFill(
      GM,
      kit(
        ['k1', 'kick'],
        ['s1', 'snare'],
        ['s2', 'snare'],
        ['h1', 'closed-hat'],
        ['t1', 'tom'],
        ['x', undefined],
      ),
    )
    expect(plan.picks).toEqual([
      'k1',
      null,
      's1',
      null,
      's2',
      't1',
      'h1',
      null,
      null,
      null,
      null,
      null,
      null,
    ])
    // Rim, clap, the second hat, open hat and five toms ran out.
    expect(plan.missing).toEqual([1, 3, 7, 8, 9, 10, 11, 12])
  })

  it('leaves the extra candidates when there are more than keys', () => {
    const kicks = Array.from({ length: 20 }, (_, index): [string, SampleRole] => [
      `k${index}`,
      'kick',
    ])
    const plan = planKitFill(GM, kit(...kicks))
    expect(plan.picks[0]).toBe('k0')
    expect(plan.picks.filter(Boolean)).toEqual(['k0'])
  })

  it('shuffles with the random it is given, and only among a role’s samples', () => {
    const snares = kit(['s1', 'snare'], ['s2', 'snare'], ['s3', 'snare'], ['s4', 'snare'])
    const first = planKitFill(GM, snares, seeded(1))
    expect(planKitFill(GM, snares, seeded(1))).toEqual(first)
    const picked = [first.picks[2], first.picks[4]]
    expect(new Set(picked).size).toBe(2)
    for (const id of picked) expect(['s1', 's2', 's3', 's4']).toContain(id)
    const orders = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => planKitFill(GM, snares, seeded(seed)).picks.join()),
    )
    expect(orders.size).toBeGreaterThan(1)
  })

  it('refuses a template of the wrong length', () => {
    expect(() => planKitFill(['kick'], [])).toThrow(RangeError)
  })
})

describe('seededRandom', () => {
  it('repeats for a seed and stays in [0, 1)', () => {
    const a = seededRandom(7)
    const b = seededRandom(7)
    const values = Array.from({ length: 100 }, () => a())
    expect(values).toEqual(Array.from({ length: 100 }, () => b()))
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
    expect(seededRandom(8)()).not.toBe(seededRandom(7)())
  })
})

describe('nextSwap', () => {
  it('steps to the next sample, going round, never the current one', () => {
    expect(nextSwap(['a', 'b', 'c'], 'a')).toBe('b')
    expect(nextSwap(['a', 'b', 'c'], 'c')).toBe('a')
    expect(nextSwap(['a', 'b', 'c'], 'x')).toBe('a')
    expect(nextSwap(['a', 'b', 'c'], undefined)).toBe('a')
    expect(nextSwap(['a'], 'a')).toBeUndefined()
    expect(nextSwap([], undefined)).toBeUndefined()
  })
})
