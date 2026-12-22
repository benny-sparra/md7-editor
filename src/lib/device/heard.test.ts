import { afterEach, describe, expect, it, vi } from 'vitest'

import { FakeAudioContext } from '@/hooks/test/fake-device'
import { HEARD_INPUT, addOutput, followPeak, heardPeak, onSound, speakers } from './heard'
import type { AudioContextLike } from './types'

const scratch = new Float32Array(HEARD_INPUT)

describe('speakers', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('says a sound is starting, and leaves a context it can’t measure alone', () => {
    const listener = vi.fn()
    const stop = onSound(listener)
    const context = new FakeAudioContext()
    expect(speakers(context)).toBe(context.destination)
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
    speakers(context)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('measures a context through one meter, while it runs and until it closes', () => {
    class Context extends EventTarget {
      state = 'running'
      destination = {}
    }
    const connect = vi.fn()
    const meters: unknown[] = []
    class Meter {
      connect = connect
      constructor() {
        meters.push(this)
      }
      getFloatTimeDomainData(into: Float32Array) {
        into.fill(0)
        into[7] = -0.5
      }
    }
    vi.stubGlobal('AudioContext', Context)
    vi.stubGlobal('AnalyserNode', Meter)
    const context = new Context()
    const target = speakers(context as unknown as AudioContextLike)
    expect(target).toBe(meters[0])
    expect(speakers(context as unknown as AudioContextLike)).toBe(target)
    expect(meters).toHaveLength(1)
    // The sound still reaches the speakers.
    expect(connect).toHaveBeenCalledWith(context.destination)
    expect(heardPeak(scratch)).toBe(0.5)
    context.state = 'suspended'
    expect(heardPeak(scratch)).toBe(0)
    context.state = 'closed'
    context.dispatchEvent(new Event('statechange'))
    context.state = 'running'
    expect(heardPeak(scratch)).toBe(0)
  })
})

describe('heardPeak', () => {
  it('takes the loudest player, and forgets one that is removed', () => {
    const quiet = addOutput((into) => Boolean(into.fill(0.1)))
    const loud = addOutput((into) => Boolean(into.fill(-0.75)))
    expect(heardPeak(scratch)).toBe(0.75)
    loud()
    expect(heardPeak(scratch)).toBeCloseTo(0.1)
    quiet()
    expect(heardPeak(scratch)).toBe(0)
  })
})

describe('followPeak', () => {
  it('rises within a few frames and falls slowly to rest', () => {
    let level = 0
    for (let i = 0; i < 5; i++) level = followPeak(level, 1, 16)
    expect(level).toBeGreaterThan(0.9)
    // A quick player's next hit comes before much of the light has gone.
    expect(followPeak(level, 0, 100)).toBeGreaterThan(level * 0.7)
    expect(followPeak(level, 0, 3000)).toBe(0)
  })

  it('stays within 0 and 1', () => {
    expect(followPeak(0, 4, 1000)).toBeLessThanOrEqual(1)
    expect(followPeak(0.5, 0.2, 0)).toBe(0.5)
  })
})
