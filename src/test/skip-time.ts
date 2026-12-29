/**
 * For what the app does only after seconds of silence, such as giving up on an MD-7 that doesn't
 * answer SysEx: `controlTime` before rendering, then `skipTime` past the wait. Timers run as usual
 * in between, and real time comes back once the test has ended and cleaned up.
 */
import { act, waitFor } from '@testing-library/react'
import { onTestFinished, vi } from 'vitest'

import type { VirtualMidiAccess } from '@/lib/midi/virtual-md7'

export function controlTime() {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    // jsdom times animation frames with `setTimeout` and asks for one at a time. A frame dropped with
    // this clock would never come, and jsdom would ask for no more in the rest of the file. It can
    // only be let run here: while the app is up, each frame may ask for another.
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })
}

export const skipTime = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Skips the four seconds an MD-7 that doesn't answer SysEx is given, once it has been asked. */
export async function giveUpOnMd7({ midi }: { midi: VirtualMidiAccess }) {
  await waitFor(() => {
    if (!midi.sent.some(([status]) => status === 0xf0)) throw new Error('No SysEx was sent')
  })
  await skipTime(4500)
}
