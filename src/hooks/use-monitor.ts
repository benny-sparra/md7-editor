/**
 * The live monitor (docs/v1-spec.md §8): MIDI inputs, auto-detection of the MD-7 (ref 02 §1–3)
 * and what it is playing, from `md7MonitorReducer`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { findMd7Inputs } from '@/lib/midi/detect'
import {
  initialMd7MonitorState,
  md7MonitorReducer,
  type Md7MonitorAction,
  type Md7MonitorState,
} from '@/lib/midi/md7-state'
import type { MidiAccess, MidiInputInfo } from '@/lib/midi/midi-access'
import { createMidiLog, type MidiLogStore } from '@/lib/midi/midi-log'
import { isMidiAllowed } from '@/lib/midi/permission'
import { MidiParser, type MidiEvent } from '@/lib/midi/parse'

export interface MonitorState {
  /** MIDI access: not asked yet, being asked (the browser may prompt), granted, or refused. */
  access: 'idle' | 'requesting' | 'ready' | 'error'
  error: DeviceErrorCode | null
  inputs: MidiInputInfo[]
  /** The input being listened to, chosen by hand or auto-detected. */
  selectedId: string | null
  /** True while the input is picked by auto-detection rather than by hand. */
  autoDetect: boolean
  /** No MD-7 found, the selected input is unplugged, or it is connected. */
  connection: 'no-md7' | 'disconnected' | 'connected'
  monitor: Md7MonitorState
}

export interface MonitorActions {
  /** Asks for MIDI access (again, after a refusal). */
  connect: () => Promise<boolean>
  /** Listens to `inputId` and stops auto-detection; `null` goes back to auto-detection. */
  select: (inputId: string | null) => void
  /** Clears the held keys, log and counters. */
  reset: () => void
  /**
   * Calls `listener` with each message from the selected input as it arrives, before React
   * renders, so a quick tap's note on and note off both reach it. Returns the unsubscribe.
   */
  subscribe: (listener: (event: MidiEvent) => void) => () => void
}

export function useMonitor(options: { autoConnect?: boolean } = {}): {
  state: MonitorState
  actions: MonitorActions
  /** Every message received, outside `state` so that receiving one renders nothing. */
  log: MidiLogStore
} {
  const { autoConnect = true } = options
  const device = useDevice()
  const [midi, setMidi] = useState<MidiAccess | null>(null)
  const [access, setAccess] = useState<MonitorState['access']>('idle')
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  const [inputs, setInputs] = useState<MidiInputInfo[]>([])
  const [manualId, setManualId] = useState<string | null>(null)
  const [monitor, setMonitor] = useState(initialMd7MonitorState)
  const latest = useRef(initialMd7MonitorState)
  const [log] = useState(createMidiLog)
  const listeners = useRef(new Set<(event: MidiEvent) => void>())

  // Not `useReducer`: it can render the caller even when the reducer returns the same state.
  const dispatch = useCallback((action: Md7MonitorAction) => {
    const next = md7MonitorReducer(latest.current, action)
    if (next === latest.current) return
    latest.current = next
    setMonitor(next)
  }, [])

  const connect = useCallback(async () => {
    setAccess('requesting')
    setError(null)
    try {
      setMidi(await device.requestMidi())
      setAccess('ready')
      return true
    } catch (failure) {
      setError(toDeviceErrorCode(failure))
      setAccess('error')
      return false
    }
  }, [device])

  // Without `autoConnect`, connect only where that can't make the browser prompt.
  useEffect(() => {
    if (autoConnect) {
      void connect()
      return
    }
    let current = true
    void isMidiAllowed().then((allowed) => {
      if (allowed && current) void connect()
    })
    return () => {
      current = false
    }
  }, [autoConnect, connect])

  useEffect(() => {
    if (!midi) return
    const sync = () => setInputs(midi.inputs())
    sync()
    return midi.onInputsChanged(sync)
  }, [midi])

  const selectedId = manualId ?? findMd7Inputs(inputs)[0]?.input.id ?? null
  const selected = inputs.find((input) => input.id === selectedId)
  const connected = selected?.state === 'connected'

  useEffect(() => {
    if (!midi || !selectedId || !connected) {
      dispatch({ type: 'disconnected' })
      return
    }
    // A fresh parser per connection: nothing half-received survives a reconnect.
    const parser = new MidiParser()
    return midi.listen(selectedId, (bytes, timestamp) => {
      for (const event of parser.push(bytes, timestamp)) {
        log.append(event)
        dispatch({ type: 'event', event })
        for (const listener of listeners.current) listener(event)
      }
    })
  }, [midi, selectedId, connected, dispatch, log])

  const actions = useMemo<MonitorActions>(
    () => ({
      connect,
      select: setManualId,
      reset: () => {
        log.clear()
        dispatch({ type: 'reset' })
      },
      subscribe: (listener) => {
        listeners.current.add(listener)
        return () => {
          listeners.current.delete(listener)
        }
      },
    }),
    [connect, dispatch, log],
  )

  return {
    state: {
      access,
      error,
      inputs,
      selectedId,
      autoDetect: manualId === null,
      connection: connected ? 'connected' : selected ? 'disconnected' : 'no-md7',
      monitor,
    },
    actions,
    log,
  }
}
