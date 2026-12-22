import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DeviceProvider } from '@/lib/device/device-provider'
import { addOutput, speakers } from '@/lib/device/heard'
import { FakeAudioContext, fakeDevice } from './test/fake-device'
import { useSoundLevel } from './use-sound-level'

function Stage() {
  const element = useRef<HTMLDivElement>(null)
  useSoundLevel(element)
  return <div ref={element} data-testid="stage" />
}

function renderStage() {
  const device = fakeDevice()
  const { getByTestId } = render(
    <DeviceProvider device={device}>
      <Stage />
    </DeviceProvider>,
  )
  const read = (name: string) => getByTestId('stage').style.getPropertyValue(name)
  return { device, read }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

describe('useSoundLevel', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('follows a player’s sound, then goes back to rest', async () => {
    const { read } = renderStage()
    let loudness = 0.8
    const remove = addOutput((into) => Boolean(into.fill(loudness)))
    await nextFrame()
    // Nothing has started, so it isn't looking.
    expect(read('--heard')).toBe('')
    act(() => void speakers(new FakeAudioContext()))
    await waitFor(() => expect(Number(read('--heard'))).toBeGreaterThan(0.8))
    await waitFor(() => expect(Number(read('--heard-last'))).toBeGreaterThan(0.8))
    loudness = 0
    await waitFor(() => expect(Number(read('--heard'))).toBe(0), { timeout: 4000 })
    remove()
  })

  it('follows the synth', async () => {
    const { device, read } = renderStage()
    device.synth.output = 0.1
    act(() => device.synth.noteOn(60))
    await waitFor(() => expect(Number(read('--heard'))).toBeGreaterThan(0.5))
  })

  it('does nothing with reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { device, read } = renderStage()
    device.synth.output = 0.1
    const readOutput = vi.spyOn(device.synth, 'readOutput')
    act(() => device.synth.noteOn(60))
    await nextFrame()
    expect(readOutput).not.toHaveBeenCalled()
    expect(read('--heard')).toBe('')
  })
})
