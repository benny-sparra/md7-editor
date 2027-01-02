/**
 * Where patches are played: a connected MD-7, which loads each patch as it's chosen, or the
 * browser's synth. One choice for Play and the keys on the Synth screen: the MD-7 while there is
 * one, unless the browser is picked.
 */
import { useState } from 'react'

import { useLivePatch } from './use-live-patch'
import { useMd7Notes, type OpenMd7, type PatchVersion } from './use-md7-notes'
import type { MonitorActions, MonitorState } from './use-monitor'

export const PATCH_OUTPUTS = ['browser', 'md7'] as const
type Output = (typeof PATCH_OUTPUTS)[number]

/** The factory patch last played, opened or changed. */
export interface ChosenPatch extends PatchVersion {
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
  /** Whether the MD-7 plays edits as they're made, not only those on its card. */
  live: boolean
  /** What plays notes on the MD-7. */
  open: OpenMd7
}

export function usePatchOutput({
  patch,
  switchShown,
  cardBusy,
  monitor,
}: {
  /** The factory patch to keep loaded on the MD-7 while it's chosen, or null for none. */
  patch: PatchVersion | null
  /** Whether the keys are up. Their switch is the only sign of the MD-7, so it ends with them. */
  switchShown: boolean
  /** Whether the card is being read or written, after which the MD-7 has forgotten the live edit. */
  cardBusy: boolean
  monitor: { state: MonitorState; actions: MonitorActions }
}): PatchOutput {
  const [picked, setOutput] = useState<Output | null>(null)
  const connected = monitor.state.connection === 'connected'
  const output = picked ?? (connected ? 'md7' : 'browser')
  const toMd7 = switchShown && connected && output === 'md7'
  const live = useLivePatch(toMd7 && !cardBusy, monitor.state)
  const open = useMd7Notes({
    patch: toMd7 ? patch : null,
    live,
    // The MD-7 sends on the channel it listens on, so what it last played says which.
    channel: monitor.state.monitor.channel ?? 1,
    subscribe: monitor.actions.subscribe,
  })
  return { output, setOutput, connected, toMd7, live: live !== null, open }
}
