import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { OfflineState } from '@/lib/offline/app-worker'
import { UpdateNotice } from './update-notice'

const fake = vi.hoisted(() => {
  const store = <T,>(initial: T) => {
    let value = initial
    const listeners = new Set<() => void>()
    return {
      read: () => value,
      write: (next: T) => {
        value = next
        listeners.forEach((listener) => listener())
      },
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    }
  }
  return {
    state: store<object>({ status: 'ready', update: 'none' }),
    outdated: store(false),
    load: vi.fn(async () => {}),
  }
})
vi.mock('@/lib/offline/app-worker', () => ({
  offline: { getState: fake.state.read, subscribe: fake.state.subscribe, load: fake.load },
}))
vi.mock('@/lib/workspace/db', () => ({
  databaseOutdated: { get: fake.outdated.read, subscribe: fake.outdated.subscribe },
}))

const update = (next: OfflineState['update']) =>
  act(() => fake.state.write({ status: 'ready', update: next }))

afterEach(() => {
  cleanup()
  fake.state.write({ status: 'ready', update: 'none' })
  fake.outdated.write(false)
  fake.load.mockClear()
})

const LOAD = { name: 'Load new version' }

describe('UpdateNotice', () => {
  it('offers a new version as a status, and saves the set before loading it', async () => {
    let saved = (_ok: boolean) => {}
    const flush = vi.fn(() => new Promise<boolean>((resolve) => (saved = resolve)))
    render(<UpdateNotice flush={flush} />)
    expect(screen.queryByRole('status')).toBeNull()

    update('waiting')
    const notice = screen.getByRole('status')
    expect(notice.textContent).toContain('A new version of the editor is ready')
    expect(flush).not.toHaveBeenCalled()

    const user = userEvent.setup()
    await user.tab()
    expect(document.activeElement).toBe(within(notice).getByRole('button', LOAD))
    await user.keyboard('{Enter}')
    expect(flush).toHaveBeenCalled()
    expect(fake.load).not.toHaveBeenCalled()
    await act(async () => saved(true))
    expect(fake.load).toHaveBeenCalledTimes(1)
  })

  it('stays on this version when the set couldn’t be saved', async () => {
    render(<UpdateNotice flush={async () => false} />)
    update('waiting')
    await userEvent.setup().click(screen.getByRole('button', LOAD))
    expect(fake.load).not.toHaveBeenCalled()
  })

  it('goes away when dismissed', async () => {
    render(<UpdateNotice flush={async () => true} />)
    update('waiting')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('saves the set at once when another tab has loaded the new version', () => {
    const flush = vi.fn(async () => true)
    render(<UpdateNotice flush={flush} />)
    update('taken-over')
    expect(flush).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', LOAD)).toBeTruthy()
    expect(fake.load).not.toHaveBeenCalled()
  })

  it('says when this tab can’t save any more, and reloads only when asked', async () => {
    const reload = vi.fn()
    render(<UpdateNotice flush={async () => true} reload={reload} />)
    update('taken-over')
    act(() => fake.outdated.write(true))
    const user = userEvent.setup()
    const dialog = screen.getByRole('dialog', { name: 'This tab is out of date' })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.keyboard('{Enter}')

    // Closed to let a copy finish: the message stays, as an alert that can't be dismissed.
    expect(screen.queryByRole('dialog')).toBeNull()
    const alert = screen.getByRole('alert')
    expect(within(alert).queryByRole('button', { name: 'Dismiss' })).toBeNull()
    expect(reload).not.toHaveBeenCalled()
    await user.click(within(alert).getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
