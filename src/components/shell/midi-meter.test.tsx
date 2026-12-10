import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '@/i18n'
import { MidiParser, type MidiEvent } from '@/lib/midi/parse'
import { sendMidi } from '@/lib/midi/sent'
import { VirtualMidiAccess, createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { MidiMeters } from './midi-meter'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function renderMeters() {
  let listener: ((event: MidiEvent) => void) | undefined
  const unsubscribe = vi.fn()
  const view = render(
    <MidiMeters
      subscribeIn={(next) => {
        listener = next
        return unsubscribe
      }}
    />,
  )
  const meters = view.container.firstElementChild!
  const [inLabel, inMeter, outLabel, outMeter] = Array.from(meters.children)
  const midi = new VirtualMidiAccess([createVirtualMd7()])
  const lit = (meter: Element) => meter.querySelectorAll('[data-lit]').length
  return {
    ...view,
    meters,
    labels: [inLabel.textContent, outLabel.textContent],
    slots: [inMeter.children.length, outMeter.children.length],
    unsubscribe,
    receive: (...bytes: number[]) => {
      for (const event of new MidiParser().push(bytes)) listener?.(event)
    },
    send: (...bytes: number[]) => sendMidi(midi, 'out', Uint8Array.from(bytes)),
    litIn: () => lit(inMeter),
    litOut: () => lit(outMeter),
  }
}

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

describe('MidiMeters', () => {
  it('rests as two labelled rows of twelve slots, hidden and unfocusable', () => {
    const { meters, labels, slots, litIn, litOut } = renderMeters()
    expect(labels).toEqual(['MIDI in', 'MIDI out'])
    expect(slots).toEqual([12, 12])
    expect(meters.getAttribute('aria-hidden')).toBe('true')
    expect(meters.querySelector('[tabindex], a, button, input')).toBeNull()
    expect(litIn() + litOut()).toBe(0)
  })

  it('lights only the in meter for what arrives, by velocity, then falls to rest', () => {
    const { receive, litIn, litOut } = renderMeters()
    receive(0x90, 60, 64)
    expect(litIn()).toBe(7)
    expect(litOut()).toBe(0)
    wait(150)
    expect(litIn()).toBeGreaterThan(0)
    expect(litIn()).toBeLessThan(7)
    wait(1000)
    expect(litIn()).toBe(0)
    // The frame loop stops once at rest.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lights only the out meter for what is sent, then falls to rest', () => {
    const { send, litIn, litOut } = renderMeters()
    send(0x90, 60, 127)
    expect(litOut()).toBe(12)
    expect(litIn()).toBe(0)
    wait(1000)
    expect(litOut()).toBe(0)
  })

  it('stops listening when it goes', () => {
    const { receive, send, unmount, unsubscribe } = renderMeters()
    receive(0x90, 60, 127)
    unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
    send(0x90, 60, 127)
    expect(vi.getTimerCount()).toBe(0)
  })
})
