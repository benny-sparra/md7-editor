/**
 * Records what the MD-7 plays and saves the take as a Standard MIDI File for a DAW
 * (docs/plan/unblocked-work.md §13). It hears messages through the monitor's subscription, so a
 * take goes on whichever screen or dialog is open.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import type { MonitorActions } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import type { MidiEvent } from '@/lib/midi/parse'
import { isRecordable, midiFileName, standardMidiFile } from '@/lib/midi/smf'

/** The most messages one take holds; reaching it stops and saves the take. */
const MAX_TAKE_EVENTS = 100_000

export interface MidiRecorder {
  recording: boolean
  /** Notes played in the current or last take. */
  notes: number
  /** How the last take ended: saved, saved because it was full, or not saved for want of notes. */
  result: 'saved' | 'full' | 'empty' | null
  start: () => void
  /** Stops the take and downloads it, unless it has no notes. */
  stop: () => void
}

export function useMidiRecorder(
  subscribe: MonitorActions['subscribe'],
  { maxEvents = MAX_TAKE_EVENTS }: { maxEvents?: number } = {},
): MidiRecorder {
  const device = useDevice()
  const [recording, setRecording] = useState(false)
  const [notes, setNotes] = useState(0)
  const [result, setResult] = useState<MidiRecorder['result']>(null)
  /** The take's messages while recording; `null` otherwise. */
  const take = useRef<MidiEvent[] | null>(null)

  const finish = useCallback(
    (full: boolean) => {
      const events = take.current
      if (!events) return
      take.current = null
      setRecording(false)
      if (!events.some((event) => event.type === 'note-on')) {
        setResult('empty')
        return
      }
      device.download(
        standardMidiFile(events, performance.now()),
        midiFileName(new Date()),
        'audio/midi',
      )
      setResult(full ? 'full' : 'saved')
    },
    [device],
  )

  useEffect(
    () =>
      subscribe((event) => {
        const events = take.current
        if (!events || !isRecordable(event)) return
        events.push(event)
        if (event.type === 'note-on') setNotes((count) => count + 1)
        if (events.length >= maxEvents) finish(true)
      }),
    [subscribe, finish, maxEvents],
  )

  const start = useCallback(() => {
    take.current = []
    setNotes(0)
    setResult(null)
    setRecording(true)
  }, [])

  const stop = useCallback(() => finish(false), [finish])

  return { recording, notes, result, start, stop }
}
