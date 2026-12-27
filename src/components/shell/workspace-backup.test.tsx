import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { ACTIVE_SET_KEY } from '@/hooks/use-sets'
import { fakeDevice } from '@/hooks/test/fake-device'
import { useMonitor } from '@/hooks/use-monitor'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { DeviceProvider } from '@/lib/device/device-provider'
import type { OpenBackup, WorkspaceBackup } from '@/lib/workspace/backup'
import { BackupError } from '@/lib/workspace/backup-errors'

const reload = vi.fn()

vi.mock('@/hooks/use-backup', async (original) => {
  const module = await original<typeof import('@/hooks/use-backup')>()
  return { ...module, useBackup: (set: SetController) => module.useBackup(set, reload) }
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  reload.mockClear()
})

const card = { state: { status: 'closed' } } as unknown as CardController
const flush = vi.fn(async () => true)
const set = { state: { id: 'set-1' }, actions: { flush } } as unknown as SetController

function Shell() {
  const monitor = useMonitor({ autoConnect: false })
  const [open, setOpen] = useState(false)
  return <SettingsMenu open={open} onOpenChange={setOpen} monitor={monitor} card={card} set={set} />
}

/** A promise to settle by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const opened = (restore: OpenBackup['restore']): OpenBackup => ({
  createdAt: 1_700_000_000_000,
  samples: 12,
  sets: 1,
  patches: 0,
  restore,
})

function setUp(backup: Partial<WorkspaceBackup>) {
  const device = fakeDevice()
  device.backup = async () => backup as WorkspaceBackup
  render(
    <DeviceProvider device={device}>
      <Shell />
    </DeviceProvider>,
  )
  return { device, user: userEvent.setup() }
}

const trigger = () => screen.getByRole('button', { name: 'Editor settings' })
const storage = () => screen.getByRole('region', { name: 'Local storage' })
const zip = () => new File(['zip'], 'MD7-backup.zip', { type: 'application/zip' })

async function choose(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText('Backup to restore'), zip())
}

describe('backing up', () => {
  it('runs from the keyboard, closes the settings and downloads the file', async () => {
    const making = deferred<Awaited<ReturnType<WorkspaceBackup['create']>>>()
    const create = vi.fn<WorkspaceBackup['create']>((_active, onProgress) => {
      onProgress?.(0.4)
      return making.promise
    })
    const { device, user } = setUp({ create })
    await user.click(trigger())
    const button = within(storage()).getByRole('button', {
      name: 'Back up',
      description: /^One file with every sample/,
    })
    button.focus()
    await user.keyboard('{Enter}')

    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect((await screen.findByRole('status')).textContent).toBe('Backing up… 40%')
    expect(flush).toHaveBeenCalled()
    expect(create).toHaveBeenCalledWith('set-1', expect.any(Function))

    // Meanwhile neither can start again, and both say why.
    await user.click(trigger())
    for (const name of ['Back up', 'Restore backup…']) {
      const waiting = within(storage()).getByRole<HTMLButtonElement>('button', {
        name,
        description: /Wait for the backup or restore to finish\.$/,
      })
      expect(waiting.disabled).toBe(true)
    }

    const file = new Blob(['zip'], { type: 'application/zip' })
    making.resolve({ file, name: 'MD7-backup-1.zip', leftOut: [] })
    expect(await screen.findByText('Backed up to MD7-backup-1.zip.')).toBeTruthy()
    expect(device.downloads).toMatchObject([{ file, fileName: 'MD7-backup-1.zip' }])
  })

  it('names the samples it left out', async () => {
    const leftOut = ['Kick', 'Snare', 'Hat', 'Clap']
    const { user } = setUp({ create: async () => ({ file: new Blob(), name: 'b.zip', leftOut }) })
    await user.click(trigger())
    await user.click(screen.getByRole('button', { name: 'Back up' }))
    const text = (await screen.findByText(/^Backed up to b\.zip\./)).textContent
    expect(text).toMatch(/leaves out 4 samples .+ Kick, Snare, Hat/)
    expect(text).not.toContain('Clap')
  })

  it('says why it failed', async () => {
    const { user } = setUp({ create: () => Promise.reject(new BackupError('too-large')) })
    await user.click(trigger())
    await user.click(screen.getByRole('button', { name: 'Back up' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^The backup wasn’t made\. There’s more in it than one backup can hold\./,
    )
  })
})

describe('restoring', () => {
  it('says what the backup holds, restores on a yes and reloads', async () => {
    const restoring = deferred<string | null>()
    const restore = vi.fn<OpenBackup['restore']>(() => restoring.promise)
    const open = vi.fn<WorkspaceBackup['open']>(async () => opened(restore))
    const { user } = setUp({ open })
    await choose(user)
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' })
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['12 samples', '1 set', '0 patches with a star, tag or edit'])
    expect(restore).not.toHaveBeenCalled()
    // Enter on arrival closes the dialog rather than restoring.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))

    await user.click(within(dialog).getByRole('button', { name: 'Restore' }))
    expect(within(dialog).getByRole('status').textContent).toBe('Restoring… 0%')
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Close' }).disabled).toBe(
      true,
    )
    expect(reload).not.toHaveBeenCalled()
    restoring.resolve('set-9')
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(localStorage.getItem(ACTIVE_SET_KEY)).toBe('set-9')

    // The page that loads next says so, once.
    cleanup()
    setUp({})
    expect((await screen.findByRole('status')).textContent).toMatch(/^Backup restored\./)
    cleanup()
    setUp({})
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('refuses a file that is not a backup, without a dialog', async () => {
    const { user } = setUp({ open: () => Promise.reject(new BackupError('not-a-backup')) })
    await choose(user)
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^The backup wasn’t opened\. The file isn’t a backup made by this editor\./,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says nothing changed when a restore fails, and can be tried again or closed', async () => {
    const restore = vi.fn(() => Promise.reject(new BackupError('damaged')))
    const { user } = setUp({ open: async () => opened(restore) })
    await choose(user)
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' })
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Nothing was restored, and what was here is unchanged. The file is damaged or incomplete.',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }))
    expect(restore).toHaveBeenCalledTimes(2)
    await user.click(await within(dialog).findByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })
})

it('offers neither on the emulator, whose workspace is not kept', async () => {
  const device = fakeDevice()
  render(
    <DeviceProvider device={device}>
      <Shell />
    </DeviceProvider>,
  )
  await userEvent.setup().click(trigger())
  expect(within(storage()).queryByRole('button', { name: 'Back up' })).toBeNull()
})
