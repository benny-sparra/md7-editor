import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { JUNO_AMY_SETUP, JUNO_AMY_STRINGS } from '../src/test/fixtures/juno-amy.ts'
import { OUTPUT, SETUP, render } from './gen-juno-amy.ts'

describe('gen-juno-amy', () => {
  it('matches the committed fixture, which has not been edited by hand', () => {
    expect(JUNO_AMY_SETUP).toBe(SETUP)
    expect(render(JUNO_AMY_STRINGS.map((rest) => SETUP + rest))).toBe(readFileSync(OUTPUT, 'utf8'))
  })

  it('rejects output of the wrong shape', () => {
    expect(() => render([])).toThrow('expected 128 strings, found 0')
    const strings = Array.from({ length: 128 }, () => `${SETUP}x0,0,0k0Z`)
    strings[5] = 'v1w4Z'
    expect(() => render(strings)).toThrow('patch 5 does not start with the osc set-up')
  })

  it('quotes backslashes and single quotes', () => {
    const strings = Array.from({ length: 128 }, () => `${SETUP}it's\\`)
    expect(render(strings)).toContain(String.raw`  'it\'s\\', // 0`)
  })
})
