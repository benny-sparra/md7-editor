import { describe, expect, it } from 'vitest'

import { emulatorHref, midiSupported, persistStorage, storageStatus } from './browser-status'

const scope = (navigator: object) => ({ navigator }) as unknown as typeof globalThis

describe('midiSupported', () => {
  it('needs requestMIDIAccess', () => {
    expect(midiSupported(scope({ requestMIDIAccess: () => {} }))).toBe(true)
    expect(midiSupported(scope({}))).toBe(false)
  })
})

describe('storageStatus', () => {
  it('reports usage, quota and persistence', async () => {
    const storage = {
      estimate: async () => ({ usage: 2048, quota: 1_000_000 }),
      persisted: async () => true,
    }
    expect(await storageStatus(scope({ storage }))).toEqual({
      usage: 2048,
      quota: 1_000_000,
      persisted: true,
    })
  })

  it('copes with a browser that won’t say', async () => {
    const storage = { estimate: () => Promise.reject(new Error('no')) }
    expect(await storageStatus(scope({ storage }))).toEqual({
      usage: null,
      quota: null,
      persisted: null,
    })
    expect(await storageStatus(scope({}))).toBeNull()
  })
})

describe('persistStorage', () => {
  it('passes on the browser’s answer', async () => {
    expect(await persistStorage(scope({ storage: { persist: async () => true } }))).toBe(true)
    expect(
      await persistStorage(scope({ storage: { persist: () => Promise.reject(new Error('no')) } })),
    ).toBe(false)
    expect(await persistStorage(scope({}))).toBe(false)
  })
})

describe('emulatorHref', () => {
  it('keeps the path and other parameters', () => {
    expect(emulatorHref({ pathname: '/kit', search: '?a=1&emulator=1' }, false)).toBe(
      '/kit?a=1&emulator=0',
    )
    expect(emulatorHref({ pathname: '/card', search: '' }, true)).toBe('/card?emulator=1')
  })
})
