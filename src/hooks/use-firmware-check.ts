/**
 * Whether the MD-7 on USB runs firmware too old for this editor, asked each time it connects. It
 * goes by what the firmware says it can do, not its version number: older builds can carry the same
 * number as the release. It only asks once MIDI access has been granted, so it never prompts.
 */
import { useEffect, useState } from 'react'

import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { connectedUsbPort } from '@/lib/midi/detect'
import { SessionError, type DeviceInfo } from '@/lib/sysex/session'
import { shareMd7 } from '@/lib/sysex/shared'

type Capability = keyof DeviceInfo['capabilities']

/** The first release that can do everything in `RELEASED`, for telling people what to install. */
export const MINIMUM_FIRMWARE = '1.0.1'

/**
 * What `MINIMUM_FIRMWARE` can do, so an update always brings it. `patchEdits` isn't in a release
 * yet: when it is, add it and raise the version.
 */
const RELEASED = [
  'cardRead',
  'cardWrite',
  'params',
  'screenState',
  'screenTiles',
  'paramPages',
] as const satisfies readonly Capability[]

const PATCH_EDITS = ['patchEdits'] as const satisfies readonly Capability[]

/**
 * An MD-7 that is starting up or busy with its card can be silent for a few seconds, or leave out
 * what its other board does, so it is asked again before its firmware gets the blame.
 */
const ATTEMPTS = 3
const PAUSE_MS = 4000

/** Whether the MD-7 on USB runs firmware older than the editor needs. */
export function useFirmwareCheck(monitor: MonitorState): boolean {
  return useLacks(monitor, RELEASED)
}

/** Whether the MD-7 on USB can't play the patches saved to its card. */
export function useLacksPatchEdits(monitor: MonitorState): boolean {
  return useLacks(monitor, PATCH_EDITS)
}

/** `names` must be the same array on every render. */
function useLacks(monitor: MonitorState, names: readonly Capability[]): boolean {
  const device = useDevice()
  const inputId = monitor.access === 'ready' ? connectedUsbPort(monitor.inputs) : undefined
  const [outdated, setOutdated] = useState(false)

  useEffect(() => {
    setOutdated(false)
    if (inputId === undefined) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined

    /** Whether the MD-7 can do all of it. Throws when that can't be told. */
    const ask = async (): Promise<boolean> => {
      const midi = await device.requestMidi()
      const outputId = connectedUsbPort(midi.outputs())
      if (!live || outputId === undefined) throw new SessionError('closed')
      const handle = shareMd7(midi, inputId, outputId)
      try {
        const session = await handle.session
        const complete = () => names.every((name) => session.device.capabilities[name])
        if (!complete()) await session.refresh()
        return complete()
      } catch (error) {
        // Firmware from before SysEx doesn't answer at all.
        if (error instanceof SessionError && error.code === 'timeout') return false
        throw error
      } finally {
        handle.release()
      }
    }

    void (async () => {
      for (let attempt = 1; !(await ask()); attempt++) {
        if (attempt === ATTEMPTS) {
          if (live) setOutdated(true)
          return
        }
        await new Promise<void>((resolve) => {
          timer = setTimeout(resolve, PAUSE_MS)
        })
      }
      // Unplugged, or a protocol this editor doesn't know. The first protocol is the only one so
      // far, so another means newer firmware, which an update wouldn't help.
    })().catch(() => undefined)

    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [device, inputId, names])

  return outdated
}
