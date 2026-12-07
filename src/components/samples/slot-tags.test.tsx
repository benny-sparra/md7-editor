import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { SlotTags } from './slot-tags'

afterEach(cleanup)

describe('SlotTags', () => {
  it('says why a slot whose file isn’t in the Library can’t have tags', () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <SlotTags sampleId={undefined} name="BREAK.wav" />
      </DeviceProvider>,
    )
    expect(screen.getByText('Its file isn’t in the Library, so it can’t have tags.')).toBeTruthy()
  })
})
