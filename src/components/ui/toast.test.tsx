import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Toast, ToastRegion, useDismissable } from './toast'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Toast', () => {
  it('announces errors as alerts, and warnings and results as statuses', () => {
    render(
      <ToastRegion>
        <Toast tone="error">Broken</Toast>
        <Toast tone="warning">Skipped</Toast>
        <Toast>Done</Toast>
      </ToastRegion>,
    )
    expect(screen.getByRole('alert').textContent).toBe('Broken')
    expect(screen.getAllByRole('status').map((toast) => toast.textContent)).toEqual([
      'Skipped',
      'Done',
    ])
  })

  it('has a Dismiss button that calls onDismiss', async () => {
    const onDismiss = vi.fn()
    render(
      <ToastRegion>
        <Toast tone="warning" onDismiss={onDismiss}>
          Skipped
        </Toast>
      </ToastRegion>,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('goes by itself with autoDismiss, but not while focus is in it', () => {
    vi.useFakeTimers()
    const onDismiss = vi.fn()
    render(
      <Toast onDismiss={onDismiss} autoDismiss>
        Done
      </Toast>,
    )
    const dismiss = screen.getByRole('button', { name: 'Dismiss' })
    act(() => dismiss.focus())
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(onDismiss).not.toHaveBeenCalled()

    act(() => dismiss.blur())
    act(() => {
      vi.advanceTimersByTime(6_000)
    })
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})

describe('useDismissable', () => {
  it('hides a value once dismissed, until a different one or none comes', () => {
    const { result, rerender } = renderHook(({ value }) => useDismissable(value), {
      initialProps: { value: 'card.quota' as string | null },
    })
    expect(result.current[0]).toBe('card.quota')

    act(() => result.current[1]())
    expect(result.current[0]).toBeNull()
    rerender({ value: 'card.quota' })
    expect(result.current[0]).toBeNull()

    rerender({ value: 'card.not-found' })
    expect(result.current[0]).toBe('card.not-found')

    act(() => result.current[1]())
    rerender({ value: null })
    rerender({ value: 'card.not-found' })
    expect(result.current[0]).toBe('card.not-found')
  })
})
