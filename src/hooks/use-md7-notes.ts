/**
 * Plays patches on a connected MD-7: loads the patch on it (Bank Select and Program
 * Change), as it is in the editor where the firmware can, then sends the notes. The MD-7 acts on both only in Free Play
 * (`@/lib/midi/md7-control`).
 */
import { useCallback, useEffect, useRef } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { findMd7Inputs } from '@/lib/midi/detect'
import { md7PatchSelect, md7Report } from '@/lib/midi/md7-control'
import { sendMidi } from '@/lib/midi/sent'
import type { LivePatch } from '@/lib/patches/live-patch'
import { midiNotes, type NoteSender } from '@/lib/patches/preview'
import type { MonitorActions } from './use-monitor'

/** How long an edit rests before the MD-7 loads it: loading ends the notes held on it. */
const EDIT_REST_MS = 80

/** A factory patch as the editor has it now. */
export interface PatchVersion {
  /** Its number on the MD-7. */
  id: number
  /** Its AMY wire text, or null for a patch that can't be edited. */
  wire: string | null
}

/**
 * Opens the MD-7 to play notes on a factory patch, loaded first if need be: `patch`, or the one the
 * hook keeps loaded. Null with no patch, or no MD-7 to send to.
 */
export type OpenMd7 = (patch?: PatchVersion | null) => Promise<NoteSender | null>

export function useMd7Notes({
  patch,
  live,
  channel,
  subscribe,
}: {
  /** The factory patch to play, or null while the notes aren't to go to the MD-7. */
  patch: PatchVersion | null
  /** What plays an edit the card doesn't have, if the MD-7 can. */
  live: LivePatch | null
  /** 1..16. */
  channel: number
  subscribe: MonitorActions['subscribe']
}) {
  const device = useDevice()
  /** The patch and channel last sent, until the MD-7 may be on something else. */
  const loaded = useRef<string | null>(null)

  const id = patch?.id ?? null
  const wire = patch?.wire ?? null

  const open = useCallback<OpenMd7>(
    async (version = id === null ? null : { id, wire }) => {
      if (version === null) return null
      try {
        const midi = await device.requestMidi()
        // Outputs carry the same port names as inputs, so the input matcher finds them too.
        const output = findMd7Inputs(midi.outputs())[0]?.input
        if (!output) return null
        const send = (bytes: Uint8Array) => {
          try {
            sendMidi(midi, output.id, bytes)
          } catch {
            // Unplugged with a note held: there is nothing left to tell.
          }
        }
        // First, so the patch is loaded once, with the edit.
        if (live && version.wire !== null) await live.play(version.id, version.wire)
        // Only when it changes: loading a patch again would undo the sound controls set on it.
        const wanted = `${version.id}:${channel}`
        if (loaded.current !== wanted) {
          md7PatchSelect(version.id, channel).forEach(send)
          loaded.current = wanted
        }
        return midiNotes(send, channel)
      } catch {
        return null
      }
    },
    [device, id, wire, live, channel],
  )

  // Loaded as soon as it's chosen, so it's there before the first note, from the MD-7's own keys
  // too. An edit to it follows once it rests.
  useEffect(() => {
    if (id === null) {
      loaded.current = null
      return
    }
    if (loaded.current !== `${id}:${channel}`) {
      void open()
      return
    }
    const timer = setTimeout(() => void open(), EDIT_REST_MS)
    return () => clearTimeout(timer)
  }, [id, channel, open])

  // A patch picked on the MD-7 itself is replaced again before the next note.
  useEffect(() => {
    let bank = 0
    return subscribe((event) => {
      const report = md7Report(event.bytes, channel)
      if (report?.type === 'bank') bank = report.bank
      else if (report?.type === 'program') {
        if (loaded.current !== `${bank * 128 + report.program}:${channel}`) loaded.current = null
      }
    })
  }, [subscribe, channel])

  return open
}
