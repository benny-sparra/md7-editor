/**
 * Plays kit pads on a connected MD-7: a note on for the pad (60..72), and its note off once the
 * pad's sample has had time to play, since letting go cuts it. The MD-7 plays them only in Beat &
 * Sampler, from the kit on its own card (md7_display `midi_in_map_pads`).
 */
import { useCallback, useEffect, useRef } from 'react'

import type { SlotRecord } from '@/lib/card/types'
import { playbackRate, trimSeconds } from '@/lib/device/audio'
import { useDevice } from '@/lib/device/device-provider'
import { findMd7Inputs } from '@/lib/midi/detect'
import { sendMidi } from '@/lib/midi/sent'
import { midiNotes } from '@/lib/patches/preview'
import { readWavInfo } from '@/lib/wav/read'
import type { AudioSource } from './use-set'

const KIT_FIRST_NOTE = 60
/** How long a pad is held when its file can't be read here. */
const UNKNOWN_SECONDS = 1

export function useMd7Pads(source: AudioSource, channel: number) {
  const device = useDevice()
  /** What lets go of each pad still held. */
  const held = useRef(new Map<number, () => void>())

  const stop = useCallback(() => {
    // Each release deletes its own entry, which a Map allows while it is being walked.
    for (const release of held.current.values()) release()
  }, [])
  useEffect(() => stop, [stop])

  const play = useCallback(
    async (key: number, record: SlotRecord) => {
      let notes
      try {
        const midi = await device.requestMidi()
        // Outputs carry the same port names as inputs, so the input matcher finds them too.
        const output = findMd7Inputs(midi.outputs())[0]?.input
        if (!output) return
        notes = midiNotes((bytes) => {
          try {
            sendMidi(midi, output.id, bytes)
          } catch {
            // Unplugged with a pad held: there is nothing left to tell.
          }
        }, channel)
      } catch {
        return
      }
      const note = KIT_FIRST_NOTE + key
      held.current.get(key)?.()
      let timer: ReturnType<typeof setTimeout> | undefined
      const release = () => {
        clearTimeout(timer)
        held.current.delete(key)
        notes.noteOff(note)
      }
      held.current.set(key, release)
      notes.noteOn(note)

      let seconds = UNKNOWN_SECONDS
      try {
        const bytes = await source.read(record.file)
        const header = readWavInfo(bytes, bytes.length)
        if (header.status === 'ok') {
          const { frames, sampleRate } = header.info
          const { duration } = trimSeconds(record.start, record.end, frames, sampleRate)
          seconds = duration / playbackRate(record.pitch.base_note, record.pitch.fine_cents)
        }
      } catch {
        // The MD-7 plays its own card, so the pad still sounds there.
      }
      // Not if it has been let go, or pressed again, while the file was read.
      if (held.current.get(key) === release) timer = setTimeout(release, seconds * 1000)
    },
    [device, source, channel],
  )

  return { play, stop }
}
