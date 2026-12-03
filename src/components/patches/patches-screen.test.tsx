import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { PatchesScreen } from './patches-screen'

afterEach(cleanup)

describe('PatchesScreen', () => {
  it('gives each patch a play button, disabled with the firmware reason', async () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <PatchesScreen />
      </DeviceProvider>,
    )
    const play = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Play Juno A11 Brass Set 1',
    })
    expect(play.disabled).toBe(true)
    const why = document.getElementById(play.getAttribute('aria-describedby') ?? '')
    expect(why?.textContent).toBe(
      'Playing a patch needs firmware that accepts notes and patch changes over MIDI.',
    )
  })
})
