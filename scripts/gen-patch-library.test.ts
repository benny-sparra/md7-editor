import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BANK_DIR, COPIED, checkPinned, sha256 } from './gen-patch-library.ts'

describe('gen-patch-library', () => {
  it('pins 11 Aquanode banks', () => {
    expect(COPIED.map((c) => [c.group.id, c.group.licence, c.banks.length])).toEqual([
      ['aquanode', 'CC0-1.0', 11],
    ])
    for (const { commit, banks } of COPIED) {
      expect(commit).toMatch(/^[0-9a-f]{40}$/)
      for (const bank of banks) expect(bank.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  it('copied each shipped CC0 bank byte for byte, and left out the one with no voice of its own', () => {
    const pinned = COPIED.flatMap((copied) =>
      copied.banks.map((bank) => ({ group: copied.group, bank })),
    )
    const file = ({ group, bank }: (typeof pinned)[number]) =>
      path.join(BANK_DIR, group.id, `${bank.id}.syx`)
    // Every voice in Aquazone is also in Aquanode Presets 2 (see `withoutEmptyBanks`).
    expect(pinned.filter((item) => !existsSync(file(item))).map(({ bank }) => bank.id)).toEqual([
      'aquanode-aquazone',
    ])
    const banks = pinned.filter((item) => existsSync(file(item)))
    const found = banks.map((item) => sha256(readFileSync(file(item))))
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
