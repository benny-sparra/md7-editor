import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useEditTransition } from './use-edit-transition'

/** Stands in for the browser: holds each change until the screen has been "pictured". */
function fakeTransitions() {
  const waiting: (() => void)[] = []
  const start = vi.fn((update: () => void) => {
    waiting.push(update)
    return { ready: Promise.reject(new DOMException('Skipped', 'AbortError')) }
  })
  Object.assign(document, { startViewTransition: start })
  return { start, picture: () => act(() => waiting.splice(0).forEach((update) => update())) }
}

const render = (first?: number) =>
  renderHook(({ asked }: { asked: number | undefined }) => useEditTransition(asked), {
    initialProps: { asked: first },
  })

afterEach(() => {
  Reflect.deleteProperty(document, 'startViewTransition')
  vi.unstubAllGlobals()
})

describe('useEditTransition', () => {
  it('keeps the old screen until it has been pictured, both ways', () => {
    const { picture } = fakeTransitions()
    const { result, rerender } = render()
    rerender({ asked: 3 })
    expect(result.current).toBeUndefined()
    picture()
    expect(result.current).toBe(3)
    rerender({ asked: undefined })
    expect(result.current).toBe(3)
    picture()
    expect(result.current).toBeUndefined()
  })

  it('moves between patches at once, and goes back from the last of them', () => {
    const { start, picture } = fakeTransitions()
    const { result, rerender } = render(3)
    rerender({ asked: 4 })
    expect(result.current).toBe(4)
    expect(start).not.toHaveBeenCalled()
    rerender({ asked: undefined })
    expect(result.current).toBe(4)
    picture()
    expect(result.current).toBeUndefined()
  })

  it('drops a change taken back before it happened', () => {
    const { picture } = fakeTransitions()
    const { result, rerender } = render()
    rerender({ asked: 3 })
    rerender({ asked: undefined })
    picture()
    expect(result.current).toBeUndefined()
  })

  it('changes at once with reduced motion, or without view transitions', () => {
    const plain = render()
    plain.rerender({ asked: 3 })
    expect(plain.result.current).toBe(3)

    const { start } = fakeTransitions()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const still = render()
    still.rerender({ asked: 3 })
    expect(still.result.current).toBe(3)
    expect(start).not.toHaveBeenCalled()
  })
})
