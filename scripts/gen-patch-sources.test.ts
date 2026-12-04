import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FACTORY_PATCHES } from '../src/lib/patches/factory.ts'
import { OUTPUT, parseDx7Voices, parseJunoPatches, render } from './gen-patch-sources.ts'

const committed = readFileSync(OUTPUT, 'utf8')
const rows = (name: string) => {
  const block = committed.slice(
    committed.indexOf(name),
    committed.indexOf('\n]', committed.indexOf(name)),
  )
  return [...block.matchAll(/^ {2}'([0-9a-f]+)', \/\/ (\d+) (.*)$/gm)]
}
const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (p) => parseInt(p, 16))

describe('gen-patch-sources', () => {
  it('reads the Juno _PATCHES table', () => {
    const table = Array.from({ length: 128 }, (_, i) => [`P${i}`, Array(18).fill(i % 128)])
    table[110][0] = "B67 Surf's Up"
    const source = `x = 1\n_PATCHES = ${JSON.stringify(table)}\ndef f():\n  pass\n`
    const patches = parseJunoPatches(source)
    expect(patches).toHaveLength(128)
    expect(patches[110]).toEqual({ name: "B67 Surf's Up", bytes: Array(18).fill(110) })
  })

  it('rejects a Juno table of the wrong shape', () => {
    expect(() => parseJunoPatches('nothing here')).toThrow('_PATCHES table not found')
    expect(() => parseJunoPatches('_PATCHES = [["A", [1]]]')).toThrow('expected 128')
    const short = JSON.stringify(Array.from({ length: 128 }, () => ['A', [1, 2]]))
    expect(() => parseJunoPatches(`_PATCHES = ${short}`)).toThrow('Juno patch 0 is not 18 bytes')
  })

  it('splits the first 128 DX7 voices and rejects a short bank', () => {
    const bin = Uint8Array.from({ length: 1024 * 156 }, (_, i) => Math.floor(i / 156) % 256)
    const voices = parseDx7Voices(bin)
    expect(voices).toHaveLength(128)
    expect(voices[127]).toEqual(new Uint8Array(156).fill(127))
    expect(() => parseDx7Voices(new Uint8Array(156))).toThrow('expected at least 128 DX7 voices')
  })

  it('names every patch as the firmware does', () => {
    const juno = rows('JUNO_SOURCES')
    const dx7 = rows('DX7_SOURCES')
    expect(juno).toHaveLength(128)
    expect(dx7).toHaveLength(128)
    for (const [, , index, name] of juno) expect(`Juno ${name}`).toBe(FACTORY_PATCHES[+index].name)
    for (const [, , index, name] of dx7) expect(`DX7 ${name}`).toBe(FACTORY_PATCHES[+index].name)
  })

  it('produced the committed factory-sources.ts', () => {
    const juno = rows('JUNO_SOURCES').map(([, hex, , name]) => ({ name, bytes: [...bytesOf(hex)] }))
    const dx7 = rows('DX7_SOURCES').map(([, hex]) => bytesOf(hex))
    expect(render(juno, dx7)).toBe(committed)
  })
})
