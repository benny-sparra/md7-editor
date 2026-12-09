import { describe, expect, it } from 'vitest'

import { drum, type DrumVoice } from '@/test/fixtures/drums'
import { FEATURE_SECONDS, soundFeatures } from '@/lib/wav/features'

const measure = (voice: DrumVoice, rate = 48_000) => soundFeatures([drum(voice, rate)], rate)!

describe('soundFeatures', () => {
  for (const rate of [48_000, 44_100]) {
    it(`tells the generated drums apart at ${rate} Hz`, () => {
      const kick = measure('kick', rate)
      const snare = measure('snare', rate)
      const clap = measure('clap', rate)
      const closed = measure('closedHat', rate)
      const open = measure('openHat', rate)

      // Most of a kick's energy is low; a hat's is high and has none below 150 Hz.
      expect(kick.low).toBeGreaterThan(0.9)
      expect(kick.centroid).toBeLessThan(200)
      expect(closed.centroid).toBeGreaterThan(8_000)
      expect(closed.low).toBeLessThan(0.01)
      // A snare is noise; a kick is a tone.
      expect(snare.flatness).toBeGreaterThan(0.4)
      expect(kick.flatness).toBeLessThan(0.01)
      // Closed and open hats differ in how long they ring.
      expect(closed.decay).toBeLessThan(0.08)
      expect(open.decay).toBeGreaterThan(0.25)
      // A clap is four quick bursts; everything else one hit.
      expect(clap.hits).toBe(4)
      for (const one of [kick, snare, closed, open, measure('cowbell', rate)]) {
        expect(one.hits).toBe(1)
      }
      // Hits start at once.
      for (const one of [kick, snare, closed, open]) expect(one.attack).toBeLessThan(0.005)
    })
  }

  it('has bands that share out the energy', () => {
    const { bands } = measure('snare')
    expect(bands.length).toBeGreaterThan(10)
    expect(bands.reduce((sum, band) => sum + band, 0)).toBeCloseTo(1, 6)
  })

  it('mixes channels and measures only the first half second', () => {
    const kick = drum('kick')
    const long = new Float32Array(kick.length * 4)
    long.set(kick)
    // Loud noise after the half second changes nothing.
    for (let index = 48_000; index < long.length; index++) long[index] = index % 2 ? 1 : -1
    const once = soundFeatures([kick], 48_000)!
    expect(soundFeatures([long], 48_000)).toEqual(
      soundFeatures([long.subarray(0, FEATURE_SECONDS * 48_000)], 48_000),
    )
    expect(soundFeatures([kick, kick], 48_000)).toEqual(once)
  })

  it('swells slowly', () => {
    const rate = 48_000
    const swell = Float32Array.from(
      { length: rate / 2 },
      (_, index) => Math.sin(index / 7) * (index / (rate / 2)),
    )
    expect(soundFeatures([swell], rate)!.attack).toBeGreaterThan(0.4)
  })

  it('measures nothing in silence or an empty sample', () => {
    expect(soundFeatures([new Float32Array(4_800)], 48_000)).toBeNull()
    expect(soundFeatures([new Float32Array(0)], 48_000)).toBeNull()
    expect(soundFeatures([], 48_000)).toBeNull()
    expect(soundFeatures([drum('kick')], 0)).toBeNull()
  })
})
