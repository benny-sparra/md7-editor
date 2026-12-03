import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import '@/i18n'
import { useRelativeTime } from './relative-time'

const NOW = Date.UTC(2026, 11, 3, 12)
const MINUTE = 60_000

describe('useRelativeTime', () => {
  const { result } = renderHook(() => useRelativeTime())
  const ago = (ms: number) => result.current(NOW - ms, NOW)

  it('says when, as people say it', () => {
    expect(ago(20_000)).toBe('Just now')
    expect(ago(5 * MINUTE)).toBe('5 minutes ago')
    expect(ago(3 * 60 * MINUTE)).toBe('3 hours ago')
    expect(ago(30 * 60 * MINUTE)).toBe('Yesterday')
    expect(ago(4 * 24 * 60 * MINUTE)).toBe('4 days ago')
  })

  it('falls back to a short date after a week, with the year only when it differs', () => {
    expect(result.current(Date.UTC(2026, 10, 1, 12), NOW)).toBe('1 Nov')
    expect(result.current(Date.UTC(2025, 10, 1, 12), NOW)).toBe('1 Nov 2025')
  })
})
