/**
 * Keeps in step with a connected MD-7's sound (`@/lib/midi/md7-control`): sends patch and sound
 * changes, asks for its settings and follows what it reports. `values` holds what has been set
 * from here or reported by the MD-7.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { findMd7Inputs } from '@/lib/midi/detect'
import {
  md7PatchSelect,
  md7Report,
  md7SoundChange,
  md7StateRequest,
  type Md7SoundControl,
} from '@/lib/midi/md7-control'
import { sendMidi } from '@/lib/midi/sent'
import type { MonitorActions, MonitorState } from './use-monitor'

export function useMd7Control(
  monitor: MonitorState,
  subscribe: MonitorActions['subscribe'],
  patch: number | null,
) {
  const device = useDevice()
  const connected = monitor.connection === 'connected'
  // The MD-7 sends on the channel it listens on, so what it last played says which.
  const channel = monitor.monitor.channel ?? 1
  const [follow, setFollow] = useState(true)
  /** The patch the MD-7 is on, and whether it said so or was sent it from here. */
  const [loaded, setLoaded] = useState<{ patch: number; reported: boolean } | null>(null)
  const bank = useRef(0)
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
    void send(md7PatchSelect(patch, channel)).then((sent) =>
      setLoaded(sent ? { patch, reported: false } : null),
    )
  }, [connected, follow, patch, channel, send])

  useEffect(
    () =>
      subscribe((event) => {
        // A velocity mirror is on CC1 in older firmware, where it isn't MOD.
        if (event.type === 'cc' && event.mirrorOf !== undefined) return
        const report = md7Report(event.bytes, channel)
        if (!report) return
        if (report.type === 'bank') bank.current = report.bank
        else if (report.type === 'program') {
          setLoaded({ patch: bank.current * 128 + report.program, reported: true })
        } else {
          setValues((current) => ({ ...current, [report.control]: report.value }))
        }
      }),
    [subscribe, channel],
  )

  /** Asks the MD-7 for its settings. It answers only in Free Play. */
  const read = useCallback(() => void send([md7StateRequest(channel)]), [channel, send])

  // After the effects above: the answer should include a patch just sent, and be heard.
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

  return { connected, follow, setFollow, loaded, values, set, read }
}
