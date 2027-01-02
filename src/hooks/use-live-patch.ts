/**
 * What plays edited patches on a connected MD-7 as they're made, or null while there's no MD-7 on
 * USB or its firmware can't. It only asks once MIDI access has been granted, so it never prompts.
 */
import { useEffect, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { connectedUsbPort } from '@/lib/midi/detect'
import { createLivePatch, type LivePatch } from '@/lib/patches/live-patch'
import { shareMd7 } from '@/lib/sysex/shared'
import type { MonitorState } from './use-monitor'

export function useLivePatch(enabled: boolean, monitor: MonitorState): LivePatch | null {
  const device = useDevice()
  const inputId =
    enabled && monitor.access === 'ready' ? connectedUsbPort(monitor.inputs) : undefined
  const [live, setLive] = useState<LivePatch | null>(null)

  useEffect(() => {
    if (inputId === undefined) return
    let current = true
    let release = () => {}
    const stop = () => {
      if (current) setLive(null)
    }
    void (async () => {
      const midi = await device.requestMidi()
      const outputId = connectedUsbPort(midi.outputs())
      if (!current || outputId === undefined) return
      const handle = shareMd7(midi, inputId, outputId)
      release = handle.release
      const session = await handle.session
      if (current && session.device.capabilities.patchLive) {
        setLive(createLivePatch(session, stop))
      }
      // An MD-7 that doesn't answer is one that can't: edits play in the browser.
    })().catch(() => undefined)
    return () => {
      stop()
      current = false
      release()
    }
  }, [device, inputId])

  return live
}
