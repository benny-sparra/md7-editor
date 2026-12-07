import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import { TagsDialog } from './tags-dialog'

afterEach(cleanup)

describe('TagsDialog', () => {
  it('tags the Library sample, in the spelling the Library already uses', async () => {
    const device = fakeDevice()
    const kick = await device.library.add(sampleInput(1, { name: 'Kick', tags: ['808'] }))
    await device.library.add(sampleInput(2, { name: 'Snare', tags: ['Kits'] }))
    const onClose = vi.fn()
    render(
      <DeviceProvider device={device}>
        <TagsDialog sampleId={kick.id} name="KICK.wav" onClose={onClose} />
      </DeviceProvider>,
    )
    const user = userEvent.setup()
    const dialog = screen.getByRole('dialog', { name: 'Tags for KICK.wav' })
    await within(dialog).findByRole('textbox', { name: 'New tag' })
    const kits = within(dialog).getByRole<HTMLInputElement>('checkbox', { name: 'Kits' })
    expect(kits.checked).toBe(false)
    await user.click(kits)
    await within(dialog).findByText('Tagged 1 sample Kits.')
    await user.type(within(dialog).getByRole('textbox', { name: 'New tag' }), 'KITS{Enter}')
    expect((await device.library.get(kick.id))?.tags).toEqual(['808', 'Kits'])

    await user.click(within(dialog).getByRole('checkbox', { name: '808' }))
    await within(dialog).findByText('Took 808 off 1 sample.')
    expect((await device.library.get(kick.id))?.tags).toEqual(['Kits'])
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('says so when the sample has left the Library', async () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <TagsDialog sampleId="gone" name="KICK.wav" onClose={vi.fn()} />
      </DeviceProvider>,
    )
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This sample is no longer in the Library.',
    )
  })
})
