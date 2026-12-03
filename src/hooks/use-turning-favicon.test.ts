import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { faviconSvg, useTurningFavicon } from '@/hooks/use-turning-favicon'

const RESTING = 'https://editor.test/favicon.svg'

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
}

describe('useTurningFavicon', () => {
  let link: HTMLLinkElement

  beforeEach(() => {
    vi.useFakeTimers()
    link = document.createElement('link')
    link.rel = 'icon'
    link.href = RESTING
    document.head.append(link)
  })

  afterEach(() => {
    link.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps the static icon while not connected', () => {
    mockReducedMotion(false)
    renderHook(() => useTurningFavicon(false))
    vi.advanceTimersByTime(500)
    expect(link.href).toBe(RESTING)
  })

  it('turns the tick while connected and restores the icon afterwards', () => {
    mockReducedMotion(false)
    const { rerender } = renderHook(({ on }) => useTurningFavicon(on), {
      initialProps: { on: true },
    })
    const first = link.href
    expect(first).toMatch(/^data:image\/svg\+xml,/)
    vi.advanceTimersByTime(1000)
    expect(link.href).not.toBe(first)
    rerender({ on: false })
    expect(link.href).toBe(RESTING)
  })

  it('rests under reduced motion', () => {
    mockReducedMotion(true)
    renderHook(() => useTurningFavicon(true))
    vi.advanceTimersByTime(500)
    expect(link.href).toBe(RESTING)
  })

  it('draws the same platter as the favicon file, turned', () => {
    expect(faviconSvg(90)).toContain('rotate(90.0 32 32)')
  })
})
