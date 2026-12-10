import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MidiParser, type MidiEvent } from '@/lib/midi/parse'
import { MidiMeter } from './midi-meter'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function renderMeter() {
  let listener: ((event: MidiEvent) => void) | undefined
  const unsubscribe = vi.fn()
  const view = render(
    <MidiMeter
      subscribe={(next) => {
        listener = next
        return unsubscribe
      }}
    />,
  )
  const meter = view.container.firstElementChild!
  return {
    ...view,
    meter,
    unsubscribe,
    receive: (...bytes: number[]) => {
      for (const event of new MidiParser().push(bytes)) listener?.(event)
    },
    lit: () => meter.querySelectorAll('[data-lit]').length,
  }
}

describe('MidiMeter', () => {
  it('rests as twelve hidden, unfocusable slots', () => {
    const { meter, lit } = renderMeter()
    expect(meter.getAttribute('aria-hidden')).toBe('true')
    expect(meter.children).toHaveLength(12)
    expect(meter.querySelector('[tabindex]')).toBeNull()
    expect(lit()).toBe(0)
  })

  it('lights by velocity, then falls back to rest', () => {
    const { receive, lit } = renderMeter()
    receive(0x90, 60, 64)
    expect(lit()).toBe(7)
    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(lit()).toBeGreaterThan(0)
    expect(lit()).toBeLessThan(7)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(lit()).toBe(0)
    // The frame loop stops once at rest.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops listening when it goes', () => {
    const { receive, unmount, unsubscribe } = renderMeter()
    receive(0x90, 60, 127)
    unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})
