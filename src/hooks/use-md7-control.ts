/**
 * Sends patch and sound changes to a connected MD-7 (`@/lib/midi/md7-control`). The MD-7 can't be
 * asked for its settings, so `values` holds only what has been set from here.
 */
import { useCallback, useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { findMd7Inputs } from '@/lib/midi/detect'
import { md7PatchSelect, md7SoundChange, type Md7SoundControl } from '@/lib/midi/md7-control'
import { sendMidi } from '@/lib/midi/sent'
import type { MonitorState } from './use-monitor'

export function useMd7Control(monitor: MonitorState, patch: number | null) {
  const device = useDevice()
  const connected = monitor.connection === 'connected'
  // The MD-7 sends on the channel it listens on, so what it last played says which.
  const channel = monitor.monitor.channel ?? 1
  const [follow, setFollow] = useState(true)
  const [loaded, setLoaded] = useState<number | null>(null)
  const [values, setValues] = useState<Partial<Record<Md7SoundControl, number>>>({})

  /** Resolves true once the messages have gone to the MD-7. */
  const send = useCallback(
    async (messages: Uint8Array[]) => {
      try {
        const midi = await device.requestMidi()
        // Outputs carry the same port names as inputs, so the input matcher finds them too.
        const output = findMd7Inputs(midi.outputs())[0]?.input
        if (!output) return false
        for (const message of messages) sendMidi(midi, output.id, message)
        return true
      } catch {
        // The port went away; the connection state says so.
        return false
      }
    },
    [device],
  )

  useEffect(() => {
    if (!connected || !follow || patch === null) return
    void send(md7PatchSelect(patch, channel)).then((sent) => setLoaded(sent ? patch : null))
  }, [connected, follow, patch, channel, send])

  const set = useCallback(
    (control: Md7SoundControl, value: number) => {
      setValues((current) => ({ ...current, [control]: value }))
      void send([md7SoundChange(control, value, channel)])
    },
    [channel, send],
  )

  return { connected, follow, setFollow, loaded, values, set }
}
