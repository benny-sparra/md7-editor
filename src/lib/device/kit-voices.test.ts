import { describe, expect, it } from 'vitest'

import { KIT_VOICES, KitVoices } from './kit-voices'

describe('KitVoices', () => {
  it('gives each new key the first silent voice', () => {
    const voices = new KitVoices()
    expect([0, 1, 2, 3].map((key) => voices.start(key, 0, 1))).toEqual([0, 1, 2, 3])
  })

  it('gives a key back its own voice, so a retrigger cuts only itself', () => {
    const voices = new KitVoices()
    voices.start(0, 0, 1)
    voices.start(1, 0, 1)
    expect(voices.start(0, 0.1, 1.1)).toBe(0)
    // Even once it has ended.
    expect(voices.start(1, 5, 6)).toBe(1)
  })

  it('reuses a voice whose sample has ended', () => {
    const voices = new KitVoices()
    for (let key = 0; key < KIT_VOICES; key++) voices.start(key, 0, key === 2 ? 0.5 : 10)
    expect(voices.start(7, 1, 2)).toBe(2)
  })

  it('steals in turn when all four sound', () => {
    const voices = new KitVoices()
    for (let key = 0; key < KIT_VOICES; key++) voices.start(key, 0, 10)
    expect([5, 6, 7, 8, 9].map((key) => voices.start(key, 1, 10))).toEqual([0, 1, 2, 3, 0])
  })

  it("frees a released key's voice for the next key", () => {
    const voices = new KitVoices()
    for (let key = 0; key < KIT_VOICES; key++) voices.start(key, 0, 10)
    expect(voices.release(2)).toBe(2)
    expect(voices.release(2)).toBeNull()
    expect(voices.start(9, 1, 10)).toBe(2)
  })

  it('frees everything on clear', () => {
    const voices = new KitVoices()
    for (let key = 0; key < KIT_VOICES; key++) voices.start(key, 0, 10)
    voices.clear()
    expect(voices.release(0)).toBeNull()
    expect(voices.start(9, 1, 10)).toBe(0)
  })
})
