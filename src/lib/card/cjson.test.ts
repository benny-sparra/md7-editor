import { describe, expect, it } from 'vitest'

import { parseCJson } from '@/lib/card/cjson'

const value = (text: string) => parseCJson(text)?.value

describe('parseCJson', () => {
  it('reads standard JSON like JSON.parse', () => {
    const text = '{"a":[1,-2.5e3,true,false,null,"x\\n\\u00e9\\ud83d\\ude00"],"b":{}}'
    expect(value(text)).toEqual(JSON.parse(text))
    expect(parseCJson(text)).toMatchObject({ trailing: false, nonStandard: false })
  })

  it.each([
    '',
    '   ',
    '{',
    '[1,]',
    '{"a":1,}',
    '"\\x"',
    '"\\udc00"',
    '"\\ud800"',
    '+1',
    '.5',
    'nul',
  ])('rejects %j', (text) => {
    expect(parseCJson(text)).toBeUndefined()
  })

  it('ignores text after the root value', () => {
    expect(parseCJson('{"a":1} trailing')).toMatchObject({ value: { a: 1 }, trailing: true })
    expect(parseCJson('nullx')).toMatchObject({ value: null, trailing: true })
    expect(parseCJson('{"a":1}\n\t ')).toMatchObject({ trailing: false })
  })

  it('stops at a NUL character', () => {
    expect(parseCJson('{"a":1}\0garbage')).toMatchObject({ value: { a: 1 }, trailing: true })
    expect(parseCJson('{"a":\0 1}')).toBeUndefined()
  })

  it('reads numbers the way strtod does', () => {
    expect(value('[01, 1., -.5, 1e2, 2E-1]')).toEqual([1, 1, -0.5, 100, 0.2])
    expect(parseCJson('01')).toMatchObject({ nonStandard: true })
    expect(parseCJson('1.2.3')).toMatchObject({ value: 1.2, trailing: true })
  })

  it('treats control characters as whitespace and allows them in strings', () => {
    expect(parseCJson('\x01{"a":"\x02"}')).toMatchObject({
      value: { a: '\x02' },
      nonStandard: true,
    })
  })

  it('ends strings at a NUL', () => {
    expect(value('"ab\\u0000cd"')).toBe('ab')
    expect(value('"ab\\uzzzzcd"')).toBe('ab')
  })

  it('keeps the first of duplicate keys and lists the others', () => {
    expect(parseCJson('{"a":1,"b":{"c":2,"c":3},"a":4}')).toMatchObject({
      value: { a: 1, b: { c: 2 } },
      duplicateKeys: ['b.c', 'a'],
    })
  })

  it('stores __proto__ as an ordinary key', () => {
    const parsed = value('{"__proto__":{"x":1}}') as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['__proto__'])
  })

  it('skips a byte order mark', () => {
    expect(value('﻿{"a":1}')).toEqual({ a: 1 })
  })

  it('limits nesting to 1000 levels', () => {
    expect(parseCJson(`${'['.repeat(1000)}${']'.repeat(1000)}`)).toBeDefined()
    expect(parseCJson(`${'['.repeat(1001)}${']'.repeat(1001)}`)).toBeUndefined()
  })
})
