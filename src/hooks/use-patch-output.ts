/**
 * Where patches are played: the browser's synth, or a connected MD-7, which loads each patch as
 * it's chosen. One choice for Play and the keys on the Synth screen.
 */
import { useState } from 'react'

import { useMd7Notes, type OpenMd7 } from './use-md7-notes'
import type { MonitorActions, MonitorState } from './use-monitor'

export const PATCH_OUTPUTS = ['browser', 'md7'] as const
type Output = (typeof PATCH_OUTPUTS)[number]

/** The factory patch last played, opened or changed. */
export interface ChosenPatch {
  /** Its number on the MD-7. */
  id: number
  /** Whether it would make no sound as it is now. */
  silent: boolean
}

export interface PatchOutput {
  output: Output
  setOutput: (output: Output) => void
  /** Whether there's an MD-7 to choose. */
  connected: boolean
  /** Whether patches play on the MD-7 now: it's chosen, and still there. */
  toMd7: boolean
  /** What plays notes on the MD-7. */
  open: OpenMd7
}

export function usePatchOutput({
  patch,
  switchShown,
  monitor,
}: {
  /** The factory patch to keep loaded on the MD-7 while it's chosen, or null for none. */
  patch: number | null
  /** Whether the keys are up. Their switch is the only sign of the MD-7, so it ends with them. */
  switchShown: boolean
  monitor: { state: MonitorState; actions: MonitorActions }
}): PatchOutput {
  const [output, setOutput] = useState<Output>('browser')
  const connected = monitor.state.connection === 'connected'
  const toMd7 = switchShown && connected && output === 'md7'
  const open = useMd7Notes({
    patch: toMd7 ? patch : null,
    // The MD-7 sends on the channel it listens on, so what it last played says which.
    channel: monitor.state.monitor.channel ?? 1,
    subscribe: monitor.actions.subscribe,
  })
  return { output, setOutput, connected, toMd7, open }
}
