/**
 * Pages of the MD-7's parameters, live, for as long as a screen shows it (sysex-sync.md §6).
 * It talks only over USB, and only once MIDI access has been granted, so it never prompts.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { findMd7Inputs } from '@/lib/midi/detect'
import type { MidiInputInfo } from '@/lib/midi/midi-access'
import { createParamSync, type ParamSnapshot, type ParamSync } from '@/lib/params/sync'
import type { ParamDef } from '@/lib/params/types'
import { shareMd7 } from '@/lib/sysex/shared'

type ParamsStatus =
  /** MIDI access hasn't been granted. */
  'midi' | 'no-md7' | 'connecting' | 'unsupported' | 'failed' | 'ready'

interface Link {
  status: 'connecting' | 'unsupported' | 'failed' | 'ready'
  error: DeviceErrorCode | null
  snapshot: ParamSnapshot
}

const connecting = (): Link => ({
  status: 'connecting',
  error: null,
  snapshot: { values: new Map(), problem: null },
})

/** Only the USB port: the parameter commands aren't offered to Bluetooth hosts. */
const usbPort = (ports: readonly MidiInputInfo[]) =>
  findMd7Inputs(ports).find((port) => port.transport === 'usb' && port.input.state === 'connected')
    ?.input.id

/** Pages from this one on came after the first firmware with parameters. */
const FIRST_LATER_PAGE = 2

export function useParams(pages: readonly number[], monitor: MonitorState) {
  const device = useDevice()
  const inputId = monitor.access === 'ready' ? usbPort(monitor.inputs) : undefined
  const [link, setLink] = useState(connecting)
  const [attempt, setAttempt] = useState(0)
  const syncRef = useRef<ParamSync | null>(null)
  const [olderPages, setOlderPages] = useState(false)

  useEffect(() => {
    setLink(connecting())
    setOlderPages(false)
    if (inputId === undefined) return
    let live = true
    let release = () => {}
    let detach = () => {}
    let sync: ParamSync | null = null
    const change = (next: Partial<Link>) => {
      if (live) setLink((current) => ({ ...current, ...next }))
    }
    void (async () => {
      const midi = await device.requestMidi()
      const outputId = usbPort(midi.outputs())
      if (!live) return
      if (outputId === undefined) {
        change({ status: 'failed', error: 'device.not-connected' })
        return
      }
      const handle = shareMd7(midi, inputId, outputId)
      release = handle.release
      // Firmware from before SysEx doesn't answer `HELLO` at all.
      const session = await handle.session.catch((error: unknown) => {
        if (toDeviceErrorCode(error) !== 'device.timeout') throw error
        return null
      })
      if (!session) {
        change({ status: 'unsupported' })
        return
      }
      if (!session.device.capabilities.params) await session.refresh()
      if (!live) return
      if (!session.device.capabilities.params) {
        change({ status: 'unsupported' })
        return
      }
      detach = session.on((event) => {
        if (event.type === 'disconnected') {
          change({ status: 'failed', error: 'device.disconnected' })
        }
      })
      // Pages 2 and 3 are asked for only if this firmware has them; the rest are shown unread.
      const has = session.device.capabilities.paramPages
      const read = pages.filter((page) => page < FIRST_LATER_PAGE || has)
      if (live) setOlderPages(read.length < pages.length)
      sync = createParamSync(session, read, (snapshot) => change({ snapshot }))
      syncRef.current = sync
      await sync.start()
      change({ status: 'ready' })
    })().catch((error: unknown) => {
      change({ status: 'failed', error: toDeviceErrorCode(error) })
    })
    return () => {
      live = false
      detach()
      syncRef.current = null
      // The session is let go only once a bend made here has been centred.
      void (sync?.stop() ?? Promise.resolve()).finally(() => release())
    }
  }, [device, inputId, pages, attempt])

  const status: ParamsStatus =
    monitor.access !== 'ready' ? 'midi' : inputId === undefined ? 'no-md7' : link.status

  return {
    status,
    error: link.error,
    /** Some pages of this screen aren't in the MD-7's firmware yet. */
    olderPages,
    values: link.snapshot.values,
    problem: link.snapshot.problem,
    set: useCallback((def: ParamDef, value: number) => syncRef.current?.set(def, value), []),
    retry: useCallback(() => setAttempt((count) => count + 1), []),
  }
}
