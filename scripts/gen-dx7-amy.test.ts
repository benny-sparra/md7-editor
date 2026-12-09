import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DX7_AMY_STRINGS } from '../src/test/fixtures/dx7-amy.ts'
import { OUTPUT, render } from './gen-dx7-amy.ts'

describe('gen-dx7-amy', () => {
  it('matches the committed fixture, which has not been edited by hand', () => {
    expect(render(DX7_AMY_STRINGS)).toBe(readFileSync(OUTPUT, 'utf8'))
  })

  it('rejects output of the wrong shape', () => {
    expect(() => render([])).toThrow('expected 128 strings, found 0')
    const strings = Array.from({ length: 128 }, () => 'v2a1v0w8a1o1Z')
    strings[5] = 'v1w4Z'
    expect(() => render(strings)).toThrow('patch 5 is not a DX7 patch string')
  })

  it('quotes backslashes and single quotes', () => {
    const strings = Array.from({ length: 128 }, () => `v2a1it's\\v0w8a1o1Z`)
    expect(render(strings)).toContain(String.raw`  'v2a1it\'s\\v0w8a1o1Z', // 0`)
  })
})
