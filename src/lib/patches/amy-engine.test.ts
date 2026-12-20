import { describe, expect, it, vi } from 'vitest'

import { loadAmyEngine, type AmyHost } from './amy-engine'

/** A stand-in for Emscripten's module that records the calls made through `cwrap`. */
function fakeHost({ isolated = true, ticks = [128] } = {}) {
  const calls: [string, ...string[]][] = []
  const clock = vi.fn(() => (ticks.length > 1 ? ticks.shift() : ticks[0]))
  const amy = {
    cwrap:
      (name: string) =>
      (...args: string[]) => {
        if (name === 'amy_sysclock') return clock()
        calls.push([name, ...args])
        return undefined
      },
  }
  const factory = vi.fn((_options: { locateFile: (file: string) => string }) =>
    Promise.resolve(amy),
  )
  const host = {
    isolated,
    loadFactory: vi.fn((_url: string) => Promise.resolve(factory)),
    wait: vi.fn(() => Promise.resolve()),
    tap: async (start) => {
      await start()
      return () => true
    },
  } satisfies AmyHost
  return { host, factory, calls }
}

describe('loadAmyEngine', () => {
  it('loads the committed build, starts AMY and its audio, and sends wire messages', async () => {
    const { host, factory, calls } = fakeHost()
    const engine = await loadAmyEngine(host)
    expect(host.loadFactory).toHaveBeenCalledWith('/amy/9c739c7/amy.js')
    expect(factory.mock.calls[0][0].locateFile('amy.wasm')).toBe('/amy/9c739c7/amy.wasm')
    engine.send('i1n48l1Z')
    expect(calls).toEqual([
      ['amy_start_web_no_synths'],
      ['amy_live_start_web'],
      ['amy_add_message', 'i1n48l1Z'],
    ])
  })

  it('waits for AMY’s clock to move before it calls the engine ready', async () => {
    const { host } = fakeHost({ ticks: [0, 0, 0, 5] })
    await loadAmyEngine(host)
    // One wait beside the audio start, then one for each time the clock still read zero.
    expect(host.wait).toHaveBeenCalledTimes(4)
  })

  it('refuses a page that isn’t cross-origin isolated, without fetching anything', async () => {
    const { host } = fakeHost({ isolated: false })
    await expect(loadAmyEngine(host)).rejects.toMatchObject({ code: 'synth.not-isolated' })
    expect(host.loadFactory).not.toHaveBeenCalled()
  })

  it('says so when the engine can’t be loaded', async () => {
    const { host } = fakeHost()
    host.loadFactory.mockRejectedValueOnce(new Error('offline'))
    await expect(loadAmyEngine(host)).rejects.toMatchObject({ code: 'synth.load-failed' })
  })

  it('says so when audio never starts', async () => {
    const { host } = fakeHost({ ticks: [0] })
    await expect(loadAmyEngine(host)).rejects.toMatchObject({ code: 'synth.start-failed' })
  })
})
