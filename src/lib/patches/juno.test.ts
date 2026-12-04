import { describe, expect, it } from 'vitest'
import { JUNO_SOURCES } from './factory-sources'
import { fromHex } from './hex'
import { JUNO_SLIDERS, decodeJuno, encodeJuno, junoFactoryPatch } from './juno'

describe('Juno tone data', () => {
  it('has 18 bytes of tone data for every Juno factory patch', () => {
    expect(JUNO_SOURCES).toHaveLength(128)
    for (const hex of JUNO_SOURCES) expect(hex).toMatch(/^[0-9a-f]{36}$/)
  })

  it('decodes A11 Brass Set 1 (patch 0)', () => {
    const patch = junoFactoryPatch(0)
    expect(JUNO_SLIDERS.map((name) => patch[name])).toEqual([
      20, 49, 0, 102, 0, 35, 13, 58, 0, 86, 108, 3, 49, 45, 32, 0,
    ])
    expect(patch).toMatchObject({
      range: 16,
      pulse: false,
      saw: true,
      chorus: 'I',
      pwmSource: 'manual',
      vcfEnvPolarity: 'positive',
      vcaMode: 'env',
      hpf: 1,
      lowPass12: false,
    })
  })

  it('reads the gate, negative envelope and chorus II switches', () => {
    // A21 Organ I: VCA gate. A25 Donald Pluck: negative VCF envelope. A15 Moving Strings: chorus II.
    expect(junoFactoryPatch(8).vcaMode).toBe('gate')
    expect(junoFactoryPatch(12).vcfEnvPolarity).toBe('negative')
    expect(junoFactoryPatch(4).chorus).toBe('II')
  })

  it('writes every factory patch back to the same bytes', () => {
    for (const hex of JUNO_SOURCES) {
      const bytes = fromHex(hex)
      expect(encodeJuno(decodeJuno(bytes))).toEqual(bytes)
    }
  })

  it('rejects the wrong length and patches outside the bank', () => {
    expect(() => decodeJuno(new Uint8Array(17))).toThrow(RangeError)
    expect(() => junoFactoryPatch(128)).toThrow(RangeError)
  })
})
