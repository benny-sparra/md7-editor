import { describe, expect, it } from 'vitest'
import { cardSupport } from './capabilities'

const scope = (value: object) => value as typeof globalThis

describe('cardSupport', () => {
  it('reports nothing in a browser without the APIs', () => {
    expect(cardSupport(scope({ navigator: {} }))).toEqual({
      picker: false,
      opfs: false,
      move: false,
    })
  })

  it('reports each API it finds', () => {
    const chromium = scope({
      showDirectoryPicker: () => undefined,
      navigator: { storage: { getDirectory: () => undefined } },
      FileSystemFileHandle: { prototype: { move: () => undefined } },
    })
    expect(cardSupport(chromium)).toEqual({ picker: true, opfs: true, move: true })
    const firefox = scope({
      navigator: { storage: { getDirectory: () => undefined } },
      FileSystemFileHandle: { prototype: {} },
    })
    expect(cardSupport(firefox)).toEqual({ picker: false, opfs: true, move: false })
  })

  it('defaults to the global scope (jsdom has none of the APIs)', () => {
    expect(cardSupport().picker).toBe(false)
  })
})
