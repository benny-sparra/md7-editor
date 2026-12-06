import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BANK_DIR, COPIED, checkPinned, sha256 } from './gen-patch-library.ts'

describe('gen-patch-library', () => {
  it('pins 4 FM-1 and 11 Aquanode banks', () => {
    expect(COPIED.map((c) => [c.group.id, c.group.licence, c.banks.length])).toEqual([
      ['fm1', 'CC0-1.0', 4],
      ['aquanode', 'CC0-1.0', 11],
    ])
    for (const { commit, banks } of COPIED) {
      expect(commit).toMatch(/^[0-9a-f]{40}$/)
      for (const bank of banks) expect(bank.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  it('copied each CC0 bank byte for byte', () => {
    const banks = COPIED.flatMap((copied) =>
      copied.banks.map((bank) => ({ group: copied.group, bank })),
    )
    const found = banks.map(({ group, bank }) =>
      sha256(readFileSync(path.join(BANK_DIR, group.id, `${bank.id}.syx`))),
    )
    expect(found).toEqual(banks.map(({ bank }) => bank.sha256))
  })

  it('fails on a file that does not match its pin', () => {
    const bytes = new Uint8Array([1, 2, 3])
    expect(checkPinned('x', bytes, sha256(bytes))).toBe(bytes)
    expect(() => checkPinned('x.syx', bytes, '0'.repeat(64))).toThrow(
      `x.syx: SHA-256 ${sha256(bytes)}, expected ${'0'.repeat(64)}`,
    )
  })
})
