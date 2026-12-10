import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('SamplesScreen', () => {
  it('says which MD-7 modes use the slots, on the Slots tab only', async () => {
    window.history.replaceState(null, '', '/samples')
    render(
      <DeviceProvider device={fakeDevice({ seedSet: true })}>
        <App />
      </DeviceProvider>,
    )
    const name = { name: 'Where sample slots are used' }
    expect(await screen.findByRole('button', name, { timeout: 10_000 })).toBeTruthy()
    await userEvent.setup().click(screen.getByRole('tab', { name: /^Library/ }))
    expect(screen.queryByRole('button', name)).toBeNull()
  })
})
