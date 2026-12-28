/**
 * Keeps in step with a connected MD-7's sound by plain MIDI (`@/lib/midi/md7-control`): sends
 * changes, asks for its settings and follows what it reports. `values` holds what has been set
 * from here or reported by the MD-7, and `heard` says whether it has reported any.
 */
import { useCallback, useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { findMd7Inputs } from '@/lib/midi/detect'
import {
  md7Report,
  md7SoundChange,
  md7StateRequest,
  type Md7SoundControl,
} from '@/lib/midi/md7-control'
import { sendMidi } from '@/lib/midi/sent'
import type { MonitorActions, MonitorState } from './use-monitor'

export function useMd7Control(monitor: MonitorState, subscribe: MonitorActions['subscribe']) {
  const device = useDevice()
  const connected = monitor.connection === 'connected'
  // The MD-7 sends on the channel it listens on, so what it last played says which.
  const channel = monitor.monitor.channel ?? 1
  const [values, setValues] = useState<Partial<Record<Md7SoundControl, number>>>({})

  const [heard, setHeard] = useState(false)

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

  useEffect(
    () =>
      subscribe((event) => {
        // A velocity mirror is on CC1 in older firmware, where it isn't MOD.
        if (event.type === 'cc' && event.mirrorOf !== undefined) return
        const report = md7Report(event.bytes, channel)
        if (report?.type !== 'sound') return
        setHeard(true)
        setValues((current) => ({ ...current, [report.control]: report.value }))
      }),
    [subscribe, channel],
  )

  /** Asks the MD-7 for its settings. It answers only in Free Play. */
  const read = useCallback(() => void send([md7StateRequest(channel)]), [channel, send])

  // After the effect above, so the answer is heard.
  useEffect(() => {
    if (connected) read()
  }, [connected, read])

  const set = useCallback(
    (control: Md7SoundControl, value: number) => {
      setValues((current) => ({ ...current, [control]: value }))
      void send([md7SoundChange(control, value, channel)])
    },
    [channel, send],
  )

  return { connected, heard, values, set, read }
}
