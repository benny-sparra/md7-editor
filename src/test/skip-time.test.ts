import { describe, expect, it, vi } from 'vitest'

import { controlTime, skipTime } from './skip-time'

describe('controlTime', () => {
  it('skips ahead', async () => {
    controlTime()
    const late = vi.fn()
    setTimeout(late, 60_000)
    await skipTime(59_000)
    expect(late).not.toHaveBeenCalled()
    await skipTime(1000)
    expect(late).toHaveBeenCalledOnce()
  })

  it('takes animation frames onto its clock', () => {
    controlTime()
    expect(requestAnimationFrame(() => undefined)).toBeGreaterThan(0)
  })

  it('leaves them running for the next test', async () => {
    expect(await new Promise(requestAnimationFrame)).toBeGreaterThan(0)
  })
})
