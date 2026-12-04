import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import { countTags, type TagCount } from '@/lib/workspace/tags'
import { TagManager } from './tag-manager'

async function renderManager() {
  const device = fakeDevice()
  await device.library.add(sampleInput(1, { tags: ['808', 'kick'] }))
  await device.library.add(sampleInput(2, { tags: ['808', 'TR-808'] }))
  await device.library.add(sampleInput(3, { tags: ['tr808', 'loop'] }))
  const onChanged = vi.fn()
  const onClose = vi.fn()
  const view = (tags: TagCount[]) => (
    <DeviceProvider device={device}>
      <TagManager tags={tags} onChanged={onChanged} onClose={onClose} />
    </DeviceProvider>
  )
  const { rerender } = render(view(countTags(await device.library.list())))
  // As the Library panel does: list the tags again after each change.
  onChanged.mockImplementation(async () => rerender(view(countTags(await device.library.list()))))
  return { device, onChanged, onClose }
}

describe('TagManager', () => {
  afterEach(cleanup)

  it('lists every tag with its count as one tab stop moved with arrows, Home and End', async () => {
    await renderManager()
    const dialog = screen.getByRole('dialog', { name: 'Tags' })
    const list = within(dialog).getByRole('group', { name: 'All tags' })
    const radios = within(list).getAllByRole('radio')
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      '8082 samples',
      'kick1 sample',
      'loop1 sample',
      'TR-8081 sample',
      'tr8081 sample',
    ])
    expect((radios[0] as HTMLInputElement).checked).toBe(true)
    screen.getByRole('heading', { name: 'Change 808' })

    const user = userEvent.setup()
    radios[0].focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(radios[4])
    screen.getByRole('heading', { name: 'Change tr808' })
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(radios[0])
    await user.keyboard('{ArrowDown}')
    screen.getByRole('heading', { name: 'Change kick' })
  })

  it('offers likely duplicates as merges and merges only the one chosen', async () => {
    const { device, onChanged } = await renderManager()
    const dupes = screen.getByRole('region', { name: 'Likely duplicates' })
    expect(within(dupes).getByRole('listitem').textContent).toContain('TR-808 (1), tr808 (1)')
    const user = userEvent.setup()
    await user.click(within(dupes).getByRole('button', { name: 'Merge tr808 into TR-808' }))
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Merged tr808 into TR-808 on 1 sample.'),
    )
    expect(onChanged).toHaveBeenCalledWith({ kind: 'merge', tag: 'tr808', to: 'TR-808' }, true)
    expect(countTags(await device.library.list())).toEqual([
      { tag: '808', count: 2 },
      { tag: 'kick', count: 1 },
      { tag: 'loop', count: 1 },
      { tag: 'TR-808', count: 2 },
    ])
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Likely duplicates' })).toBeNull(),
    )
  })

  it('renames a tag, and merges when the new name is another tag', async () => {
    const { device } = await renderManager()
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: /^kick/ }))
    const field = screen.getByRole('textbox', { name: 'New name for kick' })
    const rename = screen.getByRole('button', { name: 'Rename' }) as HTMLButtonElement
    expect(rename.disabled).toBe(true)
    expect(
      document.getElementById(rename.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Type a different name first.')

    await user.clear(field)
    await user.type(field, 'Kick{Enter}')
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Renamed kick to Kick on 1 sample.'),
    )
    // The renamed tag stays picked.
    screen.getByRole('heading', { name: 'Change Kick' })

    await user.click(screen.getByRole('radio', { name: /^loop/ }))
    const loopField = screen.getByRole('textbox', { name: 'New name for loop' })
    await user.clear(loopField)
    await user.type(loopField, 'KICK')
    screen.getByText('Kick is already a tag, so every sample tagged loop will be tagged Kick.')
    await user.click(screen.getByRole('button', { name: 'Merge loop into Kick' }))
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Merged loop into Kick on 1 sample.'),
    )
    expect(countTags(await device.library.list())).toContainEqual({ tag: 'Kick', count: 2 })
  })

  it('asks before deleting a tag from every sample', async () => {
    const { device } = await renderManager()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Delete 808…' }))
    const confirm = screen.getByRole('dialog', { name: 'Delete 808?' })
    expect(confirm.textContent).toContain('This takes 808 off 2 samples.')
    await user.click(within(confirm).getByRole('button', { name: 'Delete tag' }))
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Took 808 off 2 samples.'),
    )
    expect(countTags(await device.library.list()).map(({ tag }) => tag)).not.toContain('808')
  })

  it('closes from the title bar, with no Cancel in the footer', async () => {
    const { onClose } = await renderManager()
    const dialog = screen.getByRole('dialog', { name: 'Tags' })
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull()
    await userEvent.setup().click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
    expect(onClose).toHaveBeenCalled()
  })
})
