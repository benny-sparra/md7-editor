/**
 * Firmware patch table: checks the DX7 strings the MD-7 firmware keeps for patches 128–255 against
 * `dx7ToAmy` and against the fixture built from upstream AMY's `fm.py` (ref 08 §2.2). The firmware
 * table is GPL-3.0, so it is read at test time only (`conformance/fetch.sh`), never committed.
 * Skipped when `fetch.sh` hasn't been run.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { dx7FactoryVoice } from '@/lib/patches/dx7'
import { dx7ToAmy } from '@/lib/patches/dx7-amy'
import { DX7_AMY_STRINGS } from '@/test/fixtures/dx7-amy'

const TABLE = path.join(import.meta.dirname, 'vendor', 'firmware', 'main', 'amy', 'patches.h')
const fetched = fs.existsSync(TABLE)

/** The DX7 rows of `patch_commands[]`: `/* 128: DX7 BRASS   1  *\/ "v2a…",`. */
function dx7Rows(source: string): Map<number, string> {
  const rows = new Map<number, string>()
  for (const match of source.matchAll(/^\s*\/\* (\d+): DX7 .*? \*\/ "(.*)",\s*$/gm)) {
    rows.set(Number(match[1]), match[2])
  }
  return rows
}

describe.skipIf(!fetched)('firmware patch table (patches.h)', () => {
  const rows = fetched ? dx7Rows(fs.readFileSync(TABLE, 'utf8')) : new Map<number, string>()

  it('holds a string for each of the 128 DX7 patches', () => {
    expect([...rows.keys()]).toEqual(Array.from({ length: 128 }, (_, i) => 128 + i))
  })

  it('equals the upstream fm.py fixture for every DX7 patch', () => {
    DX7_AMY_STRINGS.forEach((expected, i) => {
      expect(rows.get(128 + i), `patch ${128 + i}`).toBe(expected)
    })
  })

  it('equals dx7ToAmy for every DX7 patch', () => {
    for (let patch = 128; patch < 256; patch++) {
      expect(dx7ToAmy(dx7FactoryVoice(patch)), `patch ${patch}`).toBe(rows.get(patch))
    }
  })
})
